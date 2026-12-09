"""POST /privacy/suggest-config/nested — the passthrough to the LLM service.

The route is thin on purpose, so what is worth pinning is where it is not a
plain proxy: which form fields cross, which errors keep the LLM's user-facing
text and which are reworded, and that a long run holds — and always gives
back — one of the few slots this 8-thread worker can spare.
"""
from __future__ import annotations

import io
import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402


class _Resp:
    def __init__(self, status=200, body=None, text=None):
        self.status_code = status
        self._body = body
        self._text = text

    def json(self):
        if self._body is None:
            raise ValueError("not json")
        return self._body


class TestNestedSuggestPassthrough(unittest.TestCase):

    def setUp(self):
        from flask import Flask
        from routes import privacy

        self.privacy = privacy
        app = Flask(__name__)
        app.config["TESTING"] = True
        privacy.register_privacy_routes(app)
        self.client = app.test_client()

    def _post(self, data=None, files=(("file", "s.json", b'[{"a":{"b":1}}]'),)):
        form = dict(data or {})
        multi = [(field, (io.BytesIO(body), name)) for field, name, body in files]
        payload = {**form}
        for field, f in multi:
            payload.setdefault(field, []).append(f)
        return self.client.post("/privacy/suggest-config/nested", data=payload,
                                content_type="multipart/form-data")

    def test_forwards_files_and_allowed_fields_only(self):
        seen = {}

        def fake(url, **kw):
            seen["url"], seen["kw"] = url, kw
            return _Resp(200, {"config": {"data_type": "s"}, "review": []})

        with mock.patch.object(self.privacy.requests, "post", side_effect=fake):
            resp = self._post({"dataset_name": "grievances", "input_path": "data",
                               "evil": "x"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.get_json()["config"]["data_type"], "s")
        self.assertTrue(seen["url"].endswith("/suggest-config/nested"))
        self.assertEqual(seen["kw"]["data"], {"dataset_name": "grievances", "input_path": "data"})
        (field, (name, body, ctype)), = seen["kw"]["files"]
        self.assertEqual((field, name, ctype), ("file", "s.json", "application/json"))
        self.assertEqual(json.loads(body), [{"a": {"b": 1}}])
        # (connect, read): the connect is bounded separately so a dead VM fails
        # in seconds instead of waiting out the whole read timeout.
        self.assertEqual(seen["kw"]["timeout"],
                         (self.privacy._connect_timeout(), self.privacy._nested_timeout()))

    def test_several_files_all_cross(self):
        seen = {}

        def fake(url, **kw):
            seen["files"] = kw["files"]
            return _Resp(200, {"inventory": []})

        with mock.patch.object(self.privacy.requests, "post", side_effect=fake):
            self._post({"inventory_only": "1"},
                       files=(("file", "a.json", b"{}"), ("file", "b.json", b"{}")))
        self.assertEqual([p[1][0] for p in seen["files"]], ["a.json", "b.json"])

    def test_non_json_file_refused_before_the_llm(self):
        with mock.patch.object(self.privacy.requests, "post") as post:
            resp = self._post(files=(("file", "s.csv", b"a,b"),))
        self.assertEqual(resp.status_code, 400)
        self.assertIn("description", resp.get_json())
        post.assert_not_called()

    def test_no_file(self):
        resp = self.client.post("/privacy/suggest-config/nested", data={},
                                content_type="multipart/form-data")
        self.assertEqual(resp.status_code, 400)

    def test_oversize_is_413(self):
        with mock.patch.object(self.privacy, "MAX_FILE_SIZE", 10), \
                mock.patch.object(self.privacy.requests, "post") as post:
            resp = self._post(files=(("file", "s.json", b"[" + b"1," * 20 + b"1]"),))
        self.assertEqual(resp.status_code, 413)
        post.assert_not_called()

    def test_llm_error_text_reaches_the_user_unchanged(self):
        """Its descriptions are written for the end user — rewording them here
        would throw away the one useful part (the path count, the limit)."""
        body = {"title": "Bad Request", "description": "412 leaf paths exceeds the limit of 40"}
        with mock.patch.object(self.privacy.requests, "post", return_value=_Resp(400, body)):
            resp = self._post()
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.get_json(), body)

    def test_llm_without_the_endpoint_reads_as_unavailable(self):
        with mock.patch.object(self.privacy.requests, "post",
                               return_value=_Resp(404, None, "<html>Not Found</html>")):
            resp = self._post()
        self.assertEqual(resp.status_code, 503)
        self.assertIn("not enabled", resp.get_json()["description"])

    def test_timeout_is_504(self):
        with mock.patch.object(self.privacy.requests, "post",
                               side_effect=requests.exceptions.Timeout()):
            resp = self._post()
        self.assertEqual(resp.status_code, 504)

    def test_connect_timeout_is_503_not_504(self):
        # ConnectTimeout is a Timeout as well as a ConnectionError; a VM that is
        # down must read as unavailable, not as "try fewer fields".
        with mock.patch.object(self.privacy.requests, "post",
                               side_effect=requests.exceptions.ConnectTimeout()):
            resp = self._post()
        self.assertEqual(resp.status_code, 503)
        self.assertIn("not available currently", resp.get_json()["description"])

    def test_unreachable_is_503(self):
        with mock.patch.object(self.privacy.requests, "post",
                               side_effect=requests.exceptions.ConnectionError()):
            resp = self._post()
        self.assertEqual(resp.status_code, 503)

    def test_busy_when_every_slot_is_held(self):
        held = 0
        while self.privacy._nested_slots.acquire(blocking=False):
            held += 1
        try:
            with mock.patch.object(self.privacy.requests, "post") as post:
                resp = self._post()
            self.assertEqual(resp.status_code, 429)
            post.assert_not_called()
            # The inventory is sub-second and is what the user sees while
            # deciding — it must not be blocked behind a long run.
            with mock.patch.object(self.privacy.requests, "post",
                                   return_value=_Resp(200, {"inventory": []})):
                self.assertEqual(self._post({"inventory_only": "1"}).status_code, 200)
        finally:
            for _ in range(held):
                self.privacy._nested_slots.release()

    def test_slot_released_after_failure(self):
        """A leaked slot is permanent until restart: two failed runs and the
        feature 429s for everyone."""
        for _ in range(self.privacy.NESTED_MAX_CONCURRENT + 1):
            with mock.patch.object(self.privacy.requests, "post",
                                   side_effect=requests.exceptions.Timeout()):
                self._post()
        with mock.patch.object(self.privacy.requests, "post",
                               return_value=_Resp(200, {"config": {}})):
            self.assertEqual(self._post().status_code, 200)


class TestNestedSuggestAsyncJobs(unittest.TestCase):
    """async=1: the LLM queues the run and answers 202 with a job id, which the
    UI polls here. The id must only work for whoever started the job."""

    def setUp(self):
        from flask import Flask
        from routes import privacy

        self.privacy = privacy
        privacy._nested_jobs.clear()
        app = Flask(__name__)
        app.config["TESTING"] = True
        privacy.register_privacy_routes(app)
        self.client = app.test_client()

    def _start(self, sub="user-a", job_id="job-1"):
        seen = {}

        def fake(url, **kw):
            seen["data"] = kw["data"]
            return _Resp(202, {"job_id": job_id, "batches": 3, "status": "queued"})

        with mock.patch("auth.current_sub", return_value=sub), \
                mock.patch.object(self.privacy.requests, "post", side_effect=fake):
            resp = self.client.post(
                "/privacy/suggest-config/nested",
                data={"async": "1", "file": (io.BytesIO(b"[]"), "s.json")},
                content_type="multipart/form-data")
        return resp, seen

    def _poll(self, sub, job_id="job-1", llm=None):
        llm = llm or _Resp(200, {"job_id": job_id, "status": "running", "batches_done": 1})
        with mock.patch("auth.current_sub", return_value=sub), \
                mock.patch.object(self.privacy.requests, "get", return_value=llm) as get:
            return self.client.get(f"/privacy/suggest-config/nested/jobs/{job_id}"), get

    def test_async_forwarded_and_202_passed_through(self):
        resp, seen = self._start()
        self.assertEqual(resp.status_code, 202)
        self.assertEqual(resp.get_json()["job_id"], "job-1")
        self.assertEqual(seen["data"].get("async"), "1")

    def test_async_needs_no_slot(self):
        """It returns at once; holding a slot would 429 the next user for nothing."""
        held = 0
        while self.privacy._nested_slots.acquire(blocking=False):
            held += 1
        try:
            resp, _ = self._start()
            self.assertEqual(resp.status_code, 202)
        finally:
            for _ in range(held):
                self.privacy._nested_slots.release()

    def test_owner_can_poll(self):
        self._start("user-a")
        resp, get = self._poll("user-a")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.get_json()["status"], "running")
        self.assertTrue(get.call_args[0][0].endswith("/suggest-config/nested/jobs/job-1"))

    def test_someone_else_gets_404_and_llm_is_not_asked(self):
        self._start("user-a")
        resp, get = self._poll("user-b")
        self.assertEqual(resp.status_code, 404)
        get.assert_not_called()

    def test_unknown_id_is_404(self):
        resp, get = self._poll("user-a", job_id="never-started")
        self.assertEqual(resp.status_code, 404)
        get.assert_not_called()

    def test_result_can_be_fetched_again(self):
        """A response lost on the way must not lose the result."""
        self._start("user-a")
        done = _Resp(200, {"job_id": "job-1", "status": "succeeded", "result": {"config": {}}})
        self.assertEqual(self._poll("user-a", llm=done)[0].status_code, 200)
        self.assertEqual(self._poll("user-a", llm=done)[0].status_code, 200)

    def test_id_forgotten_once_llm_expires_it(self):
        self._start("user-a")
        gone = _Resp(404, {"title": "Not Found", "description": "expired"})
        self.assertEqual(self._poll("user-a", llm=gone)[0].status_code, 404)
        self.assertNotIn("job-1", self.privacy._nested_jobs)


if __name__ == "__main__":
    unittest.main(verbosity=2)
