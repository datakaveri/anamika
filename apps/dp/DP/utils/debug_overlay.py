"""
DEMO ONLY -- delete this module and its two call sites to remove the feature.

Supplies the actual records to the k-means plot so centroids can be eyeballed
against the data they summarise. Those records are raw data at full precision: any
image drawn with them carries the whole dataset and must never leave the machine.
Nothing here is part of the DP release path; it is gated on an explicit config flag
that defaults to off.

Call sites: DP/pipelines/item_level.py, DP/pipelines/user_level.py
"""

import numpy as np
import pandas as pd

DEBUG_FLAG = "debug_plot_raw_points"
DEFAULT_MAX_POINTS = 20000


def debug_raw_points(df: pd.DataFrame, result: dict, dp_cfg: dict):
    """
    Return an (N, 2) array of raw records for plotting, or None when the flag is off.

    Points are clipped to the same declared bounds the query used, so they line up
    with the grid rather than sprawling past its edges. Large frames are subsampled
    purely so the scatter stays legible.
    """
    if not bool(dp_cfg.get(DEBUG_FLAG, False)):
        return None
    if int(result.get("d", 0)) != 2:
        return None

    attrs = result.get("attributes") or []
    if len(attrs) != 2 or any(a not in df.columns for a in attrs):
        return None

    frame = df[attrs].apply(pd.to_numeric, errors="coerce").dropna()
    if frame.empty:
        return None

    clipping = result.get("clipping", {})
    for a in attrs:
        b = clipping.get(a, {})
        if "min_value" in b and "max_value" in b:
            frame[a] = frame[a].clip(float(b["min_value"]), float(b["max_value"]))

    max_points = int(dp_cfg.get("debug_plot_max_points", DEFAULT_MAX_POINTS))
    if max_points > 0 and len(frame) > max_points:
        frame = frame.sample(max_points, random_state=0)

    return frame.to_numpy(dtype=float)
