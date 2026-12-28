"""The privacy assistant reads a sample: header + 10 rows, whatever the source.

Pinned here: the sampler's edge cases (quoted newlines, BOM, a cut mid-row), that a
browser upload and a cloud URL both reach the LLM service as that sample, that a
cloud file is read only SAMPLE_BYTES far, and that column_warnings crosses both
phase responses.
"""
from __future__ import annotations

import csv
import io
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _rows(b: bytes):
    return list(csv.reader(io.StringIO(b.decode())))


class _Resp:
    def __init__(self, status=200, body=None):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


WARNING = {"column": "status", "severity": "critical", "message": "x"}


class TestSampleCsv(unittest.TestCase):

    def setUp(self):
        from routes import privacy
        self.p = privacy

    def test_any_row_count(self):
        for n in (0, 1, 2, 10, 11, 100000):
            data = ("a,b\n" + "".join(f"{i},v{i}\n" for i in range(n))).encode()
            head = data[: self.p.SAMPLE_BYTES]
            out = _rows(self.p._sample_csv(head, truncated=len(data) > self.p.SAMPLE_BYTES))
            self.assertEqual(out[0], ["a", "b"])
            self.assertEqual(out[1:], [[str(i), f"v{i}"] for i in range(min(n, 10))], n)

    def test_quoted_newlines_and_bom(self):
        data = '\ufeffname,remarks\n"Ravi","line1\nline2"\n"Asha","ok"\n'.encode()
        self.assertEqual(_rows(self.p._sample_csv(data, False)),
                         [["name", "remarks"], ["Ravi", "line1\nline2"], ["Asha", "ok"]])

    def test_cut_mid_row_drops_the_partial_record(self):
        self.assertEqual(_rows(self.p._sample_csv(b"a,b\n1,full\n2,par", True)),
                         [["a", "b"], ["1", "full"]])
        self.assertEqual(_rows(self.p._sample_csv(b'a,b\n1,full\n2,"open\nquote', True))[:2],
                         [["a", "b"], ["1", "full"]])
        cut = ("a,b\n" + "".join(f"{i},z\n" for i in range(9)) + "9,zz").encode()
        self.assertEqual(_rows(self.p._sample_csv(cut, True))[-1], ["8", "z"])

    def test_multibyte_character_split_by_the_cut(self):
        data = "a,b\n1,नमस्ते\n2,ok\n".encode()
        self.assertNotIn("\ufffd", self.p._sample_csv(data[:-5], True).decode())


class TestScanSendsSample(unittest.TestCase):

    def setUp(self):
        from flask import Flask
        from routes import privacy
        self.p = privacy
        app = Flask(__name__)
        app.config["TESTING"] = True
        privacy.register_privacy_routes(app)
        self.client = app.test_client()
        self.sent = []

        def fake_post(url, **kw):
            self.sent.append(kw.get("files", {}).get("file", (None, b""))[1])
            return _Resp(200, {"individual_candidates": [], "notes": [], "k": 2,
                               "suppression_limit": 20, "column_warnings": [WARNING]})
        self.patch = mock.patch.object(privacy.requests, "post", side_effect=fake_post)
        self.patch.start()
        self.addCleanup(self.patch.stop)
        mock.patch.object(privacy, "_fire_history", lambda *a, **k: None).start()
        self.addCleanup(mock.patch.stopall)

    def test_upload_is_cut_to_header_plus_ten_rows(self):
        big = ("status,age\n" + "".join(f"{i},{i % 90}\n" for i in range(50000))).encode()
        r = self.client.post("/privacy/scan", data={"file": (io.BytesIO(big), "d.csv")},
                             content_type="multipart/form-data")
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(len(_rows(self.sent[0])), 11)
        body = r.get_json()
        self.assertEqual(body["column_warnings"], [WARNING])
        self.assertEqual(body["row_count"], 10)

    def test_cloud_file_is_read_only_sample_bytes_far(self):
        seen = {}

        def fake_fetch(url, **kw):
            seen.update(kw)
            return ("status,age\n" + "".join(f"{i},1\n" for i in range(20))).encode()
        with mock.patch.object(self.p.net_guard, "fetch", side_effect=fake_fetch):
            r = self.client.post("/privacy/scan", json={"dataset_url": "https://x.blob.core.windows.net/c/d.csv"})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(seen["truncate"])
        self.assertEqual(seen["max_bytes"], self.p.SAMPLE_BYTES + 1)
        self.assertEqual(len(_rows(self.sent[0])), 11)

    def test_header_only_file_is_accepted_and_empty_refused(self):
        r = self.client.post("/privacy/scan", data={"file": (io.BytesIO(b"a,b\n"), "d.csv")},
                             content_type="multipart/form-data")
        self.assertEqual(r.status_code, 200)
        r = self.client.post("/privacy/scan", data={"file": (io.BytesIO(b""), "d.csv")},
                             content_type="multipart/form-data")
        self.assertEqual(r.status_code, 400)

    def test_suggest_passes_column_warnings(self):
        r = self.client.post("/privacy/scan", data={"file": (io.BytesIO(b"a\n1\n"), "d.csv")},
                             content_type="multipart/form-data")
        sid = r.get_json()["session_id"]
        r = self.client.post("/privacy/suggest", json={"session_id": sid, "confirmed_identifiers": []})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.get_json()["column_warnings"], [WARNING])


class TestFetchTruncate(unittest.TestCase):

    def test_truncate_cuts_instead_of_refusing(self):
        import net_guard

        class R:
            def stream(self, n):
                for _ in range(100):
                    yield b"x" * 1000
        self.assertEqual(len(net_guard._read_capped(R(), 2500, truncate=True)), 2500)
        with self.assertRaises(net_guard.BlockedURL):
            net_guard._read_capped(R(), 2500)


if __name__ == "__main__":
    unittest.main()
