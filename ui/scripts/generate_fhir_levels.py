#!/usr/bin/env python3
"""Regenerate the FHIR anonymisation levels table from the data owner's sheet.

    python3 -I scripts/generate_fhir_levels.py <sheet.xlsx>

The sheet is "FHIR anonymisation" on Google Drive (download it as .xlsx first).
It has one tab per block ("1 Patient demographics" ... "9 Documents"). In each
tab, row 2 is the header and every row from 3 on is one field: its FHIR R4
elements, the NHA field names (Observation code text), Level 1/2/3 techniques
and an optional mask rule. The "New rules to cover for" tab holds rules added
later. Kailash (2026-11-22): put each of them in the block where it belongs and
use its technique at every level, where "redact" means suppress.

Writes src/utils/fhirLevels.generated.ts. This script copies what the sheet
says and nothing more. The UI decides which SKALD path globs each field covers,
in src/utils/fhirPathMap.ts, keyed by the row ids generated here. If you add a
field to the sheet, rerun this script. src/utils/fhirConfig.test.ts then fails
until that field has an entry in the path map, so a new sheet row can never be
silently ignored.
"""

import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/utils/fhirLevels.generated.ts"

TECHNIQUES = ("keep", "free_text", "mask", "hash", "suppress")
# Spellings found in the sheet. "redact" comes from the New rules tab and means
# suppress there.
ALIASES = {"supress": "suppress", "redact": "suppress", "hashing": "hash", "freetext": "free_text"}

# The sheet's "Mask rule" column is prose. Each wording maps to a kind the
# config builder knows how to turn into a SKALD masking entry.
MASK_KINDS = [
    (re.compile(r"phone.*last 4.*email.*domain", re.I), "phone_email"),
    (re.compile(r"last 4", re.I), "last4"),
    (re.compile(r"first 3", re.I), "first3"),
    (re.compile(r"L2: keep year and month\. L3: keep year only", re.I), "date_l2_month_l3_year"),
    (re.compile(r"year kept", re.I), "date_year"),
]

# Which block each "New rules to cover for" row joins. Keyed by the row's
# first column. Financial resources go to 7, clinical and genetic ones to 2,
# scheduling to 8 (Encounter), and records about records to 9 (Documents).
NEW_RULE_BLOCKS = {
    "CoverageEligibilityRequest": 7,
    "CoverageEligibilityResponse": 7,
    "PaymentReconciliation": 7,
    "EnrollmentResponse": 7,
    "InsurancePlan": 7,
    "ChargeItemDefinition": 7,
    "Contract": 7,
    "ImagingStudy": 2,
    "ClinicalImpression": 2,
    "AdverseEvent": 2,
    "DetectedIssue": 2,
    "RiskAssessment": 2,
    "Goal": 2,
    "CareTeam": 3,
    "NutritionOrder": 2,
    "BodyStructure": 2,
    "ImmunizationEvaluation": 2,
    "ImmunizationRecommendation": 2,
    "RequestGroup": 2,
    "Communication / CommunicationRequest": 9,
    "Task": 9,
    "Appointment": 8,
    "AppointmentResponse, Schedule, Slot": 8,
    "Group": 9,
    "Endpoint": 4,
    "List": 9,
    "Library": 9,
    "Substance": 2,
    "VerificationResult": 3,
    "OrganizationAffiliation": 4,
    "Adoption": 1,
    "Organ donor": 1,
    "VIP flag": 1,
    "Access logs": 9,
    "Linked patient records (mother–baby, duplicates)": 1,
    "Medico-legal case (MLC) number, police station, FIR number": 8,
    "ART number (NACO; reveals HIV)": 1,
    "Molecular sequence (whole resource)": 2,
    "Results derived from a sequence": 2,
    "Genetic observations (extensions)": 2,
    "Genetic observations (LOINC coded)": 2,
    "Genetic tests by name": 2,
    "Genetic reports": 2,
    "HLA typing": 2,
    "Family genetic pedigree": 6,
    "Genetic diagnoses": 2,
    "Genetic test orders": 2,
    "DNA/RNA specimens": 2,
    "Genomic files": 9,
    "Pathogen RNA/DNA tests": 2,
}


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def technique(raw) -> str:
    t = str(raw or "").strip().lower().replace(" ", "_")
    t = ALIASES.get(t, t)
    if t not in TECHNIQUES:
        sys.exit(f"unknown technique {raw!r}")
    return t


def mask_kind(raw):
    text = str(raw or "").strip()
    if not text:
        return None
    for pattern, kind in MASK_KINDS:
        if pattern.search(text):
            return kind
    sys.exit(f"mask rule not understood: {text!r} (add it to MASK_KINDS)")


def nha_names(raw) -> list:
    # "patient_name, name, aadhaar_card_*" -> one entry per name. Prose in
    # this column ("In treatment photo with doctor" pages) is not a field name.
    # "registration_id (HOSP...)" keeps its leading name.
    out = []
    for part in str(raw or "").split(","):
        m = re.match(r"^\s*([A-Za-z0-9_*]+)\s*(\(.*\))?\s*$", part)
        if m:
            out.append(m.group(1))
    return out


def cell(v) -> str:
    return " ".join(str(v or "").split())


def main(path: str) -> None:
    wb = openpyxl.load_workbook(path, data_only=True)
    blocks, rows, seen = [], [], set()

    for ws in wb.worksheets:
        m = re.match(r"^(\d+)\s+(.*)$", ws.title)
        if not m:
            continue
        no, name = int(m.group(1)), m.group(2).strip()
        blocks.append({"no": no, "name": name})
        for r in ws.iter_rows(min_row=3, values_only=True):
            field, elements, nha, _in_sample, l1, l2, l3, mask = (list(r) + [None] * 8)[:8]
            if not any([field, elements, l1, l2, l3]):
                continue
            field = cell(field)
            if not field:
                # Encounter has one row with only an NHA name (visit_no).
                field = f"NHA field {cell(nha)}"
            rid = f"{no}.{slug(field)}"
            assert rid not in seen, rid
            seen.add(rid)
            rows.append({
                "id": rid,
                "block": no,
                "field": field,
                "elements": cell(elements),
                "nha": nha_names(nha),
                "levels": [technique(l1), technique(l2), technique(l3)],
                "mask": mask_kind(mask),
                "source": "sheet",
            })

    # 2026-11-25: the sheet's later versions fold these rows into the block tabs
    # and drop the "New rules" tab; older versions still have it.
    nr_rows = wb["New rules to cover for"].iter_rows(min_row=2, values_only=True) if "New rules to cover for" in wb.sheetnames else []
    for r in nr_rows:
        field, elements, tech = cell(r[0]), cell(r[1]), cell(r[2])
        if not field or field == "Field":  # a repeated header row mid-tab
            continue
        if field not in NEW_RULE_BLOCKS:
            sys.exit(f"New rules row {field!r} has no block: add it to NEW_RULE_BLOCKS")
        # One technique for all three levels ("redact"), or "a / b / c" per level.
        parts = [p.strip() for p in tech.split("/")] if "/" in tech else [tech] * 3
        rid = f"new.{slug(field)}"
        assert rid not in seen, rid
        seen.add(rid)
        rows.append({
            "id": rid,
            "block": NEW_RULE_BLOCKS[field],
            "field": field,
            "elements": elements,
            "nha": [],
            "levels": [technique(p) for p in parts],
            "mask": None,
            "source": "new_rules",
        })

    blocks.sort(key=lambda b: b["no"])
    rows.sort(key=lambda x: (x["block"], x["source"] != "sheet"))
    src = Path(path).name
    OUT.write_text(
        "// GENERATED by scripts/generate_fhir_levels.py — do not edit by hand.\n"
        f"// Source: {src} (Google Sheet \"FHIR anonymisation\").\n"
        "//\n"
        "// One row per sheet field, plus the \"New rules to cover for\" rows placed in\n"
        "// their block (redact = suppress at every level). levels = [L1, L2, L3].\n"
        "// The SKALD paths each row covers live in fhirPathMap.ts, keyed by id.\n\n"
        "export type FhirTechnique = \"keep\" | \"free_text\" | \"mask\" | \"hash\" | \"suppress\";\n"
        "export type FhirMaskKind = \"last4\" | \"phone_email\" | \"first3\" | \"date_year\" | \"date_l2_month_l3_year\";\n\n"
        "export interface FhirSheetRow {\n"
        "\tid: string;\n\tblock: number;\n\tfield: string;\n\telements: string;\n\tnha: readonly string[];\n"
        "\tlevels: readonly [FhirTechnique, FhirTechnique, FhirTechnique];\n\tmask: FhirMaskKind | null;\n"
        "\tsource: \"sheet\" | \"new_rules\";\n}\n\n"
        f"export const FHIR_BLOCKS: readonly {{ no: number; name: string }}[] = {json.dumps(blocks, ensure_ascii=False, indent='\t')};\n\n"
        f"export const FHIR_SHEET_ROWS: readonly FhirSheetRow[] = {json.dumps(rows, ensure_ascii=False, indent='\t')};\n",
        encoding="utf-8",
    )
    print(f"wrote {OUT.relative_to(ROOT)}: {len(blocks)} blocks, {len(rows)} rows "
          f"({sum(r['source'] == 'new_rules' for r in rows)} from New rules)")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
