"""
Weighted Lloyd k-means and grid-resolution selection for non-interactive DP clustering.

Nothing in this module is privacy-aware. It consumes an already-noised histogram
and is therefore pure post-processing: by the post-processing theorem it can run
for as many iterations and restarts as it likes without spending any epsilon.
All privacy logic lives in DP/queries/kmeans.py.

Grid-resolution selection balances two opposing errors:
  - quantization: records are rounded to their cell center, so error falls with m
  - noise:        every one of the m**d cells absorbs Laplace(0, sensitivity/eps),
                  so records-per-cell (N / m**d) falls as m grows

References:
  EUGkM  -- D. Su et al., "Differentially Private K-Means Clustering and a Hybrid
            Approach to Private Optimization", ACM TOPS 20(4), 2017.
  RUGNIK -- G. Muthukrishnan and A. Tandon, "On the Optimal Number of Grids for
            Differentially Private Non-Interactive K-Means Clustering", 2026.
"""

import numpy as np

from DP.DPError import DPError


# ----------------------------------------------------------------------
# Weighted Lloyd
# ----------------------------------------------------------------------


def weighted_lloyd(
    S,
    T,
    K: int,
    n_init: int = 10,
    max_iter: int = 30,
    tol: float = 1e-6,
    rng=None,
    init_centroids=None,
    record_trajectory: bool = False,
):
    """
    Weighted Lloyd k-means over grid cells.

    S : (d, M) cell centers (public geometry)
    T : (M,)   per-cell weights, typically noisy counts. May contain negative
               values: Laplace noise is signed, and a negative weight is the
               statistical counterweight to a positive one elsewhere.
    K : number of clusters
    init_centroids : optional sequence of (d, K) starting configurations. When
               given it replaces random initialization and fixes n_init to its
               length -- the benchmark in K-means/main.py needs identical starts
               across competing schemes for the comparison to be fair.

    record_trajectory : keep the centroid positions after every iteration of the
               winning restart, plus its WCSS per iteration. Every iteration runs
               on the already-released noisy histogram, so recording the path is
               still post-processing and costs no privacy budget.

    Restarts are scored with weights floored at zero so the objective stays
    non-negative and comparable across restarts even when T is signed.

    Returns {"centroids": (d, K), "wcss": float, "iterations": int, "converged": bool},
    plus "trajectory" / "wcss_history" / "shifts" when record_trajectory is set.
    """
    S = np.asarray(S, dtype=float)
    if S.ndim != 2:
        raise DPError("CONFIG_INVALID", f"S must be (d, M), got shape {S.shape}")

    d, M = S.shape
    T = np.asarray(T, dtype=float).reshape(-1)
    if T.shape[0] != M:
        raise DPError(
            "CONFIG_INVALID", f"Weight vector length {T.shape[0]} != cell count {M}"
        )

    K = int(K)
    if K < 1:
        raise DPError("CONFIG_INVALID", f"K must be >= 1, got {K}")
    if K > M:
        raise DPError(
            "CONFIG_INVALID",
            f"K={K} exceeds the {M} available grid cells; raise the grid resolution "
            f"or lower K",
        )
    if int(n_init) < 1 or int(max_iter) < 1:
        raise DPError("CONFIG_INVALID", "n_init and max_iter must both be >= 1")

    if rng is None:
        rng = np.random.default_rng()

    starts = None
    if init_centroids is not None:
        starts = [np.asarray(c, dtype=float) for c in init_centroids]
        if not starts:
            raise DPError("CONFIG_INVALID", "init_centroids must be a non-empty sequence")
        for c in starts:
            if c.shape != (d, K):
                raise DPError(
                    "CONFIG_INVALID",
                    f"Each init_centroids entry must be ({d}, {K}), got {c.shape}",
                )
        n_init = len(starts)

    # Scoring weights: floored so the objective cannot go negative.
    score_w = np.maximum(T, 0.0)
    S_sq = np.einsum("ij,ij->j", S, S)[None, :]  # (1, M)

    def _wcss_of(centroids):
        labels = _assign(S, S_sq, centroids)
        dist_sq = _sq_dists(S, S_sq, centroids)
        return float((score_w * dist_sq[labels, np.arange(M)]).sum())

    best = None
    for attempt in range(int(n_init)):
        if starts is not None:
            centroids = starts[attempt].copy()
        else:
            centroids = S[:, rng.permutation(M)[:K]].copy()
        iterations = 0
        converged = False

        # Iteration 0 is the initialization, before any assign/update runs.
        trajectory = [centroids.copy()] if record_trajectory else None
        wcss_history = [_wcss_of(centroids)] if record_trajectory else None
        shifts = [] if record_trajectory else None

        for _ in range(int(max_iter)):
            iterations += 1
            labels = _assign(S, S_sq, centroids)

            updated = np.zeros((d, K), dtype=float)
            for k in range(K):
                sel = labels == k
                w_sum = T[sel].sum() if sel.any() else 0.0
                if sel.any() and abs(w_sum) > tol:
                    updated[:, k] = (S[:, sel] * T[sel]).sum(axis=1) / w_sum
                else:
                    # Empty cluster, or weights that cancel to ~0 and would make the
                    # weighted mean explode. Restart this centroid from a random cell;
                    # cell centers are public, so this leaks nothing.
                    updated[:, k] = S[:, rng.integers(M)]

            shift = float(np.linalg.norm(updated - centroids))
            centroids = updated
            if record_trajectory:
                trajectory.append(centroids.copy())
                wcss_history.append(_wcss_of(centroids))
                shifts.append(shift)
            if shift < tol:
                converged = True
                break

        wcss = _wcss_of(centroids)

        if best is None or wcss < best["wcss"]:
            best = {
                "centroids": centroids,
                "wcss": wcss,
                "iterations": iterations,
                "converged": converged,
            }
            if record_trajectory:
                # Only the winning restart's path is kept; the others are discarded
                # along with their results.
                best["trajectory"] = trajectory
                best["wcss_history"] = wcss_history
                best["shifts"] = shifts

    return best


def _sq_dists(S, S_sq, centroids):
    """Squared euclidean distances, (K, M), via ||s||^2 + ||c||^2 - 2 c.s."""
    C_sq = np.einsum("ij,ij->j", centroids, centroids)[:, None]  # (K, 1)
    return np.maximum(C_sq + S_sq - 2.0 * (centroids.T @ S), 0.0)


def _assign(S, S_sq, centroids):
    return np.argmin(_sq_dists(S, S_sq, centroids), axis=0)


# ----------------------------------------------------------------------
# Grid-resolution selection
# ----------------------------------------------------------------------


def _validate_selection_args(n_public, eps, d, K=1):
    n_public = float(n_public)
    eps = float(eps)
    d = int(d)
    K = int(K)
    if n_public <= 0:
        raise DPError("CONFIG_INVALID", "n_public must be > 0 for grid selection")
    if eps <= 0:
        raise DPError("CONFIG_INVALID", "epsilon must be > 0 for grid selection")
    if d < 1:
        raise DPError("CONFIG_INVALID", "d must be >= 1 for grid selection")
    if K < 1:
        raise DPError("CONFIG_INVALID", "K must be >= 1 for grid selection")
    return n_public, eps, d, K


def select_m_eugkm(n_public, eps, d) -> int:
    """EUGkM grid resolution: m = round((N * eps / 10) ** (2 / (2 + d))), floored at 1."""
    n_public, eps, d, _ = _validate_selection_args(n_public, eps, d)
    return max(int(np.round((n_public * eps / 10.0) ** (2.0 / (2.0 + d)))), 1)


def _rugnik_xi(m, eta, gam, K, d):
    """
    Stationarity condition whose positive root is the RUGNIK optimum.

    xi(0) < 0 and xi' is monotonically increasing, so xi dips then rises and has
    exactly one positive root -- which is what makes plain bisection safe here.
    """
    return (
        m ** (d / 2.0 + 2.0)
        - eta * gam * K ** (1.0 / d) * m
        - eta * (1.0 - gam) * K ** (2.0 / d)
    )


def _rugnik_obj(m, n_public, eps, K, d):
    """Expected-error objective used to pick between floor(root) and ceil(root)."""
    return (
        n_public / (3.0 * m**2)
        + 2.0 * np.sqrt(n_public / 3.0) / (m * K ** (1.0 / d))
        + np.sqrt(2.0) * m ** (d / 2.0) / (eps * K ** (2.0 / d))
    )


def _rugnik_root(eta, gam, K, d, max_upper=1e9, iterations=200) -> float:
    """
    Bracket-double then bisect for the unique positive root of _rugnik_xi.

    Replaces scipy.optimize.root_scalar(method="brentq"): it removes scipy from
    the dependency set entirely, and removes brentq's failure mode of raising when
    the supplied bracket does not straddle a sign change.
    """
    upper = 1.0
    while _rugnik_xi(upper, eta, gam, K, d) <= 0.0:
        upper *= 2.0
        if upper > max_upper:
            raise DPError(
                "GRID_SELECTION_FAILED",
                f"Could not bracket the RUGNIK root below m={max_upper:g}",
            )

    lower = 0.0
    for _ in range(int(iterations)):
        mid = 0.5 * (lower + upper)
        if _rugnik_xi(mid, eta, gam, K, d) < 0.0:
            lower = mid
        else:
            upper = mid
    return 0.5 * (lower + upper)


def select_m_rugnik(n_public, eps, d, K) -> int:
    """
    RUGNIK grid resolution: the error-minimizing m, which unlike EUGkM also
    accounts for K. Floored at 1.
    """
    n_public, eps, d, K = _validate_selection_args(n_public, eps, d, K)

    gam = 1.0 / (1.0 + np.sqrt(n_public / 3.0))
    eta = (eps / d) * np.sqrt(8.0 * n_public / 3.0) / gam

    root = _rugnik_root(eta, gam, K, d)

    candidates = {max(int(np.floor(root)), 1), max(int(np.ceil(root)), 1)}
    return min(candidates, key=lambda m: _rugnik_obj(float(m), n_public, eps, K, d))


def select_grid_m(method: str, n_public, eps, d, K):
    """
    Dispatch to a named selection strategy. Returns (m, method_used).

    "rugnik" | "eugkm" | an explicit integer-valued method is handled by the caller.
    """
    key = str(method).strip().lower()
    if key == "rugnik":
        return select_m_rugnik(n_public, eps, d, K), "rugnik"
    if key == "eugkm":
        return select_m_eugkm(n_public, eps, d), "eugkm"
    raise DPError(
        "CONFIG_INVALID",
        f"Unknown grid_method '{method}'. Use 'rugnik', 'eugkm', or set 'm' explicitly.",
    )
