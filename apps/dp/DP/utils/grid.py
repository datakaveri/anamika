"""
Grid discretization utilities for non-interactive DP clustering.

The grid is pure geometry derived from *public* config bounds: it must never be
built from data-derived min/max, since the boundaries would then leak the extreme
records. Only counts_from_indices() touches record values, and it is the single
raw-data read of the whole k-means query.

Flat cell ordering is C-order (row-major) throughout, so grid_centers() column j
corresponds to counts_from_indices() element j.
"""

import numpy as np

from DP.DPError import DPError


def resolve_bounds_arrays(dp_cfg: dict, attrs: list):
    """
    Resolve per-attribute numeric bounds into (lo, hi) arrays of length d.

    Accepts either:
      1) {"bounds": {"Age": {"min": 18, "max": 80}, ...}}
      2) {"bounds": {"Age": [18, 80], ...}}

    Per-attribute bounds are required rather than a single global pair: k-means
    dimensions routinely differ in scale by orders of magnitude, and one shared
    bound collapses the narrow dimension into a single cell.
    """
    bounds = dp_cfg.get("bounds")
    if not isinstance(bounds, dict) or not bounds:
        raise DPError(
            "CONFIG_INVALID",
            "kmeans requires 'bounds' as an object mapping each attribute to min/max",
        )

    lo = np.empty(len(attrs), dtype=float)
    hi = np.empty(len(attrs), dtype=float)

    for i, attr in enumerate(attrs):
        spec = bounds.get(attr)
        if spec is None:
            raise DPError("CONFIG_INVALID", f"Missing bounds for attribute '{attr}'")

        if isinstance(spec, dict):
            if "min" in spec and "max" in spec:
                lo_v, hi_v = spec["min"], spec["max"]
            elif "min_value" in spec and "max_value" in spec:
                lo_v, hi_v = spec["min_value"], spec["max_value"]
            else:
                raise DPError(
                    "CONFIG_INVALID",
                    f"bounds['{attr}'] needs min/max (or min_value/max_value)",
                )
        elif isinstance(spec, (list, tuple)) and len(spec) == 2:
            lo_v, hi_v = spec[0], spec[1]
        else:
            raise DPError(
                "CONFIG_INVALID",
                f"bounds['{attr}'] must be an object with min/max or a [min, max] pair",
            )

        try:
            lo[i] = float(lo_v)
            hi[i] = float(hi_v)
        except Exception as exc:
            raise DPError(
                "CONFIG_INVALID", f"bounds['{attr}'] min/max must be numeric"
            ) from exc

        if not np.isfinite(lo[i]) or not np.isfinite(hi[i]):
            raise DPError("CONFIG_INVALID", f"bounds['{attr}'] must be finite")
        if hi[i] <= lo[i]:
            raise DPError("CONFIG_INVALID", f"bounds['{attr}'] requires max > min")

    return lo, hi


def normalize_to_cube(X, lo, hi):
    """
    Map X (d, N) in original units into [-1, 1]^d, one dimension at a time.

    Values outside [lo_j, hi_j] are clipped to the boundary. That clip is what
    bounds a single record's contribution to exactly one cell, so it is a
    privacy-relevant step, not just hygiene.
    """
    X = np.asarray(X, dtype=float)
    if X.ndim != 2:
        raise DPError("CONFIG_INVALID", f"Expected a (d, N) matrix, got shape {X.shape}")

    lo = np.asarray(lo, dtype=float).reshape(-1, 1)
    hi = np.asarray(hi, dtype=float).reshape(-1, 1)
    if lo.shape[0] != X.shape[0] or hi.shape[0] != X.shape[0]:
        raise DPError(
            "CONFIG_INVALID",
            f"bounds length {lo.shape[0]} does not match dimension count {X.shape[0]}",
        )
    if np.any(hi <= lo):
        raise DPError("CONFIG_INVALID", "Every dimension requires max > min")

    return 2.0 * (np.clip(X, lo, hi) - lo) / (hi - lo) - 1.0


def denormalize_from_cube(Y, lo, hi):
    """Inverse of normalize_to_cube (exact for in-range inputs)."""
    Y = np.asarray(Y, dtype=float)
    lo = np.asarray(lo, dtype=float).reshape(-1, 1)
    hi = np.asarray(hi, dtype=float).reshape(-1, 1)
    return (Y + 1.0) / 2.0 * (hi - lo) + lo


def assert_grid_budget(m: int, d: int, max_cells: int = 1_000_000) -> int:
    """
    Reject grids whose cell count would exhaust memory, and return the count.

    m**d grows explosively: m=10, d=10 is 1e10 cells. grid_centers() allocates a
    dense (d, m**d) array, so this has to be checked before anything is built.
    """
    m = int(m)
    d = int(d)
    if m < 1:
        raise DPError("CONFIG_INVALID", f"Grid resolution m must be >= 1, got {m}")
    if d < 1:
        raise DPError("CONFIG_INVALID", f"Dimension count d must be >= 1, got {d}")

    n_cells = m**d
    if n_cells > int(max_cells):
        raise DPError(
            "GRID_TOO_LARGE",
            f"Grid of m={m} over d={d} dimensions needs {n_cells} cells, "
            f"exceeding max_cells={int(max_cells)}. Reduce attributes, or lower m.",
        )
    return n_cells


def grid_centers(m: int, d: int):
    """
    Centers of every cell of a uniform m-per-dimension grid over [-1, 1]^d.

    Returns (d, m**d) in C-order. Cell width is 2/m, so centers sit 1/m inside
    each lower edge. These coordinates are public: they depend only on m, d and
    the declared bounds.
    """
    m = int(m)
    d = int(d)
    edges = np.linspace(-1.0, 1.0, m + 1)
    s = edges[:-1] + 1.0 / m
    mesh = np.meshgrid(*([s] * d), indexing="ij")
    return np.stack(mesh, axis=0).reshape(d, -1)


def cell_indices(Y, m: int):
    """
    Per-dimension cell index for each point of Y (d, N) in [-1, 1]^d.

    Clamped at BOTH ends. Without the lower clamp a point below -1 yields a
    negative index, and np.add.at() then wraps around and increments an unrelated
    cell -- silently corrupting a different part of the histogram.
    """
    Y = np.asarray(Y, dtype=float)
    if Y.ndim != 2:
        raise DPError("CONFIG_INVALID", f"Expected a (d, N) matrix, got shape {Y.shape}")
    if not np.all(np.isfinite(Y)):
        raise DPError(
            "INVALID_DATA",
            "Non-finite value reached cell_indices; drop NaN/inf rows before gridding",
        )

    m = int(m)
    unit = 0.5 * (Y + 1.0)  # [-1, 1] -> [0, 1]
    return np.clip((unit * m).astype(np.int64), 0, m - 1)


def flat_cell_index(idx, m: int, d: int):
    """
    Collapse per-dimension indices (d, N) into flat C-order cell ids (N,).

    C-order is what keeps this consistent with grid_centers(), whose columns are
    produced by the same reshape convention.
    """
    idx = np.asarray(idx)
    m = int(m)
    d = int(d)
    if idx.shape[0] != d:
        raise DPError(
            "CONFIG_INVALID",
            f"Index array has {idx.shape[0]} dimensions, expected d={d}",
        )
    return np.ravel_multi_index(tuple(idx), tuple([m] * d))


def counts_from_indices(idx, m: int, d: int):
    """
    Accumulate per-cell record counts into a flat (m**d,) vector.

    This is the only function here that reads record values, and its output is
    the sole quantity the DP mechanism protects. One record lands in exactly one
    cell, which is why the L1 sensitivity of the result is 1 regardless of m or d.
    """
    m = int(m)
    d = int(d)
    flat = flat_cell_index(idx, m, d)
    return np.bincount(flat, minlength=m**d).astype(np.int64)


def weighted_counts_from_indices(idx, weights, m: int, d: int):
    """
    Per-cell sum of per-record weights, as a flat (m**d,) float vector.

    User-level clipping scales each user's whole contribution vector by a single
    factor, so the clipped aggregate can be accumulated one record at a time with
    that user's factor as the record's weight. That identity is what lets the
    user-level path avoid ever materializing an (n_users, m**d) matrix, which at
    50k users and 2704 cells would be ~1 GB.
    """
    m = int(m)
    d = int(d)
    flat = flat_cell_index(idx, m, d)
    weights = np.asarray(weights, dtype=float).reshape(-1)
    if weights.shape[0] != flat.shape[0]:
        raise DPError(
            "CONFIG_INVALID",
            f"Weight count {weights.shape[0]} != record count {flat.shape[0]}",
        )
    return np.bincount(flat, weights=weights, minlength=m**d).astype(float)


def discretize(Y, m: int, max_cells: int = 1_000_000):
    """
    Convenience wrapper: Y (d, N) in [-1, 1]^d -> (S, T).

    S is (d, m**d) public cell centers; T is (m**d,) true counts summing to N.
    """
    Y = np.asarray(Y, dtype=float)
    d = Y.shape[0]
    assert_grid_budget(m, d, max_cells=max_cells)
    idx = cell_indices(Y, m)
    return grid_centers(m, d), counts_from_indices(idx, m, d)
