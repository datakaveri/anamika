from __future__ import annotations

import io
from pathlib import Path
from typing import BinaryIO

import cv2
import numpy as np
from PIL import Image

_GPS_IFD = 0x8825  # the GPSInfo pointer tag


# GPS IFD tags that survive: the position itself (version, lat/lon/alt with their
# refs) and the GPS date/time stamps. The rest of the GPS IFD is dropped:
# ProcessingMethod and AreaInformation are free text (often a place name),
# ImgDirection/Dest*/Track/Speed describe the subject or the carrier, and the
# GPS IFD can also hold vendor extras. Position is what a road survey needs.
GPS_KEEP_TAGS = frozenset({0, 1, 2, 3, 4, 5, 6, 7, 29})


def extract_geo_exif(source_path: Path | BinaryIO, strip_gps: bool = False) -> Image.Exif | None:
    """Read GPS metadata before image detection and return a GPS-only EXIF object
    holding only the GPS_KEEP_TAGS (None when there is none, or `strip_gps`).

    Takes a path or a binary file object (io.BytesIO), so an in-memory image
    needs no temporary file.

    The GPS IFD is read with get_ifd(): indexing the Exif returns the IFD's
    file offset (an int) in current Pillow, and writing that offset into a new
    Exif made the later save fail with "'Exif' object has no attribute 'fp'",
    so every image carrying GPS data used to fail."""
    if strip_gps:
        return None
    with Image.open(source_path) as source:
        gps = dict(source.getexif().get_ifd(_GPS_IFD))
    kept = {tag: value for tag, value in gps.items() if tag in GPS_KEEP_TAGS}
    if not kept:
        return None
    exif = Image.Exif()
    exif[_GPS_IFD] = kept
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
