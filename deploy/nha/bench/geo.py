"""Made-up geography and code lists shared by the generator and the config builder.

State and UT names are real; district names, package codes and every person-level
value are invented. No value here comes from NHA data."""
import random

# (state, region, districts, relative claim volume)
STATES = [
    ("ANDHRA PRADESH", "South", 26, 7), ("ARUNACHAL PRADESH", "Northeast", 26, 0.3), ("ASSAM", "Northeast", 35, 3),
    ("BIHAR", "East", 38, 4), ("CHHATTISGARH", "Central", 33, 7), ("GOA", "West", 2, 0.2), ("GUJARAT", "West", 33, 8),
    ("HARYANA", "North", 22, 2.5), ("HIMACHAL PRADESH", "North", 12, 1), ("JHARKHAND", "East", 24, 3),
    ("KARNATAKA", "South", 31, 9), ("KERALA", "South", 14, 9), ("MADHYA PRADESH", "Central", 55, 7),
    ("MAHARASHTRA", "West", 36, 5), ("MANIPUR", "Northeast", 16, 0.4), ("MEGHALAYA", "Northeast", 12, 1),
    ("MIZORAM", "Northeast", 11, 0.3), ("NAGALAND", "Northeast", 16, 0.2), ("ODISHA", "East", 30, 3),
    ("PUNJAB", "North", 23, 3), ("RAJASTHAN", "North", 50, 8), ("SIKKIM", "Northeast", 6, 0.1),
    ("TAMIL NADU", "South", 38, 11), ("TELANGANA", "South", 33, 3), ("TRIPURA", "Northeast", 8, 0.5),
    ("UTTAR PRADESH", "North", 75, 8), ("UTTARAKHAND", "North", 13, 1.5), ("DELHI", "North", 11, 0.2),
    ("JAMMU AND KASHMIR", "North", 20, 2), ("LADAKH", "North", 2, 0.05), ("PUDUCHERRY", "South", 4, 0.1),
    ("CHANDIGARH", "North", 1, 0.1), ("ANDAMAN AND NICOBAR ISLANDS", "South", 3, 0.02), ("LAKSHADWEEP", "South", 1, 0.01),
    ("DADRA AND NAGAR HAVELI AND DAMAN AND DIU", "West", 3, 0.1),
]
_A = ["RAM", "SHIV", "BALA", "JUNA", "KRISHNA", "DEV", "CHANDRA", "SURYA", "GOPAL", "LAKH", "MADHU", "NARA", "PADMA",
      "RATNA", "SONA", "VIJAYA", "INDRA", "HARI", "GANGA", "AMAR"]
_B = ["PUR", "GARH", "NAGAR", "GHAT", "KULAM", "ABAD", "BAD", "PATNAM", "KOT", "WADI"]


def districts():
    """[(state, district, weight)], names unique across the country."""
    r, names, out = random.Random(11), set(), []
    for state, _, n, w in STATES:
        for i in range(n):
            while True:
                d = r.choice(_A) + r.choice(_B) + r.choice(["", "", " EAST", " WEST", " NORTH", " SOUTH", " RURAL", " URBAN"])
                if d not in names:
                    break
            names.add(d)
            out.append((state, d, w / n * r.uniform(0.3, 1.7)))
    return out


SPECIALTIES = ["MG", "SU", "MO", "SE", "SG", "SO", "SB", "SL", "SM", "SN", "SC", "SV", "SP", "SS", "ST", "ER", "ID", "MC",
               "MM", "MN", "MR", "MP", "BM", "OT", "IN", "US"]


def packages():
    """~1,900 (code, specialty, base rate) triples."""
    r, out = random.Random(12), []
    for s in SPECIALTIES:
        for i in range(1, 74):
            out.append((f"{s}{i:03d}{r.choice('ABCD')}", s, r.choice([1500, 2100, 3520, 4125, 7843, 8300, 12500, 22000, 45000, 98000])))
    return out
