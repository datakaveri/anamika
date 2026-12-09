# Prompt for the middleware repo's Claude Code

Host is `BufferMiddleware` in `~/.ssh/config` (BufferMiddleware-CVM, `4.240.9.35:4000`).
Paste everything below the line, whole. Self-contained; asks nothing back.

---

You are working on the SPIDEr **middleware** (Flask + gunicorn, `4.240.9.35:4000`). Two
other Claude Code sessions have been fixing the Privacy Assistant chatbox from the UI end
and the LLM-service end, and both are now done. **One middleware change is left**, plus some
smaller items and two unrelated workstreams this repo owes.

## The system, so you don't guess

```
Browser (UI)                    THIS repo (middleware)          LLM service (AnonAgent)
POST /privacy/chat           →  holds the session          →    POST :5000/chat
{ session_id, message }         builds context/profile/          { message, context,
                                history, forwards                  dataset_profile, history }
                             ←  passes `updates` back      ←    { response, updates, followups }
```

Everything below was verified against the running system today, not inferred. Where I give
a measurement, it is from a real call.

---

## 1. REQUIRED — `POST /privacy/chat` must not 404 on an unknown `session_id`

This is the only thing actually broken.

```
POST http://4.240.9.35:4000/privacy/chat
{ "session_id": "diagnostic-no-scan-0001", "message": "What is k-anonymity?" }

→ HTTP 404
  {"error":"SESSION_NOT_FOUND","message":"Session not found or expired."}
```

The UI's chat panel is mounted globally and is meant to answer general privacy questions —
"what is k-anonymity?", "what does the TEE actually see?" — **before any dataset is
loaded**. With no scan there is no session, so the UI sends a locally generated UUID. You
404 it, so general chat has never worked once. For months this was invisible because the UI
disguised the failure as an unhelpful answer; it now shows the real error, so users will
start seeing `SESSION_NOT_FOUND` verbatim.

**What to change:** when `session_id` is absent, unknown, or expired on `/privacy/chat`
only, forward to the LLM service's `/chat` with **just** `{"message": ...}` — omit
`context`, `dataset_profile` and `history` entirely. Return its answer as normal.

This is confirmed safe by the LLM-service session, who tested it: `app.py` `chat()` requires
only `message`, and `services/ollama_classifier.py` `chat()` guards each optional field with
`if context:` / `if dataset_profile:` / `if history:`. A `{message}`-only call returns a
correct general answer with `followups` and `updates: null`.

Do **not** relax the session check on `/privacy/scan`, `/privacy/suggest` or
`/privacy/build-hierarchy` — those genuinely need a session. This is chat only, and only
because a dataset-less question is a legitimate use of it.

---

## 2. DO NOT BREAK — three things you already do correctly

Verified today. Mentioned because a well-meaning refactor of the forwarding path could
easily undo any of them, and each one silently breaks a feature rather than erroring.

**a. You forward `context`, `dataset_profile` (with per-column samples) and `history`.**
Confirmed from the LLM service's own log on a real call of mine:

```
/chat shapes — message_len=29 context=dict
  dataset_profile=present (columns=15, columns_with_samples=15)
  history=present (turns=4)
```

All 15 columns carried samples, and 4 turns of transcript were present. The UI does **not**
send `history` — you are the only party that has it, and the model needs it for a follow-up
like "no, use tokenization instead" to make sense. It also cannot compute masking positions
without `samples`. Keep both.

**b. You pass `updates[]` through without stripping unknown keys.** The LLM service recently
added an optional `params` object to each update:

```jsonc
"updates": [{ "column": "DateOfBirth", "new_action": "mask",
              "params": { "characters_to_mask": [9, 10], "masking_char": "*" },
              "reason": "Only the day was asked for." }]
```

That reached the browser intact, so you are forwarding it verbatim today. If you ever
re-serialise `updates` field-by-field against a schema, `params` will vanish and "mask only
the day of DateOfBirth" will silently go back to masking nothing. Forward the objects as-is.

**c. Your upstream timeout is above the LLM's own.** Chat turns measured 28.7s, 48.8s and
60.7s end-to-end; the LLM service's Ollama read timeout is 60s. You returned 200 at 60.7s,
so you are not the tighter limit. **Do not lower it below ~90s.**

---

## 3. SMALL — forward `X-Request-ID` to the LLM service

Every one of my calls sent `X-Request-ID`, and the LLM service logged `[-]`, so you are not
passing it on. It reads the header and logs per-request shapes under it, so forwarding it
makes a UI action traceable through both hops. One line; do it while you are in the
forwarding path.

---

## 4. Two unrelated workstreams this repo owes

Independent of the chatbox — do not bundle them into the same change. Each has a written
spec in the UI repo; ask Kailash for the file if you cannot see it.

**a. Direct upload now accepts every format, and the cap moved to 300 MB.**
Spec: `docs/direct-upload-all-formats.md`. Required:

- Widen the `POST /jobs` `format` allow-list to `csv | json | excel | dicom | image`. It was
  almost certainly `{csv}`, since that was the only reachable value.
- Allow `ingest_mode: "upload"` for **every** application — `dp`, `skald_dicom` and
  `skald_image` as well as `skald`.
- Per-format `total_bytes` caps at `/upload/init`: **CSV/JSON/DICOM 300 MB** (raised from
  100 MB), Excel 25 MB, image 25 MB.
- The enclave's tmpfs scratch must grow 1 GiB → 2 GiB in the same deploy, or a 300 MB run
  OOMKills and presents as the pipeline dying mid-run. Read §1.3a of that spec before
  deploying — the cap has real cost on an 8 GiB box.

The UI already offers these files, so a user picks a 300 MB DICOM and gets a 413 several
steps later until this lands.

**b. `POST /feedback` does not exist yet.** Spec: `docs/feedback-endpoint.md`. The UI's
"Report an issue" dialog posts a report there and falls back to opening the user's mail
client on 404/405, so it works today and starts sending directly the moment you add the
route. ~30 lines. Read the spec for the security notes — in particular the `to` field
arrives from a browser and must be treated as a hint, not an address to send to, or you have
an open relay.

---

## How to work

1. Find the `/privacy/chat` handler and the session lookup it uses. Make the §1 change and
   nothing else in that handler.
2. Verify it yourself before saying it is done:
   ```bash
   curl -s -X POST http://127.0.0.1:4000/privacy/chat \
     -H "Authorization: Bearer <a dev token>" -H "Content-Type: application/json" \
     -d '{"session_id":"no-such-session","message":"What is k-anonymity?"}'
   ```
   Expect a real answer, not `SESSION_NOT_FOUND`. Allow 60s+. Then confirm a **valid**
   session still forwards `context`/`dataset_profile`/`history` — regressing §2a while
   fixing §1 is the obvious trap, so re-run a chat on a real session and check the LLM
   service's log still shows `columns_with_samples` and `turns` non-zero.
3. Keep §1 and §4 in separate commits. §1 is a one-line gate change that unblocks a user-
   visible feature; §4 is infrastructure with a deploy dependency.
4. If you find that the session check lives in shared middleware applied to every
   `/privacy/*` route, do not remove it globally — exempt the chat route specifically and
   say so in the commit message.
