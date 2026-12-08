# Privacy Assistant chat — `/privacy/chat` contract gaps

The chat panel can move a column between techniques, and after the fixes described
below it does so reliably. Two things it still cannot do need changes in the **privacy
analysis service**, not the UI.

Client: [`ChatPanel.tsx`](../src/pages/PrivacyAssistant/ChatPanel.tsx),
[`chatThunk.ts`](../src/store/privacyAssistant/thunks/chatThunk.ts),
[`applyChatOverrides.ts`](../src/utils/applyChatOverrides.ts).

---

## 1. `updates[]` needs to carry technique parameters

### The problem

"Mask only the day of DateOfBirth" is a reasonable request that cannot currently be
honoured. `updates[]` is:

```jsonc
{ "column": "DateOfBirth", "new_action": "masking", "reason": "…" }
```

There is nowhere to say *which characters*. Masking without character positions masks
nothing — the column is listed under `masking`, the pipeline runs, and the value comes
out in the clear. That is the worst of the three possible outcomes: it looks configured
and it is not.

Until this lands, the UI **invents** positions rather than emitting a no-op
(`defaultMaskPositions`): a compact `YYYYMMDD` date keeps its year and loses month and
day, `YYYY-MM-DD` likewise, and anything else keeps two characters either side. It tells
the user it did so, via a snackbar naming the column. That is a safe default, not the
user's request — "only the day" gets month-and-day.

### The change

Add an optional `params` object to each update:

```jsonc
{
  "column": "DateOfBirth",
  "new_action": "masking",
  "reason": "Only the day was asked for; the year and month stay readable.",
  "params": {
    "masking_char": "*",
    "characters_to_mask": [7, 8]      // 1-based, over the raw value
  }
}
```

Fields, all optional (`ChatUpdateParams` in
[`privacyAssistantTypes.ts`](../src/types/privacyAssistantTypes.ts)):

| Field | Technique | Meaning |
|---|---|---|
| `characters_to_mask` | `masking` | **1-based** character positions to replace. This is the one that matters. |
| `masking_char` | `masking` | Substitute character. Defaults to `*`. |
| `format_preserving` | `encrypt` | Keep the value's shape so a typed field stays valid. |
| `prefix`, `digits` | `tokenization` | Token shape. |

The UI already accepts and applies all of these; sending them changes behaviour with no
further client work. When `characters_to_mask` is present the UI uses it verbatim and
reports nothing as invented.

**Positions are 1-based** and count over the raw stored value, including delimiters —
`19780412` has the day at 7-8, and `1978-04-12` has it at 9-10. Same convention as the
Masking panel and the tabular pipeline.

---

## 2. Chat before a scan needs a sessionless mode

The panel is mounted globally ([`Router.tsx`](../src/app/Router.tsx)) and is meant to
answer general questions — "what is k-anonymity?", "what does the TEE actually see?" —
before any dataset is loaded. With no scan there is no `session_id`, so the client sends
a locally generated UUID the service has never seen.

If the service rejects an unknown `session_id`, general chat is dead on arrival. Either:

- **treat an unknown `session_id` as a new, dataset-less session** (preferred — no client
  change), or
- **accept `session_id: null`** and tell us, and the client will stop inventing one.

Dataset-specific questions legitimately need a scan; the UI already says so in the error
it shows.

---

## 3. What was fixed on the UI side

Recorded because several of these looked from the outside like service faults.

**Failures were disguised as unhelpful answers.** `runChat.rejected` pushed an assistant
bubble reading *"I couldn't generate an explanation. Try asking in a different way."* —
character for character what the reducer used for an empty LLM response. A 404 on an
unknown session, a network failure and a genuinely poor answer were indistinguishable,
and the advice was wrong for two of the three. There is now a distinct `chatError` with
the real reason and a Retry, and no fabricated assistant reply.

**Four defects in applying an update**, all of which presented as "the chatbox does not
apply my changes". Full detail in the header of
[`applyChatOverrides.ts`](../src/utils/applyChatOverrides.ts); in short:

1. *Emptied techniques stayed on screen.* Moving the only suppressed column to hashing
   left `suppress` in `operations`, so an empty Suppression panel remained for ever.
   Operations are now pruned when their last column leaves.
2. *A batch clobbered itself.* Two updates in one reply both read the same stale
   `values`, so the second overwrote the first. The planner now applies a batch to one
   working copy and writes each field once.
3. *Updates were dropped when the config step was unmounted.* The "how many have I
   applied" counter was seeded to the current length on mount, swallowing everything
   queued while the user was on another step — and the chat panel is global, so that is
   easy to hit. It now starts at zero.
4. *Moving a column to masking did nothing.* See §1.

Plus: an action the UI has no field for is now reported to the user instead of being
silently ignored, and `sensitive` / `skip` / `keep` correctly remove a column from every
technique without filing it under a new one.

**Saved scans are per (user, dataset).** They live in IndexedDB keyed by
`${userKey}::${datasetKey}` ([`sessionStore.ts`](../src/store/privacyAssistant/sessionStore.ts))
instead of one shared `pa_session_v1` localStorage key. That key meant scanning a second
dataset offered you the first one's results — and accepting applied the wrong column
names — while on a shared browser one user's column analysis was offered to the next.
