import logging
import os
import re
from typing import Dict, List, Tuple

import pandas as pd

from models.types import DatasetProfile
from services.synonyms import canonical

logger = logging.getLogger(__name__)

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models", "classifier.pkl")

_model_cache = None


def _load_model():
    global _model_cache
    if _model_cache is not None:
        return _model_cache
    if not os.path.exists(MODEL_PATH):
        logger.warning("Local classifier not found at %s. Run: python train_classifier.py", MODEL_PATH)
        return None
    import joblib
    _model_cache = joblib.load(MODEL_PATH)
    logger.info("Local classifier loaded from %s", MODEL_PATH)
    return _model_cache


def _to_features(col_names: List[str], profile: DatasetProfile) -> pd.DataFrame:
    rows = []
    for name in col_names:
        stats = profile.columns.get(name)
        dtype = stats.dtype if stats else "unknown"
        resolved = canonical(name)
        rows.append({
            "name_normalized": re.sub(r"[^a-z0-9]", "", resolved.lower()),
            "name_spaced": re.sub(r"[^a-z0-9]", " ", resolved.lower()).strip(),
            "dtype": dtype,
        })
    return pd.DataFrame(rows)


def classify_unknown_columns(
    unknown_cols: List[str], profile: DatasetProfile
) -> Tuple[Dict[str, str], List[str]]:
    """
    Returns:
        classified   — dict of column → action for confident predictions
        review_needed — columns the model wasn't confident enough about
    """
    if not unknown_cols:
        return {}, []

    artifact = _load_model()
    if artifact is None:
        return {}, list(unknown_cols)

    pipeline = artifact["pipeline"]
    threshold = artifact["threshold"]

    X = _to_features(unknown_cols, profile)
    proba = pipeline.predict_proba(X)
    predictions = pipeline.predict(X)

    classified: Dict[str, str] = {}
    review_needed: List[str] = []

    for col, action, confidence in zip(unknown_cols, predictions, proba.max(axis=1)):
        if action == "ignore":
            continue
        if confidence >= threshold:
            classified[col] = action
            logger.info("  %s → %s (%.2f)", col, action, confidence)
        else:
            review_needed.append(col)
            logger.info("  %s → review_needed (top: %s, %.2f)", col, action, confidence)

    return classified, review_needed
