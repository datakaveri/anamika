#!/usr/bin/env python3
"""
Grow the two healthcare samples so their default settings work on any path.

public/samples/healthcare_standard.csv (Patient Records) had 10 rows and its
prefilled config asks for k=100; public/samples/healthcare_records.json had 30.
The confidential-compute path encrypts and uploads the file the browser holds,
so k-anonymity on them could never be met (fewer rows than k). This keeps the
original rows first, unchanged, and appends synthetic rows in the same style.

Deterministic (fixed seed): rerunning produces byte-identical files.
All values are synthetic; no real person is described.

    python3 -I scripts/gen_healthcare_samples.py            # writes both files
    python3 -I scripts/gen_healthcare_samples.py --check    # verifies they are up to date
"""
import csv
import io
import json
import random
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "public/samples/healthcare_standard.csv"
JSON_PATH = ROOT / "public/samples/healthcare_records.json"
CSV_ROWS = 5000
JSON_ROWS = 2000
CSV_ORIGINAL = 10
JSON_ORIGINAL = 30

FEMALE = ["Latha", "Anjali", "Kamala", "Geeta", "Sneha", "Sunita", "Priya", "Divya", "Meena", "Lakshmi", "Pooja",
          "Neha", "Kavya", "Asha", "Shreya", "Radha", "Swati", "Nandini", "Rekha", "Ishita", "Fatima", "Harpreet"]
MALE = ["Ravi", "Rahul", "Vikas", "Amit", "Suresh", "Arjun", "Karthik", "Manoj", "Sanjay", "Rohan", "Imran", "Deepak",
        "Anil", "Vivek", "Gaurav", "Naveen", "Pranav", "Harish", "Sameer", "Gurpreet", "Joseph", "Ajay"]
SURNAMES = ["Chopra", "Chatterjee", "Sharma", "Dubey", "Banerjee", "Sen", "Joshi", "Mukherjee", "Khanna", "Iyer",
            "Reddy", "Nair", "Menon", "Rao", "Gupta", "Patel", "Singh", "Das", "Kulkarni", "Pillai", "Verma",
            "Agarwal", "Bose", "Desai", "Khan", "Fernandes", "Gill", "Hegde", "Mishra", "Yadav"]
MAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "rediffmail.com", "hospital.org", "bank.in", "outlook.com"]
# Indian population blood-group shares, approximately.
BLOOD = [("B+", 32), ("O+", 29), ("A+", 21), ("AB+", 8), ("O-", 3), ("B-", 3), ("A-", 2), ("AB-", 2)]
CONDITIONS = [("Anemia", "Iron Supplement"), ("Hypothyroidism", "Levothyroxine"), ("Arthritis", "Ibuprofen"),
              ("COVID-19", "Favipiravir"), ("Epilepsy", "Levetiracetam"), ("Sinusitis", "Amoxicillin"),
              ("Dengue", "Paracetamol"), ("Anxiety", "Escitalopram"), ("Hypertension", "Amlodipine"),
              ("Type 2 Diabetes", "Metformin"), ("Asthma", "Salbutamol"), ("Migraine", "Sumatriptan"),
              ("Tuberculosis", "Isoniazid"), ("Gastritis", "Pantoprazole"), ("Malaria", "Artemether")]
HOSPITALS = ["PGIMER", "AIIMS", "NIMHANS", "Medanta", "Yashoda Hospital", "Aster Medcity", "Jehangir Hospital",
             "Columbia Asia", "Apollo Hospitals", "Fortis", "Manipal Hospital", "KEM Hospital", "CMC Vellore"]
# Real PIN codes of city head offices / central areas (public postal data), weighted towards the big cities.
PINS = ["226010", "500001", "380006", "226001", "560001", "600001", "380001", "440001", "600020", "110001",
        "110016", "400001", "400050", "700001", "411001", "302001", "682001", "160012", "122001", "641001",
        "530001", "500032", "560034", "600040"]
CITY_PIN = {"Hyderabad": "500", "Bengaluru": "560", "Chennai": "600", "Mumbai": "400", "Pune": "411",
            "Delhi": "110", "Kochi": "682", "Vizag": "530"}
DIAGNOSES_JSON = ["Anemia", "Arrhythmia", "Asthma", "Fracture - femur", "Hypertension", "Hypothyroidism", "Migraine",
                  "Type 2 Diabetes", "Dengue", "Gastritis", "Pneumonia", "Kidney stones"]
DOCTORS = ["Dr. Bose", "Dr. Chopra", "Dr. Das", "Dr. Gupta", "Dr. Iyer", "Dr. Kulkarni", "Dr. Menon", "Dr. Nair",
           "Dr. Rao", "Dr. Sharma", "Dr. Verma", "Dr. Reddy"]


def person(rng):
    female = rng.random() < 0.5
    first = rng.choice(FEMALE if female else MALE)
    return first, rng.choice(SURNAMES), "Female" if female else "Male"


def age_and_dob(rng, ref):
    age = min(90, max(18, int(rng.gauss(46, 16))))
    # A birthday that makes `age` true on the reference date.
    born = date(ref.year - age - 1, ref.month, ref.day) + timedelta(days=rng.randint(1, 365))
    return age, born


def blood(rng):
    return rng.choices([b for b, _ in BLOOD], weights=[w for _, w in BLOOD])[0]


def phone(rng):
    return str(rng.choice("6789")) + "".join(str(rng.randint(0, 9)) for _ in range(9))


def build_csv():
    lines = CSV_PATH.read_text().splitlines()
    header, original = lines[0], lines[1:1 + CSV_ORIGINAL]
    assert len(original) == CSV_ORIGINAL and header.startswith("PatientID,"), "unexpected original CSV"
    rng = random.Random(20261207)
    ref = date(2023, 6, 30)  # the original rows' ages are consistent with mid-2023
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    out.write(header + "\n")
    for line in original:
        out.write(line + "\n")
    for i in range(CSV_ORIGINAL + 1, CSV_ROWS + 1):
        first, last, gender = person(rng)
        age, born = age_and_dob(rng, ref)
        diag, med = rng.choice(CONDITIONS)
        w.writerow([
            f"P{i:06d}", f"{first} {last}", age, gender,
            "".join(str(rng.randint(0, 9)) for _ in range(12)), phone(rng),
            f"{first.lower()}.{last.lower()}{rng.randint(1, 99) if rng.random() < 0.4 else ''}@{rng.choice(MAIL_DOMAINS)}",
            born.isoformat(), blood(rng), diag, med, f"D{rng.randint(100, 250)}", rng.choice(HOSPITALS),
            rng.choice(PINS), f"INS-{rng.randint(1000, 9999)}",
        ])
    return out.getvalue()


def build_json():
    records = json.loads(JSON_PATH.read_text())
    original = records[:JSON_ORIGINAL]
    assert len(original) == JSON_ORIGINAL and "patient_id" in original[0], "unexpected original JSON"
    rng = random.Random(20261208)
    ref = date(2024, 6, 30)
    out = list(original)
    cities = list(CITY_PIN)
    for i in range(JSON_ORIGINAL, JSON_ROWS):
        first, last, gender = person(rng)
        _, born = age_and_dob(rng, ref)
        city = rng.choice(cities)
        admitted = date(2024, 1, 1) + timedelta(days=rng.randint(0, 365))
        out.append({
            "patient_id": f"P{1000 + i}",
            "name": f"{first} {last}",
            "aadhaar": " ".join("".join(str(rng.randint(0, 9)) for _ in range(4)) for _ in range(3)),
            "date_of_birth": born.isoformat(),
            "gender": gender,
            "phone": phone(rng),
            "email": f"{first.lower()}.{last.lower()}{rng.randint(1, 99) if rng.random() < 0.4 else ''}@example.in",
            "address": f"{rng.randint(1, 250)} {city} Main Rd",
            "city": city,
            "pincode": f"{CITY_PIN[city]}{rng.randint(1, 99):03d}",
            "blood_group": blood(rng),
            "diagnosis": rng.choice(DIAGNOSES_JSON),
            "admission_date": admitted.isoformat(),
            "attending_doctor": rng.choice(DOCTORS),
            "bill_amount_inr": rng.randint(2000, 250000),
        })
    return json.dumps(out, indent=2, ensure_ascii=False) + "\n"


def main():
    check = "--check" in sys.argv
    stale = []
    for path, text in ((CSV_PATH, build_csv()), (JSON_PATH, build_json())):
        if check:
            if path.read_text() != text:
                stale.append(path.name)
        else:
            path.write_text(text)
            print(f"wrote {path.relative_to(ROOT)}")
    if stale:
        sys.exit(f"out of date: {', '.join(stale)}")


if __name__ == "__main__":
    main()
