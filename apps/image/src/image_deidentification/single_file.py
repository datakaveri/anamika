"""
single_file.py -- anonymise ONE image held in memory.

    from image_deidentification.single_file import Engines, FileResult, process_file

    engines = Engines.load(config)                        # once per worker / Ray actor
    result = process_file(data, "site/a.jpg", config, engines)   # per file

Why this exists: main.py loads the YOLO / DeepLab / EasyOCR models once per
worker process and walks a directory. A Ray Data actor needs the same pipeline
as a function of (bytes, config) so the models stay loaded across many files.
process_file is that function; it calls main.anonymize_image_bytes, the very
code the CLI runs, so there is one implementation.

No filesystem writes, no network calls, no global state; deterministic given
the models and config. A per-file failure comes back as FileResult(ok=False,
error_code=...) and never raises.

`audit` is PHI-free: image size, detection COUNTS, quality, timings, metadata
policy. The recognised plate text and every box position stay out of it
(the CLI writes plate text to its CSV; a caller that wants it can call
main.anonymize_image_bytes directly).
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from PIL import Image

from image_deidentification import main as pipeline

# Stable error codes.
DECODE_FAILED = "DECODE_FAILED"
UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT"
INVALID_CONFIG = "INVALID_CONFIG"
PROCESS_FAILED = "PROCESS_FAILED"


@dataclass
class FileResult:
    ok: bool
    output: bytes | None  # anonymised image bytes; None when ok is False
    output_rel_path: str | None  # == rel_path; the extension picks the format
    audit: dict[str, Any] = field(default_factory=dict)  # PHI-free
    error_code: str | None = None


def settings_from_config(config: dict[str, Any] | None) -> dict[str, Any]:
    """The settings dict main.main() builds, from a config mapping alone
    (config values over DEFAULT_CONFIG, same coercions). Raises ValueError on a
    value that does not coerce."""
    merged = {**pipeline.DEFAULT_CONFIG, **(config or {})}
    d = pipeline.DEFAULT_CONFIG
    return {
        "weights": pipeline.resolve_path(merged["weights"]),
        "device": str(merged["device"]),
        "mask_mode": str(merged["mask_mode"]),
        "ocr": bool(merged["ocr"]),
        "ocr_langs": str(merged["ocr_langs"]),
        "conf": float(merged["conf"]),
        "imgsz": int(merged["imgsz"]),
        "high_thresh": float(merged["high_thresh"]),
        "low_thresh": float(merged["low_thresh"]),
        "exif_strip": bool(merged["exif_strip"]),
        "strip_gps": bool(merged["strip_gps"]),
        "watermark_removal": bool(merged["watermark_removal"]),
        "human_mask": bool(merged["human_mask"]),
        "human_mask_mode": str(merged["human_mask_mode"]),
        "human_blur_kernel": int(merged["human_blur_kernel"]),
        "human_dilation_size": int(merged["human_dilation_size"]),
        "plate_mask": bool(merged["plate_mask"]),
        "resizing": bool(merged["resizing"]),
        "workers": int(merged.get("workers", d["workers"])),
        "max_gpu_workers": int(merged.get("max_gpu_workers", d["max_gpu_workers"])),
        "worker_start_method": str(merged.get("worker_start_method", d["worker_start_method"])),
        "log_file": merged.get("log_file", d["log_file"]),
    }


class Engines:
    """The loaded models, built once per worker: (yolo, deeplab, deeplab
    device, easyocr reader), as main.load_models returns them. Pass `models`
    yourself (tests, an actor with its own detectors) to skip load()."""

    def __init__(self, models: tuple[Any, Any, Any, Any] = (None, None, None, None), device: str = "cpu"):
        self.models = tuple(models)
        self.device = device

    @classmethod
    def load(cls, config: dict[str, Any] | None, model_dir: str | None = None) -> "Engines":
        """Loads the models `config` enables via main.load_models, exactly as a
        CLI worker does. `model_dir` is where a provisioned worker keeps them
        (plate weights, EasyOCR and torchvision caches); see load_models."""
        settings = settings_from_config(config)
        if settings["device"] == "auto":
            import torch

            settings["device"] = "cuda" if torch.cuda.is_available() else "cpu"
        loaded = pipeline.load_models(
            settings["plate_mask"],
            settings["human_mask"],
            settings["watermark_removal"],
            settings["ocr"],
            settings["weights"],
            settings["device"],
            settings["ocr_langs"],
            model_dir=model_dir,
        )
        return cls(loaded[:4], settings["device"])


def _fail(code: str, started: float, exc: Exception | None = None) -> FileResult:
    audit = {
        "error_type": type(exc).__name__ if exc is not None else None,
        "timings_s": {"total": round(time.perf_counter() - started, 3)},
    }
    return FileResult(False, None, None, audit, code)


def process_file(data: bytes, rel_path: str, config: dict[str, Any] | None, engines: Engines) -> FileResult:
    """Anonymises `data` (the bytes of one image); see the module doc. The
    output format follows rel_path's extension (".jpg", ".png", ...)."""
    started = time.perf_counter()
    try:
        settings = settings_from_config(config)
    except (ValueError, TypeError) as e:
        return _fail(INVALID_CONFIG, started, e)
    if settings["device"] == "auto":
        settings["device"] = engines.device
    suffix = "." + rel_path.rsplit(".", 1)[-1] if "." in rel_path.rsplit("/", 1)[-1] else ""
    if Image.registered_extensions().get(suffix.lower()) is None:
        return _fail(UNSUPPORTED_FORMAT, started)

    try:
        encoded, info = pipeline.anonymize_image_bytes(data, suffix, engines.models, settings)
    except pipeline.ImageDecodeError as e:
        return _fail(DECODE_FAILED, started, e)
    except Exception as e:  # noqa: BLE001 -- a detector or encoder failing must not kill the actor
        return _fail(PROCESS_FAILED, started, e)

    det = info["detections"]
    human = det.get("human_mask")
    audit = {
        "image_width_px": info["image_width_px"],
        "image_height_px": info["image_height_px"],
        "quality": info["quality"],
        "quality_score": info["quality_score"],
        "plate_detection_count": len(det.get("plates", [])),
        "human_mask_pixels": int(np.count_nonzero(human > 0)) if human is not None else 0,
        "watermark_detection_count": len(det.get("watermarks", [])),
        "metadata_policy": (
            "gps_position_only" if settings["exif_strip"] and not settings["strip_gps"] else "none"
        ),
        "timings_s": {
            **{k: round(v, 3) for k, v in info["timings"].items()},
            "total": round(time.perf_counter() - started, 3),
        },
    }
    return FileResult(True, encoded, rel_path, audit, None)
