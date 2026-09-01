# DICOM de-identification — proposed enclave config contract

The UI configures DICOM the same way it configures a CSV: you pick **tags** per
technique exactly as you pick columns per technique, using the same panels, the same
Privacy Assistant, and the same technique names. This document is the config that
produces, so the `skald_dicom` enclave application can be changed to match.

**Nothing here changes the transport.** The config is still one JSON document, still
Fernet-encrypted into `config_ciphertext` at `POST /jobs`, still dispatched with
`application: "skald_dicom"`. Only the document's contents are new.

> **Supersedes an earlier draft in this file** that grouped tags into eight fixed
> buckets with one action each. That model asked the enclave — and the user — to learn a
> second configuration vocabulary for the sake of one format. A DICOM tag row is already
> a row of named values (`dicomToRow` produces `{PatientName: "…", PatientID: "…"}`), so
> a tag and a column are the same object and deserve the same treatment. If you have
> already started on the group model, the per-tag map below is strictly more general:
> a group action is just the same action repeated over that group's tags.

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

The enclave applied its own policy. That is a reasonable default and a poor contract:
de-identification for DICOM is roughly thirty decisions, with genuinely different right
answers depending on what the data is for. A birth date usually wants coarsening rather
than deletion; a patient ID wants a salted hash so records still join across a study;
study UIDs want consistent remapping so the series stays coherent; an institution name
is frequently fine to keep. One switch throws away utility that costs nothing to
preserve — and hides from the user what was actually done to their data.

The new document is a superset. **Every previous field is unchanged and in the same
place**, so an enclave that ignores the new `dicom_deidentify` block keeps working
exactly as it does today.

---

## 2. The document

```jsonc
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "format": "dicom",

  // dicom_deidentify, plus every technique actually used below. Lets you reject a
  // config naming a technique you do not implement, up front, instead of
  // discovering it halfway through a file.
  "operations": ["dicom_deidentify", "suppress", "hashing_with_salt", "uid_remap"],

  "dicom_deidentify": {
    // ---- fixed by the UI, never user-settable (see §5) --------------------
    "input_dir":  "/app/data",
    "output_dir": "/app/output",
    "temp_dir":   "/tmp/skald-dicom",
    "emit_pixel_text_report": false,
    "emit_uid_crosswalk":     false,
    "fail_on_unparsable":     true,

    // ---- chosen by the user ----------------------------------------------
    "default_action": "keep",
    "tag_actions": {
      "PatientName":       { "action": "suppress" },
      "PatientID":         { "action": "hashing_with_salt" },
      "PatientBirthDate":  { "action": "masking", "masking_char": "*",
                             "characters_to_mask": [5, 6, 7, 8] },
      "PatientAge":        { "action": "generalize" },
      "StudyDate":         { "action": "date_shift" },
      "StudyDescription":  { "action": "free_text_anonymization" },
      "AccessionNumber":   { "action": "tokenization" },
      "InsuranceID":       { "action": "encrypt", "format_preserving": true },
      "StudyInstanceUID":  { "action": "uid_remap" }
    },
    "date_shift_days": 90,
    "pixel": {
      "redact_burned_in_text": true,
      "method": "black",
      "verify": true
    },
    "remove_private_tags": true,
    "remove_curves_and_overlays": true
  }
}
```

Shape defined in [`src/types/dicomTypes.ts`](../src/types/dicomTypes.ts)
(`DicomPipelineConfig`), built by
[`src/utils/dicomConfig.ts`](../src/utils/dicomConfig.ts) (`buildDicomConfig`).

---

## 3. `tag_actions`

Keyed by dicom-parser tag **keyword** (`PatientName`, not `(0010,0010)`), because that is
what the browser's preview parses and what the user selected. Map keyword → tag in the
enclave; the keywords used are the ones in
[`src/utils/dicom.ts`](../src/utils/dicom.ts) `DICOM_TAGS`.

### 3.1 Actions

The first seven are the tabular techniques, **unchanged in name and meaning** — so the
Privacy Assistant's suggestion for a column applies to a tag without translation, and
whatever already implements them for CSV should be reusable.

| Action | Required behaviour |
|---|---|
| `suppress` | Blank the attribute — zero length, **tag retained**. Deleting the tag outright breaks readers that expect a Type 2 attribute to be present. |
| `hashing_with_salt` | Salted one-way hash. **The salt must be per-run and must not leave the enclave**, so the same input maps to the same output within a run (records still join) and to a different one across runs (no cross-run linkage). Preserve the VR: a hash written into an `LO` must fit its length limit. |
| `encrypt` | Encrypt the value. `format_preserving: true` means the ciphertext must keep the input's shape and VR — the only variant that is safe to write into a typed DICOM element. When `false`, expect to widen or re-encode the element. |
| `masking` | Replace the characters at `characters_to_mask` (1-based positions) with `masking_char`, leaving the rest. Same semantics as the tabular masking technique. |
| `tokenization` | Opaque generated value with no relation to the input, and no stability across records. Use where linkage is *not* wanted. |
| `charcloak` | Character-level obfuscation, as in the tabular flow. Included for parity; rarely the right answer for DICOM. |
| `free_text_anonymization` | Run free-text redaction over the value and write back the redacted string, leaving non-identifying text readable. This is the one that catches a patient name typed into `StudyDescription`. |
| `generalize` | **DICOM-only.** Coarsen in place: `PatientBirthDate` → year only (`YYYY0101`), `PatientAge` → 5- or 10-year band. Never a value more precise than the original. |
| `date_shift` | **DICOM-only.** Add `date_shift_days` to the date **and the matching time attributes**, using one offset for the whole file so intervals survive. See §3.3. |
| `uid_remap` | **DICOM-only.** Generate a fresh UID under our own root, applied consistently within the run so every internal reference (`StudyInstanceUID` on the study, `SOPInstanceUID` in a referenced-image sequence, …) still resolves. |

### 3.2 `default_action`

Always `"keep"`. A tag absent from `tag_actions` is written through unchanged.

This is the one place the per-tag model is weaker than the old group model, and it is
handled in the UI rather than the contract: the config is **seeded from a profile** the
moment a DICOM file is loaded (Basic by default, which suppresses every identifying tag
and remaps the UIDs), and the panel warns before the run whenever an identifying tag
present in the file has no technique assigned. So an under-configured file is reachable
but never silent.

**Do not "helpfully" default unlisted tags to `suppress` in the enclave.** The user can
legitimately keep `Modality`, `BodyPartExamined` and `Manufacturer`, and quietly removing
them would destroy the file's usefulness with no way to tell why.

### 3.3 `date_shift_days`

Integer in ±3650. Present and non-zero only when at least one tag has
`action: "date_shift"`; the UI zeroes it otherwise, so the enclave never has to guess
whether a shift is live.

The UI rejects a shift of 0 — a no-op wearing a transformation's name, where the user
would believe their dates had moved. The enclave should reject it too.

Shift **times alongside dates**, or a study moved by 400 days keeps an acquisition time
that pins it to the hour.

---

## 4. The rest of the block

| Field | Meaning |
|---|---|
| `pixel.redact_burned_in_text` | Detect text in the pixel data and cover it. The only thing that touches PHI printed *into the image*, which no tag action can reach. |
| `pixel.method` | `black` (opaque fill) or `blur`. Blur is partially reversible on text; the UI warns and allows it. |
| `pixel.verify` | Re-run detection over the redacted pixels and report the result as `pixel_verification_status`. Already sent as `false` whenever redaction is off, so it never asks you to verify a pass that did not run. A file where verification fails should still be written, with a clearly failed status — the user needs to see that the redaction was incomplete, not receive nothing and no explanation. |
| `remove_private_tags` | Strip vendor-private blocks. They routinely carry patient names and operator IDs no standard profile knows to look for, and they never appear in `tag_actions` because the browser cannot enumerate them. |
| `remove_curves_and_overlays` | Strip curve data and overlay planes (60xx groups). Overlays can hold text annotations drawn over the image, outside the pixel data the redaction pass inspects. |

---

## 5. The fixed half — enforce server-side

Set by the UI and **not** user-settable. Three are security boundaries and must be
enforced in the enclave as well, because a config is just a document and this one arrives
from a browser:

| Field | Why it is fixed |
|---|---|
| `temp_dir` | Must stay under `/tmp`. Any path beneath `/app/output` would write the **original, still-identified** DICOM onto the volume that leaves the enclave. |
| `emit_pixel_text_report` | Must stay `false`. When true, the pipeline writes the burned-in text it recognised — patient names, MRNs — to a plaintext sidecar on the output volume, so the PHI survives in readable form even though the pixels were blacked out. Exactly the failure mode the `ocr` flag has in the image pipeline. |
| `emit_uid_crosswalk` | Must stay `false`. The original→remapped UID map is a re-identification key for the entire study; publishing it beside the output undoes the remap completely. |
| `input_dir` / `output_dir` | Fixed mount points. |
| `fail_on_unparsable` | Must stay `true`. A DICOM the enclave cannot parse has to fail loudly — never pass through un-de-identified on the grounds that nothing could be found to remove. |

**Recommendation:** have the enclave ignore these on the wire entirely and use its own
constants. Then a tampered config cannot move them even if a future UI bug lets one
through.

---

## 6. What the enclave should return

Unchanged from today — the output view already reads this shape
([`DicomOutput.tsx`](../src/components/pages/OutputPage/DicomOutput.tsx)):

```jsonc
{
  "outputs": {
    "dicom": {
      "outputBlobUrl": "https://…/deidentified.dcm.enc",
      "manifest": {
        "files": [
          {
            "error": null,
            "pixel_verification_status": "PASSED",   // or FAILED / SKIPPED
            "redacted_regions": 3,
            "tags_touched": 14,
            "tags_by_technique": { "suppress": 9, "hashing_with_salt": 3, "uid_remap": 2 }
          }
        ]
      }
    }
  }
}
```

`tags_by_technique` now lines up exactly with the action names above, which it did not
under the group model — worth keying it off the same identifiers.

**Direct-upload runs** report the result under `outputs.direct.outputBlobUrl` instead,
with no manifest. The UI handles both: `DicomOutput` resolves the URL from
`outputs.dicom`, then `outputs.direct`, then the job's `output_url`, and every manifest
field it renders is optional. Populating `outputs.dicom.manifest` for direct runs too
would be a straight improvement, but nothing breaks without it.

---

## 7. Privacy Assistant over DICOM tags

The DICOM config page has the same **Privacy Assistant** button as the tabular page. It
sends the file's tags and their values and gets back a technique per tag.

**Today it reuses `/privacy/scan` unchanged** by synthesising a one-row CSV: header line
of tag keywords, one line of their values
([`src/utils/dicomTagsForAssistant.ts`](../src/utils/dicomTagsForAssistant.ts)).
The pixel sample and byte count are excluded. That needs no service change, and one row
is not a shortcut — a DICOM file genuinely holds one set of tag values, so there is no
second row to send.

```csv
PatientName,PatientID,PatientBirthDate,StudyDescription,StudyInstanceUID
DOE^JANE^A,MRN0042,19780412,"CHEST PA, Jane Doe",1.2.840.113619.2.55.3
```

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

The VR and the numeric tag are real signal the CSV throws away — `PN` says "person name"
with no inference required — and it removes the pretence that a DICOM file is a
spreadsheet. The response shape would be unchanged (`Phase1Result` / `Phase2Result`,
keyed by `column`, which for DICOM is the keyword). Until that exists, the CSV path works
and fails gracefully: a scan error shows in the modal with a retry, and Manual Config and
the profiles remain available.

---

## 8. Backwards compatibility

| Enclave state | Result |
|---|---|
| Ignores `dicom_deidentify` entirely | Works exactly as today. The four original top-level fields are unchanged. |
| Honours it | The user gets what they configured. The Basic profile — seeded by default — suppresses every identifying tag and remaps the UIDs, so a user who opens the page, reads nothing and clicks through gets no less de-identification than before this panel existed. |

Any *weakening* has to be something the user actively chose, and the UI warns before the
run on every choice that weakens the output: unassigned identifying tags, burned-in
redaction off, blur over text, private tags kept (`dicomConfigWarnings` in
`dicomConfig.ts`).
