"""POST /feedback — issue reports from the UI's "Report an issue" dialog.

Contract: `docs/feedback-endpoint.md` in the UI repo. The client is
`src/components/ReusableComponents/ReportIssue/reportApi.ts`.

Delivery is deliberately two stages, store then notify. Every accepted report is
written to SQLite *first* and only then handed to a mail transport, because the
transport is the part that can be absent: no SMTP is configured on this host
today, so a mail-only implementation would accept reports and quietly lose every
one of them. Storage makes the report durable; mail is best-effort on top, and
`delivered` records which of the two actually happened.

404 and 405 must NEVER be returned from here for a real failure. The UI reads
those two statuses as "the route is not deployed" and silently falls back to the
user's mail client — so using them for an outage would hide the outage from the
one person actively trying to report something.
"""

from __future__ import annotations

import json
import logging
import os
import smtplib
import threading
import time
from email.message import EmailMessage

from flask import jsonify, request

import auth
from jobs import store

#: Generous ceiling on the whole JSON body. `report` is bounded in practice by a
#: fixed context block plus free text, but an unbounded field reachable by any
#: authenticated user is worth capping regardless.
MAX_BODY_BYTES = 64 * 1024

#: Reports accepted per reporter per window. A bug report is a human action; a
#: burst is either a mistake or abuse, and neither deserves a mail each.
RATE_LIMIT_MAX = 5
RATE_LIMIT_WINDOW_S = 3600

#: sub -> [monotonic timestamps]. One process with threads (see jobs/store.py),
#: so a plain dict under a lock is the right amount of machinery here.
_recent: dict[str, list[float]] = {}
_recent_lock = threading.Lock()


def _err(title: str, description: str, code: int):
    return jsonify({"title": title, "description": description}), code


def _rate_limited(sub: str) -> bool:
    now = time.monotonic()
    with _recent_lock:
        hits = [t for t in _recent.get(sub, []) if now - t < RATE_LIMIT_WINDOW_S]
        if len(hits) >= RATE_LIMIT_MAX:
            _recent[sub] = hits
            return True
        hits.append(now)
        _recent[sub] = hits
        return False


def _configured_recipient() -> str | None:
    """The address reports are sent to, from SERVER config only.

    The body carries a `to` field, but it arrives from a browser: honouring it
    would turn this route into an open mail relay that anyone with a login could
    point anywhere. It is treated strictly as a hint to compare against.
    """
    return os.getenv("FEEDBACK_TO") or None


def _smtp_config() -> dict | None:
    host = os.getenv("FEEDBACK_SMTP_HOST")
    if not host:
        return None
    return {
        "host": host,
        "port": int(os.getenv("FEEDBACK_SMTP_PORT", "587")),
        "user": os.getenv("FEEDBACK_SMTP_USER") or None,
        "password": os.getenv("FEEDBACK_SMTP_PASSWORD") or None,
        "starttls": os.getenv("FEEDBACK_SMTP_STARTTLS", "1") == "1",
        "sender": os.getenv("FEEDBACK_FROM") or os.getenv("FEEDBACK_SMTP_USER"),
    }


def _send_mail(feedback_id: int, subject: str, body: str) -> None:
    """Best-effort mail, in a daemon thread. Never touches the user's response.

    Plain text on purpose: `description` is arbitrary user input, and plain text
    has no escaping to get wrong. The spec makes the same call.
    """
    cfg = _smtp_config()
    recipient = _configured_recipient()
    if not cfg or not recipient or not cfg["sender"]:
        logging.info("feedback %d stored; no SMTP configured, mail skipped", feedback_id)
        return

    def _run() -> None:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = cfg["sender"]
            msg["To"] = recipient
            msg.set_content(body)

            with smtplib.SMTP(cfg["host"], cfg["port"], timeout=20) as smtp:
                if cfg["starttls"]:
                    smtp.starttls()
                if cfg["user"] and cfg["password"]:
                    smtp.login(cfg["user"], cfg["password"])
                smtp.send_message(msg)

            store.mark_feedback_delivered(feedback_id, "mail")
            logging.info("feedback %d delivered by mail", feedback_id)
        except Exception as e:
            # The report is already durable, so a mail failure is a notification
            # problem, not a data-loss one. Log the reason, never the body.
            logging.warning("feedback %d mail delivery failed: %s", feedback_id, e)

    threading.Thread(target=_run, daemon=True).start()


def register_feedback_routes(app):

    @app.route("/feedback", methods=["POST"])
    def feedback_submit():
        sub = auth.current_sub()
        if not sub:
            return _err("Unauthorized", "Authentication required.", 401)

        raw = request.get_data(cache=False) or b""
        if len(raw) > MAX_BODY_BYTES:
            return _err(
                "Report too large",
                f"A report may be at most {MAX_BODY_BYTES // 1024} KB.",
                413,
            )

        try:
            body = json.loads(raw.decode("utf-8")) if raw else None
        except (ValueError, UnicodeDecodeError):
            return _err("Malformed request", "Body must be valid JSON.", 400)
        if not isinstance(body, dict):
            return _err("Malformed request", "Body must be a JSON object.", 400)

        description = (body.get("description") or "").strip()
        report = (body.get("report") or "").strip()
        if not description and not report:
            return _err(
                "Nothing to report",
                "Provide a description of the problem.",
                400,
            )

        if _rate_limited(sub):
            return _err(
                "Too many reports",
                f"At most {RATE_LIMIT_MAX} reports per hour. "
                "Add detail to your last report rather than sending another.",
                429,
            )

        # A mismatched `to` is not fatal — it just does not get honoured. Worth a
        # line in the log, since it either means the UI config drifted from the
        # server's or somebody is probing for a relay.
        hinted = body.get("to")
        recipient = _configured_recipient()
        if hinted and recipient and hinted != recipient:
            logging.warning("feedback: ignoring client 'to' hint that does not match server config")

        subject = (body.get("subject") or "SPIDEr issue report").strip()[:300]
        category = (body.get("category") or "").strip()[:120]
        context = body.get("context")
        context_json = json.dumps(context) if isinstance(context, dict) else None

        # The reporter is the VERIFIED token subject, never context.user — that
        # field is user-supplied and cannot be trusted to say who is reporting.
        feedback_id = store.add_feedback(
            reporter_sub=sub,
            subject=subject,
            category=category,
            description=description,
            report=report,
            context_json=context_json,
        )

        mail_body = report or description
        if context_json:
            mail_body = f"{mail_body}\n\nReported by (verified): {sub}\n"

        # No transport configured: the report is safely stored, but nobody is
        # notified. Answering 202 here would tell the user "Report sent" while it
        # sat in a table nobody watches -- strictly worse than the mail client
        # fallback they have today, which actually reaches a human.
        #
        # 404 is the honest answer and the useful one: the UI reads it as "not
        # deployed on this deployment yet" and silently opens the user's mail
        # client, exactly as it does now. The stored copy is a bonus, not the
        # delivery. Set FEEDBACK_TO and FEEDBACK_SMTP_HOST and this becomes a
        # 202 with no code change on either side.
        if not (_smtp_config() and _configured_recipient()):
            logging.warning(
                "feedback %d stored but no mail transport is configured; "
                "answering 404 so the client falls back to its mail client",
                feedback_id,
            )
            return _err(
                "Not available",
                "The report service is not configured on this deployment.",
                404,
            )

        _send_mail(feedback_id, subject, mail_body)

        # 202: accepted, durable, and a transport exists to notify a human.
        return jsonify({"id": feedback_id, "delivered": "mail"}), 202
