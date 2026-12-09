#!/usr/bin/env python3
"""
One-time training script for the local column privacy classifier.
Output: models/classifier.pkl

Run: python train_classifier.py
"""
import os
import re

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

# ---------------------------------------------------------------------------
# Training data: (column_name, dtype, label)
# ---------------------------------------------------------------------------
TRAINING_DATA = [
    # ===== SUPPRESS: direct person identifiers =====
    ("customer_id",                 "int",     "suppress"),
    ("customerid",                  "int",     "suppress"),
    ("cust_id",                     "int",     "suppress"),
    ("user_id",                     "int",     "suppress"),
    ("userid",                      "int",     "suppress"),
    ("member_id",                   "int",     "suppress"),
    ("employee_id",                 "int",     "suppress"),
    ("emp_id",                      "int",     "suppress"),
    ("patient_id",                  "int",     "suppress"),
    ("client_id",                   "int",     "suppress"),
    ("account_id",                  "int",     "suppress"),
    ("person_id",                   "int",     "suppress"),
    ("individual_id",               "int",     "suppress"),
    ("subject_id",                  "int",     "suppress"),
    ("applicant_id",                "int",     "suppress"),
    ("candidate_id",                "int",     "suppress"),
    ("donor_id",                    "int",     "suppress"),
    ("student_id",                  "int",     "suppress"),
    ("teacher_id",                  "int",     "suppress"),
    ("staff_id",                    "int",     "suppress"),
    ("worker_id",                   "int",     "suppress"),
    ("contact_id",                  "int",     "suppress"),
    ("lead_id",                     "int",     "suppress"),
    ("beneficiary_id",              "int",     "suppress"),
    ("participant_id",              "int",     "suppress"),
    ("subscriber_id",               "int",     "suppress"),
    ("policyholder_id",             "int",     "suppress"),
    ("insured_id",                  "int",     "suppress"),
    ("aadhaar",                     "string",  "suppress"),
    ("aadhaar_number",              "string",  "suppress"),
    ("aadhar_no",                   "string",  "suppress"),
    ("ssn",                         "string",  "suppress"),
    ("social_security_number",      "string",  "suppress"),
    ("social_security",             "string",  "suppress"),
    ("passport",                    "string",  "suppress"),
    ("passport_number",             "string",  "suppress"),
    ("passport_no",                 "string",  "suppress"),
    ("national_id",                 "string",  "suppress"),
    ("national_identification",     "string",  "suppress"),
    ("voter_id",                    "string",  "suppress"),
    ("voter_card_number",           "string",  "suppress"),
    ("driving_license",             "string",  "suppress"),
    ("dl_number",                   "string",  "suppress"),
    ("license_number",              "string",  "suppress"),
    ("tax_id",                      "string",  "suppress"),
    ("tin_number",                  "string",  "suppress"),
    ("ein",                         "string",  "suppress"),
    ("nhs_number",                  "string",  "suppress"),
    ("medicare_id",                 "string",  "suppress"),
    ("uuid",                        "string",  "suppress"),
    ("guid",                        "string",  "suppress"),
    ("unique_id",                   "int",     "suppress"),
    ("unique_identifier",           "string",  "suppress"),
    ("ip_address",                  "string",  "suppress"),
    ("ipaddress",                   "string",  "suppress"),
    ("ip_addr",                     "string",  "suppress"),
    ("mac_address",                 "string",  "suppress"),
    ("device_id",                   "string",  "suppress"),
    ("session_id",                  "string",  "suppress"),
    ("cookie_id",                   "string",  "suppress"),
    ("twitter_handle",              "string",  "suppress"),
    ("linkedin_url",                "string",  "suppress"),
    ("social_profile_url",          "string",  "suppress"),
    ("profile_url",                 "string",  "suppress"),
    ("biometric_id",                "string",  "suppress"),

    # ===== ENCRYPT_STANDARD: phone numbers =====
    ("phone",                       "string",  "encrypt_standard"),
    ("phone_number",                "string",  "encrypt_standard"),
    ("mobile",                      "string",  "encrypt_standard"),
    ("mobile_number",               "string",  "encrypt_standard"),
    ("contact_number",              "string",  "encrypt_standard"),
    ("cell_phone",                  "string",  "encrypt_standard"),
    ("cell_number",                 "string",  "encrypt_standard"),
    ("telephone",                   "string",  "encrypt_standard"),
    ("work_phone",                  "string",  "encrypt_standard"),
    ("home_phone",                  "string",  "encrypt_standard"),
    ("personal_phone",              "string",  "encrypt_standard"),
    ("emergency_contact",           "string",  "encrypt_standard"),
    ("emergency_phone",             "string",  "encrypt_standard"),
    ("alternate_phone",             "string",  "encrypt_standard"),
    ("primary_phone",               "string",  "encrypt_standard"),
    ("secondary_phone",             "string",  "encrypt_standard"),
    ("business_phone",              "string",  "encrypt_standard"),
    ("office_phone",                "string",  "encrypt_standard"),
    ("fax",                         "string",  "encrypt_standard"),
    ("fax_number",                  "string",  "encrypt_standard"),
    ("contact_mobile",              "string",  "encrypt_standard"),
    ("phone_no",                    "string",  "encrypt_standard"),
    ("mobile_no",                   "string",  "encrypt_standard"),
    ("tel",                         "string",  "encrypt_standard"),
    ("gsm",                         "string",  "encrypt_standard"),

    # ===== ENCRYPT_FPE: email addresses =====
    ("email",                       "string",  "encrypt_fpe"),
    ("email_address",               "string",  "encrypt_fpe"),
    ("email_id",                    "string",  "encrypt_fpe"),
    ("work_email",                  "string",  "encrypt_fpe"),
    ("personal_email",              "string",  "encrypt_fpe"),
    ("contact_email",               "string",  "encrypt_fpe"),
    ("primary_email",               "string",  "encrypt_fpe"),
    ("secondary_email",             "string",  "encrypt_fpe"),
    ("alternate_email",             "string",  "encrypt_fpe"),
    ("business_email",              "string",  "encrypt_fpe"),
    ("official_email",              "string",  "encrypt_fpe"),
    ("corp_email",                  "string",  "encrypt_fpe"),
    ("user_email",                  "string",  "encrypt_fpe"),
    ("login_email",                 "string",  "encrypt_fpe"),
    ("registered_email",            "string",  "encrypt_fpe"),
    ("recovery_email",              "string",  "encrypt_fpe"),
    ("notification_email",          "string",  "encrypt_fpe"),
    ("billing_email",               "string",  "encrypt_fpe"),

    # ===== HASH: sensitive personal attributes =====
    # Names
    ("full_name",                   "string",  "hash"),
    ("name",                        "string",  "hash"),
    ("first_name",                  "string",  "hash"),
    ("last_name",                   "string",  "hash"),
    ("surname",                     "string",  "hash"),
    ("middle_name",                 "string",  "hash"),
    ("given_name",                  "string",  "hash"),
    ("family_name",                 "string",  "hash"),
    ("display_name",                "string",  "hash"),
    ("username",                    "string",  "hash"),
    ("user_name",                   "string",  "hash"),
    ("screen_name",                 "string",  "hash"),
    ("nickname",                    "string",  "hash"),
    ("alias",                       "string",  "hash"),
    ("father_name",                 "string",  "hash"),
    ("mother_name",                 "string",  "hash"),
    ("spouse_name",                 "string",  "hash"),
    ("guardian_name",               "string",  "hash"),
    # Medical
    ("blood_group",                 "string",  "hash"),
    ("blood_type",                  "string",  "hash"),
    ("medical_condition",           "string",  "hash"),
    ("diagnosis",                   "string",  "hash"),
    ("disease",                     "string",  "hash"),
    ("illness",                     "string",  "hash"),
    ("ailment",                     "string",  "hash"),
    ("disability",                  "string",  "hash"),
    ("health_condition",            "string",  "hash"),
    ("mental_health",               "string",  "hash"),
    ("hiv_status",                  "string",  "hash"),
    ("chronic_condition",           "string",  "hash"),
    ("allergy",                     "string",  "hash"),
    ("medication",                  "string",  "hash"),
    # Financial sensitive
    ("salary",                      "float",   "hash"),
    ("annual_salary",               "float",   "hash"),
    ("monthly_salary",              "float",   "hash"),
    ("gross_salary",                "float",   "hash"),
    ("net_salary",                  "float",   "hash"),
    ("income",                      "float",   "hash"),
    ("annual_income",               "float",   "hash"),
    ("monthly_income",              "float",   "hash"),
    ("net_income",                  "float",   "hash"),
    ("wage",                        "float",   "hash"),
    ("compensation",                "float",   "hash"),
    ("bonus",                       "float",   "hash"),
    ("take_home_pay",               "float",   "hash"),
    # Sensitive attributes
    ("religion",                    "string",  "hash"),
    ("faith",                       "string",  "hash"),
    ("caste",                       "string",  "hash"),
    ("ethnicity",                   "string",  "hash"),
    ("race",                        "string",  "hash"),
    ("sexual_orientation",          "string",  "hash"),
    ("gender_identity",             "string",  "hash"),
    # Security
    ("password",                    "string",  "hash"),
    ("passwd",                      "string",  "hash"),
    ("pin",                         "string",  "hash"),
    ("secret_key",                  "string",  "hash"),
    ("security_answer",             "string",  "hash"),

    # ===== MASK: date fields =====
    ("date_of_birth",               "date",    "mask"),
    ("dob",                         "date",    "mask"),
    ("birth_date",                  "date",    "mask"),
    ("birthdate",                   "date",    "mask"),
    ("born_on",                     "date",    "mask"),
    ("date_of_joining",             "date",    "mask"),
    ("joining_date",                "date",    "mask"),
    ("hire_date",                   "date",    "mask"),
    ("start_date",                  "date",    "mask"),
    ("termination_date",            "date",    "mask"),
    ("resignation_date",            "date",    "mask"),
    ("death_date",                  "date",    "mask"),
    ("anniversary_date",            "date",    "mask"),
    ("created_at",                  "date",    "mask"),
    ("updated_at",                  "date",    "mask"),
    ("modified_at",                 "date",    "mask"),
    ("last_modified",               "date",    "mask"),
    ("registration_date",           "date",    "mask"),
    ("enrollment_date",             "date",    "mask"),
    ("transaction_date",            "date",    "mask"),
    ("purchase_date",               "date",    "mask"),
    ("order_date",                  "date",    "mask"),
    ("payment_date",                "date",    "mask"),
    ("issue_date",                  "date",    "mask"),
    ("expiry_date",                 "date",    "mask"),
    ("expiration_date",             "date",    "mask"),
    ("valid_until",                 "date",    "mask"),
    ("last_login",                  "date",    "mask"),
    ("last_active",                 "date",    "mask"),
    ("visit_date",                  "date",    "mask"),

    # ===== TOKENIZE: address fields =====
    ("address",                     "string",  "tokenize"),
    ("street_address",              "string",  "tokenize"),
    ("home_address",                "string",  "tokenize"),
    ("billing_address",             "string",  "tokenize"),
    ("shipping_address",            "string",  "tokenize"),
    ("mailing_address",             "string",  "tokenize"),
    ("residential_address",         "string",  "tokenize"),
    ("permanent_address",           "string",  "tokenize"),
    ("current_address",             "string",  "tokenize"),
    ("office_address",              "string",  "tokenize"),
    ("work_address",                "string",  "tokenize"),
    ("delivery_address",            "string",  "tokenize"),
    ("registered_address",          "string",  "tokenize"),
    ("correspondence_address",      "string",  "tokenize"),
    ("street",                      "string",  "tokenize"),
    ("street_name",                 "string",  "tokenize"),
    ("locality",                    "string",  "tokenize"),
    ("landmark",                    "string",  "tokenize"),
    ("flat_no",                     "string",  "tokenize"),
    ("house_number",                "string",  "tokenize"),
    ("house_no",                    "string",  "tokenize"),
    ("building_name",               "string",  "tokenize"),
    ("apartment",                   "string",  "tokenize"),

    # ===== CHARCLOAK: financial codes =====
    ("ifsc",                        "string",  "charcloak"),
    ("ifsc_code",                   "string",  "charcloak"),
    ("pan",                         "string",  "charcloak"),
    ("pan_number",                  "string",  "charcloak"),
    ("pan_card",                    "string",  "charcloak"),
    ("iban",                        "string",  "charcloak"),
    ("sort_code",                   "string",  "charcloak"),
    ("routing_number",              "string",  "charcloak"),
    ("bic",                         "string",  "charcloak"),
    ("swift",                       "string",  "charcloak"),
    ("swift_code",                  "string",  "charcloak"),
    ("account_number",              "string",  "charcloak"),
    ("bank_account",                "string",  "charcloak"),
    ("bank_account_number",         "string",  "charcloak"),
    ("credit_card",                 "string",  "charcloak"),
    ("card_number",                 "string",  "charcloak"),
    ("credit_card_number",          "string",  "charcloak"),
    ("debit_card",                  "string",  "charcloak"),
    ("cvv",                         "string",  "charcloak"),
    ("account_no",                  "string",  "charcloak"),
    ("folio_number",                "string",  "charcloak"),
    ("insurance_number",            "string",  "charcloak"),
    ("policy_number",               "string",  "charcloak"),

    # ===== QUASI_CATEGORICAL =====
    ("gender",                      "string",  "quasi_categorical"),
    ("sex",                         "string",  "quasi_categorical"),
    ("marital_status",              "string",  "quasi_categorical"),
    ("marriage_status",             "string",  "quasi_categorical"),
    ("city",                        "string",  "quasi_categorical"),
    ("state",                       "string",  "quasi_categorical"),
    ("province",                    "string",  "quasi_categorical"),
    ("country",                     "string",  "quasi_categorical"),
    ("nationality",                 "string",  "quasi_categorical"),
    ("citizenship",                 "string",  "quasi_categorical"),
    ("occupation",                  "string",  "quasi_categorical"),
    ("job_title",                   "string",  "quasi_categorical"),
    ("profession",                  "string",  "quasi_categorical"),
    ("designation",                 "string",  "quasi_categorical"),
    ("job_role",                    "string",  "quasi_categorical"),
    ("employment_type",             "string",  "quasi_categorical"),
    ("education",                   "string",  "quasi_categorical"),
    ("education_level",             "string",  "quasi_categorical"),
    ("highest_qualification",       "string",  "quasi_categorical"),
    ("degree",                      "string",  "quasi_categorical"),
    ("department",                  "string",  "quasi_categorical"),
    ("division",                    "string",  "quasi_categorical"),
    ("region",                      "string",  "quasi_categorical"),
    ("district",                    "string",  "quasi_categorical"),
    ("zone",                        "string",  "quasi_categorical"),
    ("location",                    "string",  "quasi_categorical"),
    ("residence_type",              "string",  "quasi_categorical"),
    ("language",                    "string",  "quasi_categorical"),
    ("mother_tongue",               "string",  "quasi_categorical"),
    ("socioeconomic_status",        "string",  "quasi_categorical"),
    ("income_bracket",              "string",  "quasi_categorical"),
    ("industry",                    "string",  "quasi_categorical"),
    ("sector",                      "string",  "quasi_categorical"),
    ("dietary_preference",          "string",  "quasi_categorical"),
    ("lifestyle",                   "string",  "quasi_categorical"),

    # ===== QUASI_NUMERICAL =====
    ("age",                         "int",     "quasi_numerical"),
    ("age_years",                   "int",     "quasi_numerical"),
    ("zip_code",                    "int",     "quasi_numerical"),
    ("zipcode",                     "int",     "quasi_numerical"),
    ("pincode",                     "int",     "quasi_numerical"),
    ("pin_code",                    "int",     "quasi_numerical"),
    ("postal_code",                 "int",     "quasi_numerical"),
    ("area_code",                   "int",     "quasi_numerical"),
    ("credit_score",                "int",     "quasi_numerical"),
    ("cibil_score",                 "int",     "quasi_numerical"),
    ("latitude",                    "float",   "quasi_numerical"),
    ("longitude",                   "float",   "quasi_numerical"),
    ("lat",                         "float",   "quasi_numerical"),
    ("lon",                         "float",   "quasi_numerical"),
    ("lng",                         "float",   "quasi_numerical"),
    ("bmi",                         "float",   "quasi_numerical"),
    ("height",                      "float",   "quasi_numerical"),
    ("height_cm",                   "float",   "quasi_numerical"),
    ("weight",                      "float",   "quasi_numerical"),
    ("weight_kg",                   "float",   "quasi_numerical"),
    ("income_range",                "string",  "quasi_numerical"),
    ("salary_range",                "string",  "quasi_numerical"),
    ("years_of_experience",         "int",     "quasi_numerical"),
    ("experience_years",            "int",     "quasi_numerical"),
    ("tenure",                      "int",     "quasi_numerical"),
    ("num_dependents",              "int",     "quasi_numerical"),
    ("household_size",              "int",     "quasi_numerical"),
    ("number_of_children",          "int",     "quasi_numerical"),

    # ===== IGNORE: non-sensitive operational fields =====
    ("product_name",                "string",  "ignore"),
    ("product_sku",                 "string",  "ignore"),
    ("item_name",                   "string",  "ignore"),
    ("item_description",            "string",  "ignore"),
    ("description",                 "string",  "ignore"),
    ("notes",                       "string",  "ignore"),
    ("comments",                    "string",  "ignore"),
    ("feedback",                    "string",  "ignore"),
    ("status",                      "string",  "ignore"),
    ("order_status",                "string",  "ignore"),
    ("payment_status",              "string",  "ignore"),
    ("category",                    "string",  "ignore"),
    ("sub_category",                "string",  "ignore"),
    ("type",                        "string",  "ignore"),
    ("color",                       "string",  "ignore"),
    ("size",                        "string",  "ignore"),
    ("quantity",                    "int",     "ignore"),
    ("count",                       "int",     "ignore"),
    ("total",                       "float",   "ignore"),
    ("amount",                      "float",   "ignore"),
    ("price",                       "float",   "ignore"),
    ("unit_price",                  "float",   "ignore"),
    ("rating",                      "float",   "ignore"),
    ("score",                       "float",   "ignore"),
    ("version",                     "string",  "ignore"),
    ("is_active",                   "boolean", "ignore"),
    ("is_deleted",                  "boolean", "ignore"),
    ("is_verified",                 "boolean", "ignore"),
    ("flag",                        "boolean", "ignore"),
    ("timestamp",                   "date",    "ignore"),
    ("log_level",                   "string",  "ignore"),
    ("error_code",                  "string",  "ignore"),
    ("error_message",               "string",  "ignore"),
    ("device_name",                 "string",  "ignore"),
    ("os_version",                  "string",  "ignore"),
    ("app_version",                 "string",  "ignore"),
    ("timezone",                    "string",  "ignore"),
    ("currency",                    "string",  "ignore"),
    ("language_code",               "string",  "ignore"),
    ("country_code",                "string",  "ignore"),
    ("transaction_type",            "string",  "ignore"),
    ("payment_method",              "string",  "ignore"),
    ("shipping_method",             "string",  "ignore"),
    ("product_category",            "string",  "ignore"),
    ("barcode",                     "string",  "ignore"),
    ("url",                         "string",  "ignore"),
    ("website",                     "string",  "ignore"),
    ("source",                      "string",  "ignore"),
    ("channel",                     "string",  "ignore"),
    ("tag",                         "string",  "ignore"),
    ("label",                       "string",  "ignore"),
    ("title",                       "string",  "ignore"),
    ("subject",                     "string",  "ignore"),
    ("message",                     "string",  "ignore"),
    ("body",                        "string",  "ignore"),
    ("reference_number",            "string",  "ignore"),
    ("batch_id",                    "string",  "ignore"),
    ("transaction_id",              "string",  "ignore"),
    ("order_id",                    "string",  "ignore"),
    ("invoice_id",                  "string",  "ignore"),
    ("product_id",                  "string",  "ignore"),
    ("item_id",                     "string",  "ignore"),
    ("store_id",                    "string",  "ignore"),
    ("branch_id",                   "string",  "ignore"),
]

CONFIDENCE_THRESHOLD = 0.55


def preprocess(records):
    rows = []
    for name, dtype, *_ in records:
        name_normalized = re.sub(r"[^a-z0-9]", "", name.lower())
        name_spaced = re.sub(r"[^a-z0-9]", " ", name.lower()).strip()
        rows.append({
            "name_normalized": name_normalized,
            "name_spaced": name_spaced,
            "dtype": dtype,
        })
    return pd.DataFrame(rows)


def build_pipeline():
    preprocessor = ColumnTransformer([
        ("char_tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), min_df=1), "name_normalized"),
        ("word_tfidf", TfidfVectorizer(analyzer="word", ngram_range=(1, 2), min_df=1), "name_spaced"),
        ("dtype_enc", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["dtype"]),
    ])
    return Pipeline([
        ("features", preprocessor),
        ("clf", LogisticRegression(
            max_iter=2000,
            C=1.0,
            class_weight="balanced",
            solver="lbfgs",
        )),
    ])


if __name__ == "__main__":
    labels = [row[2] for row in TRAINING_DATA]
    X = preprocess(TRAINING_DATA)

    print(f"Training samples : {len(labels)}")
    print(f"Classes          : {sorted(set(labels))}")
    print(f"Samples per class:")
    for cls in sorted(set(labels)):
        print(f"  {cls:<22} {labels.count(cls)}")

    # Cross-validation
    pipeline = build_pipeline()
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    scores = cross_val_score(pipeline, X, labels, cv=cv, scoring="accuracy")
    print(f"\nCross-val accuracy : {scores.mean():.3f} ± {scores.std():.3f}")

    # Train/test split for classification report
    X_train, X_test, y_train, y_test = train_test_split(
        X, labels, test_size=0.2, random_state=42, stratify=labels
    )
    pipeline.fit(X_train, y_train)
    y_pred = pipeline.predict(X_test)
    print("\nClassification Report (held-out 20%):")
    print(classification_report(y_test, y_pred, zero_division=0))

    # Confidence distribution on test set
    proba = pipeline.predict_proba(X_test)
    max_proba = proba.max(axis=1)
    flagged = (max_proba < CONFIDENCE_THRESHOLD).sum()
    print(f"Would flag {flagged}/{len(y_test)} test samples as review_needed (threshold={CONFIDENCE_THRESHOLD})")

    # Train final model on full data and save
    final = build_pipeline()
    final.fit(X, labels)

    os.makedirs("models", exist_ok=True)
    model_path = os.path.join("models", "classifier.pkl")
    joblib.dump({"pipeline": final, "threshold": CONFIDENCE_THRESHOLD}, model_path)
    print(f"\nModel saved → {model_path}")
