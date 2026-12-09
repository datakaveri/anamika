# Differential Privacy Engine

This repository runs Differential Privacy (DP) queries from JSON configs over CSV data.

Supported dimensions:
- DP level: `item`, `user`
- Queries: `mean`, `histogram`, `count`, `kmeans`
- Config modes: single-query and multi-query

## Project Layout
- `DP/`: core DP routing, pipelines, queries, and utilities
- `config/`: runtime configs consumed by `run_from_config_dir.py`
- `all_config/`: sample configs for manual testing
- `data/`: CSV datasets
- `output/`: runtime outputs (`status.json`, plots, JSON artifacts)

## Setup
```bash
cd differential-privacy
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Run Modes

### 1. Run all configs from `config/`
```bash
python3 run_from_config_dir.py
```

Output is written to:
- `output/status.json`

### 2. Run sample matrix from `all_config/`
```bash
python3 run_all_configs.py
```

Outputs are written to:
- `output/results/*_output.json`

### 3. Run a single config programmatically
```bash
python3 - <<'PY'
import json
from iudx_dp_main import main_process

with open("config/multi_query.json", "r") as f:
    cfg = json.load(f)

print(main_process(cfg))
PY
```

## Config Format (UI-Wrapped)
The preferred config format is:

```json
{
  "operations": ["dp"],
  "data_type": "dp_test_dataset",
  "dp_test_dataset": {
    "level": "user",
    "query": "mean",
    "attribute": "age",
    "epsilon": 1.0,
    "user_column": "user_id"
  }
}
```

Notes:
- `data_type` is used to resolve a CSV in `data/` when `data.csv` is not provided.
- The dataset key must match `data_type` exactly.
- `insensitive_columns` is optional metadata.

## Multi-Query Config
Use `queries` for multiple query executions in one request, each with its own epsilon:

```json
{
  "operations": ["dp"],
  "data_type": "dp_test_dataset",
  "dp_test_dataset": {
    "level": "user",
    "user_column": "user_id",
    "queries": [
      {
        "query": "mean",
        "attribute": "age",
        "epsilon": 0.7,
        "min_value": 0,
        "max_value": 100
      },
      {
        "query": "count",
        "count_attribute": "age",
        "count_operator": ">",
        "count_value": 25,
        "epsilon": 0.3
      }
    ]
  }
}
```

Result includes:
- `query_results` (per query)
- `cumulative_epsilon_budget` (sum of selected query epsilons)

Recommended: keep this JSON as a local runtime file under `config/` (for example `config/multi_query.json`) and do not commit it.

## Query Semantics

### Mean
- Item level: noisy mean over records (with clipping bounds).
- User level: user-contribution-aware mean with clipping.

### Histogram
- Categorical mode: bins from categories or unique values.
- Numeric mode: bins from `U/V` and `bin_width` or `bins`.

### Count
- Item level: count of records that satisfy predicate filter.
- User level: count of distinct users with at least one matching contribution.
- `dp_count` is rounded to an integer.

Predicate fields:
- `count_attribute`
- `count_operator`: `>`, `>=`, `<`, `<=`, `==`, `!=`
- `count_value`

### K-means (non-interactive, grid-based)
Returns `K` representative centroids over two or more numeric attributes.

> **[KMEANS_FLOW.md](KMEANS_FLOW.md)** walks the whole pipeline end to end —
> data → histogram → noise → k-means → output — with a real trace and the privacy
> accounting for each stage.

The mechanism is the histogram mechanism generalised from 1-D bins to a
`m^d`-cell grid: count records per cell, add Laplace noise once, then run ordinary
weighted Lloyd k-means on the noised counts. Everything after the noise step is
post-processing, so the clustering costs no additional epsilon no matter how many
iterations or restarts it uses. (An *interactive* DP k-means noises every Lloyd
update and must split epsilon across all 300 passes of 30 iterations x 10 restarts.)

- Item level: sensitivity `1.0` — one record occupies one cell and moves it by ±1,
  independent of `m`, `d` and `K`.
- User level: sensitivity `2C` via the same index-*i* L1 clipping as
  `user_level_histogram`, with `k = m^d`.

```json
{
  "operations": ["dp"],
  "data_type": "synthetic_profiles",
  "synthetic_profiles": {
    "level": "item",
    "query": "kmeans",
    "epsilon": 1.0,
    "attributes": ["Age", "PIN Code"],
    "bounds": {
      "Age": { "min": 18, "max": 80 },
      "PIN Code": { "min": 100000, "max": 800000 }
    },
    "K": 5,
    "grid_method": "rugnik",
    "n_public": 50000
  }
}
```

Fields:
- `attributes` (required): list of numeric columns. Note this is plural — every other
  query takes a single `attribute`.
- `bounds` (required): **per attribute** `{min, max}` or `[min, max]`. Per-dimension
  bounds are not optional; a single shared bound collapses any narrow dimension into
  one cell (`Age` over `[18, 800000]` gives 15,384-year cells).
- `K` (required): number of clusters. Must not exceed `m^d`.
- `m` (optional): grid cells per dimension. Required at user level.
- `grid_method`: `rugnik` (default) or `eugkm`, used only when `m` is absent.
- `n_public`: required when `m` is absent. A **public** row count or upper bound —
  both formulas consume N and `m` is disclosed in the result, so deriving it from
  `len(df)` would leak the true row count.
- `negative_weight_policy`: `floor` (default) or `keep`. `floor` matches the rest of
  this engine and keeps centroids inside the declared bounds; `keep` preserves the
  zero-mean property of the noise but may place centroids outside the box.
- `n_init` (10), `max_iter` (30), `max_cells` (1e6), `seed`, `include_diagnostics`.
- `plot_convergence_filename` / `plot_wcss_filename`: override the derived plot
  names. Needed whenever one config runs two k-means queries at the same level —
  the default name no longer varies by attribute (see Plots below), so it would
  otherwise collide regardless of which columns each query clusters on.

#### Plots
**Item-level** 2-D runs write two images right now. User-level k-means writes none.

Filenames are **generic** — `<level>_level_kmeans_<kind>.png` — with no attribute
names baked in, so a consumer (a UI, an export step) can fetch a fixed path for any
dataset without first parsing `attributes` out of the JSON result:

1. **Convergence view** — `plot_convergence` → `item_level_kmeans_convergence.png`.
   Each centroid traced from its initialization (hollow circle) through every Lloyd
   iteration to convergence (filled X), drawn over the released grid mass (or the
   actual records when `debug_plot_raw_points` is set). Only the winning restart's
   path is shown — the other `n_init - 1` are discarded with their results.
2. **WCSS-vs-iteration view** — `plot_wcss` → `item_level_kmeans_wcss.png`. The
   k-means objective at every iteration of that same winning restart, standalone.
   `wcss_by_iteration` is in the JSON payload too, so this plot is just that array
   rendered. No spatial content and no raw-record option here at all — it is a curve
   of one noisy-grid-derived number per iteration, so it needs no gating regardless
   of any config flag.

Neither needs `include_diagnostics`: the noisy histogram is the DP release, the grid
centers are public geometry, and the centroid trajectory / WCSS history are both
derived from those two, so nothing here is raw. They travel to the plotter on a
private `_plot_data` key the pipeline strips before returning, keeping `m^d` numbers
out of every response. `include_diagnostics` gates only `true_histogram`, which
genuinely is raw.

**Trade-off of generic names**: a multi-query config running more than one
item-level `kmeans` query would have every query after the first overwrite the
previous one's files, since the name no longer varies by attribute. If you do that,
set `plot_convergence_filename` / `plot_wcss_filename` explicitly on all but one of
those queries to keep the outputs apart.

Two more views still exist in `DP/utils/plotting.py` but are **not called by the
pipeline** at present (kept for later — re-enabling is a matter of importing and
calling them again in `DP/pipelines/item_level.py`):
- `plot_kmeans_clusters` — centroids over the data (either the released grid mass or,
  with `debug_plot_raw_points`, the actual records).
- `plot_kmeans_grid` — the algorithm's own bin-count grid, one dot per cell.
- `plot_kmeans_histogram` — a counts heatmap, optionally three panels showing
  true | released | injected noise.

For the privacy/utility curve:
```bash
python3 plot/plot_kmeans_epsilon_sweep.py [config.json] [eps ...]
# default: config/item_level_kmeans.json  0.01 0.1 1.0 10.0
```
One panel per epsilon on shared axes, plus an overlay panel showing centroid drift
against a non-private reference. Note it re-releases the histogram once per epsilon,
so a sweep spends `sum(eps)` in total — it is a visualisation, not a single release.

#### Demo-only raw overlay
`debug_plot_raw_points: true` draws the actual records underneath the centroids, and
`debug_plot_max_points` (default 20000) subsamples them for legibility. **The
resulting PNG contains raw data at full precision and must never be released**; the
title is stamped when it is on. This is a local tuning aid, off by default, and is
confined to `DP/utils/debug_overlay.py` plus one call site in each pipeline — delete
that module and those two lines to remove the feature entirely.

Notes:
- Bounds are public config, never data-derived. Out-of-range values are clipped to
  the boundary, which is what bounds one record's contribution to a single cell.
- `include_diagnostics` (default false) is required to emit `true_histogram`. That
  vector is raw data at `m^d` resolution; do not return it to an untrusted caller.
- Grid resolution trades quantization error against noise: noise per cell is fixed
  at `sensitivity/epsilon` while records per cell falls as `N/m^d`. Below roughly 5
  records per cell the result carries a `warnings` entry.
- At user level, `index_i = ceil(2*m^d/epsilon)` saturates at `n_users` on fine
  grids, collapsing `C` to the least active user's contribution. Use a coarse grid
  (start at `m=4`) and check `warnings`.
- No epsilon slider is attached to `kmeans`: `m` depends on epsilon, so re-noising
  per slider point would re-read the raw data rather than post-process it.

## Output Contract
Top-level result shape:
- Success:
  - `{"status":"success","result":{...}}`
- Partial multi-query failure:
  - `{"status":"partial_error","result":{"query_results":[...], ...}}`
- Error:
  - `{"status":"error","error":{"code":"...","message":"..."}}`

`run_from_config_dir.py` aggregates all config runs into `output/status.json` and adds top-level `cumulative_epsilon_budget`.

## Project Layout (K-means)
- `DP/utils/grid.py`: domain normalisation, cell indexing, grid histogram
- `DP/utils/kmeans_core.py`: weighted Lloyd, EUGkM/RUGNIK grid-size selection
- `DP/queries/kmeans.py`: the only place K-means privacy logic lives
- `K-means/main.py`: research benchmark comparing IBM diffprivlib, Google coreset,
  EUGkM, RUGNIK and non-private. It imports the same `DP/utils` kernel as the query
  engine so the two cannot diverge; `tests/test_unit_kmeans_parity.py` pins that.
  It needs `scipy`, `sklearn` and `diffprivlib`, which are **not** project
  dependencies — see `K-means/requirements.txt`. The engine itself needs none of them.

## Tests
`tests/` has no `__init__.py`, so `discover` cannot import it. Name the modules:
```bash
MPLBACKEND=Agg PYTHONPATH=. python3 -m unittest \
  tests.test_unit_grid_kmeans tests.test_unit_kmeans_queries \
  tests.test_unit_kmeans_parity tests.test_unit_queries \
  tests.test_unit_core_normalizer tests.test_functional_pipeline \
  tests.test_functional_runner_status
```

`tests/test_functional_pipeline.py` needs two local CSVs under `data/` (which is
gitignored): `synthetic_profiles.csv`, and `DP_TestDataset.csv` with columns
`user_id, city, age`.

## Docker
```bash
docker build -t dp-app .
docker run --rm \
  -v "$(pwd)/config:/app/config" \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/output:/app/output" \
  dp-app
```
