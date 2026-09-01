# Prompt for the skald-dicom repo's Claude Code

Two ways to use this. The first is better.

---

## Option A — copy the contract, use the short prompt (recommended)

```bash
cp docs/dicom-deidentify-config-contract.md /path/to/skald-dicom-repo/docs/
```

Then paste this into Claude Code **in the skald-dicom repo**:

> The SPIDEr UI has changed the config document it sends this application. The new
> contract is in `docs/dicom-deidentify-config-contract.md` — read it first. (Its
> markdown links point at files in the UI repo and won't resolve here; ignore them, the
> doc is self-contained.)
>
> Before writing any code: find where this app receives and parses its pipeline config,
> and where each de-identification step is applied. Then tell me
>
> 1. which of the ten `tag_actions` actions already have an implementation I can point at
>    `tag_actions`, and which are genuinely new;
> 2. what the app does today with tags the config doesn't mention, since the contract
>    requires `default_action: "keep"` and explicitly forbids defaulting to suppress;
> 3. anything in the contract this app can't do, or shouldn't.
>
> Don't implement anything until I've read that. Two hard requirements to keep in mind
> while you look: a config that has no `dicom_deidentify` block must behave exactly as it
> does today, and the six fixed fields (`temp_dir`, `emit_pixel_text_report`,
> `emit_uid_crosswalk`, `input_dir`, `output_dir`, `fail_on_unparsable`) must be enforced
> from server-side constants and never read off the wire — two of them are the difference
> between de-identifying a file and republishing the PHI beside it.

That's it. Everything else it needs is in the doc.

---

## Option B — self-contained prompt (if you can't copy the file)

Paste everything below the line into Claude Code in the skald-dicom repo.

---

I'm changing the config document the SPIDEr UI sends this application
(`application: "skald_dicom"`, dispatched by the middleware, arriving
Fernet-encrypted as `config_ciphertext` and decrypted to the JSON below).

**Do not write code yet.** First find where this app receives and parses its pipeline
config, and where each de-identification step is applied, then report back with: which
actions below already exist here, which are new, what happens today to tags the config
doesn't mention, and anything you think is wrong or unimplementable. I'll review that
before you change anything.

### What it looks like today

```json
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "operations": ["dicom_deidentify"],
  "format": "dicom"
}
```

The UI told users "no configuration required" and this app applied its own policy.

### What it will send

```jsonc
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "format": "dicom",

  // "dicom_deidentify" plus every technique used below, so you can reject a config
  // naming a technique you don't implement up front rather than mid-file.
  "operations": ["dicom_deidentify", "suppress", "hashing_with_salt", "uid_remap"],

  "dicom_deidentify": {
    // ---- FIXED. Enforce from your own constants; ignore these on the wire. ----
    "input_dir":  "/app/data",
    "output_dir": "/app/output",
    "temp_dir":   "/tmp/skald-dicom",
    "emit_pixel_text_report": false,
    "emit_uid_crosswalk":     false,
    "fail_on_unparsable":     true,

    // ---- chosen by the user ----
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

### `tag_actions`

Keyed by **tag keyword**, not `(gggg,eeee)` — that's what the browser parses and what the
user picked. The full keyword set the UI can send, and the tags they mean:

| Keyword | Tag | | Keyword | Tag |
|---|---|---|---|---|
| `PatientName` | (0010,0010) | | `AccessionNumber` | (0008,0050) |
| `PatientID` | (0010,0020) | | `StudyDate` | (0008,0020) |
| `PatientBirthDate` | (0010,0030) | | `SeriesDate` | (0008,0021) |
| `PatientSex` | (0010,0040) | | `AcquisitionDate` | (0008,0022) |
| `PatientAge` | (0010,1010) | | `StudyDescription` | (0008,1030) |
| `PatientAddress` | (0010,1040) | | `SeriesDescription` | (0008,103E) |
| `PatientTelephoneNumbers` | (0010,2154) | | `Modality` | (0008,0060) |
| `PatientWeight` | (0010,1030) | | `Manufacturer` | (0008,0070) |
| `OtherPatientNames` | (0010,1001) | | `BodyPartExamined` | (0018,0015) |
| `EthnicGroup` | (0010,2160) | | `StudyInstanceUID` | (0020,000D) |
| `InstitutionName` | (0008,0080) | | `SeriesInstanceUID` | (0020,000E) |
| `InstitutionAddress` | (0008,0081) | | `SOPInstanceUID` | (0008,0018) |
| `ReferringPhysicianName` | (0008,0090) | | `Rows` | (0028,0010) |
| `PerformingPhysicianName` | (0008,1050) | | `Columns` | (0028,0011) |
| `OperatorsName` | (0008,1070) | | `BitsAllocated` | (0028,0100) |

`PixelDataSample` and `PixelDataBytes` exist in the UI's preview but are filtered out and
will never appear in `tag_actions` — the pixels are the redaction pass's job.

### The ten actions

The first seven are the same techniques, with the same names, that the tabular (CSV)
pipeline already implements — so if this repo shares code with it, they may be reusable.

| Action | Required behaviour |
|---|---|
| `suppress` | Blank the attribute — zero length, **tag retained**. Deleting the tag breaks readers that expect a Type 2 attribute to be present. |
| `hashing_with_salt` | Salted one-way hash. **Salt must be per-run and must never leave the enclave** — same input → same output within a run so records still join, different across runs so there's no cross-run linkage. Preserve the VR: a hash written into an `LO` must fit its length limit. |
| `encrypt` | Encrypt the value. `format_preserving: true` means the ciphertext keeps the input's shape and VR — the only variant safe to write into a typed element. With `false`, expect to widen or re-encode. |
| `masking` | Replace the characters at `characters_to_mask` (**1-based** positions) with `masking_char`, leave the rest. |
| `tokenization` | Opaque generated value, no relation to the input, no stability across records. For where linkage is *not* wanted. |
| `charcloak` | Character-level obfuscation, as in the tabular flow. Parity only; rarely right for DICOM. |
| `free_text_anonymization` | Free-text redaction over the value, writing back the redacted string with non-identifying text left readable. This is what catches a patient name typed into `StudyDescription`. |
| `generalize` | **New.** Coarsen in place: `PatientBirthDate` → year only (`YYYY0101`), `PatientAge` → 5- or 10-year band. Never more precise than the original. |
| `date_shift` | **New.** Add `date_shift_days` to the date **and its matching time attributes**, one offset for the whole file so intervals survive. A study moved 400 days that keeps its acquisition time is still pinned to the hour. |
| `uid_remap` | **New.** Fresh UID under our own root, applied consistently within the run so every internal reference still resolves — `StudyInstanceUID` on the study, `SOPInstanceUID` inside a referenced-image sequence, and so on. |

### `default_action`

Always `"keep"`. A tag absent from `tag_actions` is written through unchanged.

**Do not "helpfully" default unlisted tags to `suppress`.** Users legitimately keep
`Modality`, `BodyPartExamined` and `Manufacturer`, and quietly removing them destroys the
file's usefulness with no way to tell why. The UI handles the under-configuration risk on
its side: it seeds a standard profile when a file loads and warns before the run about any
identifying tag left unassigned.

### `date_shift_days`

Integer within ±3650. Non-zero only when at least one tag has `action: "date_shift"`; the
UI zeroes it otherwise, so you never have to guess whether a shift is live. **Reject a
shift of 0 with a live `date_shift`** — it's a no-op wearing a transformation's name, and
the user would believe their dates had moved. The UI already rejects it; make it two
independent checks.

### `pixel`

| Field | Meaning |
|---|---|
| `redact_burned_in_text` | Detect text in the pixel data and cover it. The only thing that touches PHI printed *into the image*, which no tag action can reach. |
| `method` | `black` (opaque fill) or `blur`. Blur is partially reversible on text; the UI warns and allows it. |
| `verify` | Re-run detection over the redacted pixels and report the result as `pixel_verification_status`. Already sent as `false` whenever redaction is off, so you're never asked to verify a pass that didn't run. **A file whose verification fails must still be written**, with a clearly failed status — the user needs to see the redaction was incomplete, not receive nothing and no explanation. |

### The other two flags

- `remove_private_tags` — strip vendor-private blocks. They routinely carry patient names
  and operator IDs no standard profile looks for, and they never appear in `tag_actions`
  because the browser can't enumerate them.
- `remove_curves_and_overlays` — strip curve data and overlay planes (60xx groups).
  Overlays can hold text annotations drawn over the image, outside the pixel data the
  redaction pass inspects.

### The fixed six — enforce server-side

These are set by the UI and are not user-settable. A config is just a document and this
one arrives from a browser, so **enforce them from your own constants and ignore the
values on the wire.** Then a tampered config can't move them even if a future UI bug lets
one through.

| Field | Why |
|---|---|
| `temp_dir` | Must stay under `/tmp`. Any path beneath `/app/output` writes the **original, still-identified** DICOM onto the volume that leaves the enclave. |
| `emit_pixel_text_report` | Must stay `false`. When true, the recognised burned-in text — patient names, MRNs — is written to a plaintext sidecar on the output volume, so the PHI survives in readable form even though the pixels were blacked out. |
| `emit_uid_crosswalk` | Must stay `false`. The original→remapped UID map is a re-identification key for the whole study; publishing it beside the output undoes the remap completely. |
| `input_dir` / `output_dir` | Fixed mount points. |
| `fail_on_unparsable` | Must stay `true`. A DICOM you can't parse must fail loudly — never pass through un-de-identified on the grounds that nothing could be found to remove. |

### What to return

Unchanged from today; the UI's output view already reads this shape and every manifest
field is optional:

```jsonc
{
  "outputs": {
    "dicom": {
      "outputBlobUrl": "https://…/deidentified.dcm.enc",
      "manifest": {
        "files": [{
          "error": null,
          "pixel_verification_status": "PASSED",     // or FAILED / SKIPPED
          "redacted_regions": 3,
          "tags_touched": 14,
          "tags_by_technique": { "suppress": 9, "hashing_with_salt": 3, "uid_remap": 2 }
        }]
      }
    }
  }
}
```

Key `tags_by_technique` off the same action identifiers as `tag_actions` — they now line
up exactly, which they didn't before.

**Direct-upload runs** (`ingest_mode: "upload"`) currently report only
`outputs.direct.outputBlobUrl` with no manifest. The UI copes — it falls back through
`outputs.dicom` → `outputs.direct` → the job's `output_url` — but those users lose the
manifest panel. Populating `outputs.dicom.manifest` for direct runs too is a small
improvement worth doing if it's cheap where you are.

### Backwards compatibility — hard requirement

A config with no `dicom_deidentify` block must behave **exactly** as it does today. The
four original top-level fields are unchanged and in the same place. The UI's default
profile suppresses every identifying tag and remaps the UIDs, so a user who clicks through
without reading gets no less de-identification than before this existed — don't undermine
that by making the new path weaker than the old default.

### Also

Add tests for the action semantics that are easy to get subtly wrong and silent when they
are: hash stability within a run and instability across runs, UID remapping staying
consistent across internal references, `date_shift` moving times as well as dates,
`masking` positions being 1-based, and `suppress` leaving the tag present rather than
deleting it.
