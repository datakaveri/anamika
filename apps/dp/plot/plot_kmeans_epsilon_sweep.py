"""
Render a DP K-means privacy/utility sweep: one panel per epsilon plus an overlay
panel showing how the centroids drift as the privacy budget changes.

    python3 plot/plot_kmeans_epsilon_sweep.py [config.json] [eps ...]

Defaults to config/item_level_kmeans.json and 0.01 0.1 1.0 10.0. The grid histogram
is re-released independently at each epsilon, so this is a visualisation of the
privacy/utility curve, not a single composed release -- running it spends
sum(eps) in total.

If the config sets `debug_plot_raw_points` the actual records are drawn underneath.
That is a DEMO AID: the resulting image contains raw data and must not be released.
"""

import json
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from DP.config_normalizer import normalize_config
from DP.queries.kmeans import item_level_kmeans, user_level_kmeans
from DP.utils.debug_overlay import debug_raw_points
from DP.utils.kmeans_core import weighted_lloyd
from DP.utils.plotting import plot_kmeans_epsilon_sweep

DEFAULT_CONFIG = "config/item_level_kmeans.json"
DEFAULT_EPSILONS = [0.01, 0.1, 1.0, 10.0]


def _run(df, dp_cfg, eps):
    cfg = dict(dp_cfg)
    cfg["epsilon"] = eps
    # Diagnostics are needed to draw the released grid mass behind the centroids.
    cfg["include_diagnostics"] = True
    if str(cfg.get("level", "item")) == "user":
        return user_level_kmeans(df, cfg, cfg["user_column"])
    return item_level_kmeans(df, cfg)


def _non_private_reference(result):
    """
    Cluster the *un-noised* grid for comparison. Diagnostic only -- it is derived
    from raw counts, so it belongs on a local plot and nowhere near a release.
    """
    diagnostics = result.get("diagnostics") or {}
    true_hist = diagnostics.get("true_histogram")
    centers = diagnostics.get("grid_centers")
    if not true_hist or not centers:
        return None

    import numpy as np

    S = np.asarray(centers, dtype=float).T
    fit = weighted_lloyd(
        S, np.asarray(true_hist, dtype=float), int(result["K"]),
        n_init=int(result.get("n_init", 10)),
        max_iter=int(result.get("max_iter", 30)),
        rng=np.random.default_rng(0),
    )
    attrs = result["attributes"]
    clipping = result["clipping"]
    lo = np.array([clipping[a]["min_value"] for a in attrs])
    hi = np.array([clipping[a]["max_value"] for a in attrs])
    return ((fit["centroids"].T + 1.0) / 2.0 * (hi - lo) + lo).tolist()


def main(argv):
    config_path = Path(argv[1]) if len(argv) > 1 else Path(DEFAULT_CONFIG)
    epsilons = [float(x) for x in argv[2:]] or DEFAULT_EPSILONS

    with config_path.open("r") as f:
        raw = json.load(f)
    normalized = normalize_config(raw, data_dir="data")
    dp_cfg = normalized["differential_privacy"]
    df = pd.read_csv(normalized["data"]["csv"])

    results = []
    for eps in sorted(epsilons):
        r = _run(df, dp_cfg, eps)
        grid = r["grid"]
        print(
            f"eps={eps:<8} m={grid['m']:<5} cells={grid['cells']:<7} "
            f"noise={r['noise_scale']:<8.3g} wcss={r['wcss_noisy']:.1f}"
        )
        results.append(r)

    raw_points = debug_raw_points(df, results[0], dp_cfg)
    reference = _non_private_reference(results[-1])

    out = plot_kmeans_epsilon_sweep(
        results,
        output_dir=dp_cfg.get("output_dir", "output"),
        raw_points=raw_points,
        reference_centroids=reference,
    )
    print(f"\nSweep plot written to: {out}")
    if raw_points is not None:
        print("WARNING: image contains raw records (debug_plot_raw_points). Do not release.")
    return out


if __name__ == "__main__":
    main(sys.argv)
