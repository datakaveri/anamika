# DICOM de-identification — enclave config contract

The UI configures DICOM the same way it configures a CSV: you pick **tags** per
technique exactly as you pick columns per technique, using the same panels, the same
Privacy Assistant, and **six of the k-anonymisation techniques**. This document is the
config that produces, so the `skald_dicom` application can be changed to match.

**Nothing here changes the transport.** Still one JSON document, still Fernet-encrypted
into `config_ciphertext` at `POST /jobs`, still dispatched with
`application: "skald_dicom"`. Only the contents are new.

> **Earlier drafts of this file are superseded.** One grouped tags into eight fixed
> buckets with one action each; another invented three DICOM-only techniques
> (`generalize`, `date_shift`, `uid_remap`), offered `free_text_anonymization`, and
> carried a set of pixel and whole-file switches. **There is nothing new to implement in
> this version.** The technique set is a subset of what the tabular pipeline already has,
> and everything the DICOM application does not do has been removed — because a config
> that describes work the enclave cannot perform is worse than one that stays quiet
> about it.

---

## 1. What changed, and why

Before, the UI sent a fixed four-field document and told the user "no configuration
required":

```json
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "operations": ["dicom_deidentify"],
  "format": "dicom"
}
```

The enclave applied its own policy. Reasonable default, poor contract: the user could not
see or influence what happened to their data, and every tag got the same treatment
whether or not that was the right one. A patient ID usually wants a stable hash so
records still join across a study; a birth date wants coarsening rather than deletion; a
study description is free text that needs redacting, not blanking.

The new document is a **superset**. Every previous field is unchanged and in the same
place, so an enclave that ignores `dicom_deidentify` keeps working exactly as it does
today.

---

## 2. The document

```jsonc
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "format": "dicom",

  // "dicom_deidentify" plus every technique used below, so you can reject a config
  // naming a technique you do not implement up front rather than mid-file.
  "operations": ["dicom_deidentify", "suppress", "hashing_with_salt", "masking"],

  "dicom_deidentify": {
    // ---- fixed by the UI, never user-settable (see §5) --------------------
    "input_dir":  "/app/data",
    "output_dir": "/app/output",
    "temp_dir":   "/tmp/skald-dicom",
    "emit_pixel_text_report": false,
    "emit_uid_crosswalk":     false,
    "fail_on_unparsable":     true,
    "pixel": { "redact_burned_in_text": true, "method": "black", "verify": true },

    // ---- chosen by the user ----------------------------------------------
    "default_action": "keep",
    "tag_actions": {
      "PatientName":       { "action": "suppress" },
      "PatientID":         { "action": "hashing_with_salt" },
      "AccessionNumber":   { "action": "hashing_with_salt" },
      "PatientBirthDate":  { "action": "masking", "masking_char": "*",
                             "characters_to_mask": [5, 6, 7, 8] },
      "InsuranceID":       { "action": "encrypt", "format_preserving": true },
      "InstitutionName":   { "action": "suppress" }
    }
  }
}
```

That is the whole document. **Only `tag_actions` varies** between runs; everything else
is either fixed or derived from it.

Shape: `DicomPipelineConfig` in [`src/types/dicomTypes.ts`](../src/types/dicomTypes.ts),
built by [`src/utils/dicomConfig.ts`](../src/utils/dicomConfig.ts) (`buildDicomConfig`).

---

## 3. `tag_actions`

Keyed by standard DICOM **keyword** (`PatientName`, not `(0010,0010)`) — what the user
selected. Resolve it with pydicom's `tag_for_keyword`; the enclave's `resolve_keyword`
already falls back to it for anything outside its own table.

**The keyword set is any attribute in PS3.15 Annex E Table E.1-1** (the Basic Application
Level Confidentiality Profile) that the file carries with a value, plus six context tags
the standard leaves alone (`Modality`, `Manufacturer`, `BodyPartExamined`, `Rows`,
`Columns`, `BitsAllocated`). It was a hand-picked list of 31 until 2026-11-17, and since an
unlisted tag is written through unchanged (§3.2), every identifying tag outside those 31 —
`AcquisitionDateTime`, `StationName`, `DeviceSerialNumber`, `RequestAttributesSequence`… —
left the enclave untouched. The table is generated from the standard:
[`src/utils/dicomStandard.generated.ts`](../src/utils/dicomStandard.generated.ts), via
[`scripts/generate_dicom_standard.py`](../scripts/generate_dicom_standard.py).

Never sent, by design:
- **Private tags** (odd groups). They have no keyword, and the enclave deletes every one
  unconditionally (`private_tag_policy`), so there is nothing to configure.
- **File meta** (group 0002). It describes the encoding; `MediaStorageSOPInstanceUID` is
  re-synced to `SOPInstanceUID` by the enclave.
- `PixelDataSample` and `PixelDataBytes`, which appear in the UI's preview row but are
  filtered out — the pixels are the redaction pass's job.

**Sequences** (VR `SQ`) are sent only with `suppress`, which empties the sequence. The
enclave recurses into a sequence with any other action, matching nested tags by their
own keyword, so the UI rejects a non-suppress technique on a sequence rather than send an
instruction that would be ignored.

### 3.1 The six actions

**These are tabular techniques, unchanged in name and meaning.** If `skald_dicom` shares
code with the CSV pipeline, the implementations should be reusable directly; if it does
not, they are the same six behaviours.

The tabular flow's seventh, `free_text_anonymization`, is **not** in this set — the DICOM
application does not have it. See §3.4.

| Action | Required behaviour |
|---|---|
| `suppress` | Blank the attribute — zero length, **tag retained**. Deleting the tag outright breaks readers that expect a Type 2 attribute to be present. |
| `hashing_with_salt` | Salted one-way hash. **Salt must be per-run and must not leave the enclave**: same input → same output within a run so records still join, different across runs so there is no cross-run linkage. Preserve the VR — a hash written into an `LO` must fit its length limit. |
| `encrypt` | Encrypt the value. `format_preserving: true` means the ciphertext keeps the input's shape and VR, the only variant safe to write into a typed element. With `false`, expect to widen or re-encode. |
| `masking` | Replace the characters at `characters_to_mask` (**1-based** positions) with `masking_char`, leave the rest. |
| `tokenization` | Opaque generated value, no relation to the input, no stability across records. Where linkage is *not* wanted. |
| `charcloak` | Character-level obfuscation, as in the tabular flow. Parity only; rarely the right answer here. |

`masking` doing double duty is worth noting: with no generalisation technique available,
coarsening a DICOM date is expressed as masking. DICOM dates are `YYYYMMDD`, so positions
5-8 are exactly the month and day and `19780412` becomes `1978****`. The Research-safe
profile emits precisely that for `PatientBirthDate`.

### 3.2 `default_action`

Always `"keep"`. A tag absent from `tag_actions` is written through unchanged.

This is the one place a per-tag model is weaker than a fixed policy, and it is handled in
the UI rather than the contract: a profile is **seeded the moment a DICOM file loads**
(Basic by default, which suppresses every identifying tag), and the page warns before the
run about any identifying tag present in the file with no technique. An under-configured
file is reachable but never silent.

Two categories are outside that warning by design — UIDs (§3.4) and free-text
descriptions (§3.3) — because no profile assigns them and the user cannot act on them
without a cost. The page states what happens to those instead of warning about them.

**Do not "helpfully" default unlisted tags to `suppress`.** Users legitimately keep
`Modality`, `BodyPartExamined` and `Manufacturer`, and quietly removing them destroys the
file's usefulness with no way to tell why.

### 3.3 Free-text descriptions

`StudyDescription` and `SeriesDescription` are **normally absent from `tag_actions`**, and
that is deliberate. They are free text and routinely carry a hand-typed patient name, but
with no `free_text_anonymization` the only two available outcomes are keeping the field
whole or deleting it whole — and deleting it takes "CHEST PA" along with "Jane Doe". No
profile makes that trade on the user's behalf.

**Leave them exactly as they arrive** unless `tag_actions` names one. The UI states
plainly on the config page that they pass through unchanged and offers Remove for a user
whose descriptions are known to be dirty, so a `{"action": "suppress"}` on a description
is a deliberate choice and should be honoured literally.

Free-text redaction now exists behind a flag; see §3.3a. `free_text_anonymization`
is the identifier it uses — it already means exactly this in the tabular pipeline, and the
Privacy Assistant already suggests it for description tags (the UI currently drops that
suggestion for DICOM rather than substituting removal).

### 3.3a `free_text_anonymization` and `shared_ner` (2026-11-23)

**Implemented** in skald-dicom `2.0.0-ner.1` (DICOM-deidentifier `feat/shared-ner`,
image `sha256:91249ecc…`), using the identifier reserved above. The UI offers it only
when built with `VITE_DICOM_SHARED_NER=true`, because v2.0.0 rejects the action
("unsupported action") and would fail the job.

```json
"dicom_deidentify": {
  "tag_actions": {
    "StudyDescription": { "action": "free_text_anonymization" },
    "PatientName":      { "action": "suppress" }
  },
  "shared_ner": { "pixel_text": true, "minimum_confidence": 0.75, "model_labels": ["PERSON"] }
}
```

- `free_text_anonymization` on a tag: the shared Anamika NER engine (the skald-fta
  engine the tabular pipeline uses) finds names, ID numbers, phone numbers, e-mails and
  dates, and only those spans are replaced: `XR CHEST PA - RAMESH KUMAR` becomes
  `XR CHEST PA - [PERSON]`. If the label would overrun the VR's length, each span is
  overwritten with `*` instead, which keeps the length. Only typed-text VRs (LO, LT,
  ST, UT, SH, PN, UC) qualify; on any other VR the tag is blanked.
- **If the engine cannot be asked, the tag is blanked** (as `suppress`), never written
  out unchecked. The audit records `blanked-ner-unavailable`.
- `shared_ner` is optional. `pixel_text` also runs the engine over the burned-in text the
  OCR pass finds; a text it flags is blacked out **in addition** to what the built-in
  classifier removes (the clinical allowlist still wins). `model_labels` defaults to
  PERSON only: the engine reads upper-case radiology text such as "CHEST PA" or "KV" as
  ORGANIZATION. Rule detections (IDs, phones, e-mails, dates) always count.
- **Transport.** The container reaches the engine through the enclave manager's Unix
  socket, mounted at `/run/anamika-ner/ner.sock` by the compose file. The enclave
  attests a separate NER TEE (the confidential VM holding the models) and forwards the
  text there over RA-TLS (P3DX-SE-manager `lib/ner_local_socket.py`). The UI sends
  `needs_ner: true` on POST /jobs for such a config, so the middleware boots the NER TEE.
- A config without either feature runs exactly as on v2.0.0: tags and pixels were
  compared on a test file and came out identical.

### 3.4 UIDs

`StudyInstanceUID`, `SeriesInstanceUID` and `SOPInstanceUID` are **normally absent from
`tag_actions`**, and that is deliberate: none of the six techniques can act on one
correctly. They are Type 1 attributes, so `suppress` produces a file that is invalid
DICOM, and a hash or token is not a valid UID. Remapping them consistently is a real
capability, but not one of these six — so the UI does not pretend to configure it.

**Apply whatever UID policy you already have** to any UID not named in `tag_actions`.
That is the same "the enclave decides" arrangement as before this contract existed.

A user *can* assign one anyway (the tags stay selectable), and the UI warns that the
result may not load in a reader. If you see a UID with `action: "suppress"`, honouring it
literally is correct — the user was told.

---

## 4. `pixel` — fixed, not configurable

```jsonc
"pixel": { "redact_burned_in_text": true, "method": "black", "verify": true }
```

Always these three values. Burned-in text is always detected, always blacked out, and the
result is always verified.

The UI briefly offered these as choices and they were removed, because two of the three
had only one defensible setting: turning redaction off leaves PHI printed into the pixels
that no tag action can reach, and `blur` is partially reversible on text — which is the
one thing this pass exists to prevent. A switch whose other position is a mistake is not
a setting.

`verify` is what produces `pixel_verification_status` in the manifest. **A file whose
verification fails must still be written**, with a clearly failed status — the user needs
to see that the redaction was incomplete, not receive nothing and no explanation.

---

## 5. The fixed half — enforce server-side

Set by the UI and not user-settable. Three are security boundaries and must be enforced
in the enclave too, because a config is just a document and this one arrives from a
browser:

| Field | Why it is fixed |
|---|---|
| `temp_dir` | Must stay under `/tmp`. Any path beneath `/app/output` would write the **original, still-identified** DICOM onto the volume that leaves the enclave. |
| `emit_pixel_text_report` | Must stay `false`. When true, the pipeline writes the burned-in text it recognised — patient names, MRNs — to a plaintext sidecar on the output volume, so the PHI survives in readable form even though the pixels were blacked out. Exactly the failure mode the `ocr` flag has in the image pipeline. |
| `emit_uid_crosswalk` | Must stay `false`. Nothing in this contract remaps UIDs, so there is no crosswalk to write — but keep the flag pinned, so an enclave that grows the capability later cannot start publishing a re-identification key beside the output. |
| `input_dir` / `output_dir` | Fixed mount points. |
| `fail_on_unparsable` | Must stay `true`. A DICOM you cannot parse must fail loudly — never pass through un-de-identified on the grounds that nothing could be found to remove. |
| `pixel` | See §4. |

**Recommendation:** ignore these on the wire entirely and use your own constants. Then a
tampered config cannot move them even if a future UI bug lets one through.

---

## 6. What the enclave should return

Unchanged from today — the output view already reads this shape, and every manifest field
it renders is optional
([`DicomOutput.tsx`](../src/components/pages/OutputPage/DicomOutput.tsx)):

```jsonc
{
  "outputs": {
    "dicom": {
      "outputBlobUrl": "https://…/deidentified.dcm.enc",
      "manifest": {
        "files": [{
          "error": null,
          "pixel_verification_status": "PASSED",   // or FAILED / SKIPPED
          "redacted_regions": 3,
          "tags_touched": 14,
          "tags_by_technique": { "suppress": 9, "hashing_with_salt": 3, "masking": 1 }
        }]
      }
    }
  }
}
```

Key `tags_by_technique` off the same six action identifiers — they now line up exactly.

**Direct-upload runs** (`ingest_mode: "upload"`) report the result under
`outputs.direct.outputBlobUrl` with no manifest. The UI copes: `DicomOutput` falls back
through `outputs.dicom` → `outputs.direct` → the job's `output_url`. Those users just lose
the manifest panel, so populating `outputs.dicom.manifest` for direct runs too is a small
improvement worth doing if it is cheap.

---

## 7. Privacy Assistant over DICOM tags

The DICOM config page has the same **Privacy Assistant** button as the tabular page. It
sends the file's tags and their values and gets back a technique per tag.

**Today it reuses `/privacy/scan` unchanged** by synthesising a one-row CSV: header line
of tag keywords, one line of their values
([`src/utils/dicomTagsForAssistant.ts`](../src/utils/dicomTagsForAssistant.ts)), with the
pixel sample and byte count excluded. No service change needed, and one row is not a
shortcut — a DICOM file genuinely holds one set of tag values.

```csv
PatientName,PatientID,PatientBirthDate,StudyDescription
DOE^JANE^A,MRN0042,19780412,"CHEST PA, Jane Doe"
```

The assistant's vocabulary is a superset of the DICOM technique set, so most suggestions
apply with no translation. Two are **dropped** for DICOM rather than substituted:

- a quasi-identifier suggestion (`quasi_categorical` / `quasi_numerical`) — there is no
  k-anonymisation to do across a single-record file, and no generalisation technique to
  redirect it into;
- `free_text_anonymization` — the application does not have it, and turning "redact the
  name out of this description" into "delete the description" is not a substitution to
  make on the user's behalf.

In both cases the user assigns those tags by hand if they want them handled.

**A structured route would be better**, if the privacy service is being touched anyway:

```jsonc
POST /privacy/scan
{
  "format": "dicom",
  "tags": [
    { "keyword": "PatientName", "tag": "(0010,0010)", "vr": "PN", "value": "DOE^JANE^A" },
    { "keyword": "PatientID",   "tag": "(0010,0020)", "vr": "LO", "value": "MRN0042" }
  ]
}
```

The VR is real signal the CSV throws away — `PN` says "person name" with no inference
required. Response shape unchanged (`Phase1Result` / `Phase2Result`, keyed by `column`,
which for DICOM is the keyword). Until that exists the CSV path works and fails
gracefully: a scan error shows in the modal with a retry, and Manual Config and the
profiles remain available.

---

## 8. Backwards compatibility

| Enclave state | Result |
|---|---|
| Ignores `dicom_deidentify` | Works exactly as today. The four original top-level fields are unchanged. |
| Honours it | The user gets what they configured. The Basic profile — seeded by default — suppresses every identifying tag, so a user who opens the page, reads nothing and clicks through gets no less de-identification than before this panel existed. |

Any *weakening* has to be something the user actively chose, and the UI warns before the
run on each one: identifying tags left unassigned, a tag claimed by two techniques (only
one runs), and a UID assigned `suppress` (`dicomConfigWarnings` in `dicomConfig.ts`).
Free-text descriptions passing through is stated on the page rather than warned about,
since no profile assigns them.

---

## 9. Implementation checklist

1. Parse `dicom_deidentify.tag_actions`; treat its absence as "behave as today".
2. Map tag keyword → DICOM tag.
3. Apply the six actions per tag. Reuse the tabular implementations if they exist here.
4. Leave every tag not named in `tag_actions` **untouched**, except UIDs, which get your
   existing UID policy. That explicitly includes `StudyDescription` and
   `SeriesDescription` (§3.3).
5. Reject any `operations` entry you do not implement, at parse time.
6. Enforce the fixed six plus `pixel` from your own constants; ignore them on the wire.
7. Report `tags_by_technique` keyed by the same six identifiers.
8. Test the semantics that fail silently: hash stability within a run and instability
   across runs, `masking` positions being 1-based, `suppress` leaving the tag present
   rather than deleting it, and format-preserving encryption keeping the VR valid.
