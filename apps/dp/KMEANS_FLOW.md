# DP K-means: How It Works

How the `kmeans` query turns a CSV into K representative points under ε-differential
privacy. Every number below is a real trace of `data/synthetic_profiles.csv`
(50,000 rows) clustering `Age × PIN Code` at `ε = 1.0`, `K = 5`.

---

## The one-line version

```
data ──▶ grid histogram ──▶ + Laplace noise ──▶ weighted k-means ──▶ centroids
              ▲                    ▲                    ▲
        reads raw data      THE DP RELEASE        never sees raw data
          exactly once      (all ε spent here)     (free, post-processing)
```

The only thing protected — the only thing ever released — is a noisy histogram.
K-means runs on that histogram and never touches the underlying records, so by the
**post-processing theorem** it costs no additional privacy budget, no matter how many
iterations or restarts it uses.

```mermaid
flowchart TD
    A["CSV<br/>50,000 records"] --> B["Clip to public bounds<br/>Age 18–80, PIN 100k–800k"]
    B --> C["Grid the domain<br/>m=52 → 52×52 = 2,704 cells"]
    C --> D["Count records per cell<br/>LAST READ OF RAW DATA"]
    D --> E["Add Laplace 0, 1/ε to every cell<br/>THE DP RELEASE — ε spent here"]
    E --> F["Floor negatives at 0"]
    F --> G["Weighted Lloyd k-means<br/>2,704 weighted points, K=5<br/>10 restarts × ≤30 iters"]
    G --> H["Map centroids back to<br/>Age / PIN Code units"]
    H --> I["5 centroids + weights"]

    D -.->|"sensitivity = 1.0"| E
    G -.->|"post-processing<br/>costs 0 ε"| H
```

---

## Why not just run DP k-means on the data directly?

Because k-means is **iterative**. It reads the data once per round, and under DP every
read costs budget. Two designs exist:

| approach | raw-data reads | ε per read | resulting noise scale |
|---|---|---|---|
| **Interactive** — noise each Lloyd update (IBM diffprivlib) | 30 | 0.0333 | **30.0** |
| …with 10 restarts | 300 | 0.0033 | **300.0** |
| **Non-interactive** — grid (this implementation) | **1** | **1.0** | **1.0** |

Same total ε = 1.0. Sequential composition forces the interactive version to split its
budget across every pass, giving a **30–300× larger noise scale** for an identical
guarantee. And you cannot escape by running fewer iterations — then it doesn't converge.

The grid makes the number of data reads **1**, permanently, regardless of how much
computation happens afterwards.

---

## Stage 1 — Data

```
rows = 50,000    attributes = [Age, PIN Code]    d = 2
Age  in data: 22..75        declared bound: 18..80
PIN  in data: 110001..797001  declared bound: 100000..800000
```

Two requirements:

- **Attributes must be numeric.** They become coordinates in a d-dimensional space.
  Rows with non-numeric or missing values are dropped and counted in `rows_dropped`.
- **Bounds must be public**, declared in config — never computed from the data. A bound
  derived from `df.min()/df.max()` would encode your most extreme record.

Values outside the bounds are **clipped** to the boundary. That clip is what guarantees
each record lands in exactly one cell, which is what makes the sensitivity analysis work.

---

## Stage 2 — Histogram (the grid)

Cut each attribute's declared range into `m` equal slices and take the cross product.

```
m = 52  →  52 × 52 = 2,704 cells
cell size: 1.19 years × 13,462 PIN
```

Each record falls into exactly one cell by plain arithmetic:

```python
age_slice = int((age - 18)     / 1.19)      # clamped to 0..m-1
pin_slice = int((pin - 100000) / 13462)     # clamped to 0..m-1
```

Count the records per cell and flatten to a length-`m^d` vector. That vector is the
**only quantity in the entire algorithm derived from raw data**.

```
counts sum      = 50,000       (every record lands in exactly one cell)
non-empty cells = 536 / 2,704  (19.8% — most of the grid is genuinely empty)
busiest cell    = 548 records
mean over non-empty = 93.3
```

Each cell also gets a **center** — the coordinates of its midpoint. Pairing centers with
counts produces a 2,704-point "compressed dataset" that stands in for the 50,000 records.
The precision lost is the **quantization error**: every record is rounded to its cell
center, at most half a cell away.

### Choosing `m`

`m` is the one consequential knob, and it is a genuine trade-off:

| `m` | cells | records/cell | noise sd (ε=1) | signal ÷ noise |
|---|---|---|---|---|
| 4 | 16 | 3125 | 1.41 | 2210 |
| 9 | 81 | 617 | 1.41 | 436 |
| **52** | **2704** | **18.5** | **1.41** | **13** |
| 100 | 10000 | 5.0 | 1.41 | 3.5 |
| 300 | 90000 | 0.6 | 1.41 | **0.4** ← noise wins |

Noise per cell is **fixed** at `sensitivity/ε` regardless of cell count, but records
spread thinner as `m` grows.

- **`m` too small** → coarse cells, large quantization error (at `m=4` your dataset is 16 points)
- **`m` too large** → each cell holds almost nothing and noise drowns it

Two published formulas pick the optimum from `(n_public, ε, d, K)`:

| method | m at ε=1.0 | cells | WCSS |
|---|---|---|---|
| EUGkM (Su et al. 2017) | 71 | 5,041 | 5,504 |
| **RUGNIK (Muthukrishnan & Tandon 2026)** | **52** | **2,704** | **5,180** |

RUGNIK wins with half the cells — it accounts for `K`, which EUGkM does not. Both consume
ε, so **strong privacy automatically selects a coarser grid**.

> `n_public` must be a *public* row count or upper bound, not `len(df)`. Both formulas
> consume N and the chosen `m` appears in the output, so deriving it from the data would
> leak the true row count.

---

## Stage 3 — Noise: how much, and why

### Sensitivity = 1.0

Sensitivity asks: *how much can one person change the output?* Measured directly by
removing one record and re-gridding:

```
cells changed = 1        L1 norm of change = 1
```

One record occupies exactly one cell and shifts it by ±1. Every other cell is untouched.
So the L1 sensitivity of the whole grid vector is **1.0** — and critically, that holds
**regardless of `m`, `d` or `K`**. A 90,000-cell grid has the same sensitivity as a
16-cell grid.

This is the identical sensitivity the engine's 1-D `item_level_histogram` already uses.
The k-means query adds no new mechanism.

### The release

```
noise scale  b = sensitivity / ε = 1.0 / 1.0 = 1.0
every cell:  count ← count + Laplace(0, b)
```

Independent draw per cell. **This is the entire DP release.** All ε is spent here.

### Flooring

Laplace noise is signed, so counts can go negative. They are floored at 0
(`negative_weight_policy: "floor"`, the default), which keeps centroids inside the
declared bounds as convex combinations of grid centers.

Flooring has a cost — it keeps positive noise while discarding the negative noise that
would have cancelled it:

```
empty cells: 2,168 (80.2%)   of which 1,085 were pushed above zero by noise
released mass 51,111 vs true 50,000   (+2.2%)
```

At 18.5 records per cell that 2.2% is immaterial. On a sparse grid it dominates, which is
what the `Sparse grid` warning below ~5 records/cell watches for. Setting
`negative_weight_policy: "keep"` preserves the noise's zero mean but allows centroids to
leave the bounds box.

---

## Stage 4 — K-means: how and what

Now run **ordinary, unmodified Lloyd's algorithm**. Nothing here is privacy-aware — no
noise, no ε, no clipping. It does not know DP exists.

The input is not 50,000 records but **2,704 cell centers, each carrying a weight** equal
to its noisy count. Lloyd's alternates two steps until nothing moves:

```
initialize K centroids at random cells
repeat:
    ASSIGN:  each cell → nearest centroid          (centroids fixed, labels move)
    UPDATE:  each centroid → WEIGHTED mean of its cells   (labels fixed, centroids move)
until centroids stop moving
```

The update is a **weighted** mean — a cell holding 548 records pulls 548× harder than one
holding 1:

```
c_k = Σ_{s ∈ k} T[s] · s  /  Σ_{s ∈ k} T[s]
```

Two practical details:

- **Restarts.** Lloyd's only finds a *local* optimum, so it runs `n_init = 10` times from
  different random starts and keeps the lowest WCSS. Free — it's all post-processing.
- **Empty clusters.** A centroid owning no weight would divide by zero; it is
  reinitialized to a random cell center. Cell centers are public geometry, so this leaks
  nothing.

```
input: 2,704 weighted points, K=5, 10 restarts × ≤30 iterations
converged in 12 iterations, WCSS 5,179.8
raw-data reads during this entire stage: 0
```

That last line is the whole point. Finally, centroids are mapped from the internal
`[-1,1]^d` cube back into Age / PIN Code units — also post-processing.

---

## Stage 5 — Output

```json
{
  "query": "kmeans", "privacy_level": "item",
  "attributes": ["Age", "PIN Code"],
  "epsilon": 1.0, "sensitivity": 1.0, "noise_scale": 1.0,
  "K": 5, "d": 2,
  "grid": {"m": 52, "cells": 2704, "method": "rugnik", "n_public": 50000},
  "centroids": [
    [30.7, 437355], [31.1, 640663], [40.4, 111012],
    [56.2, 433702], [56.9, 643188]
  ],
  "cluster_weights": [12774, 14738, 6684, 8389, 8525],
  "wcss_noisy": 5179.8,
  "iterations": 12, "converged": true,
  "rows_used": 50000, "rows_dropped": 0
}
```

- **`centroids`** — the answer. K representative profiles in original units.
- **`cluster_weights`** — roughly how many records each represents. Noisy, so they sum to
  ~51,000 against a true 50,000.
- **`wcss_noisy`** — cluster tightness, measured **on the noisy grid**. A WCSS computed
  against the raw records would itself be a raw-data release.
- **`true_histogram`** — raw data at `m^d` resolution. Emitted **only** under
  `include_diagnostics`, and never to be returned to an untrusted caller.

---

## Privacy accounting

| stage | touches raw data? | ε cost |
|---|---|---|
| 1. Load, clip to public bounds | yes | 0 (no output) |
| 2. Count records per cell | **yes — the only read** | 0 (not released) |
| 3. **Add Laplace(0, 1/ε)** | — | **ε (all of it)** |
| 4. Floor at zero | no | 0 |
| 5. Weighted Lloyd, 300 passes | no | 0 |
| 6. Map centroids to original units | no | 0 |
| **Total** | | **ε** |

**Post-processing theorem:** if `M(D)` is ε-DP, then `f(M(D))` is ε-DP for any `f`,
because `f` never sees `D`. Stages 4–6 are that `f`.

Note that the **ε-slider is deliberately not attached to `kmeans`**. `m` is a function of
ε, so a faithful curve would re-grid the raw data at each slider point — that is a new
release each time, not post-processing.

---

## User-level variant

Item-level protects one *record*. User-level protects one *person*, who may contribute
many records. Only Stage 2–3 change:

1. Compute each user's total contribution.
2. Sort users descending; `i* = ceil(2 · m^d / ε)`; `C` = contribution of the user at rank `i*`.
3. Scale every user's contribution vector so its L1 norm is at most `C`.
4. Sum → the true histogram (now **fractional**).
5. `sensitivity = 2C`, noise scale `2C/ε`.

On `synthetic_profiles.csv` keyed by `Full Name` (200 people, 206–289 records each):

| m | cells | index_i | C | sensitivity |
|---|---|---|---|---|
| 3 | 9 | 18 | 270 | 540 |
| 4 | 16 | 32 | 265 | 530 |
| 8 | 64 | 128 | 245 | 490 |
| 16 | 256 | 200 | 206 | 412 ← `index_i` saturated at n_users |

**User level requires an explicit `m`.** The EUGkM/RUGNIK formulas assume item-level
sensitivity 1; under `2C` the noise is hundreds of times larger and the formula's grid is
far too fine. Start coarse (`m = 4`).

### When each user contributes exactly one record

Item and user level then describe the same adjacency, and the implementations agree — with
one caveat. On `Customer ID` (50,000 users, one row each) `C` collapses to 1, so
`sensitivity = 2C = 2` against item level's `1`. The factor of 2 is a difference in
**adjacency definition**, not a bug: item level assumes add/remove, while `2C` is the
replace-one bound. Give item level the same noise scale (ε = 0.5) and the centroids match
to 1e-9 with identical WCSS.

For one-row-per-person data, **use item level** — same real guarantee, half the noise.

---

## Where each stage lives

| stage | file |
|---|---|
| Bounds, normalization, cell indexing, grid histogram | `DP/utils/grid.py` |
| Weighted Lloyd, EUGkM/RUGNIK selection | `DP/utils/kmeans_core.py` |
| **All privacy logic** — sensitivity, noise, clipping | `DP/queries/kmeans.py` |
| Routing | `DP/router.py` → `DP/pipelines/{item,user}_level.py` |
| Plots | `DP/utils/plotting.py`, `plot/plot_kmeans_epsilon_sweep.py` |

`K-means/main.py` is the research benchmark (IBM diffprivlib, Google coreset, EUGkM,
RUGNIK, non-private). It imports the same `DP/utils` kernel as the query engine, so the
published numbers and the pipeline cannot drift apart;
`tests/test_unit_kmeans_parity.py` pins that equivalence.

Config reference: see the **K-means** section of [README.md](README.md).

## References

- D. Su et al., *Differentially Private K-Means Clustering and a Hybrid Approach to
  Private Optimization*, ACM TOPS 20(4), 2017. (EUGkM)
- G. Muthukrishnan and A. Tandon, *On the Optimal Number of Grids for Differentially
  Private Non-Interactive K-Means Clustering*, 2026. (RUGNIK)
