# Prompt for the LLM service's Claude Code — nested suggestions keep fields the model meant to remove

Paste everything below the line into Claude Code **in P3DX-LLM-Service on AnonAgent**.

---

Batching and async work end to end through the production middleware. On 2026-10-07 a
synthetic copy of the HARSAC complaints export (88 paths, same structure, fake values)
went from 202 to `succeeded` in 33 s over 3 batches. The result had 88 review rows and
exact-path rules. Thank you.

The result has three quality problems. The first one releases personal data.

## 1. When config and intent disagree, the less protective one wins (must fix)

```
[].citizen_details.phone   intended=suppress   got=keep   matched_by=[].citizen_details.phone
```

The model's review row says suppress, but its config lists the exact path under `keep`.
An exact path beats the `**.phone` safety net, so the phone number is released. It is
flagged, but the config that runs keeps it. 4 of the 18 disagreements in this run went
toward **less** protection: 3 suppress → keep and 1 hashing_with_salt → keep.

Fix it in the service, not by asking the reviewer to catch it:

- Wherever the computed action and the model's stated intent differ, apply the **more
  protective** of the two. `ACTION_RANK` in `services/nested_paths.py` looks like it
  already orders them. Rewrite that path's rule and keep the flag, worded as what was
  done: "model's config kept it, its review said suppress; suppressed".
- Independently, a path matched by a `SAFETY_NETS` pattern (`**.phone`, `**.name`,
  `**.*aadhaar*`, …) must never resolve to `keep` through an exact path the model wrote.
  Drop that keep entry with a warning. A human can still choose to release it, but the
  model can't do it alone.
- Add a test for this case: a config that keeps `[].citizen_details.phone` while the
  review says suppress must come back suppressed.

### 1b. It also keeps personal fields with no disagreement to flag

In two further runs through the UI, `[].citizen_details.phone` and
`[].citizen_details.name` came back as `keep`. The model's own reason for the phone was
"Person phone", and there was no `model_intended`. The config and the review agreed on
releasing it, so the fix above would not catch it. The `SAFETY_NETS` rule (no exact
`keep` on a path a safety net matches) is what has to hold here. Please test this case on
its own.

The UI now warns about released fields whose path looks like a personal identifier. That
is a backstop, not a fix.

## 1c. Stop suggesting date coarsening and age banding

On 2026-10-08 date coarsening (`qi_constraints`) and age banding (`size`) were removed
from the application and from the UI. The UI now treats any such suggestion as `suppress`.
Remove both actions from the nested prompt's technique list and from `sanitise_section`'s
accepted keys. Coarsening of dates should be expressed as `masking`, or `suppress` where
masking positions can't be determined. This also makes most of section 2 moot, since the
`pattern` placeholder showed up under exactly these two keys.

## 2. The model copies the placeholder key `pattern`

Every batch warns:

```
Batch 1: Pattern 'pattern' (size) matches no path in the inventory — check its prefix.
Batch 1: Pattern 'pattern' (qi_constraints) matches no path in the inventory — check its prefix.
```

The model emits `"qi_constraints": {"pattern": {…}}` literally. As a result, 11 date
fields it meant to coarsen (`*.created`, `*.modified`, intended `qi_constraints`) ended up
suppressed. That is safe, but the dates are lost. The example in the prompt's output
format probably shows a key spelled `pattern`. Replace it with a real-looking path, as
section 7's worked example already does (`"[].created": {"precision": "month"}`).

## 3. Review rows are skipped

```
Batch 1: Model's review skipped 7 path(s); their action is computed but unexplained.
Batch 2: Model's review skipped 10 path(s); …
```

17 of 88 paths, about 1 in 5, have no reason and no intent to check, so problem 1 can't
even be detected for them. With the GPU there is time to spare: about 11 s per batch
here. Try a smaller `MAX_NESTED_PATHS` (for example 25), or one re-ask per batch for only
the missing paths. Then compare skip counts.

## 4. Flags repeat once per batch

A 3-batch run repeats the same flag three times in slightly different words, for example
"Mixed person and organisation values in name fields". Deduplicate the flags after the
merge, or ask each batch to flag only paths in its own batch.

## Done when

The same synthetic file gives no `keep` for any `SAFETY_NETS` path (phone and name
included), no `'pattern'`
warnings, no `qi_constraints` or `size` in any suggestion, and few or no skipped review
rows.
