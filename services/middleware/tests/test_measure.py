"""Tests for the code measurement that PCR15 is built from.

Only the pure logic is covered here — hashing and the PCR arithmetic. Sealing,
extending, and unsealing need a real vTPM and were verified on the middleware
CVM directly: the key survived a reboot with an identical fingerprint, and
unsealing was refused both before re-measurement and after PCR15 was corrupted.

What these tests protect is the property those hardware checks depend on: that
the same tree hashes to the same value everywhere, and to a *different* value
when anything that executes changes. If that stops holding, PCR15 stops
identifying the code and the browser's check silently means nothing.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from enclave import measure  # noqa: E402


class TreeTestCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.write("app.py", "print('hello')\n")
        self.write("run.sh", "#!/bin/sh\necho hi\n")
        self.write("requirements.txt", "flask\n")

    def write(self, relpath: str, content: str):
        path = os.path.join(self.dir, relpath)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as fh:
            fh.write(content)
        return path


class TestHashDeterminism(TreeTestCase):
    def test_same_tree_hashes_the_same(self):
        self.assertEqual(measure.hash_code(self.dir), measure.hash_code(self.dir))

    def test_changing_code_changes_the_hash(self):
        before = measure.hash_code(self.dir)
        self.write("app.py", "print('goodbye')\n")
        self.assertNotEqual(before, measure.hash_code(self.dir))

    def test_moving_a_file_changes_the_hash(self):
        """Paths are folded in alongside contents, so relocating a file is a
        change even when every byte is identical."""
        before = measure.hash_code(self.dir)
        os.rename(os.path.join(self.dir, "app.py"), os.path.join(self.dir, "other.py"))
        self.assertNotEqual(before, measure.hash_code(self.dir))

    def test_requirements_are_measured(self):
        """Not code, but it decides which code runs — an unpinned dependency
        swap must not slip past the measurement."""
        before = measure.hash_code(self.dir)
        self.write("requirements.txt", "flask\nevil-package\n")
        self.assertNotEqual(before, measure.hash_code(self.dir))

    def test_documentation_is_not_measured(self):
        """A README edit must not invalidate every client's published reference
        value. Docs are not executed."""
        before = measure.hash_code(self.dir)
        self.write("README.md", "# a change nobody executes\n")
        self.assertEqual(before, measure.hash_code(self.dir))

    def test_skipped_directories_are_not_measured(self):
        """keys/ holds the material being protected and changes when a key is
        generated; measuring it would make PCR15 depend on itself."""
        before = measure.hash_code(self.dir)
        self.write("keys/private_key.enc", "ciphertext")
        self.write("__pycache__/app.cpython-312.pyc", "bytecode")
        self.write(".venv/lib/thing.py", "vendored")
        self.assertEqual(before, measure.hash_code(self.dir))

    def test_tests_are_not_measured(self):
        """Adding a test must not invalidate every client's reference values.
        Nothing under tests/ is imported by the running service."""
        before = measure.hash_code(self.dir)
        self.write("tests/test_something.py", "def test_x(): pass\n")
        self.assertEqual(before, measure.hash_code(self.dir))

    def test_operational_scripts_are_measured(self):
        """tools/ is the other side of that judgement: those scripts do run on
        the machine, so they stay in the measurement."""
        before = measure.hash_code(self.dir)
        self.write("tools/provision.sh", "#!/bin/sh\nrm -rf /\n")
        self.assertNotEqual(before, measure.hash_code(self.dir))

    def test_unreadable_file_refuses_rather_than_warns(self):
        """A file that cannot be read is a file that is not measured, so the
        hash no longer describes the tree. The enclave version printed a warning
        and carried on, producing a different value than the same code produces
        elsewhere — which looks like a code change that never happened."""
        path = self.write("secret.py", "x = 1\n")
        os.chmod(path, 0o000)
        self.addCleanup(os.chmod, path, 0o644)
        if os.geteuid() == 0:
            self.skipTest("running as root; permissions do not apply")
        with self.assertRaises(measure.MeasurementError):
            measure.hash_code(self.dir)


class TestEffectiveUnitIsMeasured(TreeTestCase):
    """A systemd drop-in must move PCR15.

    `buffermiddleware.service` is committed and measured as a source file, but
    systemd does not run that file — it runs the merge of the installed unit and
    anything under /etc/systemd/system/<unit>.service.d/. A drop-in can rewrite
    ExecStart or set MIDDLEWARE_TEE=0 without touching the repo, so measuring
    only the repo would leave PCR15 describing code that is not what is running.
    """

    def test_unit_change_changes_the_measurement(self):
        with mock.patch.object(measure, "unit_digest", return_value="a" * 64):
            before = measure.measurement(self.dir)
        with mock.patch.object(measure, "unit_digest", return_value="b" * 64):
            after = measure.measurement(self.dir)
        self.assertNotEqual(before, after,
                            "a drop-in could change how the service launches "
                            "without moving PCR15")

    def test_code_change_still_changes_the_measurement(self):
        with mock.patch.object(measure, "unit_digest", return_value="a" * 64):
            before = measure.measurement(self.dir)
            self.write("app.py", "print('different')\n")
            after = measure.measurement(self.dir)
        self.assertNotEqual(before, after)

    def test_falls_back_to_the_code_hash_without_systemd(self):
        """Dev laptops and containers have no systemd. Measuring must still work
        there — the value only has to be consistent with what is published for
        that machine."""
        with mock.patch.object(measure, "unit_digest", return_value=""):
            with self.assertLogs(level="WARNING") as logged:
                value = measure.measurement(self.dir)
        self.assertEqual(value, measure.hash_code(self.dir))
        self.assertIn("not how it is launched", " ".join(logged.output))

    def test_unit_digest_is_empty_when_systemctl_is_absent(self):
        with mock.patch.object(measure.subprocess, "run", side_effect=OSError):
            self.assertEqual(measure.unit_digest(), "")

    def test_unit_digest_is_empty_for_an_unknown_unit(self):
        fake = mock.Mock(returncode=1, stdout="")
        with mock.patch.object(measure.subprocess, "run", return_value=fake):
            self.assertEqual(measure.unit_digest(), "")


class TestPcrArithmetic(unittest.TestCase):
    def test_expected_pcr_is_extend_from_zero(self):
        """PCR_new = SHA256(PCR_old || measurement), with PCR_old all zeroes on a
        freshly booted PCR. This is the arithmetic that lets a verifier predict
        PCR15 from a code hash without ever touching the machine."""
        import hashlib
        code_hash = "ab" * 32
        expected = hashlib.sha256(bytes(32) + bytes.fromhex(code_hash)).hexdigest()
        self.assertEqual(measure.expected_pcr(code_hash), expected)

    def test_different_code_predicts_different_pcr(self):
        self.assertNotEqual(measure.expected_pcr("ab" * 32),
                            measure.expected_pcr("cd" * 32))

    def test_matches_the_value_observed_on_hardware(self):
        """Regression against a real measurement taken from BufferMiddleware-CVM:
        this code hash was extended into PCR15 and tpm2_pcrread returned exactly
        this value. Locks the arithmetic to observed hardware behaviour rather
        than to my reading of the spec."""
        code_hash = "8b688ba706b6d9ff1fb3e0a5974ec5d18bb0c9ac17b89b530b394b400be05a40"
        observed  = "09664e7904def5a679651f5ebc683cd5ec8ae044d7b6e5b2c3b8a5adfc319d63"
        self.assertEqual(measure.expected_pcr(code_hash), observed)


if __name__ == "__main__":
    unittest.main(verbosity=2)
