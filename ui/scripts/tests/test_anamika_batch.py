"""
Tests for scripts/anamika_batch.py.

    python3 -m unittest discover -s scripts/tests -v

The TestAgainstTypeScript cases run the UI's own modules under bun
(scripts/tests/ts_vectors.ts) and require byte-identical results; they are
skipped when bun is not installed. Real grievance CSVs are included in the
comparison when ~/Downloads/Grievance_Unique_Files exists.
"""

from __future__ import annotations

import base64
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))

import anamika_batch as ab  # noqa: E402

GOLDEN = (HERE / "fixtures" / "golden_userhistory_config.json").read_text(encoding="utf-8").strip()
GRIEVANCE_DIR = Path("~/Downloads/Grievance_Unique_Files").expanduser()
USERHISTORY_COLUMNS = ["regno", "srno", "operatorid", "actiontype", "actiondate", "m_remarks"]
DATE_POSITIONS = [6, 7, 9, 10, 12, 13, 15, 16, 18, 19]


class TestConfigAgainstUiExport(unittest.TestCase):
    """The config exported from the UI for jan_samvaad_m_userhistory.csv."""

    def test_summary_reproduces_export_byte_for_byte(self):
        # The form state that export implies. `masking` sits after
        # free_text_anonymization in both `operations` and the block, which
        # applySuggestions never produces on its own (it adds masking before
        # free text) — so masking came from a later chat/panel step, applied
        # here in the same order.
        form = ab.seed_form("jan_samvaad_m_userhistory.csv", USERHISTORY_COLUMNS)
        ab.apply_phase2(form, ab.normalise_phase2({
            "hashing_with_salt": ["operatorid"],
            "free_text_anonymization": ["m_remarks"],
        }), ab.normalise_phase1({}))
        form.change("jan_samvaad_m_userhistory.masking", ["actiondate"])
        form.change("jan_samvaad_m_userhistory.masking_params.actiondate.characters_to_mask", DATE_POSITIONS)
        form.change("operations", form.get("operations") + ["masking"])
        ab.mount_review_panels(form, {})
        self.assertEqual(ab.run_blockers(form.values), [])
        self.assertEqual(ab.incomplete_masking_columns(form.values), [])

        config = ab.summary_build(form.values, {})
        self.assertEqual(ab.js_stringify(config, 2), GOLDEN)

    def test_phase2_path_yields_same_config_modulo_order(self):
        form = ab.seed_form("jan_samvaad_m_userhistory.csv", USERHISTORY_COLUMNS)
        ab.apply_phase2(form, ab.normalise_phase2({
            "hashing_with_salt": ["operatorid"],
            "free_text_anonymization": ["m_remarks"],
            "masking": [{"column": "actiondate", "characters_to_mask": DATE_POSITIONS}],
        }), ab.normalise_phase1({}))
        ab.mount_review_panels(form, {})
        config = ab.summary_build(form.values, {})
        self.assertEqual(config["operations"], ["hashing_with_salt", "masking", "free_text_anonymization"])
        golden = json.loads(GOLDEN)
        golden["operations"] = config["operations"]
        self.assertEqual(json.loads(ab.js_stringify(config)), golden)


class TestConfigBuilder(unittest.TestCase):
    def build(self, phase2, columns, rows, file_name="data.csv", k=None, sl=None):
        form = ab.seed_form(file_name, columns)
        ab.apply_phase2(form, ab.normalise_phase2(phase2), ab.normalise_phase1({}))
        types = ab.detect_all_column_types(rows)
        ab.mount_review_panels(form, types)
        if k is not None:
            form.change(f"{ab.data_type_for(file_name)}.k_anonymize.k", k)
        if sl is not None:
            form.change(f"{ab.data_type_for(file_name)}.suppression_limit", sl)
        return form, ab.summary_build(form.values, types)

    def test_skald_blocks_without_k_and_merges_defaults_first(self):
        rows = [{"age": "31", "district": "Karnal", "pin": "132001"}, {"age": "45", "district": "Hisar", "pin": "125001"}]
        phase2 = {"quasi_identifiers": {"categorical": [{"column": "district"}], "numerical": [{"column": "age", "type": "range"}]}}
        form, _ = self.build(phase2, ["age", "district", "pin"], rows)
        self.assertEqual([b for b, _ in ab.run_blockers(form.values)], ["k-missing", "suppression-limit-missing"])

        form, config = self.build(phase2, ["age", "district", "pin"], rows, k=5, sl=0.02)
        block = config["data"]
        self.assertEqual(list(block)[:2], ["k_anonymize", "suppression_limit"])  # deepMerge moves them first
        self.assertEqual(block["k_anonymize"], {"k": 5})
        self.assertEqual(block["pass"], "no_bounds")
        # The LLM's categorical/numerical split is discarded: Summary re-splits by local type detection.
        self.assertEqual(block["quasi_identifiers"], {
            "categorical": [{"column": "district"}],
            "numerical": [{"column": "age", "type": "int", "size": 2}],
        })
        self.assertEqual(block["generalize"], ["district", "age"])
        self.assertEqual(config["operations"], ["SKALD"])

    def test_tokenization_params_replaced_by_ui_defaults(self):
        _, config = self.build({"tokenization": [{"column": "phone", "prefix": "PH", "digits": 4}]}, ["phone"], [{"phone": "98"}])
        self.assertEqual(config["data"]["tokenization"], [{"column": "phone", "prefix": "TK-", "digits": 8}])

    def test_encrypt_format_preserving(self):
        _, config = self.build({"encrypt": [{"aadhaar": {"format_preserving": True}}, {"name": {}}]}, ["aadhaar", "name"], [{}])
        self.assertEqual(config["data"]["encrypt"], [{"aadhaar": {"format_preserving": True}}, {"name": {"format_preserving": False}}])

    def test_numeric_looking_column_names_become_numbers(self):
        _, config = self.build({"suppress": ["2024", "name"]}, ["2024", "name"], [{}])
        self.assertEqual(ab.js_stringify(config["data"]["suppress"]), '[2024,"name"]')

    def test_empty_phase2_is_a_blocker(self):
        form, _ = self.build({}, ["a"], [{"a": "1"}])
        self.assertEqual(ab.run_blockers(form.values)[0][0], "no-technique")

    def test_masking_without_positions_is_incomplete(self):
        form, _ = self.build({"masking": [{"column": "phone"}]}, ["phone"], [{"phone": "98"}])
        self.assertEqual(ab.incomplete_masking_columns(form.values), ["phone"])


class TestFlattenNewlines(unittest.TestCase):
    def test_only_quoted_breaks_change(self):
        import csv
        import io
        src = 'a,b\r\n1,"x\r\ny"\r\n2,"say ""hi""\nthen\rgo"\r\n3,plain\r\n'.encode()
        out, n = ab.flatten_quoted_newlines(src)
        self.assertEqual(n, 3)
        self.assertEqual(out, 'a,b\r\n1,"x y"\r\n2,"say ""hi"" then go"\r\n3,plain\r\n'.encode())
        before = list(csv.reader(io.StringIO(src.decode(), newline="")))
        after = list(csv.reader(io.StringIO(out.decode(), newline="")))
        self.assertEqual(len(before), len(after))
        self.assertEqual([r[0] for r in before], [r[0] for r in after])

    def test_real_file_keeps_record_count(self):
        import csv
        import io
        p = GRIEVANCE_DIR / "jan_samvaad_casereport.csv"
        if not p.exists():
            self.skipTest("grievance files not present")
        data = p.read_bytes()
        out, n = ab.flatten_quoted_newlines(data)
        rows = lambda b: list(csv.reader(io.StringIO(b.decode("utf-8-sig"), newline="")))
        a, b = rows(data), rows(out)
        self.assertGreater(n, 0)
        self.assertEqual(len(a), len(b))
        self.assertFalse(any("\n" in f or "\r" in f for r in b for f in r))
        self.assertEqual([r[:1] for r in a], [r[:1] for r in b])


class TestFinalForm(unittest.TestCase):
    def test_setting_undefined_deletes_and_collapses(self):
        f = ab.Form()
        f.change("a.b", 1)
        f.change("a.b", ab.UNDEFINED)
        self.assertEqual(f.values, {})

    def test_numeric_data_type_throws_like_final_form(self):
        f = ab.seed_form("x.csv", ["a"])
        with self.assertRaises(ValueError):
            f.change("2024.insensitive_columns", ["a"])

    def test_dotted_column_nests(self):
        f = ab.Form()
        f.change("d.masking_params.a.b.masking_char", "#")
        self.assertEqual(f.values, {"d": {"masking_params": {"a": {"b": {"masking_char": "#"}}}}})


class TestCrypto(unittest.TestCase):
    def test_fernet_is_spec_fernet_with_swapped_halves(self):
        key = os.urandom(32)
        token = ab.fernet_encrypt(b"hello config", key)
        self.assertNotIn("=", token)
        spec_key = base64.urlsafe_b64encode(key[16:] + key[:16])  # spec: signing half first
        self.assertEqual(Fernet(spec_key).decrypt(token + "=" * (-len(token) % 4)), b"hello config")

    def test_nonce_carry_and_wrap(self):
        self.assertEqual(ab.derive_chunk_nonce(b"\x00" * 11 + b"\xff", 1), b"\x00" * 10 + b"\x01\x00")
        self.assertEqual(ab.derive_chunk_nonce(b"\xff" * 12, 1), b"\x00" * 12)

    def test_output_container_roundtrip(self):
        key = os.urandom(32)
        aead = AESGCM(key)
        base_iv = os.urandom(12)
        chunks = [b"a,b\n1,2\n", b"3,4\n"]
        digests = [ab.sha256_hex(c) for c in chunks]
        header = json.dumps({
            "filename": "x.csv", "content_type": "text/csv", "total_bytes": 12, "chunk_size": 8,
            "total_chunks": 2, "base_iv": base64.b64encode(base_iv).decode(), "chunk_digests": digests,
            "plaintext_sha256": ab.chunk_digest_root(digests), "run_id": "job-1",
        }).encode()
        blob = ab.OUTPUT_MAGIC + struct.pack(">I", len(header)) + header
        for i, c in enumerate(chunks):
            ct = aead.encrypt(ab.derive_chunk_nonce(base_iv, i), c, ab.chunk_aad("job-1", i, 2))
            blob += struct.pack(">I", len(ct)) + ct
        out = bytearray()
        ab.decrypt_output_container([blob[i:i + 5] for i in range(0, len(blob), 5)], aead, out.extend)
        self.assertEqual(bytes(out), b"".join(chunks))

        with self.assertRaises(RuntimeError):
            ab.decrypt_output_container([blob], AESGCM(os.urandom(32)), lambda _: None)


NUMBER_CASES = ["", " 12 ", "\t7\n", "0x1f", "0X1F", "0b101", "0o17", "1e21", "1e-7", "0.000001", "1e-6",
                "123456789012345678901", "12345678901234567890", "Infinity", "-Infinity", "-0", "1_000",
                "abc", "*", "2024", ".5", "5.", "+3", "1.50", "0.1", "100", "1e3", " 12", "0x", "--1",
                "9007199254740993", "3.14159265358979323846", "5e-324", "1.7976931348623157e308", "2e308"]


@unittest.skipUnless(shutil.which("bun"), "bun is not installed")
class TestAgainstTypeScript(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="anamika-xcheck-", dir=HERE))
        cls.csv_paths = cls._synthetic_csvs(cls.tmp)
        if GRIEVANCE_DIR.is_dir():
            cls.csv_paths += sorted(str(p) for p in GRIEVANCE_DIR.glob("*.csv"))

        priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.priv = priv
        cls.pem = priv.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
        der_b64 = base64.b64encode(priv.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
        cls.claims = {"x-ms-runtime": {"client-payload": {"public key": base64.b64encode(der_b64.encode()).decode()}}}

        cls.key = os.urandom(32)
        cls.base_iv = bytes.fromhex("00000000000000fffffffffe")
        cls.plaintext = os.urandom(1000)
        cls.digests = [ab.sha256_hex(os.urandom(8)) for _ in range(3)]
        cls.py_fernet = ab.fernet_encrypt(cls.plaintext, cls.key)
        cls.convert_input = {"list": NUMBER_CASES, "nested": {"k": "15", "keep": True, "none": None, "2": "x", "1": "y"}}
        cls.merge_target = {"operations": ["SKALD"], "data_type": "d", "d": {"insensitive_columns": ["a"], "pass": "no_bounds", "k_anonymize": {"k": 5}}}
        cls.merge_source = {"d": {"k_anonymize": {"k": 5}, "suppression_limit": 0.02}}

        req = {
            "key_hex": cls.key.hex(), "base_iv_hex": cls.base_iv.hex(), "job_id": "3f1c2b7e-job",
            "indices": [0, 1, 2, 255, 256, 65535, 16777216, 4294967295], "total_chunks": 5, "gcm_index": 2,
            "plaintext_b64": base64.b64encode(cls.plaintext).decode(), "digests": cls.digests,
            "python_fernet_token": cls.py_fernet, "rsa_public_pem": cls.pem, "claims": cls.claims,
            "convert_input": cls.convert_input, "merge_target": cls.merge_target, "merge_source": cls.merge_source,
            "csv_paths": cls.csv_paths,
            "scan": {"max_bytes": ab.SCAN_MAX_BYTES, "max_rows": ab.SCAN_MAX_ROWS, "probe_bytes": ab.SCAN_PROBE_BYTES},
            "preview": {"bytes": ab.PREVIEW_BYTES, "rows": ab.PREVIEW_ROWS_COUNT},
        }
        proc = subprocess.run(["bun", str(HERE / "ts_vectors.ts")], input=json.dumps(req), capture_output=True,
                              text=True, cwd=REPO, timeout=600)
        if proc.returncode != 0:
            raise RuntimeError(f"ts_vectors.ts failed:\n{proc.stderr}")
        cls.ts = json.loads(proc.stdout)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    @staticmethod
    def _synthetic_csvs(d: Path) -> list[str]:
        big_row = "पंजीकरण,शिकायत विवरण बहुत लंबा है,\"quoted, with comma\"\n"
        cases = {
            "plain.csv": "a,b,c\n1,2,3\n4,5.5,x\n",
            "bom_crlf.csv": "﻿id,name\r\n1,Asha\r\n2,Ravi\r\n",
            "dupes.csv": "a,a,a_1,b\n1,2,3,4\n",
            "semicolon.csv": "x;y;z\n1;2;3\n4;5;6\n",
            "quoted_newline.csv": 'id,remark\n1,"line one\nline two"\n2,plain\n',
            "ragged.csv": "a,b\n1,2,3,4\n5\n",
            "blank_lines.csv": "a,b\n\n1,2\n\n3,4\n",
            "header_only.csv": "a,b,c\n",
            "empty.csv": "",
            "numeric_header.csv": "2024,name,1\n5,x,6\n",
            "big_multibyte.csv": "reg,remark,extra\n" + big_row * 30000,
        }
        paths = []
        for name, text in cases.items():
            p = d / name
            p.write_bytes(text.encode("utf-8"))
            paths.append(str(p))
        return paths

    def test_nonces_and_aad(self):
        idx = [0, 1, 2, 255, 256, 65535, 16777216, 4294967295]
        self.assertEqual([ab.derive_chunk_nonce(self.base_iv, i).hex() for i in idx], self.ts["nonces"])
        self.assertEqual([ab.chunk_aad("3f1c2b7e-job", i, 5).decode() for i in idx], self.ts["aads"])

    def test_gcm_chunk_ciphertext(self):
        ct = AESGCM(self.key).encrypt(ab.derive_chunk_nonce(self.base_iv, 2), self.plaintext, ab.chunk_aad("3f1c2b7e-job", 2, 5))
        self.assertEqual(ct.hex(), self.ts["gcm_ciphertext_hex"])

    def test_digest_root(self):
        self.assertEqual(ab.chunk_digest_root(self.digests), self.ts["digest_root"])

    def test_fernet_both_directions(self):
        self.assertEqual(base64.b64decode(self.ts["python_fernet_plaintext_b64"]), self.plaintext)
        token = self.ts["fernet_token"]
        spec_key = base64.urlsafe_b64encode(self.key[16:] + self.key[:16])
        self.assertEqual(Fernet(spec_key).decrypt(token + "=" * (-len(token) % 4)), self.plaintext)
        self.assertEqual(len(token), len(self.py_fernet))

    def test_rsa_oaep_parameters(self):
        wrapped = base64.b64decode(self.ts["rsa_wrapped_b64"])
        oaep = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
        self.assertEqual(self.priv.decrypt(wrapped, oaep), self.key)
        mine = ab.rsa_oaep_encrypt(self.key, ab.import_rsa_public_key(self.pem))
        self.assertEqual(self.priv.decrypt(mine, oaep), self.key)

    def test_fingerprint_and_key_extraction(self):
        self.assertEqual(ab.tee_public_key_fingerprint(self.pem), self.ts["fingerprint"])
        self.assertEqual(ab.extract_public_key_from_claims(self.claims), self.ts["extracted_pem"])

    def test_convert_strings_to_numbers_and_stringify(self):
        self.assertEqual(ab.js_stringify(ab.convert_strings_to_numbers(self.convert_input)), self.ts["converted_json"])

    def test_deep_merge_order(self):
        import copy
        got = ab.deep_merge(copy.deepcopy(self.merge_target), copy.deepcopy(self.merge_source))
        self.assertEqual(ab.js_stringify(got), self.ts["merged_json"])

    def test_csv_sampling_and_preview(self):
        self.assertTrue(self.ts["csv"])
        for want in self.ts["csv"]:
            with self.subTest(path=want["path"]):
                data = Path(want["path"]).read_bytes()
                s = ab.build_csv_scan_sample(data, ab.SCAN_MAX_BYTES, ab.SCAN_MAX_ROWS, ab.SCAN_PROBE_BYTES)
                self.assertEqual(s.sampled, want["sample_sampled"])
                self.assertEqual(len(s.body), want["sample_len"])
                self.assertEqual(ab.sha256_hex(s.body), want["sample_sha256"])
                self.assertEqual(s.sampled_rows, want["sample_rows"])
                self.assertEqual(s.estimated_total_rows, want["sample_estimated_total"])

                p = ab.preview_csv_head(data, ab.PREVIEW_BYTES, ab.PREVIEW_ROWS_COUNT)
                self.assertEqual(p.columns, want["preview_columns"])
                self.assertEqual(ab.js_stringify(p.rows), want["preview_rows_json"])
                self.assertEqual(ab.detect_all_column_types(p.rows), want["column_types"])


if __name__ == "__main__":
    unittest.main()
