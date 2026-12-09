"""
Generate three demo datasets, one per DP query type, shaped so that the query is the
natural question to ask of the data.

    python3 utils/generate_demo_datasets.py

  water_connections.csv    -> mean       "average monthly consumption per connection"
  bus_trips.csv            -> histogram  "how are trip durations distributed"
  property_assessments.csv -> kmeans     "what property segments exist"

Each has one row per entity (one connection / trip / property), so item-level DP is
the correct model throughout.
"""

from pathlib import Path

import numpy as np
import pandas as pd

OUT = Path(__file__).resolve().parent.parent / "data"

WARDS = [
    "Jayanagar", "Koramangala", "Indiranagar", "Malleshwaram", "Rajajinagar",
    "Basavanagudi", "Yelahanka", "Whitefield", "Hebbal", "Banashankari",
    "HSR Layout", "Bommanahalli", "Mahadevapura", "Dasarahalli",
]


def water_connections(n=40000, seed=11):
    """Utility billing register. One row per metered connection."""
    rng = np.random.default_rng(seed)

    kind = rng.choice(
        ["Domestic", "Commercial", "Industrial"], size=n, p=[0.85, 0.12, 0.03]
    )
    # Consumption is right-skewed within each category: most connections modest, a
    # thin tail of heavy users. Lognormal reproduces that shape.
    mu = np.where(kind == "Domestic", np.log(14),
         np.where(kind == "Commercial", np.log(68), np.log(210)))
    sigma = np.where(kind == "Domestic", 0.55,
            np.where(kind == "Commercial", 0.70, 0.80))
    kl = np.round(rng.lognormal(mu, sigma), 1).clip(0.5, None)

    # Slab tariff: cheap up to 8 kL, then progressively steeper.
    def bill(v, k):
        base = 56.0 if k == "Domestic" else 120.0
        rate = 7.0 if k == "Domestic" else (22.0 if k == "Commercial" else 36.0)
        excess = max(0.0, v - 8.0)
        return round(base + rate * min(v, 8.0) + rate * 1.9 * excess, 0)

    return pd.DataFrame({
        "connection_id": [f"BWS{i:07d}" for i in range(1, n + 1)],
        "ward": rng.choice(WARDS, size=n),
        "connection_type": kind,
        "monthly_consumption_kl": kl,
        "billed_amount_inr": [bill(v, k) for v, k in zip(kl, kind)],
        "meter_reading_date": pd.to_datetime("2026-06-01")
            + pd.to_timedelta(rng.integers(0, 30, n), unit="D"),
        "pipe_size_mm": rng.choice([15, 20, 25, 40], size=n, p=[.7, .18, .08, .04]),
    })


def bus_trips(n=60000, seed=23):
    """Smart-card tap-in/tap-out records. One row per completed trip."""
    rng = np.random.default_rng(seed)

    # Two commute peaks plus a flat midday base.
    which = rng.choice([0, 1, 2], size=n, p=[0.34, 0.36, 0.30])
    hour = np.where(which == 0, rng.normal(9.0, 1.1, n),
           np.where(which == 1, rng.normal(18.3, 1.2, n),
                    rng.uniform(6, 23, n)))
    hour = hour.clip(5, 23.99)

    distance = rng.lognormal(np.log(7.5), 0.62, n).clip(0.8, 45).round(1)
    # Peak-hour trips crawl; off-peak trips move.
    speed = np.where(which == 2, rng.normal(21, 3.5, n), rng.normal(14, 3.0, n))
    duration = (distance / speed.clip(6, None) * 60 + rng.normal(4, 2.5, n))
    duration = duration.clip(2, 180).round(0)

    fare = np.select(
        [distance <= 2, distance <= 5, distance <= 10, distance <= 20],
        [6, 12, 19, 27], default=36,
    ).astype(float)
    category = rng.choice(
        ["Adult", "Student", "Senior Citizen", "Daily Pass"],
        size=n, p=[0.62, 0.17, 0.09, 0.12],
    )
    fare = np.where(category == "Student", fare * 0.5,
            np.where(category == "Senior Citizen", fare * 0.6,
             np.where(category == "Daily Pass", 0.0, fare))).round(0)

    routes = ["500D", "500K", "201R", "356CW", "138", "290E", "401K", "45A", "12E"]
    return pd.DataFrame({
        "trip_id": [f"TRP{i:08d}" for i in range(1, n + 1)],
        "route_id": rng.choice(routes, size=n),
        "boarding_ward": rng.choice(WARDS, size=n),
        "hour_of_day": np.floor(hour).astype(int),
        "trip_duration_min": duration.astype(int),
        "distance_km": distance,
        "fare_inr": fare.astype(int),
        "passenger_category": category,
    })


def property_assessments(n=50000, seed=37):
    """
    Municipal property tax register. One row per assessed property.

    Built-up area and annual rental value form four genuine 2-D clusters, because
    property segments differ in both size and value together -- which is exactly the
    structure k-means exists to find.
    """
    rng = np.random.default_rng(seed)

    segments = [
        # label,                 share, area mean/sd,  ARV mean/sd
        ("Apartment - compact",  0.34, 650,  110,   185_000,   34_000),
        ("Apartment - mid",      0.31, 1_240, 190,   395_000,   68_000),
        ("Independent House",    0.24, 2_250, 340,   760_000,  125_000),
        ("Commercial",           0.11, 4_300, 820, 2_150_000,  420_000),
    ]
    pick = rng.choice(len(segments), size=n, p=[s[1] for s in segments])

    area = np.empty(n)
    arv = np.empty(n)
    ptype = np.empty(n, dtype=object)
    for i, (label, _, am, asd, vm, vsd) in enumerate(segments):
        sel = pick == i
        k = int(sel.sum())
        area[sel] = rng.normal(am, asd, k)
        arv[sel] = rng.normal(vm, vsd, k)
        ptype[sel] = label

    area = area.clip(250, 12_000).round(0)
    arv = arv.clip(40_000, 6_000_000).round(0)

    year = rng.integers(1975, 2026, n)
    # Tax is a rate on ARV with a small depreciation allowance for older stock.
    tax = (arv * 0.20 * np.where(year < 2000, 0.92, 1.0)).round(0)

    return pd.DataFrame({
        "property_id": [f"PID{i:07d}" for i in range(1, n + 1)],
        "ward": rng.choice(WARDS, size=n),
        "property_type": ptype,
        "built_up_area_sqft": area.astype(int),
        "annual_rental_value_inr": arv.astype(int),
        "year_built": year,
        "property_tax_inr": tax.astype(int),
    })


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in (
        ("water_connections", water_connections),
        ("bus_trips", bus_trips),
        ("property_assessments", property_assessments),
    ):
        df = fn()
        path = OUT / f"{name}.csv"
        df.to_csv(path, index=False)
        print(f"{path.name:28} {len(df):>6} rows  {len(df.columns)} cols")
