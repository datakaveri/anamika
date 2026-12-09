import pandas as pd
from DP.queries.mean import item_level_mean
from DP.queries.histogram import item_level_histogram
from DP.queries.count import item_level_count
from DP.queries.kmeans import item_level_kmeans
from DP.DPError import DPError
from DP.utils.plotting import (
    plot_kmeans_convergence,
    plot_kmeans_wcss_curve,
)
# plot_kmeans_clusters / plot_kmeans_grid are disabled for now (see below) but kept
# in DP/utils/plotting.py -- re-enabling is a matter of importing and calling them
# here again.
from DP.utils.debug_overlay import debug_raw_points  # DEMO ONLY

def run_item_level_dp(config: dict, query: str) -> dict:
    data_cfg = config["data"]
    dp_cfg = config["differential_privacy"]

    df = pd.read_csv(data_cfg["csv"])

    if query == "mean":
        return item_level_mean(df, dp_cfg)

    elif query == "histogram":
        return item_level_histogram(df, dp_cfg)
    elif query == "count":
        return item_level_count(df, dp_cfg)
    elif query == "kmeans":
        # Only two plots are generated for k-means right now: centroid convergence
        # paths, and WCSS-vs-iteration. plot_kmeans_clusters (centroids over data)
        # and plot_kmeans_grid (bin-count grid) are disabled for now -- see the
        # import comment above for how to bring them back.
        result = item_level_kmeans(df, dp_cfg)
        conv_path = plot_kmeans_convergence(
            result,
            output_dir=dp_cfg.get("output_dir", "output"),
            filename=dp_cfg.get("plot_convergence_filename"),
            raw_points=debug_raw_points(df, result, dp_cfg),
        )
        if conv_path:
            result["plot_convergence"] = conv_path
        wcss_path = plot_kmeans_wcss_curve(
            result,
            output_dir=dp_cfg.get("output_dir", "output"),
            filename=dp_cfg.get("plot_wcss_filename"),
        )
        if wcss_path:
            result["plot_wcss"] = wcss_path
        result.pop("_plot_data", None)  # plot-only; keep it out of the payload
        return result

    else:
        raise DPError("INVALID_QUERY", f"Unsupported item-level query: {query}")
