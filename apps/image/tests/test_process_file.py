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
