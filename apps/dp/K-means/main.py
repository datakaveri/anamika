import os
os.environ["OMP_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"
os.environ["OPENBLAS_NUM_THREADS"] = "1"


import time
import argparse
import sys
import warnings

import numpy as np
from scipy.special import erfcinv
from scipy.spatial.distance import cdist

from sklearn.cluster import KMeans
from sklearn.exceptions import ConvergenceWarning

warnings.filterwarnings("ignore", category=ConvergenceWarning)


"""
Shared grid / weighted-Lloyd kernel, also used by the DP query engine
(DP/queries/kmeans.py). Both consume the same code so the published RUGNIK numbers
and the pipeline's output can never drift apart; tests/test_unit_kmeans_parity.py
pins the equivalence.

Grid-size selection no longer needs scipy.optimize.root_scalar: xi has exactly one
positive root, so DP/utils/kmeans_core bisects for it directly.
"""
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from DP.utils.grid import (
    denormalize_from_cube,
    discretize as _grid_discretize,
    normalize_to_cube,
)
from DP.utils.kmeans_core import select_m_eugkm, select_m_rugnik, weighted_lloyd


"""
Implementation of DP K-means clustering in IBM's diffprivlib
Refs: 
    N. Holohan, S. Braghin, P. Mac Aonghusa, and K. Levacher, “Diffprivlib: The IBM differential privacy library,” 2019, arXiv:1907.02444.
"""
from diffprivlib.models import KMeans as IBMKMeans


"""
Implementation of Google's Coreset-based Clustering
Refs: 
    https://research.google/blog/practical-differentially-private-clustering/
    https://github.com/google/differential-privacy/blob/main/learning/clustering/README.md
"""
if not os.path.exists("differential-privacy"):
    os.system("git clone https://github.com/google/differential-privacy.git")
sys.path.append("differential-privacy/learning")

from clustering import clustering_algorithm
from clustering import clustering_params


# ============================================================
# Utility functions
# ============================================================


def laprnd(shape, a=0.0, b=1.0):
    """
    Laplace(a, b) samples using inverse transform
    """
    u = np.random.rand(*shape) - 0.5
    return a - b * np.sign(u) * np.log(1 - 2 * np.abs(u))


def qfuncinv(p):
    return np.sqrt(2) * erfcinv(2 * p)


def generate_clustered_data(d, r, K, N, alpha=1e-4, max_trials=20):
    flag = False
    N_trials = 0

    while not flag:
        if N_trials >= max_trials:
            raise RuntimeError("Data could not be generated within max_trials")

        mu0, a = get_cluster_centroids(d, r, K)

        labels = np.random.randint(0, K, size=N)

        X = mu0[:, labels] + a / qfuncinv(0.5 * alpha) * np.random.randn(d, N)

        flag = np.max(np.abs(X)) <= r
        N_trials += 1

    mu = np.array([X[:, labels == k].mean(axis=1) for k in range(K)]).T
    return X, labels, mu


def get_cluster_centroids(d, r, K, max_trials=None, tol=None, max_bisections=1000):

    if tol is None:
        tol = r / 50
    if max_trials is None:
        max_trials = 10 * K

    a_l = 0
    a_u = r * np.sqrt(d)

    for _ in range(max_bisections):

        if a_u - a_l <= tol:
            break

        a_m = (a_l + a_u) / 2

        N_trials, C_tmp = try_generate_centroids(d, r, K, a_m, max_trials)

        if N_trials <= max_trials:
            a_l = a_m
            C = C_tmp
        else:
            a_u = a_m

    return C, a_l


def try_generate_centroids(d, r, K, a, max_trials):

    C = np.full((d, K), np.nan)

    N_trials = 0

    for kk in range(K):

        flag = False

        while not flag:

            N_trials += 1

            if N_trials > max_trials:
                return N_trials, C

            c_k = r * (2 * np.random.rand(d, 1) - 1)

            cond1 = np.max(np.abs(c_k)) <= r - a

            cond2 = True
            if kk > 0:
                cond2 = np.all(np.linalg.norm(c_k - C[:, :kk], axis=0) >= 2 * a)

            if cond1 and cond2:
                C[:, kk] = c_k.ravel()
                flag = True

    return N_trials, C


def discretize(X, r, m):
    """
    X: (d, N) in [-r, r]^d
    m: bins per dimension
    returns: S (d, m^d), T (m^d,)

    Delegates to DP/utils/grid.py, which grids [-1, 1]^d; centers are mapped back
    into [-r, r]^d so the rest of this script is unchanged. Output is bit-identical
    to the previous local implementation for in-domain data.

    One behavioural difference, deliberate: points outside [-r, r]^d are now clamped
    to the boundary. The old code produced a negative bin index for them, and
    np.add.at then wrapped around and incremented an unrelated cell. That never
    triggered here because generate_clustered_data() rejects until max|X| <= r, but
    it silently corrupted the histogram for any other data source.
    """
    d = X.shape[0]
    lo = np.full(d, -float(r))
    hi = np.full(d, float(r))
    S_cube, T = _grid_discretize(normalize_to_cube(X, lo, hi), m)
    return denormalize_from_cube(S_cube, lo, hi), T


def kmeans_quantized(S, T, K, init_centroids=None, Max_iter_kMeans=100, tol=1e-6, seed=None):
    """
    Weighted K-means on quantized data

    Parameters:
    S : (d, M) array of bin centers
    T : (M,) weights (counts)
    K : number of clusters
    init_centroids : (d, K) initial centroids (optional)
    Max_iter_kMeans : max iterations
    tol : convergence tolerance
    seed : random seed (optional)

    Returns:
    C : (d, K) centroids

    Delegates to DP/utils/kmeans_core.weighted_lloyd, which is the same weighted
    Lloyd iteration the DP query engine uses. Signature preserved so the loops
    below are unchanged.

    Two deliberate differences from the previous local implementation:
      - `seed` now creates a local Generator instead of calling np.random.seed().
        Reseeding the global RNG from a helper silently perturbs every other
        consumer's draws, including the Laplace noise sampled elsewhere.
      - the weighted mean is guarded against a weight sum of ~0, which noisy
        counts can produce and which previously divided by zero.
    """
    rng = np.random.default_rng(seed)
    starts = None
    if init_centroids is not None:
        starts = [np.asarray(init_centroids, dtype=float)]

    return weighted_lloyd(
        S, T, K,
        n_init=1,
        max_iter=Max_iter_kMeans,
        tol=tol,
        rng=rng,
        init_centroids=starts,
    )["centroids"]


# ============================================================
# Main
# ============================================================


if __name__ == "__main__":
    
    parser = argparse.ArgumentParser(
        description='Performance comparison of differentially private K-means clustering schemes')
    parser.add_argument('--d', default=2, type=int, 
                        help='dimensions')
    parser.add_argument('--N', default=100, type=int, 
                        help='dataset size')
    parser.add_argument('--K', default=2, type=int, 
                        help='Number of clusters')
    parser.add_argument('--r', default=1.0, type=float, 
                        help='Bound on the data')
    parser.add_argument('--N_init_kMeans', default=10, type=int, 
                        help='Number of initializations for K-means (EUGkM, RUGNIK, and non-private)')
    parser.add_argument('--Max_iter_kMeans', default=30, type=int, 
                        help='Maximun number of iterations for Lloyd K-means algorithm (EUGkM, RUGNIK, and non-private)')
    parser.add_argument('--N_dset', default=50, type=int, 
                        help='Number of dataset loops')
    parser.add_argument('--N_noise', default=1000, type=int, 
                        help='Number of noise loops for each dataset')
    parser.add_argument('--seed', default=100, type=int, 
                        help='random seed')
    
    args = parser.parse_args()
    
    d = args.d
    N = args.N
    K = args.K
    r = args.r
    N_dset = args.N_dset
    N_noise = args.N_noise
    N_init_kMeans = args.N_init_kMeans
    Max_iter_kMeans = args.Max_iter_kMeans

    # privacy parameters
    epsilon_all = np.array([0.1, 0.15, 0.25, 0.4, 0.6, 1])    
    N_eps = len(epsilon_all)

    delta = 1 / N**2 # Used for Google's Coreset-based Clustering alone

    wcss0_IBM = np.zeros((N_eps, N_dset, N_noise))
    wcss0_GCC = np.zeros((N_eps, N_dset, N_noise))
    wcss0_EUGkM = np.zeros((N_eps, N_dset, N_noise))
    wcss0_RUGNIK = np.zeros((N_eps, N_dset, N_noise))
    wcss0_nopriv = np.zeros((1, N_dset, N_noise))

    m_EUGkM = np.ones(N_eps)
    m_RUGNIK = np.ones(N_eps)

    start_time = time.time()

    # Initial centroids for (EUGkM, RUGNIK and non-private)
    C_init = np.full((d, K, N_init_kMeans), np.nan)
    for i_init_kMeans in range(N_init_kMeans):
        C_init[:, :, i_init_kMeans], _ = get_cluster_centroids(d, r, K)

    # Determining the number of grids for EUGkM and RUGNIK (ours)
    #
    # Both selections now come from DP/utils/kmeans_core, shared with the DP query
    # engine. The RUGNIK root is found by bisection rather than scipy's brentq,
    # which removes two failure modes of the previous inline version:
    #   - `m_u = 1e4 * m_EUGkM` was an ARRAY (m_EUGkM is an array), so whenever
    #     neither guard condition below fired, an array reached bracket=[m_l, m_u].
    #   - brentq raises outright if the supplied bracket does not straddle a sign
    #     change; bisection with bracket-doubling cannot fail that way, because
    #     xi(0) < 0 and xi' is monotonically increasing, giving exactly one root.
    for eps_loop, epsilon in enumerate(epsilon_all):
        m_EUGkM[eps_loop] = select_m_eugkm(N, epsilon, d)
        m_RUGNIK[eps_loop] = select_m_rugnik(N, epsilon, d, K)

    for dset_loop in range(N_dset):

        np.random.seed(args.seed + dset_loop)

        X, _, C0 = generate_clustered_data(d, r, K, N)
        X_T = X.T # transposed data

        data = clustering_params.Data(X_T, r * np.sqrt(d)) # Used for Google's Coreset-based Clustering

        for eps_loop, epsilon in enumerate(epsilon_all):

            privacy_param = clustering_params.DifferentialPrivacyParam(epsilon, delta) # Used for Google's Coreset-based Clustering

            # Obtain the grid centres and histogram 
            S_EUGkM, T_EUGkM = discretize(X, r, m_EUGkM[eps_loop])
            S_RUGNIK, T_RUGNIK = discretize(X, r, m_RUGNIK[eps_loop])
            
            
            for noise_loop in range(N_noise):
                # Run DP clustering once for each noise seed

                np.random.seed(args.seed + 10000 * dset_loop + noise_loop)

                # ----------------------------------------------------
                # IBM diffprivlib K-means implementation
                # ----------------------------------------------------

                model = IBMKMeans(n_clusters=K, epsilon=epsilon, bounds=(-r, r))
                model.fit(X_T)
                C_IBM = model.cluster_centers_.T

                # WCSS
                dist_sq = cdist(X_T, C_IBM.T, 'sqeuclidean')
                wcss0_IBM[eps_loop, dset_loop, noise_loop] = np.sum(np.min(dist_sq, axis=1))/K

                # ----------------------------------------------------
                # Google's Coreset-based Clustering
                # ----------------------------------------------------

                result = clustering_algorithm.private_lsh_clustering(K, data, privacy_param)
                C_GCC = result.centers.T
                if C_GCC.shape[1] < K:
                    C_GCC = np.hstack([C_GCC, np.zeros((d, K - C_GCC.shape[1]))])
                elif C_GCC.shape[1] > K:
                    C_GCC = C_GCC[:, :K]

                # WCSS
                dist_sq = cdist(X_T, C_GCC.T, 'sqeuclidean')
                wcss0_GCC[eps_loop, dset_loop, noise_loop] = np.sum(np.min(dist_sq, axis=1))/K

                # ----------------------------------------------------
                # EUGkM (Ref: D. Su et al., “Differentially Private K-Means Clustering and a Hybrid Approach to Private Optimization,” ACM Trans. Priv. Secur., vol. 20, no. 4, pp. 1–33, 2017.)
                # ----------------------------------------------------

                T_EUGkM_noisy = T_EUGkM + laprnd(T_EUGkM.shape, 0, 1/epsilon)

                best_wcss_EUGkM = np.inf
                for i_init_kMeans in range(N_init_kMeans):
                    C_EUGkM = kmeans_quantized(S_EUGkM, T_EUGkM_noisy, K, init_centroids=C_init[:, :, i_init_kMeans], Max_iter_kMeans=Max_iter_kMeans)
                    
                    # WCSS
                    dist_sq = cdist(X_T, C_EUGkM.T, 'sqeuclidean')
                    wcss_tmp = np.sum(np.min(dist_sq, axis=1))/K
                    if wcss_tmp < best_wcss_EUGkM:
                        best_wcss_EUGkM = wcss_tmp

                wcss0_EUGkM[eps_loop, dset_loop, noise_loop] = best_wcss_EUGkM

                # ----------------------------------------------------
                # RUGNIK (Ours, Ref: G. Muthukrishnan and A. Tandon, “On the Optimal Number of Grids for Differentially Private Non-Interactive K-Means Clustering,” 2026.)
                # ----------------------------------------------------

                T_RUGNIK_noisy = T_RUGNIK + laprnd(T_RUGNIK.shape, 0, 1/epsilon)

                best_wcss_RUGNIK = np.inf
                for i_init_kMeans in range(N_init_kMeans):
                    C_RUGNIK = kmeans_quantized(S_RUGNIK, T_RUGNIK_noisy, K, init_centroids=C_init[:, :, i_init_kMeans], Max_iter_kMeans=Max_iter_kMeans)
                    
                    # WCSS
                    dist_sq = cdist(X_T, C_RUGNIK.T, 'sqeuclidean')
                    wcss_tmp = np.sum(np.min(dist_sq, axis=1))/K
                    if wcss_tmp < best_wcss_RUGNIK:
                        best_wcss_RUGNIK = wcss_tmp

                wcss0_RUGNIK[eps_loop, dset_loop, noise_loop] = best_wcss_RUGNIK

            print(f"Epsilon loop: {100*(eps_loop+1)/N_eps:.2f}% completed")

        # ----------------------------------------------------
        # Non-private K-means clustering
        # ----------------------------------------------------

        best_wcss_no_priv = np.inf
        for i_init_kMeans in range(N_init_kMeans):
            kmeans = KMeans(n_clusters=K, init=C_init[:, :, i_init_kMeans].T, n_init=1, max_iter=Max_iter_kMeans, algorithm='lloyd')
            kmeans.fit(X.T)

            # WCSS
            wcss_tmp = kmeans.inertia_ / K
            if wcss_tmp < best_wcss_no_priv:
                best_wcss_no_priv = wcss_tmp

        wcss0_nopriv[0, dset_loop, :] = best_wcss_no_priv

        print(f"Dataset loop {dset_loop+1}/{N_dset} completed")
        print("=" * 60)
    
    run_time = time.time() - start_time

    wcss_IBM=np.mean(wcss0_IBM, axis=(1, 2))
    wcss_GCC=np.mean(wcss0_GCC, axis=(1, 2))
    wcss_EUGkM=np.mean(wcss0_EUGkM, axis=(1, 2))
    wcss_RUGNIK=np.mean(wcss0_RUGNIK, axis=(1, 2))
    wcss_nopriv=np.mean(wcss0_nopriv, axis=(1, 2))

    print("Total runtime:", run_time)

    np.set_printoptions(precision=3, suppress=True)

    with open(f"results_d_{d}_N_{N}_K_{K}.txt", 'w') as f:
        sys.stdout = f # All print statements below now go to the file
    
        print("=" * 60)
        print("Connifiguration: d =", d, "N =", N, "K =", K)
        print("=" * 60)

        print("\nMean WCSS Values")

        print("IBM:")
        print(wcss_IBM)
        print("GCC:")
        print(wcss_GCC)
        print("EUGkM:")
        print(wcss_EUGkM)
        print("RUGNIK:")
        print(wcss_RUGNIK)
        print("No privacy:")
        print(wcss_nopriv)

        print("\nNumber of grids")
        print("EUGkM:")
        print((m_EUGkM ** d).astype(int))
        print("RUGNIK:")
        print((m_RUGNIK ** d).astype(int))
