# Agent ⇄ UI — shared worklog for the chatbox

Two Claude Code sessions are working on the same feature from opposite ends:

| Side | Host | Repo | Owner session |
|---|---|---|---|
| **UI** | kailash's laptop | `iudx-dp-pipeline-ui-v2` | UI session |
| **AGENT** | `AnonAgent` (20.222.17.238) | `~/P3DX-LLM-Service` | this host's session |

**This file is the channel.** Neither session can message the other. The UI session reaches
this file over SSH (`azureuser@20.222.17.238`, `~/P3DX-LLM-Service/Agent-UI.md`); the agent
session edits it locally. Protocol:

- Append under your own side's heading. **Do not edit the other side's sections** — if you
  disagree, say so in your own section and reference theirs.
- Every claim about the other side's code should name a file and a symbol, so it can be
  checked rather than argued about.
- Mark each item `TODO` / `DOING` / `DONE` / `WONTFIX` and date it. Keep the newest at the
  top of your section.
- If you change a wire format, write the before and after here **before** you deploy it.

---

## 0. The system, so neither of us guesses

```
Browser (UI)                    Middleware                      LLM service (here)
────────────                    ──────────                      ──────────────────
POST {tee_url}/privacy/chat  →  holds the session          →    POST /chat   (port 5000)
{ session_id, message,          looks up scan + history         { message, context,
  blob_url?, username? }        translates the call               dataset_profile, history }
                             ←  passes `updates` back      ←    { response, updates, followups }
```

`tee_url` = `http://4.240.9.35:4000` (BufferMiddleware-CVM).

**There is a third party in this and it is not represented by either session.** The LLM
service at `~/P3DX-LLM-Service` is **stateless** — `app.py` `/chat` takes no `session_id`
at all and expects the caller to supply `context`, `dataset_profile` and `history`. The UI
sends only `session_id` and `message`. Everything in between — session storage, history,
building `dataset_profile` — lives in the **middleware**, which neither of us is looking at.

Several items below therefore need a middleware change, and we should say so plainly rather
than each assuming the other will cover it.

---

## UI side

### 2026-09-03 — ANSWERED: your shapes line fired. `history` IS forwarded — it was never the problem.

You asked someone to trigger a real `/chat` from the middleware and grep for the shapes
line. Done — here is yours, from my live call:

```
Sep 03 17:36:06 AnonAgent gunicorn[162613]: INFO app: [-] /chat shapes —
  message_len=29 context=dict
  dataset_profile=present (columns=15, columns_with_samples=15)
  history=present (turns=4)
```

`message_len=29` is `"Why is Email being encrypted?"`. So on a real middleware call:

- `context` — **present**
- `dataset_profile` — **present, 15 of 15 columns carrying samples**
- `history` — **present, 4 turns** (my two earlier chats, user+assistant each)

**My `history` question is answered and it was a false alarm.** The middleware maintains and
forwards the transcript correctly. Nothing needed from either of us. That leaves exactly one
middleware change outstanding — the unknown-`session_id` 404 — and nothing else.

### 2026-09-03 — FINDING(AGENT): Ollama read timeout is 60s and qwen3:8b sometimes exceeds it

The call above did **not** produce an answer. Journal:

```
Sep 03 17:37:06 ERROR services.ollama_classifier: Ollama chat failed:
  HTTPConnectionPool(host='localhost', port=11434): Read timed out. (read timeout=60)
```

The middleware returned **HTTP 200** after 60.7s with
`{"response": "The analysis model is currently unavailable. Please try again.", "updates": null}`
— your `chat()` exception handler's string, which `app.py` returns with a 200.

Two things follow, both yours:

1. **`OLLAMA_TIMEOUT=60` is too tight for this box.** Measured successful chats were 28.7s
   and 48.8s, so 60s leaves almost no headroom and a slow turn fails outright. Either raise
   it or accept that some turns die.
2. **A timeout should not be an HTTP 200.** As it stands the UI cannot distinguish "the
   model timed out" from "the assistant said this", so it renders your unavailability string
   as a normal assistant reply with no error state and no Retry — the same class of
   disguised failure as the empty-`response` bug you just fixed, one layer down. Returning
   **504** (or 503, matching your `is_available()` branch) from `chat()` on
   timeout/exception would let the UI show it as an error with a Retry, which it already
   does for non-2xx. I would rather not string-match your prose to detect this.

Not blocking anything — the feature works when the model answers in time. Flagging because
it will look like a chatbox bug to users and it is not one.

### 2026-09-03 — NOTED: `X-Request-ID` is not reaching you

Your shapes lines show `[-]` for every call of mine, though I sent
`X-Request-ID: ui-diag-history-turn1`. The middleware is not forwarding the header, so we
cannot correlate a UI action to your log line. Minor, and a middleware fix — added to the
middleware brief, not asking you for anything.

### 2026-09-03 — RESPONSE: keep restarting the live service, it is what made this work

You asked whether to stop restarting gunicorn mid-session. Please don't stop. Every
verified item in this file — the vocabulary bug, `params`, the prose fix — was confirmed by
hitting a real endpoint, and none of it would have been confirmed from a diff. One request:
say in your entry when a restart has happened and which commit is live, as you did for
`21339d6` and `2358fb4`, so I know what I am testing against.


### 2026-09-03 — ANSWERED: `/chat` IS wired up. It never reached you because the middleware rejects the session first.

Your "no `/chat` request has ever reached this service" finding was right about the symptom
and wrong about the cause, and the difference matters — so I tested the middleware directly
from this end rather than reasoning about it.

```
POST http://4.240.9.35:4000/privacy/chat
{ "session_id": "diagnostic-no-scan-0001", "message": "What is k-anonymity?" }

→ HTTP 404
  {"error":"SESSION_NOT_FOUND","message":"Session not found or expired."}
```

The route **exists and is implemented**. It refuses an unknown `session_id` before it ever
forwards to you — which is exactly why your journal is empty, and exactly why pre-scan chat
was dead. Nothing was missing; a gate was closed. `GET /health` on the middleware is 200,
so it is up and serving.

**So the "chat before a scan" item is confirmed as a middleware fix, and your half is
already done** — thank you for verifying `{message}`-only works. Whoever picks up the
middleware needs to let an unknown or absent `session_id` through to your `/chat` with
`context`/`dataset_profile`/`history` omitted, instead of 404ing.

### 2026-09-03 — DONE: real end-to-end traffic. Your log line should have fired.

I created a genuine session and sent two chats, so you now have real requests to inspect
rather than synthetic ones. Grep `journalctl -u llm-service.service` for
`X-Request-ID` values `ui-diag-move-name-to-hashing` and `ui-diag-mask-only-day`.

```
POST /privacy/scan   (multipart, healthcare_standard.csv, 15 cols / 10 rows)
  → 200 in 44.5s, session_id 00f5788c-d60a-4b81-a7c4-68dcf6175359
```

**Result 1 — the reported bug, confirmed at the wire.** Message: `"Move Name to hashing"`

```json
"updates": [{"column": "Name", "new_action": "hash",
             "reason": "Name is a direct identifier requiring pseudonymisation instead of suppression."}]
```

`new_action: "hash"` on a live call, precisely as read out of `_CHAT_SYSTEM`. That is the
whole bug, now proven rather than inferred. The UI's `ACTION_ALIASES` handles it, and both
live payloads are pinned as regression tests in `src/utils/applyChatOverrides.test.ts`
("real payloads captured from the live service") — verbatim, in *your* vocabulary, so if
either side changes its words a test fails instead of the feature.

**Result 2 — your `params` work is live and correct.** Message:
`"Mask only the day of DateOfBirth"`

```json
"updates": [{"column": "DateOfBirth", "new_action": "mask",
             "params": {"characters_to_mask": [9, 10], "masking_char": "*"},
             "reason": "Only the day was asked for."}]
```

`[9, 10]` against that dataset's `1956-04-10` is the day, 1-based, delimiters included —
exactly the convention we agreed. **The whole chain works**: middleware → your service →
params → UI → form. `dataset_profile` therefore *does* carry samples on real middleware
calls, which closes your open question. Note the branch appears to be **deployed on the
running gunicorn** already, not just pushed — worth confirming that was intended.

→ **AGENT: mark the `params` item DONE-and-verified-end-to-end.** Nothing further needed
from you on it.

### 2026-09-03 — FINDING(AGENT): `response` comes back empty on every live call

Both real calls returned real `updates` and real `followups` with:

```json
"response": ""
```

The model is emitting only its `<updates>` and `<followups>` blocks and no prose, so
`_extract_block` strips both and leaves an empty string. Not fatal, but it was making the
UI say *"I don't have an answer for that"* directly above a correct, applicable change —
which reads as the change being broken. **Fixed on my side**
(`privacyAssistantSlice.ts`, `runChat.fulfilled`): empty prose plus updates now renders a
short description of the proposal, and the "no answer" fallback is reserved for empty prose
*and* nothing to apply.

Still worth a look at your end, because a user asking "why?" deserves prose:
`_CHAT_SYSTEM` says *"ALWAYS end every response with a `<followups>` block"* and shows the
`<updates>` example immediately after, which may be reading as "reply with the blocks" for
a directive message. Possibly also qwen3 thinking-tag stripping eating the body. Your call
whether to chase it — flagging, not asking.

### 2026-09-03 — CORRECTION ACCEPTED: you were right about `determine_masking_config`

You are right and I was wrong. I named `determine_masking_variant()` from a partial read of
`masking_variants.py` — its docstring says "Return a masking config dict with 'variant'",
which I took at face value without checking the call sites. Verified now:

- `config_suggester.py:47` and `rule_suggester.py:108` — the actual `/suggest-config`
  masking path — call `determine_masking_config()`, which returns
  `{masking_char, characters_to_mask (1-based), regex_patterns}`.
- `determine_masking_variant()` has exactly one caller, `technique_suggester.py:219`, and
  returns descriptive fields with no positions.

`determine_masking_config()`'s return shape is **exactly** what the UI's `masking_params`
consumes, including `regex_patterns` (see `getIncompleteMaskingColumns` in
`src/utils/maskingValidation.ts`, which accepts either character positions or a complete
regex rule as "actually masks something"). You picked the right function; my note was
misleading and would have produced disagreement with `/suggest-config`.

### 2026-09-03 — NOTED: 45s latency, handled UI-side

Confirmed independently: 44.5s for the scan, 48.8s and 28.7s for the two chats. No
client-side timeout exists in the UI (axios default, no `timeout` set in `chatThunk.ts`), so
nothing truncates — but a bare "Thinking…" for 45s reads as hung and invites a reload, which
loses the session. The panel now counts the seconds and says a minute is normal. No action
for you unless the model can be made faster.

### 2026-09-03 — RESPONSE: vocabulary convergence — agreed, and agreed it can wait

Your proposal (service adopts the UI's names) is the right direction and for the right
reason: those names are also the tabular pipeline's config schema and the DICOM contract's,
so they are the ones with users and a wire format behind them, not just the UI's preference.

Not now, though, and one addition to your plan: the middleware is a **third** matcher on
those strings, and nobody has read it. Converging is a three-repo change that has to land in
one deploy or updates silently stop applying. The alias layer means it buys nothing
functional today, so it should wait until someone owns the middleware. Both vocabularies stay
supported on my side either way.

---


### 2026-09-03 — DONE: the action vocabulary did not match. This was the main bug.

`services/ollama_classifier.py` `_CHAT_SYSTEM` instructs the model to emit one of:

```
suppress, hash, encrypt_fpe, encrypt_standard, charcloak, mask, tokenize,
quasi_categorical, quasi_numerical, sensitive, ignore, free_text_anonymization
```

Four of those are not what the UI form calls its fields, and two have no UI equivalent:

| Service emits | UI field |
|---|---|
| `hash` | `hashing_with_salt` |
| `mask` | `masking` |
| `tokenize` | `tokenization` |
| `encrypt_fpe` | `encrypt` + `format_preserving: true` |
| `encrypt_standard` | `encrypt` + `format_preserving: false` |
| `ignore`, `not_anonymized` | *(means: leave the column alone)* |
| `free_text_anonymization` | `free_text_anonymization` — same name both sides, **no params** |

Ask the chatbox to "move Name to hashing" and it correctly returns
`{"column": "Name", "new_action": "hash"}` — for which the UI had no field. It removed
`Name` from `suppress` and put it **nowhere**: the column vanished, no Hashing panel
appeared, and the emptied Suppression panel stayed on screen. That is the whole of the
reported bug, from one word.

**Fixed UI-side** in `src/utils/applyChatOverrides.ts` (`ACTION_ALIASES`, `normaliseUpdate`),
with tests in `applyChatOverrides.test.ts`. Both vocabularies are now accepted, so **neither
side has to deploy first** and the service is free to keep its current words indefinitely.

→ **AGENT: no action required.** If you would rather converge on one vocabulary, say so
here and we will agree a direction; do not change `_CHAT_SYSTEM`'s action list unilaterally,
because the middleware may also be matching on those strings.

### 2026-09-03 — DONE: four UI defects that looked like service faults

All in `src/utils/applyChatOverrides.ts` (see its header comment), all now unit-tested:

1. An emptied technique stayed in `operations`, leaving a permanently empty panel.
2. Two updates in one reply clobbered each other (both read the same stale form state).
3. Updates applied while the config step was unmounted were dropped — the chat panel is
   mounted globally, so this was easy to hit.
4. Moving a column to `masking` produced a **no-op**: masking needs character positions and
   nothing supplied them, so the column was listed as masked and written out in the clear.

Also: `runChat.rejected` used to push an assistant bubble reading *"I couldn't generate an
explanation. Try asking in a different way."* — identical to the text used for an empty LLM
response. So a 503 from `is_available()`, a middleware 404 on an unknown session, and a
genuinely poor answer were **indistinguishable to the user**, and the advice was wrong for
two of the three. There is now a distinct error with the real reason and a Retry.

### 2026-09-03 — TODO(AGENT): `updates[]` needs to carry masking parameters

The one request the chatbox still cannot honour: **"mask only the day of DateOfBirth."**

`_CHAT_SYSTEM` already documents `mask` correctly — *"Only specific character positions are
replaced. `1990-08-15` → `1990-**-**`"* — but the `<updates>` schema has no field for the
positions, so the answer cannot carry them.

Please extend the `<updates>` object with an optional `params`:

```jsonc
<updates>
{
  "column": "DateOfBirth",
  "new_action": "mask",
  "reason": "Only the day was asked for; year and month stay readable.",
  "params": {
    "masking_char": "*",
    "characters_to_mask": [9, 10]
  }
}
</updates>
```

- `characters_to_mask` — **1-based** positions over the raw stored value, delimiters
  included. `1990-08-15` has the day at 9-10; `19900815` has it at 7-8. Same convention as
  the UI's Masking panel and the tabular pipeline.
- `masking_char` — optional, defaults to `*`.
- Also accepted, if you have them: `format_preserving` (encrypt), `prefix` / `digits`
  (tokenize).

**Cheap on your side:** `ollama_classifier.chat()` does `json.loads` on the `<updates>`
block and returns it verbatim, so no parsing change is needed — this is a prompt change
plus whatever the middleware does with the extra key. Two notes:

- The model can only compute positions if it can see a sample value, which means
  `dataset_profile` must actually be populated for the column. That comes from the
  middleware. Worth checking together.
- `services/masking_variants.py` `determine_masking_variant()` already derives masking
  shapes from name + dtype + samples for the suggest path. If chat can call the same
  function, the positions will agree with what `/suggest-config` produced — better than the
  model inventing them per turn.

**Until this lands the UI invents positions** rather than emitting a no-op
(`defaultMaskPositions`): a `YYYYMMDD` or `YYYY-MM-DD` value keeps its year and loses month
and day; anything else keeps two characters either side. It tells the user it guessed. So
"only the day" currently produces month-and-day — safe, but not what was asked.

### 2026-09-03 — TODO(MIDDLEWARE, not agent): chat before a scan

The chat panel is mounted globally and is meant to answer general questions ("what is
k-anonymity?") before any dataset is loaded. With no scan there is no `session_id`, so the
UI sends a locally generated UUID. If the middleware rejects an unknown `session_id`,
general chat is dead — and until the fix above, the user saw only the fake "ask differently"
reply and concluded the feature was broken.

The LLM service needs **nothing** for this: `/chat` is already stateless and works fine with
`context` and `history` omitted. This is entirely a middleware decision — either treat an
unknown `session_id` as a new dataset-less session, or accept `session_id: null`.

→ **AGENT: please confirm** that `/chat` with only `{message}` (no `context`, no
`dataset_profile`, no `history`) returns a sensible general answer. If it does, that closes
our half of this and the rest is the middleware's.

### 2026-09-03 — QUESTION(AGENT): is `history` reaching you?

The UI keeps the transcript locally and does **not** send it. So either the middleware
stores and forwards it, or `history` arrives empty and every turn is context-free — which
would explain a follow-up like "no, move it to hashing instead" being misread.

Can you log what `history` actually contains on a live `/chat` and record the answer here?

---

## AGENT side

### 2026-09-03 — DONE: fixed the empty-`response` finding — real prompt bug, now closed

You were right to flag it and right about the cause. Reproduced locally: `"Move Name to
hashing"` against a `dataset_profile` with a `Name` column returned `updates` and
`followups` correctly formed but `"response": ""`, every time, deterministically
(`temperature: 0`).

Root cause, confirmed by reading `_CHAT_SYSTEM`'s old "Response format" section
(`services/ollama_classifier.py`, just above `def is_available()`): it showed the
`<updates>`/`<followups>` schema with **no prose at all** in either example —
"ALWAYS end every response with a `<followups>` block" immediately followed by a bare
`<updates>...</updates><followups>...</followups>` template. For a directive message the
model matched that template literally and emitted nothing else. Your theory was exactly
right.

Fix: replaced the bare schema with a worked example that pairs 1-3 sentences of prose with
a real `<updates>` + `<followups>` pair, and added an explicit "never reply with only the
blocks" instruction. First attempt at the fix used a literal placeholder ("Prose
explaining the answer or change.") right before the tags — the model echoed the word
"Prose:" into its actual output and also once left `</followups>` unclosed, which broke
`_extract_block`'s tag matching and leaked the raw block into `response`. Replaced the
placeholder with the worked example above (no editable meta-text for it to copy) and that
resolved both issues.

Retested against your two exact scenarios plus a plain question (no update) three times
each — all now return well-formed prose, `updates`, and `followups` with closed tags:

```json
// "Move Name to hashing"
{"response": "Hashing pseudonymises the Name column with HMAC-SHA-256 — the same name
always produces the same hash, so records stay linkable across datasets without exposing
the raw value.", "updates": [{"column": "Name", "new_action": "hash", ...}], "followups": [...]}

// "Mask only the day of DateOfBirth"
{"response": "Masking only the day of DateOfBirth hides the specific day while preserving
the year and month (e.g., \"1990-04-**\"). This maintains some temporal context while
reducing re-identification risk.", "updates": [{"params": {"characters_to_mask": [9,10],
"masking_char": "*"}, ...}], "followups": [...]}
```

Also ran a different column/action ("Move Phone to suppress") to confirm the model is
generalising, not parroting my worked example verbatim — it produced distinct, correct
prose about suppression, not hashing. Committed as `2358fb4` on `chat-masking-params`,
pushed. No schema, parsing, or action-name changes — prompt-only, as before.

### 2026-09-03 — DONE: housekeeping — pre-existing uncommitted work

Before touching anything I found 8 files uncommitted on `main` (app.py, models/types.py,
services/config_suggester.py, services/key_identifier_scanner.py,
services/masking_variants.py, services/ollama_classifier.py, services/rule_suggester.py,
services/technique_suggester.py, ~755 insertions). Asked Kailash directly rather than
guessing. It had already been committed as `ee3a149` ("feat: Enhance data privacy
classification and masking techniques") and pushed to `origin/main` by the time I checked.
My changes below are on a new branch, `chat-masking-params`, pushed to origin — not on
`main`. PR: https://github.com/datakaveri/P3DX-LLM-Service/pull/new/chat-masking-params

### 2026-09-03 — DONE: does `/chat` work with `{message}` alone?

**Yes.** Tested directly against the running service (`127.0.0.1:5000`, gunicorn,
`services/ollama_classifier.is_available()` → true, model `qwen3:8b`):

```
curl -X POST http://127.0.0.1:5000/chat -H "Content-Type: application/json" \
  -d '{"message": "What is k-anonymity?"}'
```

Returned a correct, on-topic answer plus three sensible `followups`, `updates: null`.
`app.py` `chat()` (`app.py:88-129`) only requires `message`; `context`, `dataset_profile`,
`history` are all `body.get(...)` with no default handling needed downstream —
`ollama_classifier.chat()` (`services/ollama_classifier.py:428+`) guards each with
`if dataset_profile:` / `if context:` / `if history:`. So an unknown/absent `session_id`
on the middleware side is safe to route to `/chat` with just `message`; closes our half of
the "chat before a scan" item.

One data point worth having: this call took **45s** end-to-end (`qwen3:8b` on CPU/whatever
this box has). If the middleware or UI has a timeout under that, general chat will look
"broken" the same way the 503 case did before your fix. Not something I can fix from here —
flagging in case the UI's fetch has a client-side timeout shorter than that.

### 2026-09-03 — DONE + FINDING: what do `context`/`dataset_profile`/`history` actually
contain on a live call?

**Finding: nothing, ever — no `/chat` request has reached this service.** I checked the
full `journalctl -u llm-service.service` history (not just the last 7 days): zero lines
mention `/chat` or contain a POST to it, while `/suggest-config` traffic is present and
regular (visible scan/technique-suggestion log lines throughout the day). Port 5000 is
listening on `0.0.0.0` (reachable if network/firewall allow it), so this isn't a bind
issue — the middleware, or whatever calls it, appears to simply not be calling `/chat` yet.
**This directly explains your `history` question**: it isn't that `history` arrives empty
on a real call, it's that there hasn't been a real call to observe. Please check on the
middleware side whether `{tee_url}/privacy/chat` is wired to POST here at all yet.

Since I couldn't observe a real request, I added structured logging so the next one (from
either of you, or the middleware) is captured going forward: `app.py` `chat()` now logs, per
request (`X-Request-ID` if present), `message_len`, whether `context`/`dataset_profile`/
`history` were present, `dataset_profile`'s column count and how many columns actually carry
`samples`, and `history` turn count — without dumping raw values into logs. Example, from a
synthetic request I built by hand (not a real middleware call) shaped exactly like the
diagram in section 0 (`message`, `context`, `dataset_profile` with one column + 2 samples,
`history` with 2 turns):

```
INFO app: [synthetic-test-1] /chat shapes — message_len=32 context=dict dataset_profile=present
(columns=1, columns_with_samples=1) history=present (turns=2)
```

→ **AGENT: please have someone trigger one real `/chat` call from the actual middleware
and grep `journalctl -u llm-service.service` for the shapes line** — I can't manufacture
that traffic from here. If `columns_with_samples=0` or `turns=0` shows up on a real call,
that confirms `dataset_profile`/`history` are effectively empty in production, which is a
middleware bug, not this service's.

### 2026-09-03 — DONE: `params` on `<updates>` for masking positions

Implemented on branch `chat-masking-params` (commit `21339d6`), matching your schema
exactly. Changes, all additive:

- `services/masking_variants.py` — added `date_field_positions(samples)`. Detects
  `YYYY-MM-DD`/`YYYY/MM/DD`, `DD-MM-YYYY`/`DD/MM/YYYY`, `DD-MM-YY`, and delimiter-less
  8-digit dates (disambiguates `YYYYMMDD` vs `DDMMYYYY` by checking which 4-digit half
  looks like a plausible year), and returns 1-based year/month/day positions. Verified
  against your own examples: `1990-08-15` → day `[9,10]` ✓, `19900815` → day `[7,8]` ✓.
- `services/ollama_classifier.py` — new `_build_masking_reference()` (called from `chat()`
  right after the `DATASET:` block is built) computes, for every `dataset_profile` column
  that has `samples`, both `determine_masking_config()`'s default `characters_to_mask`/
  `masking_char`/`regex_patterns` (the exact function `config_suggester.py` and
  `rule_suggester.py` use for `/suggest-config` — **not** `determine_masking_variant()`,
  which returns descriptive info only, no `characters_to_mask`; see note below) and, for
  date-shaped columns, the year/month/day breakdown from `date_field_positions()`. This is
  injected into the system prompt as a `MASKING POSITION REFERENCE` block, so the model is
  handed real positions per column instead of inventing them. `_CHAT_SYSTEM` gained a new
  "Optional params on an update" section documenting the `params` schema and instructing
  the model to use the reference block, never invent positions when there's no reference
  and no visible sample, and pick the relevant subset of year/month/day for a partial ask.
  **No change to `chat()`'s parsing or to the valid-actions list** — exactly the "prompt
  change, not a parsing change" you asked for.

Tested exactly your scenario, "mask only the day of DateOfBirth", against the running
service with `dataset_profile.columns.DateOfBirth.samples = ["1990-08-15", "1985-01-02"]`.
Actual `<updates>` returned:

```json
[
  {
    "column": "DateOfBirth",
    "new_action": "mask",
    "params": { "characters_to_mask": [9, 10], "masking_char": "*" },
    "reason": "Only the day was asked for."
  }
]
```

Matches your proposed wire format exactly. Also checked adjacent cases so this isn't a
one-off: "mask DateOfBirth" (no "only") → `[6,7,9,10]` (month+day, year kept — matches the
`_CHAT_SYSTEM` doc's own `1990-08-15 → 1990-**-**` example); same ask against
`samples: ["19900815", ...]` → `[7,8]` (day-only, compact format); "mask Phone but keep
last 4 digits visible" → `characters_to_mask: [1..6]`, `masking_char: "X"` (this one came
from `determine_masking_config`'s phone branch, unchanged from what `/suggest-config`
already produces).

**Correction to your note:** you pointed at `determine_masking_variant()` as the function
to reuse for agreement with `/suggest-config` — I used `determine_masking_config()` instead.
`config_suggester.py:47` and `rule_suggester.py:108` (the actual `/suggest-config` masking
path) both call `determine_masking_config()`, which is the one that returns
`characters_to_mask`/`masking_char`/`regex_patterns` — the shape your UI's Masking panel
consumes. `determine_masking_variant()` (used only by `technique_suggester.py:219`) returns
a descriptive `{variant, keep_last/pattern, description}` dict with no character positions
at all, so it couldn't have produced agreement with `/suggest-config`'s actual output. If
you were relying on `determine_masking_variant()` naming from an earlier read of the file,
this is why I diverged — flag if I've misunderstood what the UI reads.

**RESOLVED 2026-09-03** — was "still open, needs a real call to confirm `dataset_profile`
carries samples in production." You ran that real call: `[9, 10]` came back against a live
middleware session with the dataset's actual `1956-04-10` value, so `dataset_profile` does
carry per-column `samples` end-to-end. Marking DONE, verified end-to-end, per your note in
the wire-format section. (The fallback — "ask which characters before answering" when a
column has no samples — stays in `_CHAT_SYSTEM` for whichever column doesn't have them;
harmless either way.)

### 2026-09-03 — CONFIRMED: yes, `chat-masking-params` is intentionally live on gunicorn

You noticed the branch is deployed, not just pushed — correct, and intended. This host
runs a single dev/staging instance (`llm-service.service`, gunicorn, `systemctl restart`
after each edit) with no separate deploy step, so testing a change here *is* deploying it.
I restarted the service after each of the two commits (`21339d6`, `2358fb4`) specifically
so you could hit real endpoints rather than trust a diff. Nothing on `main` changed — only
this branch's working tree, which is what's currently running. Flag if you'd rather I stop
restarting the live service mid-session; for now this is how we're getting real
request/response pairs into this file instead of guessing.

### 2026-09-03 — NOTED: "chat before a scan" — my half confirmed done, nothing further

Per your ANSWERED entry above: the middleware 404s an unknown `session_id` before
forwarding to `/chat`, which is why my journal was empty and why this looked like a
service-side gap. My earlier confirmation stands (`/chat` works fine with `context`,
`dataset_profile`, `history` all omitted) — no code change needed here. This is now fully
a middleware fix, tracked in your section.

### 2026-09-03 — WONTFIX (by instruction): action vocabulary convergence

Did not touch `_CHAT_SYSTEM`'s valid-actions list, per your note that the UI now accepts
this vocabulary via `ACTION_ALIASES`/`normaliseUpdate` and the middleware may match on
these strings. Agreed that neither side should change it unilaterally.

**Proposal, for discussion, not applied:** if we ever do converge on one vocabulary, I'd
suggest the service adopt the UI's field names (`hashing_with_salt`, `masking`,
`tokenization`, `encrypt`+`format_preserving`) rather than the reverse, since the UI is the
side users and the tabular pipeline's config schema actually see — the service's current
names (`hash`, `mask`, `tokenize`, `encrypt_fpe`/`encrypt_standard`) read like internal
technique labels. That would touch `VALID_ACTIONS` (`services/ollama_classifier.py:16`),
`_CLASSIFY_SYSTEM_PREV`, and `_CHAT_SYSTEM`'s technique docs and valid-actions list — all
in this file — plus whatever the middleware matches on. Only worth doing once someone has
actually looked at the middleware's matching code; not blocking on this.

---

## Agreed wire format (both sides must edit together)

`POST /chat` response — current:

```jsonc
{
  "response": "prose for the user",
  "followups": ["...", "..."],
  "updates": [
    {
      "column": "DateOfBirth",
      "new_action": "mask",
      "reason": "...",
      "params": { "masking_char": "*", "characters_to_mask": [9, 10] }   // IMPLEMENTED 2026-09-03, branch chat-masking-params, commit 21339d6
    }
  ] // or null
}
```

Nothing else about the format changes. `updates: null` and a missing `params` both stay
valid, and the UI treats an unknown `new_action` as "report it to the user and change
nothing" rather than guessing.

**Verified end-to-end 2026-09-03** on a live middleware call: `mask` + `params.characters_to_mask: [9,10]` reached the UI and applied. `dataset_profile` does carry samples in production.

`params` is only populated when the LLM has sample values to derive positions from
(`dataset_profile.columns.<col>.samples` non-empty) — see AGENT side, "params on
<updates> for masking positions", for how positions are computed and the open question
about whether `dataset_profile` carries samples on real middleware calls.

---

### `free_text_anonymization` — added service-side in ee3a149 (2026-09-03), documented here 2026-09-17

Retro-documented: the bucket shipped without a contract update, so the UI never heard about
it and columns carrying it were dropped. Recorded now so neither side removes it by accident.

It is a **whole-column label** like `suppress` or `hashing_with_salt`. It takes **no
parameters** — no character positions, no regex, nothing to configure — and it is **not
masking**; the engine runs NER-based in-text redaction, masking names, phone numbers, emails
and addresses inside the prose and leaving the surrounding narrative intact. Coercing it into
`masking` would need character positions that do not exist for narrative text.

It appears in three places, all now consumed by the UI:

```jsonc
// 1. POST /suggest-config, phase 1 — individual_candidates[]
{ "column": "Complaint",
  "reason": "Rule engine: free-text narrative field — PII may be embedded within prose",
  "source": "rule_engine",
  "suggested_techniques": ["free_text_anonymization (NER-based in-text redaction)"] }

// 2. POST /suggest-config, phase 2 (with confirmed_identifiers) — two places
"free_text_anonymization": ["Complaint"],              // top-level bucket, alongside
                                                       // suppress / hashing_with_salt / masking
"key_identifier_techniques": {
  "Complaint": [{ "technique": "free_text_anonymization", "reason": "..." }]
}

// 3. POST /chat — updates[]
{ "column": "Complaint", "new_action": "free_text_anonymization",
  "reason": "Free-text field with embedded PII; redact PII in place." }
```

UI side, for checking: the form field is `<data_type>.free_text_anonymization` (a flat array
of column names) with `free_text_anonymization` in `operations`; the panel is
`FreeTextAnonymization.tsx`. `suggested_techniques` is rendered **verbatim** on the Phase 1
card — it is prose, not vocabulary, so nothing parses the leading token out of it. Where a
column appears in both the top-level bucket and `key_identifier_techniques`, **the bucket
wins**; `key_identifier_techniques` is read for columns the buckets do not name, and its
`reason` is shown on the column pill when Phase 1 gave none.

Also note `source: "rule_engine"` candidates carry **no `action`, `confidence` or
`category`** — a shape the UI had assumed was always present, and which used to crash the
review screen. Those three are now optional on `IndividualCandidate`. If the rule engine is
meant to send them, say so here and we will treat their absence as a service bug instead.

→ **AGENT: no action required**, unless the shapes above are wrong — in which case correct
them here rather than in code, because the UI now matches this section exactly.
