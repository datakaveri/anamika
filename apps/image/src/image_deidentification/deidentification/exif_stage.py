from __future__ import annotations

import io
from pathlib import Path
from typing import BinaryIO

import cv2
import numpy as np
from PIL import ExifTags, Image


def extract_geo_exif(source_path: Path | BinaryIO) -> Image.Exif | None:
    """Read GPS metadata before image detection and return a GPS-only EXIF object.

    Takes a path or a binary file object (io.BytesIO), so an in-memory image
    needs no temporary file."""
    with Image.open(source_path) as source:
        source_exif = source.getexif()
    gps_tag = next((key for key, name in ExifTags.TAGS.items() if name == "GPSInfo"), None)
    if gps_tag is None or gps_tag not in source_exif:
        return None
    exif = Image.Exif()
    exif[gps_tag] = source_exif[gps_tag]
    return exif


def encode_with_geo_exif(
    image: np.ndarray,
    suffix: str,
    strip_exif: bool = True,
    geo_exif: Image.Exif | None = None,
) -> bytes:
    """Encode a BGR image once, as the format `suffix` names (".jpg", ".png"),
    using GPS metadata captured before detection. Same encoder settings as the
    path-based save, so the bytes are identical to what that wrote."""
    fmt = Image.registered_extensions().get(suffix.lower())
    if fmt is None:
        raise ValueError(f"Unsupported output format: {suffix!r}")
    rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    pil_image = Image.fromarray(rgb)
    buffer = io.BytesIO()
    if strip_exif:
        pil_image.save(buffer, format=fmt, exif=geo_exif or Image.Exif(), quality=95, optimize=True)
    else:
        pil_image.save(buffer, format=fmt, quality=95, optimize=True)
    return buffer.getvalue()


def save_with_geo_exif(
    image: np.ndarray,
    output_path: Path,
    strip_exif: bool = True,
    geo_exif: Image.Exif | None = None,
) -> None:
    """Save a BGR image once using GPS metadata captured before detection."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(encode_with_geo_exif(image, output_path.suffix, strip_exif, geo_exif))
