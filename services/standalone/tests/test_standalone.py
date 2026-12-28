"""End to end through HTTP: what the browser does, against the real SKALD program.

    SKALD_BIN=/path/to/skald_pipeline python3 -m pytest services/standalone/tests -q
"""
import base64
import hashlib
import io
import json
import os
import pathlib
import shutil
import sys
import time

import pytest

HERE = pathlib.Path(__file__).resolve()
REPO = HERE.parents[3]
sys.path[:0] = [str(HERE.parents[1]), str(REPO / "services/middleware"), str(REPO / "enclave/se-manager/enclave"), str(REPO / "enclave/se-manager/lib")]

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

SKALD = os.environ.get("SKALD_BIN", "/usr/local/bin/skald_pipeline")
needs_skald = pytest.mark.skipif(not shutil.which(SKALD), reason="set SKALD_BIN to the skald_pipeline program")
PW = "correct horse battery"


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    root = tmp_path_factory.mktemp("anamika")
    os.environ.update(DATA_ROOT=str(root), SKALD_BIN=SKALD, LLM_SERVICE_URL="http://127.0.0.1:9")
    import auth
    import server
    auth.save_users({u: {"password": auth.hash_password(PW)} for u in ("asha", "ravi")})
    return server.create_app(), root


def login(client, user="asha", pw=PW):
    r = client.post("/login", data={"username": user, "password": pw})
    return r, {"Authorization": "Bearer " + r.headers.get("Location", "=").split("=", 1)[1]}


CSV = "S NO,PMJAY ID,age,gender,District\n" + "".join(
    f"{i},P{i // 2:08d},{20 + i % 50},{'MF'[i % 2]},{'ABCD'[i % 4]}\n" for i in range(4000))
CONFIG = {"operations": ["SKALD"], "data_type": "tabular", "output_renames": {"District": "home_district"}, "tabular": {
    "suppress": ["S NO"], "hashing_with_salt": ["PMJAY ID"], "k_anonymize": {"k": 10}, "suppression_limit": 0.05,
    "pass": "no_bounds", "size": {"age": 2},
    "quasi_identifiers": {"numerical": [{"column": "age"}], "categorical": [{"column": "gender"}, {"column": "District"}]},
    "categorical_hierarchies": {"gender": {"*": ["*"]}, "district": {"*": ["*"]}}}}


def submit(client, headers, csv=CSV, config=CONFIG, chunk=20_000, tamper=False, **body):
    from enclave_direct_upload import chunk_digest_root, encrypt_chunk
    pub = serialization.load_pem_public_key(client.get("/server-key").json["public_key"].encode())
    wrap = lambda k: base64.b64encode(pub.encrypt(k, padding.OAEP(padding.MGF1(hashes.SHA256()), hashes.SHA256(), None))).decode()
    key, out_key, iv = os.urandom(32), os.urandom(32), os.urandom(12)
    r = client.post("/jobs", headers=headers, json={
        "application": "skald", "ingest_mode": "upload", "format": "csv", "filename": "claims.csv",
        "config_ciphertext": Fernet(base64.urlsafe_b64encode(key[16:] + key[:16])).encrypt(json.dumps(config).encode()).decode().rstrip("="),  # as the website sends it
        "base_iv": base64.b64encode(iv).decode(), "output_base_iv": base64.b64encode(os.urandom(12)).decode(),
        "wrapped_key": wrap(key), "output_wrapped_key": wrap(out_key), **body})
    if r.status_code != 201:
        return r, None, None
    job, data = r.json["job_id"], csv.encode()
    parts = [data[i:i + chunk] for i in range(0, len(data), chunk)]
    assert client.post(f"/jobs/{job}/upload/init", headers=headers, json={
        "total_bytes": len(data), "chunk_size": chunk, "total_chunks": len(parts)}).status_code == 200
    digests = []
    for i, p in enumerate(parts):
        ct = encrypt_chunk(key, iv, job, i, len(parts), p)
        digests.append(hashlib.sha256(b"x" + p if tamper else p).hexdigest())
        assert client.put(f"/jobs/{job}/upload/chunk/{i}", headers={**headers, "X-Chunk-SHA256": hashlib.sha256(ct).hexdigest(),
                          "X-Chunk-Plaintext-SHA256": digests[-1]}, data=ct).status_code == 200
    r = client.post(f"/jobs/{job}/upload/complete", headers=headers, json={"chunk_digest_root": chunk_digest_root(digests)})
    return r, job, out_key


def wait(client, headers, job, seconds=60):
    for _ in range(seconds * 5):
        r = client.get(f"/jobs/{job}", headers=headers).json
        if r["state"] in ("COMPLETED", "FAILED", "CANCELLED"):
            return r
        time.sleep(0.2)
    raise AssertionError(r)


def test_sign_in(env):
    c = env[0].test_client()
    assert c.get("/login").status_code == 200
    assert login(c, pw="wrong")[0].status_code == 401 and login(c, user="<b>")[0].status_code == 401
    assert c.get("/jobs").status_code == 401
    forged = base64.urlsafe_b64encode(b'{"sub":"asha"}').decode().rstrip("=")
    assert c.get("/jobs", headers={"Authorization": f"Bearer e30.{forged}.x"}).status_code == 401
    r, h = login(c)
    assert r.status_code == 303 and r.headers["Location"].startswith("/#access_token=")
    assert c.get("/jobs", headers=h).status_code == 200


def test_lockout(env):
    c = env[0].test_client()
    codes = [login(c, user="nobody", pw="x")[0].status_code for _ in range(9)]
    assert codes[-1] == 429 and login(c)[0].status_code == 303


def test_only_uploads_of_tables(env):
    c = env[0].test_client(); h = login(c)[1]
    for body in ({"application": "dp"}, {"ingest_mode": "blob"}, {"format": "dicom"}, {"filename": "x.tar"}):
        assert submit(c, h, **body)[0].status_code == 400
    assert c.post("/privacy/scan", headers=h, json={"dataset_url": "http://example.org/a.csv"}).status_code == 400
    assert c.post("/internal/jobs/x/callback", headers={**h, "X-Callback-Secret": ""}, json={}).status_code == 401


def test_assistant_only_goes_to_the_configured_address(env):
    from routes import privacy
    assert privacy._llm_url() == privacy._llm_url_fallback() == "http://127.0.0.1:9"


@needs_skald
def test_full_run(env):
    from enclave_direct_upload import read_output_container
    app, root = env
    c = app.test_client(); h = login(c)[1]
    r, job, out_key = submit(c, h)
    assert r.status_code == 200, r.json
    done = wait(c, h, job)
    assert done["state"] == "COMPLETED", done
    direct = done["result"]["outputs"]["direct"]
    assert done["output_url"] == direct["outputBlobUrl"]
    assert "sample_generalized_rows" not in json.dumps(done) and str(root) not in json.dumps(done)
    got = c.get("/enclave/output/download", headers=h, query_string={"url": direct["outputBlobUrl"]})
    header, body = read_output_container(io.BytesIO(got.data), out_key)
    lines = body.decode().splitlines()
    assert header["filename"] == "claims_anonymised.csv" and lines[0] == "PMJAY ID,age,gender,home_district"
    assert len(lines) == 4001 and "P00000001" not in body.decode()
    # nothing readable is left behind
    assert not os.listdir(root / "work") and not (root / "spool" / job).exists()
    # another account sees neither the run nor the file
    h2 = login(c, "ravi")[1]
    assert c.get(f"/jobs/{job}", headers=h2).status_code == 404
    assert c.get("/enclave/output/download", headers=h2, query_string={"url": direct["outputBlobUrl"]}).status_code == 404


def document_config(mode, **section):
    return {"data_type": "docs", "docs": {mode: True, "dry_run": False, "input_path": "data", "output_path": "docs",
                                          "output_directory": "output", "default_action": "suppress", **section}}


@needs_skald
@pytest.mark.parametrize("data,config,kept,gone", [
    ([{"person": {"id": "P-0001", "name": "Madeup Person"}, "visit": {"ward": "Blue"}}],
     document_config("nested_json", keep=["[].visit.ward"], hashing_with_salt=["[].person.id"]), "Blue", ("P-0001", "Madeup")),
    ({"resourceType": "Bundle", "type": "collection", "entry": [{"resource": {
        "resourceType": "Patient", "id": "p1", "gender": "female", "name": [{"text": "Madeup Person"}]}}]},
     document_config("fhir_bundle", keep=["Patient.gender"]), "female", ("Madeup",))])
def test_nested_json_and_fhir_return_their_document(env, data, config, kept, gone):
    from enclave_direct_upload import read_output_container
    app, root = env
    c = app.test_client(); h = login(c)[1]
    r, job, out_key = submit(c, h, csv=json.dumps(data), config=config, format="json", filename="records.json")
    assert r.status_code == 200, r.json
    done = wait(c, h, job)
    assert done["state"] == "COMPLETED", done
    outputs = done["result"]["outputs"]
    assert not {"output_directory", "key_census"} & outputs.keys()
    got = c.get("/enclave/output/download", headers=h, query_string={"url": outputs["direct"]["outputBlobUrl"]})
    header, body = read_output_container(io.BytesIO(got.data), out_key)
    text = body.decode()
    assert header["filename"] == "records_anonymised.json" and json.loads(text)
    assert kept in text and not any(v in text for v in gone) and "hash_salt" not in text
    assert not os.listdir(root / "work")


def test_result_is_saved_before_the_run_counts_as_finished(monkeypatch):
    import runner
    calls = []
    monkeypatch.setattr(runner.store, "put_result", lambda *_: calls.append("result"))
    monkeypatch.setattr(runner.store, "set_state", lambda _id, state, **_: calls.append(state))
    monkeypatch.setattr(runner.store, "drop_wrapped_keys", lambda *_: None)
    monkeypatch.setattr(runner.spool, "destroy", lambda *_: None)
    r = runner.Runner.__new__(runner.Runner)
    r._process = lambda *_: {"_url": "local://x"}
    r.run_job("0" * 8)
    assert calls[-2:] == ["result", "COMPLETED"]


def test_document_is_never_taken_from_beside_the_keys(tmp_path):
    from runner import Runner
    (tmp_path / "salts.json").write_text("{}")
    for reported in ("", ".", "./output/..", "missing"):
        assert Runner._document(str(tmp_path), reported) is None
    (tmp_path / "docs").mkdir()
    assert Runner._document(str(tmp_path), "./output/docs") is None
    (tmp_path / "docs" / "a.json").write_text("{}")
    assert Runner._document(str(tmp_path), "./output/docs") == str(tmp_path / "docs" / "a.json")
    (tmp_path / "docs" / "b.json").write_text("{}")
    assert Runner._document(str(tmp_path), "./output/docs") is None


@needs_skald
@pytest.mark.parametrize("section,expect", [
    ({"input": {"postgres": {}}}, "database"), ({"output_sink": {"postgres": {}}}, "database"),
    ({"free_text_anonymization": {"enabled": True, "columns": ["x"]}}, "free-text"),
    ({"suppress": ["no such column"]}, "no such column")])
def test_refused_configs_say_why(env, section, expect):
    app, root = env
    c = app.test_client(); h = login(c)[1]
    cfg = {**CONFIG, "tabular": {**CONFIG["tabular"], **section}}
    done = wait(c, h, submit(c, h, config=cfg)[1])
    assert done["state"] == "FAILED" and expect in done["error"], done
    assert not os.listdir(root / "work")


@needs_skald
def test_damaged_upload(env):
    c = env[0].test_client(); h = login(c)[1]
    done = wait(c, h, submit(c, h, tamper=True)[1])
    assert done["state"] == "FAILED" and "damaged" in done["error"]


def test_opens_a_token_made_by_the_website():
    """Made by encryptWithFernet() in the UI's src/utils/cryptoUtils.ts, key = bytes 0..31."""
    from runner import open_config
    token = "gAAAAABrMkZb5mfJkLMqT0PSORl42y5HslAnRr6VaNM7gikWJbOLW4A5bZqpjSkARbdmE0FlJiUKgKFdh9NIbJUFCRcL_rUVrq7ZgY1TgLJr8ngqACvJtMU"
    assert open_config(bytes(range(32)), token) == b'{"data_type": "claims"}'
