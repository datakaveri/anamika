import os
import json

import numpy as np
import matplotlib.colors as mcolors
import matplotlib.pyplot as plt

# Largest grid-view cell dot, as a fraction of the smaller cell side. Dot area scales
# with the cell's count, but is capped here so the densest cell still fits inside its
# own square -- uncapped, size-encoded counts reach ~2x the cell width at m=60 and
# spill into neighbouring cells.
GRID_DOT_MAX_CELL_FRACTION = 0.92


def plot_user_level_histogram(
    histogram,
    bin_labels=None,
    output_dir="output",
    title="User-Level DP Histogram",
    xlabel="Bin",
    ylabel="Noisy Count"
):
    os.makedirs(output_dir, exist_ok=True)
    plt.figure(figsize=(10, 5))
    x = list(range(len(histogram)))
    plt.bar(x, histogram)
    plt.xlabel(xlabel)
    plt.ylabel(ylabel)
    plt.title(title)
    if bin_labels:
        # Normalize labels for consistent rendering.
        labels = [str(lbl) for lbl in bin_labels]
        if len(labels) == len(x):
            plt.xticks(x, labels, rotation=45, ha="right")
        else:
            plt.xticks(x)
    else:
        plt.xticks(x)

    output_path = os.path.join(output_dir, "user_level_histogram.png")
    plt.savefig(output_path, bbox_inches="tight")
    plt.close()

    return output_path


def plot_item_level_histogram(
    bin_labels,
    histogram,
    output_dir="output",
    title="Item-Level DP Histogram",
    xlabel="Category",
    ylabel="Noisy Count",
):
    os.makedirs(output_dir, exist_ok=True)

    plt.figure(figsize=(10, 5))
    x = list(range(len(histogram)))
    plt.bar(x, histogram)
    plt.xlabel(xlabel)
    plt.ylabel(ylabel)
    plt.title(title)
    plt.xticks(x, bin_labels, rotation=45, ha="right")

    output_path = os.path.join(output_dir, "item_level_histogram.png")
    plt.savefig(output_path, bbox_inches="tight")
    plt.close()

    return output_path


def _kmeans_plot_filename(result, kind=None):
    """
    Generic, attribute-free filename: `<level>_level_kmeans[_<kind>].png`.

    Deliberately independent of which columns were clustered on, so a consumer can
    predict and fetch the path (e.g. "item_level_kmeans_convergence.png") without
    first inspecting `attributes` in the JSON result -- useful for any fixed
    integration (a UI, an export allowlist) that wants the same path regardless of
    dataset.

    Trade-off: a fixed name per (level, kind) collides across k-means queries that
    share a level within the same multi-query run. A config running more than one
    k-means query per level must set an explicit override (`plot_convergence_filename`,
    `plot_wcss_filename`, etc.) on all but one of them to keep the outputs apart --
    otherwise the later query's plot silently overwrites the earlier one's file.
    """
    level = str(result.get("privacy_level", "item"))
    suffix = f"_{kind}" if kind else ""
    return f"{level}_level_kmeans{suffix}.png"


def _grid_mass_in_original_units(result):
    """
    Pull the released (noisy) grid mass out of a result and map cell centers from
    the [-1, 1] cube back into the attributes' own units.

    Returns (xs, ys, weights) or None when diagnostics were not requested -- the
    noisy histogram is not in the payload otherwise.
    """
    # Prefer the always-present plot payload; fall back to diagnostics so a result
    # loaded back from an output JSON still renders.
    source = result.get("_plot_data") or result.get("diagnostics") or {}
    centers = source.get("grid_centers")
    weights = source.get("noisy_histogram")
    if not centers or not weights or len(centers) != len(weights):
        return None

    attrs = result.get("attributes") or []
    clipping = result.get("clipping", {})
    bounds = [clipping.get(a, {}) for a in attrs]
    lo = [float(b.get("min_value", -1.0)) for b in bounds]
    hi = [float(b.get("max_value", 1.0)) for b in bounds]

    xs, ys, ws = [], [], []
    for (cx, cy), w in zip(centers, weights):
        if w <= 0:
            continue
        xs.append((cx + 1.0) / 2.0 * (hi[0] - lo[0]) + lo[0])
        ys.append((cy + 1.0) / 2.0 * (hi[1] - lo[1]) + lo[1])
        ws.append(float(w))
    return (xs, ys, ws) if ws else None


def _apply_grid_ticks(ax, result, max_lines=140, target_labels=10):
    """
    Put the axes on the algorithm's own cell boundaries.

    Every gridline drawn is a real cell edge, so a square on the plot is a square in
    the histogram — which is the whole point of showing the grid at all. Default
    matplotlib ticks (0, 20, 40 …) have no relationship to where the binning
    actually falls.

    Minor ticks carry every boundary (thinned only if m would produce a solid wall
    of lines); major ticks carry the labelled subset, spaced to land near
    target_labels per axis.
    """
    grid = result.get("grid") or {}
    m = int(grid.get("m", 0))
    attrs = result.get("attributes") or []
    clipping = result.get("clipping") or {}
    if m < 1 or len(attrs) < 2:
        return

    axis_setters = (
        (ax.xaxis, ax.set_xticks, ax.set_xlabel, attrs[0]),
        (ax.yaxis, ax.set_yticks, ax.set_ylabel, attrs[1]),
    )
    for axis, set_ticks, set_label, attr in axis_setters:
        b = clipping.get(attr) or {}
        if "min_value" not in b or "max_value" not in b:
            continue
        lo = float(b["min_value"])
        hi = float(b["max_value"])
        width = (hi - lo) / m
        edges = [lo + i * width for i in range(m + 1)]

        # Thin the drawn boundaries only when they would merge into a solid block.
        line_step = max(1, -(-m // max_lines))
        set_ticks(edges[::line_step], minor=True)

        label_step = max(1, int(round(m / float(target_labels))))
        majors = edges[::label_step]
        if majors[-1] != edges[-1]:
            majors = majors + [edges[-1]]
        set_ticks(majors)

        unit = f"{width:,.0f}" if width >= 10 else f"{width:,.2f}"
        set_label(f"{attr}   ({m} cells of {unit})")

    # Cell boundaries have to stay legible under a dense scatter, so they are drawn
    # heavier than a decorative grid would be.
    ax.grid(which="minor", alpha=0.55, linewidth=0.7, color="#8892a0")
    ax.grid(which="major", alpha=0.9, linewidth=1.1, color="#4a5361")
    ax.set_axisbelow(True)
    ax.tick_params(axis="both", which="major", labelsize=8.5)
    ax.tick_params(axis="both", which="minor", length=0)
    for lbl in ax.get_xticklabels():
        lbl.set_rotation(45)
        lbl.set_horizontalalignment("right")


def _draw_kmeans_panel(
    ax,
    result,
    raw_points=None,
    show_legend=True,
    point_label=True,
    show_grid_mass=None,
):
    """
    Draw one k-means view onto `ax`.

    Two layers are available and the default picks whichever gives the most honest
    context:
      - raw records, when the caller supplied them (demo only)
      - the released noisy grid, i.e. what the algorithm actually clustered

    When raw records are present the grid layer is off by default. It is an
    intermediate of the mechanism, not the answer, and overlaying it on the data
    just obscures whether the centroids landed on real structure. Pass
    show_grid_mass=True to see the mechanism instead.
    """
    attrs = result.get("attributes") or ["dim 0", "dim 1"]
    noise_scale = float(result.get("noise_scale", 0.0) or 0.0)
    floor = 3.0 * noise_scale
    has_raw = raw_points is not None and len(raw_points)
    if show_grid_mass is None:
        show_grid_mass = not has_raw

    # --- demo only: raw records. Delete this block to remove the feature. -------
    if has_raw:
        pts = np.asarray(raw_points, dtype=float)
        # Size by frequency: these attributes are discrete, so 50k plain markers
        # overplot into a solid lattice and hide where the data actually is.
        uniq, counts = np.unique(pts, axis=0, return_counts=True)
        peak = counts.max()
        ax.scatter(
            uniq[:, 0], uniq[:, 1],
            s=[6.0 + 130.0 * (c / peak) for c in counts],
            c="#3d6fb8", alpha=0.45, linewidths=0, zorder=2,
            label="raw records (NOT private)" if point_label else None,
        )
    # --- end demo block --------------------------------------------------------

    mass = _grid_mass_in_original_units(result) if show_grid_mass else None
    if mass:
        xs, ys, ws = mass
        peak = max(ws)
        below = [(x, y) for x, y, w in zip(xs, ys, ws) if w < floor]
        above = [(x, y, w) for x, y, w in zip(xs, ys, ws) if w >= floor]

        if below:
            ax.scatter(
                [p[0] for p in below], [p[1] for p in below],
                s=5, c="#b9c0cc", alpha=0.35, linewidths=0, zorder=2,
                label=f"below noise floor (<{floor:.0f})" if point_label else None,
            )
        if above:
            sizes = [12.0 + 200.0 * (w / peak) for _, _, w in above]
            sc = ax.scatter(
                [p[0] for p in above], [p[1] for p in above],
                s=sizes, c=[w for _, _, w in above], cmap="viridis",
                alpha=0.75, linewidths=0, zorder=3,
                label="released grid mass" if point_label else None,
            )
            return_sc = sc
        else:
            return_sc = None
    else:
        return_sc = None

    cxs = [row[0] for row in result.get("centroids") or []]
    cys = [row[1] for row in result.get("centroids") or []]
    ax.scatter(cxs, cys, marker="X", s=300, c="#ff6f00", edgecolors="black",
               linewidths=1.4, zorder=6,
               label="DP centroids" if point_label else None)
    for i, (x, y) in enumerate(zip(cxs, cys)):
        ax.annotate(str(i), (x, y), textcoords="offset points", xytext=(9, 7),
                    fontsize=9, fontweight="bold", zorder=7)

    ax.set_xlabel(str(attrs[0]))
    ax.set_ylabel(str(attrs[1]))
    ax.grid(alpha=0.18)
    if show_legend:
        ax.legend(loc="best", framealpha=0.92, fontsize=8)
    return return_sc


def plot_kmeans_clusters(
    result,
    output_dir="output",
    filename=None,
    title=None,
    raw_points=None,
    show_grid_mass=None,
):
    """
    Scatter the DP centroids over the released grid mass, for 2-D results only.

    Returns the written path, or None when the result is not 2-D (there is no
    honest 2-D projection of a d>2 grid, and silently dropping dimensions would
    misrepresent the clustering).

    raw_points is a demo aid: it draws the actual records underneath. Those are raw
    data, so the image then carries every record at full precision and must not be
    released. The pipeline only supplies it when the config sets
    `debug_plot_raw_points`, and the title is stamped when it does.
    """
    if not isinstance(result, dict) or int(result.get("d", 0)) != 2:
        return None
    if not (result.get("centroids") or []):
        return None

    if filename is None:
        filename = _kmeans_plot_filename(result)
    os.makedirs(output_dir, exist_ok=True)

    fig, ax = plt.subplots(figsize=(9.5, 7))
    sc = _draw_kmeans_panel(ax, result, raw_points=raw_points,
                            show_grid_mass=show_grid_mass)
    if sc is not None:
        fig.colorbar(sc, ax=ax, label="noisy count per grid cell")

    if title is None:
        grid = result.get("grid", {})
        title = (
            f"{str(result.get('privacy_level', '')).title()}-Level DP K-means "
            f"(K={result.get('K')}, eps={result.get('epsilon')}, "
            f"m={grid.get('m')}, noise={result.get('noise_scale')})"
        )
    if raw_points is not None and len(raw_points):
        title += "\nCONTAINS RAW RECORDS - DEMO ONLY, DO NOT RELEASE"
    ax.set_title(title)

    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)

    return output_path


def _histogram_grid(flat, m):
    """
    Reshape a flat cell vector into an (m, m) array oriented for imshow.

    Flat ids are C-order over (attr0, attr1), so reshape gives [attr0][attr1].
    imshow wants [row=y][col=x] and y is attr1, hence the transpose.
    """
    return np.asarray(flat, dtype=float).reshape(m, m).T


def plot_kmeans_histogram(
    result,
    output_dir="output",
    filename=None,
    true_histogram=None,
):
    """
    Heatmap of the grid histogram the algorithm actually clustered, with the DP
    centroids on top. 2-D results only.

    Shows the released (noisy) counts always. When `true_histogram` is supplied it
    adds the un-noised counts and their difference, so the noise the mechanism
    injected is directly visible -- that panel is RAW DATA and only appears when the
    caller opted into diagnostics.
    """
    if not isinstance(result, dict) or int(result.get("d", 0)) != 2:
        return None

    source = result.get("_plot_data") or result.get("diagnostics") or {}
    noisy = source.get("noisy_histogram")
    if not noisy:
        return None

    m = int(result.get("grid", {}).get("m", 0))
    if m <= 0 or len(noisy) != m * m:
        return None

    attrs = result.get("attributes") or ["dim 0", "dim 1"]
    clipping = result.get("clipping", {})
    b0 = clipping.get(attrs[0], {})
    b1 = clipping.get(attrs[1], {})
    extent = [
        float(b0.get("min_value", -1.0)), float(b0.get("max_value", 1.0)),
        float(b1.get("min_value", -1.0)), float(b1.get("max_value", 1.0)),
    ]

    panels = []
    if true_histogram is not None and len(true_histogram) == m * m:
        panels.append(("True counts (RAW)", _histogram_grid(true_histogram, m), "counts"))
    panels.append((
        f"Released counts (+Laplace, b={result.get('noise_scale'):.3g})",
        _histogram_grid(noisy, m), "counts",
    ))
    if true_histogram is not None and len(true_histogram) == m * m:
        panels.append((
            "Difference = injected noise",
            _histogram_grid(noisy, m) - _histogram_grid(true_histogram, m),
            "noise",
        ))

    fig, axes = plt.subplots(1, len(panels), figsize=(6.4 * len(panels), 5.6),
                             squeeze=False)
    cxs = [row[0] for row in result.get("centroids") or []]
    cys = [row[1] for row in result.get("centroids") or []]

    for ax, (label, grid, kind) in zip(axes[0], panels):
        if kind == "noise":
            lim = float(np.abs(grid).max()) or 1.0
            im = ax.imshow(grid, origin="lower", extent=extent, aspect="auto",
                           cmap="RdBu_r", vmin=-lim, vmax=lim)
            cbar_label = "noisy - true"
        else:
            # Counts are extremely skewed (most cells are empty), so a square-root
            # scale keeps the low end readable instead of a near-black plot.
            im = ax.imshow(grid, origin="lower", extent=extent, aspect="auto",
                           cmap="viridis",
                           norm=mcolors.PowerNorm(gamma=0.5,
                                                  vmin=0.0,
                                                  vmax=max(1.0, float(grid.max()))))
            cbar_label = "records per cell"

        ax.scatter(cxs, cys, marker="X", s=230, c="#ff6f00", edgecolors="black",
                   linewidths=1.3, zorder=5, label="DP centroids")
        for i, (x, y) in enumerate(zip(cxs, cys)):
            ax.annotate(str(i), (x, y), textcoords="offset points", xytext=(8, 6),
                        fontsize=9, fontweight="bold", color="white", zorder=6)
        ax.set_title(label, fontsize=10)
        ax.set_xlabel(str(attrs[0]))
        ax.set_ylabel(str(attrs[1]))
        fig.colorbar(im, ax=ax, label=cbar_label)

    axes[0][0].legend(loc="upper right", fontsize=8, framealpha=0.9)
    grid_meta = result.get("grid", {})
    suptitle = (
        f"{str(result.get('privacy_level', '')).title()}-Level DP K-means grid "
        f"histogram - {m}x{m} = {grid_meta.get('cells')} cells, "
        f"eps={result.get('epsilon')}, K={result.get('K')}"
    )
    if true_histogram is not None:
        suptitle += "\nleft panel is RAW DATA - diagnostics only, do not release"
    fig.suptitle(suptitle, fontsize=12)
    fig.tight_layout()

    if filename is None:
        filename = _kmeans_plot_filename(result, kind="histogram")
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)
    return output_path


def _aggregate_cells(noisy_hist, m, display_m):
    """
    Sum the released cell counts into a coarser display_m x display_m block grid.

    Returns a (display_m, display_m) array indexed [attr0_block][attr1_block]. Blocks
    hold floor(m/display_m) or ceil(m/display_m) cells, so they are as even as m
    allows. Summing released counts is arithmetic on the DP output -- post-processing,
    no extra privacy cost.
    """
    flat = np.asarray(noisy_hist, dtype=float).reshape(m, m)
    idx = (np.arange(m) * display_m) // m           # cell -> block
    out = np.zeros((display_m, display_m), dtype=float)
    for b in range(display_m):
        rows = flat[idx == b]
        if rows.size == 0:
            continue
        for c in range(display_m):
            out[b, c] = rows[:, idx == c].sum()
    return out


def _choose_display_m(m, target=10, cap=14):
    """Block count for the display grid: m itself when it is already legible."""
    m = int(m)
    if m <= cap:
        return m
    return min(int(target), m)


def plot_kmeans_grid(
    result,
    output_dir="output",
    filename=None,
    max_lines=140,
    display_m=None,
):
    """
    The released histogram as a bin-count grid: one dot per square, sized and
    coloured by the count in that square, with the count printed on it.

    Squares are the algorithm's own cells when m is small enough to label. When m is
    finer than that (the privacy-optimal m is usually 40-120, i.e. thousands of
    cells), the released counts are summed into a coarser display_m x display_m block
    grid so the numbers stay readable, and the title says exactly how many cells went
    into each block. Summing released counts is post-processing, so nothing extra is
    disclosed either way.

    Raw records are deliberately absent: the algorithm never sees individual records,
    only a square and its count. That also means this view contains no raw data at
    all and is safe to hand on -- the counts are the DP release and the geometry is
    public.
    """
    if not isinstance(result, dict) or int(result.get("d", 0)) != 2:
        return None
    if not (result.get("centroids") or []):
        return None

    grid = result.get("grid") or {}
    m = int(grid.get("m", 0))
    if m < 1:
        return None

    source = result.get("_plot_data") or result.get("diagnostics") or {}
    noisy = source.get("noisy_histogram")
    if not noisy or len(noisy) != m * m:
        return None

    attrs = result.get("attributes") or ["dim 0", "dim 1"]
    clipping = result.get("clipping") or {}
    b0 = clipping.get(attrs[0]) or {}
    b1 = clipping.get(attrs[1]) or {}
    if "min_value" not in b0 or "min_value" not in b1:
        return None
    lo0, hi0 = float(b0["min_value"]), float(b0["max_value"])
    lo1, hi1 = float(b1["min_value"]), float(b1["max_value"])

    dm = int(display_m) if display_m else _choose_display_m(m)
    dm = max(1, min(dm, m))
    blocks = _aggregate_cells(noisy, m, dm)
    cells_per_block = m / dm

    w0 = (hi0 - lo0) / dm
    w1 = (hi1 - lo1) / dm
    centres0 = [lo0 + (i + 0.5) * w0 for i in range(dm)]
    centres1 = [lo1 + (j + 0.5) * w1 for j in range(dm)]

    pts = [(centres0[i], centres1[j], blocks[i, j])
           for i in range(dm) for j in range(dm) if blocks[i, j] > 0]
    if not pts:
        return None
    peak = max(p[2] for p in pts)

    os.makedirs(output_dir, exist_ok=True)
    fig, ax = plt.subplots(figsize=(11.5, 9.5))
    ax.set_xlim(lo0, hi0)
    ax.set_ylim(lo1, hi1)

    # Size scales with the count, capped so the biggest dot still sits inside its own
    # square -- uncapped it reaches ~2x the square width and merges with neighbours.
    fig.canvas.draw()
    bbox = ax.get_window_extent()
    sq_w_pts = (bbox.width * 72.0 / fig.dpi) / dm
    sq_h_pts = (bbox.height * 72.0 / fig.dpi) / dm
    s_max = (max(4.0, GRID_DOT_MAX_CELL_FRACTION * min(sq_w_pts, sq_h_pts))) ** 2
    s_min = max(6.0, s_max * 0.04)
    sizes = [s_min + (s_max - s_min) * np.sqrt(p[2] / peak) for p in pts]

    sc = ax.scatter(
        [p[0] for p in pts], [p[1] for p in pts], s=sizes,
        c=[p[2] for p in pts], cmap="viridis",
        norm=mcolors.PowerNorm(gamma=0.5, vmin=0.0, vmax=peak),
        alpha=0.92, linewidths=0, zorder=4,
        label="bin, sized + coloured by released count",
    )

    # Print the count when the square is physically big enough for the digits.
    if sq_w_pts >= 26.0 and sq_h_pts >= 13.0:
        fs = max(6.0, min(11.0, 0.28 * min(sq_w_pts, sq_h_pts)))
        for x, y, w in pts:
            ax.annotate(f"{w:,.0f}", (x, y), fontsize=fs, ha="center", va="center",
                        color="#12161c", fontweight="bold", zorder=6,
                        bbox=dict(boxstyle="round,pad=0.15", facecolor="#ffffff",
                                  edgecolor="none", alpha=0.75))

    cxs = [row[0] for row in result.get("centroids") or []]
    cys = [row[1] for row in result.get("centroids") or []]
    ax.scatter(cxs, cys, marker="X", s=300, c="#ff6f00", edgecolors="black",
               linewidths=1.4, zorder=8, label="DP centroids")
    for i, (x, y) in enumerate(zip(cxs, cys)):
        ax.annotate(str(i), (x, y), textcoords="offset points", xytext=(9, 7),
                    fontsize=9, fontweight="bold", zorder=9)

    # Gridlines and ticks on the DISPLAY square boundaries, so a square on the plot is
    # exactly one dot's bin.
    for edges, set_ticks, set_label, attr, width in (
        ([lo0 + i * w0 for i in range(dm + 1)], ax.set_xticks, ax.set_xlabel, attrs[0], w0),
        ([lo1 + j * w1 for j in range(dm + 1)], ax.set_yticks, ax.set_ylabel, attrs[1], w1),
    ):
        set_ticks(edges)
        unit = f"{width:,.0f}" if width >= 10 else f"{width:,.2f}"
        set_label(f"{attr}   ({dm} bins of {unit})")
    ax.grid(which="major", alpha=0.85, linewidth=1.0, color="#4a5361")
    ax.set_axisbelow(True)
    ax.tick_params(axis="both", labelsize=8.5)
    for lbl in ax.get_xticklabels():
        lbl.set_rotation(45)
        lbl.set_horizontalalignment("right")

    fig.colorbar(sc, ax=ax, label="released (noisy) count per bin")
    # Proxy handles: a scatter legend inherits the largest marker size, which here is
    # a dot as wide as a whole bin.
    handles = [
        plt.Line2D([], [], marker="o", linestyle="none", markersize=7,
                   markerfacecolor="#3b6b8f", markeredgecolor="none",
                   label="bin, sized + coloured by released count"),
        plt.Line2D([], [], marker="X", linestyle="none", markersize=11,
                   markerfacecolor="#ff6f00", markeredgecolor="black",
                   label="DP centroids"),
    ]
    ax.legend(handles=handles, loc="upper center", bbox_to_anchor=(0.5, -0.13),
              ncol=2, framealpha=0.95, fontsize=8.5, borderaxespad=0.0)

    title = (
        f"{str(result.get('privacy_level', '')).title()}-Level DP K-means bin counts\n"
        f"{dm}x{dm} = {dm * dm} bins   ·   K={result.get('K')}   ·   "
        f"eps={result.get('epsilon')}   ·   noise b={result.get('noise_scale'):.3g}"
    )
    if dm != m:
        title += (
            f"\nalgorithm grid is m={m} ({grid.get('cells')} cells); "
            f"each bin above sums ~{cells_per_block:.0f}x{cells_per_block:.0f} cells"
        )
    ax.set_title(title, fontsize=11)

    if filename is None:
        filename = _kmeans_plot_filename(result, kind="grid")
    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)
    return output_path


def plot_kmeans_convergence(
    result,
    output_dir="output",
    filename=None,
    raw_points=None,
):
    """
    Centroid paths: where each centroid started, and the path it walked to
    convergence. 2-D results only. Standalone companion to plot_kmeans_wcss_curve,
    which was split out of this figure so each renders as its own file.

    Each centroid is traced from its initialization (hollow circle) through every
    iteration (small dot) to convergence (filled X).

    All of this is post-processing: every iteration ran on the already-released noisy
    histogram, so the path costs no privacy budget beyond what the release already spent.
    """
    if not isinstance(result, dict) or int(result.get("d", 0)) != 2:
        return None

    source = result.get("_plot_data") or {}
    traj = source.get("trajectory") or []
    if len(traj) < 2:
        return None

    K = len(traj[0])
    steps = len(traj)

    fig, ax = plt.subplots(figsize=(9, 7.5))

    # Context: the data the centroids were converging onto.
    _draw_kmeans_panel(ax, result, raw_points=raw_points, show_legend=False,
                       point_label=False)
    # _draw_kmeans_panel already plotted the final centroids; the paths go on top.

    cmap = plt.get_cmap("turbo")
    for k in range(K):
        xs = [traj[t][k][0] for t in range(steps)]
        ys = [traj[t][k][1] for t in range(steps)]
        colour = cmap(0.12 + 0.76 * (k / max(1, K - 1)))
        ax.plot(xs, ys, "-", color=colour, linewidth=1.8, alpha=0.9, zorder=8)
        ax.scatter(xs[1:-1], ys[1:-1], s=26, color=colour, edgecolors="white",
                   linewidths=0.6, zorder=9)
        ax.scatter([xs[0]], [ys[0]], s=150, facecolors="none", edgecolors=colour,
                   linewidths=2.4, zorder=10,
                   label="start (iteration 0)" if k == 0 else None)
        ax.scatter([xs[-1]], [ys[-1]], marker="X", s=250, color=colour,
                   edgecolors="black", linewidths=1.3, zorder=11,
                   label="converged" if k == 0 else None)

    ax.legend(loc="best", fontsize=8, framealpha=0.92)

    title = (
        f"{str(result.get('privacy_level','')).title()}-Level DP K-means "
        f"centroid paths over {steps - 1} Lloyd iterations "
        f"(best of {result.get('n_init', '?')} restarts)"
        f"\nK={result.get('K')}, eps={result.get('epsilon')}, "
        f"m={result.get('grid', {}).get('m')}"
    )
    if raw_points is not None and len(raw_points):
        title += "\nCONTAINS RAW RECORDS - DEMO ONLY, DO NOT RELEASE"
    ax.set_title(title, fontsize=11)
    fig.tight_layout()

    if filename is None:
        filename = _kmeans_plot_filename(result, kind="convergence")
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)
    return output_path


def plot_kmeans_wcss_curve(result, output_dir="output", filename=None):
    """
    WCSS (the k-means objective, measured on the released noisy grid) at every Lloyd
    iteration of the winning restart. Standalone companion to plot_kmeans_convergence.

    No spatial content and no raw-record option here at all: this plot is a curve of
    one noisy-grid-derived number per iteration, so it is post-processing regardless
    of any config flag.
    """
    if not isinstance(result, dict):
        return None

    source = result.get("_plot_data") or {}
    hist = source.get("wcss_history") or result.get("wcss_by_iteration") or []
    if len(hist) < 2:
        return None

    fig, ax = plt.subplots(figsize=(8, 5.5))
    it = list(range(len(hist)))
    ax.plot(it, hist, "-o", color="#ff6f00", linewidth=2, markersize=5)
    ax.set_xlabel("iteration")
    ax.set_ylabel("WCSS (on the noisy grid)")
    ax.grid(alpha=0.2)

    drop = (hist[0] - hist[-1]) / hist[0] * 100 if hist[0] else 0.0
    ax.annotate(
        f"{drop:.1f}% of the total drop\nhappens by iteration "
        f"{next((i for i, v in enumerate(hist) if v <= hist[-1] * 1.01), len(hist) - 1)}",
        xy=(0.97, 0.93), xycoords="axes fraction", ha="right", va="top", fontsize=9,
    )
    if len(it) <= 15:
        ax.set_xticks(it)
    else:
        # Too many iterations to label one-per-tick; thin instead of passing an
        # empty/None tick list, which matplotlib rejects.
        step = max(1, len(it) // 12)
        ax.set_xticks(it[::step])

    ax.set_title(
        f"{str(result.get('privacy_level','')).title()}-Level DP K-means "
        f"objective per iteration\n"
        f"K={result.get('K')}, eps={result.get('epsilon')}, "
        f"m={result.get('grid', {}).get('m')}",
        fontsize=11,
    )
    fig.tight_layout()

    if filename is None:
        filename = _kmeans_plot_filename(result, kind="wcss")
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)
    return output_path


def plot_kmeans_epsilon_sweep(
    results,
    output_dir="output",
    filename="kmeans_epsilon_sweep.png",
    raw_points=None,
    reference_centroids=None,
    show_grid_mass=None,
):
    """
    One panel per epsilon plus a final overlay panel, so centroid drift is visible.

    `results` is a list of k-means result dicts over the same attributes, ordered by
    epsilon. All panels share axes, which is what makes the drift readable -- the
    same cluster sits in the same place across panels, and the overlay panel shows
    every epsilon's centroids at once coloured from tight privacy to loose.
    """
    usable = [r for r in results if isinstance(r, dict) and int(r.get("d", 0)) == 2]
    if not usable:
        return None

    attrs = usable[0].get("attributes") or ["dim 0", "dim 1"]
    n = len(usable)
    cols = min(3, n + 1)
    rows = (n + 1 + cols - 1) // cols
    fig, axes = plt.subplots(rows, cols, figsize=(6.0 * cols, 5.0 * rows),
                             squeeze=False, sharex=True, sharey=True)
    flat = [axes[i][j] for i in range(rows) for j in range(cols)]

    for ax, r in zip(flat, usable):
        _draw_kmeans_panel(ax, r, raw_points=raw_points, show_legend=False,
                           point_label=False, show_grid_mass=show_grid_mass)
        grid = r.get("grid", {})
        ax.set_title(
            f"eps = {r.get('epsilon')}   (m={grid.get('m')}, "
            f"{grid.get('cells')} cells, noise={r.get('noise_scale'):.3g})",
            fontsize=10,
        )

    # Overlay panel: every epsilon's centroids together.
    ax = flat[n]
    cmap = plt.get_cmap("coolwarm")
    for i, r in enumerate(usable):
        shade = cmap(i / max(1, len(usable) - 1))
        pts = r.get("centroids") or []
        ax.scatter([p[0] for p in pts], [p[1] for p in pts],
                   marker="X", s=190, color=shade, edgecolors="black",
                   linewidths=0.9, zorder=4 + i,
                   label=f"eps={r.get('epsilon')}")
    if reference_centroids:
        ax.scatter([p[0] for p in reference_centroids],
                   [p[1] for p in reference_centroids],
                   marker="o", s=230, facecolors="none", edgecolors="black",
                   linewidths=2.0, zorder=20, label="non-private reference")
    ax.set_title("centroid drift across epsilon", fontsize=10)
    ax.set_xlabel(str(attrs[0]))
    ax.set_ylabel(str(attrs[1]))
    ax.grid(alpha=0.18)
    ax.legend(loc="best", fontsize=8, framealpha=0.92)

    for ax in flat[n + 1:]:
        ax.axis("off")

    suptitle = f"DP K-means: privacy/utility sweep over {attrs[0]} x {attrs[1]}"
    if raw_points is not None and len(raw_points):
        suptitle += "   [CONTAINS RAW RECORDS - DEMO ONLY]"
    fig.suptitle(suptitle, fontsize=13)
    fig.tight_layout()

    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, filename)
    fig.savefig(output_path, bbox_inches="tight", dpi=110)
    plt.close(fig)
    return output_path


def plot_item_histogram_from_output_json(
    output_json_path="output/results/item_level_histogram_output.json",
    output_dir="output",
):
    with open(output_json_path, "r") as f:
        payload = json.load(f)

    result = payload.get("result", {})
    labels = result.get("bin_labels")
    values = result.get("histogram")
    if not labels or not values:
        raise ValueError("Missing bin_labels/histogram in output JSON")

    return plot_item_level_histogram(
        labels,
        values,
        output_dir=output_dir,
        title=f"Item-Level DP Histogram ({result.get('attribute', 'attribute')})",
    )
