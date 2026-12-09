"""
Non-interactive differentially private k-means.

The mechanism is the existing histogram mechanism, generalized from 1-D bins to a
d-dimensional grid:

    grid the public domain -> count records per cell -> add Laplace noise -> STOP.

Everything after the noise step -- weighted Lloyd, mapping centroids back to
original units, scoring WCSS -- is post-processing of that single release, and by
the post-processing theorem costs no additional epsilon. That is the entire reason
this is affordable: an interactive DP k-means noises every Lloyd update, so 30
iterations x 10 restarts would split epsilon 300 ways.

Sensitivity:
  item level -- one record occupies exactly one cell and moves it by +/-1, so the
                L1 sensitivity of the grid is 1.0 regardless of m, d or K.
  user level -- one user's contribution vector is L1-clipped to radius C by the
                same index-i rule used by user_level_histogram, so the aggregate
                shifts by at most C in either direction: sensitivity 2C.

References: see DP/utils/kmeans_core.py.
"""

import math

import numpy as np
import pandas as pd

from DP.DPError import DPError
from DP.utils.grid import (
    assert_grid_budget,
    cell_indices,
    counts_from_indices,
    denormalize_from_cube,
    grid_centers,
    normalize_to_cube,
    resolve_bounds_arrays,
    weighted_counts_from_indices,
)
from DP.utils.kmeans_core import select_grid_m, weighted_lloyd

DEFAULT_MAX_CELLS = 1_000_000
DEFAULT_N_INIT = 10
DEFAULT_MAX_ITER = 30
DEFAULT_GRID_METHOD = "rugnik"

# Below this many expected records per cell, Laplace noise starts to dominate the
# signal and flooring negatives at zero injects meaningful spurious mass.
SPARSE_GRID_RECORDS_PER_CELL = 5.0


def _require_attributes(df: pd.DataFrame, dp_cfg: dict):
    attrs = dp_cfg.get("attributes")
    if attrs is None:
        single = dp_cfg.get("attribute")
        if single is not None:
            attrs = [single]
    if not isinstance(attrs, list) or not attrs:
        raise DPError(
            "CONFIG_INVALID",
            "kmeans requires 'attributes' as a non-empty list of numeric column names",
        )
    attrs = [str(a) for a in attrs]

    missing = [a for a in attrs if a not in df.columns]
    if missing:
        raise DPError("CONFIG_INVALID", f"Attributes not found in data: {missing}")

    duplicates = sorted({a for a in attrs if attrs.count(a) > 1})
    if duplicates:
        raise DPError(
            "CONFIG_INVALID", f"Duplicate attributes in 'attributes': {duplicates}"
        )
    return attrs


def _prepare_matrix(df: pd.DataFrame, dp_cfg: dict, extra_keep_col=None):
    """
    Select the clustering attributes, coerce them to numeric, and drop rows that
    cannot be used. Returns (X, attrs, lo, hi, kept_df, rows_dropped).

    Rows are dropped rather than imputed: a NaN cast to int becomes INT64_MIN and
    would either crash indexing or silently corrupt an unrelated cell.
    """
    attrs = _require_attributes(df, dp_cfg)

    cols = list(attrs)
    if extra_keep_col is not None and extra_keep_col not in cols:
        cols.append(extra_keep_col)

    working = df[cols].copy()
    non_numeric = []
    for a in attrs:
        working[a] = pd.to_numeric(working[a], errors="coerce")
        working.loc[~np.isfinite(working[a].astype(float)), a] = np.nan
        if working[a].isna().all():
            non_numeric.append(a)

    # A wholly uncoercible column is a config mistake, not empty data. Reporting it
    # as EMPTY_DATA sends the caller looking at their rows instead of their column
    # choice.
    if non_numeric:
        raise DPError(
            "CONFIG_INVALID",
            f"kmeans requires numeric attributes; these hold no numeric values: "
            f"{non_numeric}",
        )

    before = len(working)
    working = working.dropna(subset=cols if extra_keep_col else attrs)
    rows_dropped = before - len(working)

    if working.empty:
        raise DPError(
            "EMPTY_DATA",
            f"No usable rows remain for attributes {attrs} after dropping "
            f"non-numeric/missing values",
        )

    lo, hi = resolve_bounds_arrays(dp_cfg, attrs)
    X = working[attrs].to_numpy(dtype=float).T  # (d, N)
    return X, attrs, lo, hi, working, rows_dropped


def _resolve_grid(dp_cfg: dict, level: str, d: int, K: int, epsilon: float):
    """
    Decide the grid resolution m. Returns (m, method, n_public_used).

    An explicit "m" always wins. Otherwise the EUGkM/RUGNIK formula is used, which
    requires a *public* row count: both formulas consume N, and m is visible in the
    output, so deriving it from len(df) would leak the true row count.

    User level demands an explicit m. Both formulas were derived against item-level
    sensitivity 1; under user-level sensitivity 2C the noise per cell is 2C times
    larger, so the formula's chosen m is far too fine and the result is noise.
    """
    if "m" in dp_cfg and dp_cfg["m"] is not None:
        try:
            m = int(dp_cfg["m"])
        except Exception as exc:
            raise DPError("CONFIG_INVALID", "'m' must be an integer") from exc
        if m < 1:
            raise DPError("CONFIG_INVALID", f"'m' must be >= 1, got {m}")
        return m, "explicit", None

    if level == "user":
        raise DPError(
            "CONFIG_INVALID",
            "User-level kmeans requires an explicit 'm' (grid cells per dimension). "
            "The EUGkM/RUGNIK formulas assume item-level sensitivity 1; under "
            "user-level sensitivity 2C they select a grid far too fine to survive "
            "the noise. Start coarse, for example m=4.",
        )

    if "n_public" not in dp_cfg:
        raise DPError(
            "CONFIG_INVALID",
            "kmeans requires 'n_public' (a public row count or upper bound) when 'm' "
            "is not given explicitly, because the grid-size formula consumes N and "
            "m is disclosed in the result.",
        )
    try:
        n_public = float(dp_cfg["n_public"])
    except Exception as exc:
        raise DPError("CONFIG_INVALID", "'n_public' must be numeric") from exc

    method = dp_cfg.get("grid_method", DEFAULT_GRID_METHOD)
    m, method_used = select_grid_m(method, n_public, epsilon, d, K)
    return m, method_used, n_public


def _read_common_params(dp_cfg: dict, n_cells: int):
    try:
        epsilon = float(dp_cfg["epsilon"])
    except Exception as exc:
        raise DPError("CONFIG_INVALID", "kmeans requires numeric 'epsilon'") from exc
    if epsilon <= 0:
        raise DPError("CONFIG_INVALID", "epsilon must be > 0")

    if "K" not in dp_cfg:
        raise DPError("CONFIG_INVALID", "kmeans requires 'K' (number of clusters)")
    try:
        K = int(dp_cfg["K"])
    except Exception as exc:
        raise DPError("CONFIG_INVALID", "'K' must be an integer") from exc
    if K < 1:
        raise DPError("CONFIG_INVALID", f"'K' must be >= 1, got {K}")

    n_init = int(dp_cfg.get("n_init", DEFAULT_N_INIT))
    max_iter = int(dp_cfg.get("max_iter", DEFAULT_MAX_ITER))

    policy = str(dp_cfg.get("negative_weight_policy", "floor")).strip().lower()
    if policy not in {"floor", "keep"}:
        raise DPError(
            "CONFIG_INVALID",
            "negative_weight_policy must be 'floor' or 'keep'",
        )
    return epsilon, K, n_init, max_iter, policy


def _apply_noise(true_hist, scale: float, policy: str, rng):
    """
    The DP release. Fresh independent Laplace noise per cell, then the negative
    weight policy.

    'floor' matches the rest of this engine and keeps weighted means inside the
    convex hull of the grid. It does inject spurious mass (each empty cell
    contributes scale/2 in expectation), which only matters once records-per-cell
    approaches the noise scale -- hence the sparse-grid warning.
    'keep' preserves the zero-mean property of the noise at the cost of centroids
    that may leave the domain box.
    """
    noisy = np.asarray(true_hist, dtype=float) + rng.laplace(0.0, scale, size=len(true_hist))
    if policy == "floor":
        noisy = np.maximum(noisy, 0.0)
    return noisy


def _grid_warnings(n_records: float, n_cells: int, scale: float, policy: str):
    warnings = []
    per_cell = float(n_records) / float(n_cells) if n_cells else 0.0
    if per_cell < SPARSE_GRID_RECORDS_PER_CELL:
        warnings.append(
            f"Sparse grid: ~{per_cell:.2f} records per cell across {n_cells} cells "
            f"against noise scale {scale:.3g}. Centroids will be dominated by noise; "
            f"reduce 'm' or the number of attributes."
        )
    if policy == "floor" and per_cell < SPARSE_GRID_RECORDS_PER_CELL:
        warnings.append(
            f"negative_weight_policy='floor' on a sparse grid injects roughly "
            f"{0.5 * scale * n_cells:.0f} units of spurious mass; consider 'keep'."
        )
    return warnings


def _finalize(
    *,
    S,
    noisy_hist,
    true_hist,
    K,
    n_init,
    max_iter,
    rng,
    lo,
    hi,
    attrs,
    epsilon,
    sensitivity,
    scale,
    m,
    method,
    n_public,
    d,
    n_cells,
    rows_used,
    rows_dropped,
    policy,
    warnings,
    dp_cfg,
    privacy_level,
    extra=None,
):
    """Run the post-processing half and assemble the result payload."""
    fit = weighted_lloyd(
        S, noisy_hist, K, n_init=n_init, max_iter=max_iter, rng=rng,
        record_trajectory=True,
    )
    centroids_cube = fit["centroids"]

    # Cluster mass, measured on the released (noisy) histogram only.
    S_sq = np.einsum("ij,ij->j", S, S)[None, :]
    C_sq = np.einsum("ij,ij->j", centroids_cube, centroids_cube)[:, None]
    dist_sq = np.maximum(C_sq + S_sq - 2.0 * (centroids_cube.T @ S), 0.0)
    labels = np.argmin(dist_sq, axis=0)
    weights_for_mass = np.maximum(noisy_hist, 0.0)
    mass = [float(weights_for_mass[labels == k].sum()) for k in range(K)]
    cells_per_cluster = [int((labels == k).sum()) for k in range(K)]

    centroids = denormalize_from_cube(centroids_cube, lo, hi).T  # (K, d)

    # Stable, readable ordering. Reorder mass/cell counts to match.
    order = np.lexsort(tuple(centroids[:, j] for j in range(centroids.shape[1] - 1, -1, -1)))
    centroids = centroids[order]
    mass = [mass[i] for i in order]
    cells_per_cluster = [cells_per_cluster[i] for i in order]

    result = {
        "query": "kmeans",
        "privacy_level": privacy_level,
        "attributes": list(attrs),
        "epsilon": float(epsilon),
        "sensitivity": float(sensitivity),
        "noise_scale": float(scale),
        "clipping": {
            a: {"min_value": float(lo[i]), "max_value": float(hi[i])}
            for i, a in enumerate(attrs)
        },
        "K": int(K),
        "d": int(d),
        "grid": {
            "m": int(m),
            "cells": int(n_cells),
            "method": method,
            "n_public": None if n_public is None else float(n_public),
        },
        "centroids": [[float(v) for v in row] for row in centroids],
        "cluster_weights": [float(v) for v in mass],
        "cluster_cell_counts": cells_per_cluster,
        "wcss_noisy": float(fit["wcss"]),
        "iterations": int(fit["iterations"]),
        "converged": bool(fit["converged"]),
        "wcss_by_iteration": [float(v) for v in fit.get("wcss_history", [])],
        "negative_weight_policy": policy,
        "rows_used": int(rows_used),
        "rows_dropped": int(rows_dropped),
        "n_init": int(n_init),
        "max_iter": int(max_iter),
    }
    if extra:
        result.update(extra)
    if warnings:
        result["warnings"] = warnings

    # Plot payload. The noisy histogram IS the DP release and the grid centers are
    # public geometry derived from the declared bounds, so neither is raw data and
    # neither needs gating -- drawing them reveals nothing the centroids did not
    # already come from. The pipeline pops this key after plotting so it never
    # bloats the emitted JSON (m**d can be tens of thousands of cells).
    result["_plot_data"] = {
        "noisy_histogram": [float(v) for v in noisy_hist],
        "grid_centers": [[float(v) for v in row] for row in S.T],
        # Lloyd's path, mapped to original units. Derived purely from the released
        # histogram and public grid geometry, so it is post-processing like the
        # centroids themselves.
        "trajectory": [
            [[float(v) for v in row] for row in denormalize_from_cube(step, lo, hi).T]
            for step in fit.get("trajectory", [])
        ],
        "wcss_history": [float(v) for v in fit.get("wcss_history", [])],
    }

    # true_histogram is the genuinely sensitive one: an m**d-cell picture of the
    # actual records. Opt-in only; releasing it would void the guarantee.
    if bool(dp_cfg.get("include_diagnostics", False)):
        result["diagnostics"] = {
            "true_histogram": [float(v) for v in true_hist],
            "noisy_histogram": [float(v) for v in noisy_hist],
            "grid_centers": [[float(v) for v in row] for row in S.T],
        }
    return result


def item_level_kmeans(df: pd.DataFrame, dp_cfg: dict) -> dict:
    """
    Item-level DP k-means. Sensitivity 1.0: one record moves exactly one cell by 1.
    """
    X, attrs, lo, hi, _, rows_dropped = _prepare_matrix(df, dp_cfg)
    d, n_records = X.shape

    epsilon, K, n_init, max_iter, policy = _read_common_params(dp_cfg, 0)
    m, method, n_public = _resolve_grid(dp_cfg, "item", d, K, epsilon)
    max_cells = int(dp_cfg.get("max_cells", DEFAULT_MAX_CELLS))
    n_cells = assert_grid_budget(m, d, max_cells=max_cells)

    Y = normalize_to_cube(X, lo, hi)
    idx = cell_indices(Y, m)
    true_hist = counts_from_indices(idx, m, d).astype(float)  # last raw-data read
    S = grid_centers(m, d)

    sensitivity = 1.0
    scale = sensitivity / epsilon
    rng = np.random.default_rng(dp_cfg.get("seed"))
    noisy_hist = _apply_noise(true_hist, scale, policy, rng)

    return _finalize(
        S=S,
        noisy_hist=noisy_hist,
        true_hist=true_hist,
        K=K,
        n_init=n_init,
        max_iter=max_iter,
        rng=rng,
        lo=lo,
        hi=hi,
        attrs=attrs,
        epsilon=epsilon,
        sensitivity=sensitivity,
        scale=scale,
        m=m,
        method=method,
        n_public=n_public,
        d=d,
        n_cells=n_cells,
        rows_used=int(n_records),
        rows_dropped=rows_dropped,
        policy=policy,
        warnings=_grid_warnings(n_records, n_cells, scale, policy),
        dp_cfg=dp_cfg,
        privacy_level="item",
    )


def user_level_kmeans(df: pd.DataFrame, dp_cfg: dict, user_col: str) -> dict:
    """
    User-level DP k-means. Sensitivity 2C via index-i L1 clipping of each user's
    contribution vector, matching user_level_histogram with k = m**d.
    """
    X, attrs, lo, hi, kept, rows_dropped = _prepare_matrix(
        df, dp_cfg, extra_keep_col=user_col
    )
    d, n_records = X.shape

    epsilon, K, n_init, max_iter, policy = _read_common_params(dp_cfg, 0)
    m, method, n_public = _resolve_grid(dp_cfg, "user", d, K, epsilon)
    max_cells = int(dp_cfg.get("max_cells", DEFAULT_MAX_CELLS))
    n_cells = assert_grid_budget(m, d, max_cells=max_cells)

    Y = normalize_to_cube(X, lo, hi)
    idx = cell_indices(Y, m)

    # Per-user totals. Each user's contribution vector is scaled by one factor, so
    # the clipped aggregate is accumulable per record -- no (n_users, m**d) matrix.
    codes, uniques = pd.factorize(kept[user_col], sort=False)
    n_users = len(uniques)
    if n_users == 0:
        raise DPError("EMPTY_DATA", "No users found after grouping")
    totals = np.bincount(codes, minlength=n_users).astype(float)

    # index-i clipping threshold: the contribution of the i*-th busiest user.
    index_i = min(int(math.ceil((2.0 * n_cells) / epsilon)), n_users)
    sorted_totals = np.sort(totals)[::-1]
    clip_threshold = float(sorted_totals[index_i - 1])
    if clip_threshold <= 0:
        raise DPError("EMPTY_DATA", "Clipping threshold resolved to 0 contributions")

    per_user_scale = np.minimum(1.0, clip_threshold / totals)
    row_weights = per_user_scale[codes]
    true_hist = weighted_counts_from_indices(idx, row_weights, m, d)  # last raw read
    S = grid_centers(m, d)

    sensitivity = 2.0 * clip_threshold
    scale = sensitivity / epsilon
    rng = np.random.default_rng(dp_cfg.get("seed"))
    noisy_hist = _apply_noise(true_hist, scale, policy, rng)

    warnings = _grid_warnings(float(true_hist.sum()), n_cells, scale, policy)
    if index_i >= n_users:
        warnings.append(
            f"index_i saturated at n_users={n_users} (2*cells/epsilon = "
            f"{math.ceil((2.0 * n_cells) / epsilon)}), so C collapsed to the least "
            f"active user's {clip_threshold:.0f} contributions. Lower 'm' to raise C."
        )

    return _finalize(
        S=S,
        noisy_hist=noisy_hist,
        true_hist=true_hist,
        K=K,
        n_init=n_init,
        max_iter=max_iter,
        rng=rng,
        lo=lo,
        hi=hi,
        attrs=attrs,
        epsilon=epsilon,
        sensitivity=sensitivity,
        scale=scale,
        m=m,
        method=method,
        n_public=n_public,
        d=d,
        n_cells=n_cells,
        rows_used=int(n_records),
        rows_dropped=rows_dropped,
        policy=policy,
        warnings=warnings,
        dp_cfg=dp_cfg,
        privacy_level="user",
        extra={
            "user_column": user_col,
            "n_users": int(n_users),
            "clip_threshold": clip_threshold,
            "index_i": int(index_i),
            "clipped_total_contributions": float(true_hist.sum()),
        },
    )
