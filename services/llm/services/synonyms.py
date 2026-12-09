import re

# Maps normalized column name → canonical normalized name.
# Add entries here whenever a new synonym is encountered in review_needed.
COLUMN_ALIASES: dict = {
    # --- postal codes ---
    "zip":              "pincode",
    "zipcode":          "pincode",
    "zip_code":         "pincode",
    "postcode":         "pincode",
    "postal_code":      "pincode",
    "postalcode":       "pincode",
    "areacode":         "pincode",
    "area_code":        "pincode",
    "eircode":          "pincode",       # Ireland
    "plz":              "pincode",       # Germany (Postleitzahl)

    # --- person names ---
    "givenname":        "firstname",
    "given_name":       "firstname",
    "familyname":       "lastname",
    "family_name":      "lastname",
    "surname":          "lastname",
    "lname":            "lastname",
    "fname":            "firstname",
    "fullname":         "full_name",

    # --- government / national IDs ---
    "ssn":              "aadhaar",
    "socialsecurity":   "aadhaar",
    "nationalid":       "aadhaar",
    "national_id":      "aadhaar",
    "nric":             "aadhaar",       # Singapore
    "pesel":            "aadhaar",       # Poland
    "cnp":              "aadhaar",       # Romania
    "bsn":              "aadhaar",       # Netherlands
    "voterid":          "aadhaar",
    "voter_id":         "aadhaar",

    # --- phone ---
    "tel":              "phone",
    "telephone":        "phone",
    "cell":             "mobile",
    "cellphone":        "mobile",
    "gsm":              "mobile",
    "contactno":        "phone",
    "contact_no":       "phone",
    "phoneno":          "phone",

    # --- email ---
    "emailid":          "email",
    "email_id":         "email",
    "emailaddress":     "email",

    # --- address ---
    "addr":             "address",
    "streetaddr":       "street_address",
    "homeaddr":         "home_address",
    "billingaddr":      "billing_address",
    "shippingaddr":     "shipping_address",
    "residentialaddr":  "residential_address",

    # --- date of birth ---
    "birthdate":        "date_of_birth",
    "bornon":           "date_of_birth",
    "dateofbirth":      "date_of_birth",
    "dob":              "date_of_birth",

    # --- coordinates ---
    "lat":              "latitude",
    "lon":              "longitude",
    "lng":              "longitude",

    # --- financial codes ---
    "sortcode":         "ifsc_code",
    "sort_code":        "ifsc_code",
    "routingnumber":    "ifsc_code",
    "swiftcode":        "ifsc_code",
    "bic":              "ifsc_code",

    # --- salary / income ---
    "ctc":              "salary",        # Cost to Company
    "grossctc":         "salary",
    "takehome":         "salary",
    "take_home":        "salary",
    "emolument":        "salary",
    "remuneration":     "salary",

    # --- age ---
    "ageyears":         "age",
    "age_years":        "age",
    "currentage":       "age",

    # --- gender ---
    "biologicalsex":    "gender",
    "biological_sex":   "gender",
    "genderidentity":   "gender",

    # --- marital status ---
    "maritalstatus":    "marital_status",
    "marriagestatus":   "marital_status",
    "civilstatus":      "marital_status",

    # --- occupation ---
    "jobtitle":         "occupation",
    "job_title":        "occupation",
    "profession":       "occupation",
    "designation":      "occupation",
    "jobrole":          "occupation",
    "role":             "occupation",
}


def _normalize(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def canonical(name: str) -> str:
    """
    Return the canonical column name for feature extraction.
    If a known alias exists, return its canonical form.
    Otherwise return the original name unchanged.
    """
    norm = _normalize(name)
    return COLUMN_ALIASES.get(norm, name)
