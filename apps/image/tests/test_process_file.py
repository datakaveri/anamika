"""process_file: one in-memory image, models held by the caller. Synthetic
images and fake detectors only; no model weights are loaded."""

import io
import json

import numpy as np
import pytest
from PIL import Image

from image_deidentification import main as pipeline
from image_deidentification.deidentification import PlateDetection
from image_deidentification.single_file import Engines, FileResult, process_file

PLATE_TEXT = "KA01AB1234"


@pytest.fixture(autouse=True)
def fake_detectors(monkeypatch):
    def fake(image, models, settings):
        h, w = image.shape[:2]
        mask = np.zeros((h, w), np.uint8)
        mask[h // 2 : h // 2 + h // 5, w // 8 : w // 8 + w // 6] = 255
        plate = PlateDetection((w // 3, h // 3, w // 3 + w // 5, h // 3 + h // 10), PLATE_TEXT, 0.9, "plate")
        return (
            {"plates": [plate], "human_mask": mask, "watermarks": [(0, 0, w // 4, h // 12)]},
            {"detection_wall_seconds": 0.0},
            "fake",
        )

    monkeypatch.setattr(pipeline, "run_detections", fake)


def synthetic(fmt="JPEG", size=(320, 240), **save_kwargs):
    rng = np.random.default_rng(1)
    img = Image.fromarray(rng.integers(0, 255, (size[1], size[0], 3), dtype=np.uint8))
    buf = io.BytesIO()
    img.save(buf, fmt, **save_kwargs)
    return buf.getvalue()


def decode(data):
    return Image.open(io.BytesIO(data))


def test_redacts_and_returns_bytes_in_the_requested_format():
    cfg = {"mask_mode": "black", "human_mask_mode": "black", "resizing": False}
    res = process_file(synthetic("PNG"), "site/a.png", cfg, Engines())
    assert isinstance(res, FileResult) and res.ok and res.error_code is None
    assert res.output_rel_path == "site/a.png"
    out = decode(res.output)
    assert out.format == "PNG" and out.size == (320, 240)
    px = np.asarray(out)
    assert px[80:90, 110:150].max() == 0  # the plate box is blacked out (PNG is lossless)
    assert px[130:165, 45:90].max() == 0  # and the person mask


def test_audit_has_counts_and_no_plate_text():
    res = process_file(synthetic(), "a.jpg", {}, Engines())
    assert res.audit["plate_detection_count"] == 1
    assert res.audit["watermark_detection_count"] == 1
    assert PLATE_TEXT not in json.dumps(res.audit)


def test_format_follows_the_extension():
    res = process_file(synthetic("PNG"), "a.jpg", {}, Engines())  # PNG in, JPEG out
    assert decode(res.output).format == "JPEG"


def test_failures_are_results_not_exceptions():
    bad = process_file(b"definitely not an image", "a.jpg", {}, Engines())
    assert (bad.ok, bad.output, bad.error_code) == (False, None, "DECODE_FAILED")
    fmt = process_file(synthetic(), "a.xyz", {}, Engines())
    assert fmt.error_code == "UNSUPPORTED_FORMAT"
    cfg = process_file(synthetic(), "a.jpg", {"conf": "not a number"}, Engines())
    assert cfg.error_code == "INVALID_CONFIG"


def test_a_failing_detector_is_a_result(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("model blew up")

    monkeypatch.setattr(pipeline, "run_detections", boom)
    res = process_file(synthetic(), "a.jpg", {}, Engines())
    assert (res.ok, res.error_code) == (False, "PROCESS_FAILED")


def test_writes_no_files(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    process_file(synthetic(), "a.jpg", {}, Engines())
    assert list(tmp_path.iterdir()) == []


def test_deterministic():
    data = synthetic()
    assert process_file(data, "a.jpg", {}, Engines()).output == process_file(data, "a.jpg", {}, Engines()).output


def test_cli_and_process_file_share_one_implementation(tmp_path):
    data = synthetic()
    src, dst = tmp_path / "in.jpg", tmp_path / "out.jpg"
    src.write_bytes(data)
    settings = {**pipeline.DEFAULT_CONFIG, "device": "cpu"}
    pipeline.process_image(src, dst, (None,) * 4, settings)
    assert dst.read_bytes() == process_file(data, "in.jpg", {"device": "cpu"}, Engines()).output


# ── metadata: nothing but the GPS position survives ──────────────────────────
def exif_with_everything():
    e = Image.Exif()
    e[0x010F] = "SyntheticCam"  # Make
    e[0x0110] = "Model X"
    e[0xA431] = "SERIAL-123456"  # BodySerialNumber
    e[0x013B] = "Jane Doe"  # Artist
    e[0x8298] = "(c) Jane Doe"  # Copyright
    e[0x8825] = {
        1: "N", 2: (12.0, 58.0, 30.0), 3: "E", 4: (77.0, 35.0, 10.0), 5: 0, 6: 920.0,
        17: 123.0,  # GPSImgDirection
        27: b"ASCII\0\0\0GPS-PROC-METHOD",
        28: b"ASCII\0\0\0MY HOME STREET",  # GPSAreaInformation
    }
    return e


def jpeg_with_xmp_iptc_icc():
    """A JPEG with EXIF + an XMP packet (APP1), IPTC (APP13) and an ICC profile
    (APP2), inserted by hand after the SOI marker."""
    base = synthetic("JPEG", exif=exif_with_everything())
    xmp = b"http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>PHOTOGRAPHER-JANE-DOE</x:xmpmeta>"
    iptc = b"Photoshop 3.0\x008BIM\x04\x04IPTC-CAPTION-JANE-DOE"
    icc = b"ICC_PROFILE\0\x01\x01" + b"\0" * 32
    segs = b"".join(b"\xff" + bytes([m]) + (len(p) + 2).to_bytes(2, "big") + p
                    for m, p in ((0xE1, xmp), (0xED, iptc), (0xE2, icc)))
    return base[:2] + segs + base[2:]


def test_only_gps_position_survives_in_a_jpeg():
    src = jpeg_with_xmp_iptc_icc()
    for needle in (b"SyntheticCam", b"SERIAL-123456", b"JANE-DOE", b"ns.adobe.com", b"Photoshop 3.0", b"ICC_PROFILE"):
        assert needle in src  # the fixture really carries them
    # The position is kept only when a job asks for it (default strips it since 2026-11-26).
    res = process_file(src, "a.jpg", {"resizing": False, "strip_gps": False}, Engines())
    assert res.ok
    for needle in (b"SyntheticCam", b"Model X", b"SERIAL-123456", b"Jane Doe", b"JANE-DOE", b"ns.adobe.com",
                   b"Photoshop 3.0", b"ICC_PROFILE", b"GPS-PROC-METHOD", b"MY HOME STREET"):
        assert needle not in res.output, needle
    exif = decode(res.output).getexif()
    assert set(exif.keys()) == {0x8825}
    gps = exif.get_ifd(0x8825)
    assert set(gps) == {1, 2, 3, 4, 5, 6}  # position only: no direction, method or area
    assert gps[1] == "N" and gps[3] == "E" and tuple(float(x) for x in gps[2]) == (12.0, 58.0, 30.0)
    assert res.audit["metadata_policy"] == "gps_position_only"


def test_strip_gps_leaves_no_metadata_at_all():
    res = process_file(jpeg_with_xmp_iptc_icc(), "a.jpg", {"strip_gps": True}, Engines())
    assert res.ok and len(decode(res.output).getexif()) == 0
    assert res.audit["metadata_policy"] == "none"
    off = process_file(jpeg_with_xmp_iptc_icc(), "a.jpg", {"exif_strip": False}, Engines())
    assert len(decode(off.output).getexif()) == 0


def test_png_text_and_exif_chunks_are_dropped():
    from PIL.PngImagePlugin import PngInfo

    info = PngInfo()
    info.add_text("Author", "PHOTOGRAPHER-JANE-DOE")
    info.add_itxt("XML:com.adobe.xmp", "<x:xmpmeta>JANE-DOE</x:xmpmeta>")
    src = synthetic("PNG", pnginfo=info, exif=exif_with_everything())
    assert b"JANE-DOE" in src
    res = process_file(src, "a.png", {"strip_gps": False}, Engines())  # position kept only on request
    assert res.ok and b"JANE-DOE" not in res.output and b"SERIAL-123456" not in res.output
    assert set(decode(res.output).getexif().get_ifd(0x8825)) == {1, 2, 3, 4, 5, 6}


def test_default_strips_the_gps_position_too():
    """Since 2026-11-26 the default leaves no metadata at all, GPS position included."""
    res = process_file(jpeg_with_xmp_iptc_icc(), "a.jpg", {"resizing": False}, Engines())
    assert res.ok
    from PIL import Image as _Image
    import io as _io
    assert 0x8825 not in _Image.open(_io.BytesIO(res.output)).getexif()
    assert res.audit["metadata_policy"] == "none"
