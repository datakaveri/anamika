"""
Test runner for P3DX-LLM-Service — runs all 4 datasets through both phases.
Usage:
    python test_datasets/run_tests.py
    python test_datasets/run_tests.py --dataset banking     # single dataset
    python test_datasets/run_tests.py --phase 1             # only Phase 1
"""
import argparse
import json
import os
import sys
import textwrap

import requests

BASE_URL = "http://localhost:5000"
DATASETS_DIR = os.path.dirname(os.path.abspath(__file__))

DATASETS = {
    "healthcare": {
        "file": "healthcare.csv",
        "description": "Hospital patient records — mix of govt IDs, diagnoses, sensitive attributes",
        "confirm": ["Patient ID", "Full Name", "Aadhaar Number", "Phone", "Email", "Date of Birth"],
    },
    "banking": {
        "file": "banking.csv",
        "description": "Bank customer KYC + loan data — PAN, Aadhaar, account/IFSC, income",
        "confirm": ["Customer ID", "Full Name", "PAN Number", "Aadhaar Number",
                    "Account Number", "IFSC Code", "Email", "Phone"],
    },
    "ecommerce": {
        "file": "ecommerce.csv",
        "description": "E-commerce orders — card numbers, IP addresses, addresses, contact info",
        "confirm": ["Customer ID", "Customer Name", "Email", "Phone",
                    "Card Number", "IP Address", "Shipping Address"],
    },
    "hr_employee": {
        "file": "hr_employee.csv",
        "description": "HR/Payroll data — Aadhaar, PAN, bank account, salary, religion, caste",
        "confirm": ["Employee ID", "Full Name", "Email", "Phone", "Aadhaar Number",
                    "PAN Number", "Bank Account Number", "IFSC Code"],
    },
}


# ── Formatting helpers ────────────────────────────────────────────────────────

SEP  = "=" * 72
SEP2 = "-" * 72
RED    = "\033[91m"
GREEN  = "\033[92m"
YELLOW = "\033[93m"
CYAN   = "\033[96m"
BOLD   = "\033[1m"
RESET  = "\033[0m"


def hdr(text, color=BOLD):
    print(f"\n{color}{SEP}{RESET}")
    print(f"{color}{text}{RESET}")
    print(f"{color}{SEP}{RESET}")


def sub(text):
    print(f"\n{CYAN}{SEP2}{RESET}")
    print(f"{CYAN}{text}{RESET}")
    print(f"{CYAN}{SEP2}{RESET}")


def indent(text, n=4):
    return textwrap.indent(str(text), " " * n)


def pp(obj):
    print(indent(json.dumps(obj, indent=2)))


# ── Phase runners ─────────────────────────────────────────────────────────────

def run_phase1(csv_path: str, dataset_name: str) -> dict:
    sub(f"PHASE 1  — Key Identifier Scan  [{dataset_name}]")
    with open(csv_path, "rb") as f:
        resp = requests.post(
            f"{BASE_URL}/suggest-config",
            files={"file": (os.path.basename(csv_path), f, "text/csv")},
            timeout=30,
        )
    resp.raise_for_status()
    data = resp.json()

    print(f"\n{BOLD}Individual candidates ({len(data.get('individual_candidates', []))}){RESET}")
    for c in data.get("individual_candidates", []):
        status = f"{GREEN}✓{RESET}" if c["source"] == "rule_engine" else f"{YELLOW}~{RESET}"
        print(f"  {status}  {BOLD}{c['column']}{RESET}")
        print(f"       reason : {c['reason']}")
        print(f"       hints  : {', '.join(c['suggested_techniques'])}")

    sensitive_params = data.get("sensitive_parameters", [])
    if sensitive_params:
        print(f"\n{BOLD}Sensitive parameters ({len(sensitive_params)}){RESET}")
        for c in sensitive_params:
            print(f"  {RED}⚠{RESET}  {BOLD}{c['column']}{RESET}")
            print(f"       reason : {c['reason']}")
            print(f"       hints  : {', '.join(c['suggested_techniques'])}")

    print(f"\n{BOLD}Composite candidates ({len(data.get('composite_candidates', []))}){RESET}")
    for c in data.get("composite_candidates", []):
        risk_color = RED if c["risk"] == "critical" else (YELLOW if c["risk"] == "high" else RESET)
        print(f"  {risk_color}[{c['risk'].upper()}]{RESET}  {', '.join(c['columns'])}")
        print(f"       {c['reason']}")

    context = data.get("context_insights", [])
    if context:
        print(f"\n{BOLD}Context insights — semantic relationships detected ({len(context)}){RESET}")
        for ci in context:
            print(f"  {CYAN}↔{RESET}  {BOLD}{ci['column']}{RESET}  ←[{ci['relationship']}]←  {ci['derived_from']}")
            print(f"       {ci['note']}")
            print(f"       {ci['recommendation']}")

    print(f"\n{BOLD}Notes{RESET}")
    for n in data.get("notes", []):
        print(f"  • {n}")

    return data


def run_phase2(csv_path: str, dataset_name: str, confirmed: list) -> dict:
    sub(f"PHASE 2  — Technique Suggestion  [{dataset_name}]")
    print(f"\n{BOLD}Confirmed identifiers:{RESET} {confirmed}")

    with open(csv_path, "rb") as f:
        resp = requests.post(
            f"{BASE_URL}/suggest-config",
            files={"file": (os.path.basename(csv_path), f, "text/csv")},
            data={"confirmed_identifiers": json.dumps(confirmed)},
            timeout=30,
        )
    resp.raise_for_status()
    data = resp.json()

    # Key identifier techniques
    kit = data.get("key_identifier_techniques", {})
    print(f"\n{BOLD}Key identifier techniques ({len(kit)} columns){RESET}")
    for col, techniques in kit.items():
        print(f"\n  {BOLD}{col}{RESET}")
        for t in techniques:
            line = f"    → {t['technique']}"
            if t.get("algorithm"):
                line += f"  [{t['algorithm']}]"
            if t.get("variant"):
                line += f"  variant={t['variant']}"
            if t.get("keep_last"):
                line += f"  keep_last={t['keep_last']}"
            if t.get("pattern"):
                line += f"  pattern={t['pattern']}"
            if t.get("constraint"):
                line += f"  {YELLOW}⚠ {t['constraint']}{RESET}"
            print(line)
            print(f"       {t.get('reason', '')}")

    # Derivative columns
    deriv = data.get("derivative_columns", {})
    if deriv:
        print(f"\n{BOLD}Derivative columns ({len(deriv)}){RESET}")
        for col, info in deriv.items():
            print(f"  {YELLOW}↳{RESET} {col}  ←  {info['derived_from']}")
            print(f"     {info['reason']}")
            print(f"     suggested: {info['suggested_technique']}")

    # OLA pending
    ola = data.get("ola_pending", [])
    if ola:
        print(f"\n{BOLD}OLA pending ({len(ola)} columns — blocked until k-anon runs){RESET}")
        for col in ola:
            print(f"  {RED}⊘{RESET}  {col}")

    # Conflict warnings
    warns = data.get("conflict_warnings", [])
    if warns:
        print(f"\n{BOLD}Conflict warnings{RESET}")
        for w in warns:
            print(f"  {YELLOW}⚡{RESET}  {w}")

    # Existing suggestion fields (backward-compat)
    print(f"\n{BOLD}Standard suggestion fields{RESET}")
    for field in ["suppress", "hashing_with_salt", "masking", "tokenization", "charcloak", "encrypt"]:
        val = data.get(field)
        if val:
            print(f"  {field}: {val}")
    sens = data.get("sensitive", [])
    if sens:
        print(f"  {RED}sensitive (medical/protected): {sens}{RESET}")
    qi = data.get("quasi_identifiers", {})
    if qi.get("categorical") or qi.get("numerical"):
        print(f"  quasi_identifiers: {qi}")
    rn = data.get("review_needed", [])
    if rn:
        print(f"  {YELLOW}review_needed: {rn}{RESET}")

    print(f"\n{BOLD}Notes{RESET}")
    for n in data.get("notes", []):
        print(f"  • {n}")

    return data


# ── Entry point ───────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", choices=list(DATASETS.keys()),
                        help="Run only this dataset (default: all)")
    parser.add_argument("--phase", type=int, choices=[1, 2],
                        help="Run only this phase (default: both)")
    parser.add_argument("--raw", action="store_true",
                        help="Also print raw JSON response")
    args = parser.parse_args()

    # Health check
    try:
        hc = requests.get(f"{BASE_URL}/suggest-config/health", timeout=5)
        info = hc.json()
        print(f"{GREEN}Service healthy{RESET}  classifier={info['classifier']}  phases={info['phases']}")
    except Exception as e:
        print(f"{RED}Service not reachable at {BASE_URL} — is it running?{RESET}")
        print(f"  Start with:  python app.py")
        sys.exit(1)

    targets = [args.dataset] if args.dataset else list(DATASETS.keys())

    for name in targets:
        cfg = DATASETS[name]
        csv_path = os.path.join(DATASETS_DIR, cfg["file"])

        hdr(f"DATASET: {name.upper()}  —  {cfg['description']}", BOLD)

        p1_data = None
        p2_data = None

        if args.phase in (None, 1):
            p1_data = run_phase1(csv_path, name)
            if args.raw:
                print(f"\n{CYAN}[RAW Phase 1]{RESET}")
                pp(p1_data)

        if args.phase in (None, 2):
            p2_data = run_phase2(csv_path, name, cfg["confirm"])
            if args.raw:
                print(f"\n{CYAN}[RAW Phase 2]{RESET}")
                pp(p2_data)

    print(f"\n{GREEN}{SEP}{RESET}")
    print(f"{GREEN}All tests complete.{RESET}")
    print(f"{GREEN}{SEP}{RESET}\n")


if __name__ == "__main__":
    main()
