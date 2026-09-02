# Prompt for the skald-dicom repo's Claude Code

Paste everything below the line, whole, into Claude Code **in the skald-dicom repo**.
Self-contained — it needs no other file and asks nothing back.

(If you would rather it read the full contract, `cp
docs/dicom-deidentify-config-contract.md` into that repo first and add "the full contract
is in `docs/dicom-deidentify-config-contract.md`" to the top. The prompt works either
way.)

---

The SPIDEr UI has changed the config document it sends this application
(`application: "skald_dicom"`, dispatched by the middleware, arriving Fernet-encrypted as
`config_ciphertext` and decrypted to JSON). Implement the changes below.

## What arrives today

```json
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "operations": ["dicom_deidentify"],
  "format": "dicom"
}
```

The UI told users "no configuration required" and this app applied its own fixed policy.

## What arrives now

```jsonc
{
  "data_type": "chest_xray",
  "dataset_name": "chest_xray.dcm",
  "format": "dicom",

  // "dicom_deidentify" plus every action used below.
  "operations": ["dicom_deidentify", "suppress", "hashing_with_salt", "masking"],

  "dicom_deidentify": {
    // Fixed. Enforce from your own constants and ignore these values on the wire.
    "input_dir":  "/app/data",
    "output_dir": "/app/output",
    "temp_dir":   "/tmp/skald-dicom",
    "emit_pixel_text_report": false,
    "emit_uid_crosswalk":     false,
    "fail_on_unparsable":     true,
    "pixel": { "redact_burned_in_text": true, "method": "black", "verify": true },

    // The only part that varies between runs.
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

**Only `tag_actions` varies.** Everything else is fixed or derived from it. The four
original top-level fields are unchanged and in the same place.

## 1. Read `tag_actions` and dispatch per tag

Keys are tag **keywords**, not `(gggg,eeee)` — that is what the browser parses and what
the user selected. Map keyword → tag. The full set the UI can send:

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

`PixelDataSample` and `PixelDataBytes` appear in the UI's preview but are filtered out and
will never appear in `tag_actions` — the pixels are the redaction pass's job.

## 2. Implement the six actions

**Nothing here is a new concept.** These are k-anonymisation techniques with the same
names and meanings as in the tabular (CSV) pipeline — if this repo shares code with it,
point `tag_actions` at the existing implementations rather than writing new ones. Check
for that first.

| Action | Behaviour |
|---|---|
| `suppress` | Blank the attribute — zero length, **tag retained**. Deleting the tag breaks readers that expect a Type 2 attribute to be present. |
| `hashing_with_salt` | Salted one-way hash. **Salt must be per-run and must never leave the enclave**: same input → same output within a run so records still join, different across runs so there is no cross-run linkage. Preserve the VR — a hash written into an `LO` must fit its length limit. |
| `encrypt` | Encrypt the value. `format_preserving: true` means the ciphertext keeps the input's shape and VR, the only variant safe to write into a typed element. With `false`, expect to widen or re-encode. |
| `masking` | Replace the characters at `characters_to_mask` (**1-based** positions) with `masking_char`; leave the rest. |
| `tokenization` | Opaque generated value, no relation to the input, no stability across records. |
| `charcloak` | Character-level obfuscation, as in the tabular flow. |

Reject any `operations` entry you do not implement, at parse time, rather than
discovering it mid-file.

`masking` does double duty worth knowing about: there is no generalisation action, so
coarsening a date is expressed as masking. DICOM dates are `YYYYMMDD`, so positions 5-8
are exactly the month and day and `19780412` becomes `1978****`. The UI's Research-safe
profile emits precisely that for `PatientBirthDate`. Treat it as an ordinary mask — no
date-awareness needed.

There is deliberately **no** `generalize`, `date_shift`, `uid_remap` or
`free_text_anonymization`. Earlier drafts of this contract had them; they were removed
because this application does not implement them, and a config describing work that
cannot happen is worse than one that stays quiet about it.

## 3. Leave everything else untouched

`default_action` is always `"keep"`. **A tag absent from `tag_actions` is written through
unchanged.**

Do not "helpfully" default unlisted tags to `suppress`. Users legitimately keep
`Modality`, `BodyPartExamined` and `Manufacturer`, and quietly removing them destroys the
file's usefulness with no way to tell why.

Three categories are normally absent from `tag_actions`, each on purpose:

- **`StudyDescription` / `SeriesDescription`.** Free text that can carry a hand-typed
  patient name, but with no free-text redaction the only outcomes available are keeping
  the field whole or deleting it whole — and deleting takes "CHEST PA" along with "Jane
  Doe". No profile makes that trade for the user. **Pass them through byte-identical**
  unless named. The UI states this on the config page and offers Remove, so a
  `{"action": "suppress"}` on a description is a deliberate choice — honour it literally.
- **`StudyInstanceUID` / `SeriesInstanceUID` / `SOPInstanceUID`.** None of the six actions
  can act on one correctly: they are Type 1 attributes, so `suppress` produces an invalid
  file, and a hash or token is not a valid UID. **Apply whatever UID policy you already
  have** to any UID not named. A user can assign one anyway and is warned the result may
  not load; honour that literally too.
- **`Modality`, `BodyPartExamined`, `Manufacturer`, `Rows`, `Columns`, `BitsAllocated`.**
  Not PHI, and what a reader needs to know what the image is.

## 4. `pixel` is fixed, not a setting

```jsonc
"pixel": { "redact_burned_in_text": true, "method": "black", "verify": true }
```

Always these three values. Burned-in text is always detected, always blacked out, and the
result is always verified. The UI briefly offered these as switches and they were removed:
turning redaction off leaves PHI printed into the pixels that no tag action can reach, and
`blur` is partially reversible on text, which is the one thing the pass exists to prevent.

`verify` produces `pixel_verification_status`. **A file whose verification fails must
still be written**, with a clearly failed status — the user needs to see that redaction
was incomplete, not receive nothing and no explanation.

## 5. Enforce the fixed fields server-side

A config is just a document and this one arrives from a browser. **Use your own constants
and ignore these on the wire**, so a tampered config cannot move them even if a future UI
bug lets one through.

| Field | Why |
|---|---|
| `temp_dir` | Must stay under `/tmp`. Any path beneath `/app/output` writes the **original, still-identified** DICOM onto the volume that leaves the enclave. |
| `emit_pixel_text_report` | Must stay `false`. When true, the recognised burned-in text — patient names, MRNs — is written to a plaintext sidecar on the output volume, so the PHI survives in readable form even though the pixels were blacked out. |
| `emit_uid_crosswalk` | Must stay `false`. Nothing here remaps UIDs so there is no crosswalk today, but keep it pinned: an enclave that grows the capability later must not start publishing a re-identification key beside the output. |
| `input_dir` / `output_dir` | Fixed mount points. |
| `fail_on_unparsable` | Must stay `true`. A DICOM you cannot parse must fail loudly — never pass through un-de-identified on the grounds that nothing could be found to remove. |
| `pixel` | See §4. |

## 6. Keep the response shape

Unchanged from today; the UI already reads this and every manifest field is optional:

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
          "tags_by_technique": { "suppress": 9, "hashing_with_salt": 3, "masking": 1 }
        }]
      }
    }
  }
}
```

Key `tags_by_technique` off the same six action identifiers — they line up exactly now.

Direct-upload runs (`ingest_mode: "upload"`) currently report only
`outputs.direct.outputBlobUrl` with no manifest. The UI copes, falling back through
`outputs.dicom` → `outputs.direct` → the job's `output_url`, but those users lose the
manifest panel. Populate `outputs.dicom.manifest` for direct runs too if it is cheap
where you are.

## 7. Backwards compatibility — hard requirement

**A config with no `dicom_deidentify` block must behave exactly as it does today.** Keep
the existing fixed-policy path and use it whenever the block is absent.

The UI's default profile suppresses every identifying tag, so a user who clicks through
without reading gets no less de-identification than before this contract existed. Do not
undermine that by making the new path weaker than the old default.

## 8. Tests

Cover the semantics that fail silently — where a wrong result still looks like a
successfully de-identified file:

- `hashing_with_salt` stable within a run, different across runs;
- `masking` positions being 1-based, not 0-based;
- `suppress` leaving the tag present and empty, not deleting it;
- `encrypt` with `format_preserving: true` producing a value still valid for the VR;
- a tag absent from `tag_actions` — a description especially — coming out byte-identical;
- a config with no `dicom_deidentify` block taking the old path unchanged.
