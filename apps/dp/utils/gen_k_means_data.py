import numpy as np
import pandas as pd


def generate_kmeans_dataset(
    n_rows=100_000,
    n_clusters=4,
    output_file="kmeans_age_pincode.csv",
    random_seed=42,
):
    """
    Generate synthetic 2D data for K-means testing.

    Main features:
        AGE     - Age of person
        PINCODE - Indian-style 6-digit PIN code

    Additional columns are included to simulate a more realistic dataset.
    """

    rng = np.random.default_rng(random_seed)

    # ---------------------------------------------------------
    # Cluster definitions
    # ---------------------------------------------------------
    #
    # Each cluster has:
    #   - a mean AGE
    #   - a mean PINCODE
    #   - standard deviations
    #
    # The values are intentionally separated so that K-means
    # should be able to identify the clusters.
    #

    cluster_centers = [
        # AGE, PINCODE
        (20, 110000),
        (35, 220000),
        (50, 440000),
        (70, 600000),
    ]

    cluster_std = [
        # AGE std, PINCODE std
        (5, 15000),
        (7, 18000),
        (8, 20000),
        (6, 15000),
    ]

    if n_clusters > len(cluster_centers):
        raise ValueError(
            f"Maximum supported clusters with this configuration is "
            f"{len(cluster_centers)}"
        )

    # Distribute rows approximately equally between clusters
    base_size = n_rows // n_clusters
    remainder = n_rows % n_clusters

    ages = []
    pincodes = []
    cluster_labels = []

    for cluster_id in range(n_clusters):

        size = base_size + (1 if cluster_id < remainder else 0)

        age_mean, pin_mean = cluster_centers[cluster_id]
        age_std, pin_std = cluster_std[cluster_id]

        age = rng.normal(
            loc=age_mean,
            scale=age_std,
            size=size,
        )

        pincode = rng.normal(
            loc=pin_mean,
            scale=pin_std,
            size=size,
        )

        ages.extend(age)
        pincodes.extend(pincode)
        cluster_labels.extend([cluster_id] * size)

    ages = np.array(ages)
    pincodes = np.array(pincodes)
    cluster_labels = np.array(cluster_labels)

    # ---------------------------------------------------------
    # Clip values to realistic ranges
    # ---------------------------------------------------------

    ages = np.clip(ages, 1, 100)

    # PIN codes must be 6 digits
    pincodes = np.clip(pincodes, 100000, 999999)

    # Round
    ages = np.round(ages).astype(int)
    pincodes = np.round(pincodes).astype(int)

    # ---------------------------------------------------------
    # Shuffle rows
    # ---------------------------------------------------------

    indices = rng.permutation(n_rows)

    ages = ages[indices]
    pincodes = pincodes[indices]
    cluster_labels = cluster_labels[indices]

    # ---------------------------------------------------------
    # Additional columns
    # ---------------------------------------------------------

    gender = rng.choice(
        ["Male", "Female"],
        size=n_rows,
        p=[0.52, 0.48],
    )

    income = np.maximum(
        10000,
        np.round(
            rng.normal(50000, 20000, n_rows)
        ),
    ).astype(int)

    education = rng.choice(
        ["School", "Graduate", "Postgraduate"],
        size=n_rows,
        p=[0.35, 0.45, 0.20],
    )

    # ---------------------------------------------------------
    # Create dataframe
    # ---------------------------------------------------------

    df = pd.DataFrame({
        "ID": np.arange(1, n_rows + 1),
        "AGE": ages,
        "PINCODE": pincodes,
        "GENDER": gender,
        "INCOME": income,
        "EDUCATION": education,

        # Ground truth only for evaluating K-means.
        # Remove this column before feeding the dataset
        # to the actual algorithm.
        #"TRUE_CLUSTER": cluster_labels,
    })

    df.to_csv(output_file, index=False)

    print(f"Generated {n_rows:,} rows")
    print(f"Clusters: {n_clusters}")
    print(f"Output: {output_file}")
    print()
    print(df.head())
    print()
    #print(df.groupby("TRUE_CLUSTER")[["AGE", "PINCODE"]].mean())

    return df


if __name__ == "__main__":
    generate_kmeans_dataset(
        n_rows=100_000,
        n_clusters=4,
        output_file="kmeans_age_pincode.csv",
        random_seed=42,
    )