# `POST /feedback` — middleware endpoint for issue reports

The UI has a **Report an issue** dialog (bug icon in the navbar, plus buttons on output
failures). It POSTs the report to the middleware so the user never leaves the page.

**Status: deployed** as `routes/feedback.py` on the middleware — authenticated, rate
limited (5/hour/user), body-capped (64 KB), and storing every report in the `feedback`
table of the jobs DB.

**It answers `404` until a mail transport is configured**, because a `202` with nowhere to
deliver would tell the user "Report sent" while the report sat in a table nobody watches —
strictly worse than the mail-client fallback. To switch it on, set on the middleware:

```
FEEDBACK_TO=<destination address>
FEEDBACK_SMTP_HOST=<host>          # plus _PORT / _USER / _PASSWORD / _STARTTLS as needed
FEEDBACK_FROM=<sender address>
```

With those set it returns `202` and mails the report. No UI change is needed either way.

Client: [`src/components/ReusableComponents/ReportIssue/reportApi.ts`](../src/components/ReusableComponents/ReportIssue/reportApi.ts).
Destination and endpoint: `issue_report` in [`src/environments/environments.ts`](../src/environments/environments.ts).

---

## Request

```
POST /feedback
Authorization: Bearer <SSO access token>     ← attached automatically by authInterceptor
Content-Type: application/json
```

```jsonc
{
  "to": "kailash.reddy@datakaveri.org",   // from VITE_ISSUE_REPORT_EMAIL; treat as a HINT, see below
  "subject": "SPIDEr issue — Run failed or hung (job a3f9…)",
  "category": "Run failed or hung",
  "description": "Job sat at QUEUED for 20 minutes and then failed with no message.",
  "report": "SPIDEr issue report\n===================\n…",  // the whole thing, pre-formatted
  "context": {
    "reportedAt": "2026-09-01T11:12:13.000Z",
    "page": "https://…/",
    "step": 9,
    "flow": "K-Anonymization",
    "datasetFormat": "csv",
    "jobId": "a3f9…",
    "jobState": "FAILED",
    "queuePosition": null,
    "jobError": "…",
    "uploadStatus": "complete",
    "outputStatus": "idle",
    "outputError": null,
    "attestation": "verified",
    "user": "someone@example.org",
    "userAgent": "…",
    "viewport": "1512x845"
  }
}
```

`report` is the human-readable rendering of everything else — send that as the mail body
and you are done. `category` and `context` are broken out so reports can be filtered or
routed later without parsing text.

## Response

- `202 Accepted` (empty body is fine) — the UI shows "Report sent".
- `404` / `405` — the UI treats the route as not deployed and silently falls back to the
  mail client. **Do not return these for a real failure**, or an outage looks to the user
  like a feature that was never turned on.
- Any other `4xx`/`5xx` with `{ "title": …, "description": … }` — shown to the user
  verbatim, with the mail client offered as a manual fallback.

---

## Implementation notes

1. **`to` is a hint, not an instruction.** It comes from a browser. Send to an address
   from server-side config and use the field only to check it matches, or an open relay
   is one crafted request away.
2. **Authenticate.** The route is on `tee_url`, so `authInterceptor` already attaches the
   bearer token. Reject unauthenticated calls, and prefer the `sub` from the verified
   token over `context.user` when recording who reported it — the body is user-supplied.
3. **Rate limit.** A few per user per hour is plenty, and this is a trivially abusable
   shape (arbitrary text, sent as mail, from an authenticated but ordinary user).
4. **Cap the body.** `report` is bounded in practice by the fixed context and a
   free-text description, but bound it server-side too — 64 KB is generous.
5. **Escape on the way out.** `description` is arbitrary user text; if the mail is HTML,
   escape it. Plain text is easier and loses nothing here.
6. **CORS** — allow `POST` and the `Authorization` and `Content-Type` headers on this
   route, same as the rest of the API.
7. **Do not log the body to anywhere with a wider audience than the mailbox.** It carries
   the reporter's identity and their job id. It carries no dataset content by design —
   see the "Deliberately NOT collected" note in
   [`reportContext.ts`](../src/components/ReusableComponents/ReportIssue/reportContext.ts) —
   and it should stay that way.

## Pointing it somewhere else

`VITE_ISSUE_REPORT_URL` overrides the endpoint, so a serverless function or a hosted form
relay can be used without a code change.

Worth a moment's thought before reaching for one: a report carries a job id and the
reporter's identity, and a third-party relay puts SPIDEr's own telemetry somewhere SPIDEr
does not control — an odd position for a product whose premise is that data stays inside
a boundary you can attest. The middleware already holds far more sensitive material and
already authenticates every call. `authInterceptor` deliberately attaches **no** bearer
token to a URL outside `tee_url`, so an external endpoint would need its own auth anyway.
