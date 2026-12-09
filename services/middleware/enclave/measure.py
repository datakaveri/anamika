"""Measure the middleware's own code into PCR15.

PCR15 is what makes the middleware's attestation mean something. The SEV-SNP
launch measurement proves the *firmware and boot chain* are Azure's genuine
confidential-VM stack — but every Azure CVM in the world shares that value, so on
its own it proves nothing about SPIDEr. PCR15 is where this machine says which
code it is running, and it is the claim the browser must check before wrapping a
data key for us.

How a PCR works, because the constraint below follows from it:

    PCR_new = SHA256(PCR_old || measurement)

A PCR cannot be set, only extended, and it resets to zero only on reboot. So the
code hash can be extended exactly once per boot, and after that PCR15 is frozen
until the machine restarts.

**The trap this module exists to close.** On the processing enclaves, the
equivalent code skipped the extend when PCR15 was already non-zero. Deploy new
code, restart only the *service*, and PCR15 still describes the code from the
last boot — while the running code is different. Sealing a key then works, and
keeps working, right up until the next reboot re-measures the new code and the
key never unseals again. `assert_pcr15_matches_code()` refuses that situation
outright and names the remedy.

What is measured: source that executes. Documentation is excluded because
changing a README must not invalidate a published reference value, and a .md file
is not executed. `requirements.txt` and `CMakeLists.txt` *are* included — they
determine what code runs even though they are not themselves code.

Known limitation: the compiled `AttestationClient` binary is not measured, only
its sources. Measuring the binary would make PCR15 depend on compiler
nondeterminism and change on every rebuild. The sources are the authority.
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
import subprocess

log = logging.getLogger(__name__)

#: PCR carrying the middleware code hash. Must agree with sealed_key.POLICY_PCR.
CODE_PCR = os.getenv("KEY_SEALING_PCR", "15")

TPM_TIMEOUT = int(os.getenv("TPM_COMMAND_TIMEOUT", "30"))

#: Extensions whose contents change what executes.
MEASURED_SUFFIXES = (".py", ".sh", ".service", ".cpp", ".h")

#: Measured by exact name: not code, but they decide which code runs.
MEASURED_NAMES = frozenset({"requirements.txt", "CMakeLists.txt"})

#: Never measured. `keys` holds the very material being protected and changes
#: when a key is generated; the rest is build output, caches, or local state that
#: differs between two machines running identical code.
#:
#: `tests` is excluded on a deliberate judgement. The measurement should cover
#: code that can execute in the running service, and nothing under tests/ is
#: imported by it. Including it would mean a developer adding a test case
#: invalidates the reference values every client is checking against — churn
#: with no security benefit, and R3 in the design notes flags reference-value
#: drift as a leading operational risk. `tools` stays measured: those scripts do
#: run on this machine.
SKIP_DIRS = frozenset({
    ".git", "__pycache__", ".pytest_cache", ".mypy_cache",
    "keys", "node_modules", ".venv", "venv", "build", "var", "spool",
    "tests",
})


class MeasurementError(RuntimeError):
    """PCR15 does not describe the running code, and proceeding would produce a
    key that stops unsealing at the next reboot."""


def hash_code(base_dir: str) -> str:
    """SHA-256 over the middleware's source tree, hex.

    Deterministic across machines: directory walk order is sorted, and each
    file's path is folded in alongside its contents so that moving a file
    changes the hash even when the bytes do not.
    """
    digest = hashlib.sha256()

    paths = []
    for root, dirs, files in os.walk(base_dir):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            if name in MEASURED_NAMES or name.endswith(MEASURED_SUFFIXES):
                paths.append(os.path.join(root, name))

    # `os.walk` already yields sorted names per directory, but not a total order
    # across the tree — sort the whole list so two machines agree.
    for path in sorted(paths):
        try:
            with open(path, "rb") as fh:
                content = fh.read()
        except OSError as e:
            # Not a warning to be shrugged at: a file that cannot be read is a
            # file that is not measured, so the hash no longer describes the
            # tree. Refuse rather than quietly produce a different value than
            # the same code would produce elsewhere.
            raise MeasurementError(f"cannot read {path} while measuring code: {e}") from e
        digest.update(os.path.relpath(path, base_dir).encode())
        digest.update(content)

    return digest.hexdigest()


#: systemd unit whose *effective* definition is folded into the measurement.
SERVICE_UNIT = os.getenv("MIDDLEWARE_UNIT", "buffermiddleware")


def _tpm(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(["sudo", *args], capture_output=True, text=True,
                          check=False, timeout=TPM_TIMEOUT)


def unit_digest(unit: str = SERVICE_UNIT) -> str:
    """SHA-256 over the effective systemd unit, hex — or "" if unavailable.

    Closes a real hole. `buffermiddleware.service` is committed and measured as
    part of the source tree, but that file is *not* what systemd runs. systemd
    merges the installed unit with any drop-ins under
    `/etc/systemd/system/<unit>.service.d/`, and a drop-in can change
    `ExecStart`, or set `MIDDLEWARE_TEE=0`, or point `MIDDLEWARE_KEYS_DIR`
    somewhere attacker-controlled — none of which touches a file in the repo. So
    the measured value would keep describing code that is not the code running,
    which is exactly the property PCR15 exists to rule out.

    `systemctl cat` prints the merged result, drop-ins included, so hashing its
    output measures what systemd will actually execute rather than what the repo
    claims it should.

    Returns "" when systemd is not available (tests, containers, a dev laptop).
    That is deliberate: the alternative is refusing to run anywhere without
    systemd, and the value only has to be *consistent* between the machine and
    the reference values published for it.
    """
    try:
        result = subprocess.run(
            ["systemctl", "cat", unit],
            capture_output=True, text=True, check=False, timeout=TPM_TIMEOUT,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    if result.returncode != 0:
        return ""
    return hashlib.sha256(result.stdout.encode()).hexdigest()


def measurement(base_dir: str) -> str:
    """What actually gets extended into PCR15: the code *and* how it is launched.

    Composed rather than concatenated into one big hash so each half can be
    reported separately when they disagree — knowing that the code matches and
    the unit does not is most of the diagnosis.
    """
    code = hash_code(base_dir)
    unit = unit_digest()
    if not unit:
        log.warning(
            "no systemd unit available to measure — PCR%s will describe the code "
            "but not how it is launched", CODE_PCR
        )
        return code
    return hashlib.sha256(f"{code}:{unit}".encode()).hexdigest()


def read_pcr(index: str = CODE_PCR) -> str | None:
    """Current value of a PCR as lowercase hex without the 0x, or None."""
    try:
        result = _tpm(["tpm2_pcrread", f"sha256:{index}"])
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    match = re.search(rf"{index}\s*:\s*0x([a-fA-F0-9]{{64}})", result.stdout)
    return match.group(1).lower() if match else None


def expected_pcr(measured: str) -> str:
    """PCR15's value after one extend from a freshly booted (all-zero) PCR.

    Takes the composed value from `measurement()`, not a bare code hash — a
    verifier predicting PCR15 has to account for the systemd unit too.
    """
    return hashlib.sha256(bytes(32) + bytes.fromhex(measured)).hexdigest()


def is_extended(index: str = CODE_PCR) -> bool:
    value = read_pcr(index)
    return value is not None and value != "0" * 64


def measure(base_dir: str) -> str:
    """Extend this deployment's measurement into PCR15, once per boot.

    Returns the measured value — the code hash combined with the effective
    systemd unit, so a drop-in that changes how the service is launched moves
    PCR15 exactly as a code change does.

    Idempotent within a boot: a second call sees a non-zero PCR and leaves it
    alone, because extending twice would produce a value no reference set
    predicts.
    """
    code_hash = measurement(base_dir)

    if is_extended():
        log.info("PCR%s already extended this boot; not measuring again", CODE_PCR)
        return code_hash

    result = _tpm(["tpm2_pcrextend", f"{CODE_PCR}:sha256={code_hash}"])
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or "unknown error"
        raise MeasurementError(f"failed to extend PCR{CODE_PCR}: {detail}")

    log.info("measured middleware code into PCR%s: %s", CODE_PCR, code_hash)
    return code_hash


def assert_matches_code(base_dir: str) -> None:
    """Refuse to seal a key against a PCR15 that does not describe this code.

    Call this before generating or sealing the middleware keypair. Failing here
    is loud and immediate; failing at the next reboot is silent until the key is
    already unrecoverable.
    """
    actual = read_pcr()
    if actual is None:
        raise MeasurementError(
            f"could not read PCR{CODE_PCR}; refusing to seal a key blindly"
        )

    expected = expected_pcr(measurement(base_dir))
    if actual != expected:
        raise MeasurementError(
            f"PCR{CODE_PCR} does not match this deployment, so a key sealed now "
            "would stop unsealing at the next reboot.\n"
            f"  PCR{CODE_PCR} reads   : {actual}\n"
            f"  deployment implies: {expected}\n"
            "  Cause: the middleware code OR its systemd unit changed since this "
            "machine booted, and a PCR cannot be re-set without a reboot.\n"
            "  Fix: reboot this node, then generate the keypair."
        )


def pcr_snapshot(indexes: str = "0,1,2,3,4,5,6,7,8,11,15") -> dict[str, str]:
    """PCR values for the attestation client's payload, as {index: "0x..."}.

    This is what ends up in `x-ms-runtime.client-payload.tpm_values`, and it is
    how PCR15 reaches the verifier at all: MAA attests PCRs 0-7 itself, but 15 is
    only present because we put it there. That is precisely why the browser must
    verify the *signature* over this payload rather than trusting the value —
    the payload is supplied by the machine describing itself.
    """
    result = _tpm(["tpm2_pcrread", f"sha256:{indexes}"])
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip() or "unknown error"
        raise MeasurementError(f"could not read PCRs: {detail}")

    values = {}
    for line in result.stdout.splitlines():
        match = re.match(r"\s*(\d+)\s*:\s*(0x[a-fA-F0-9]{64})\s*$", line)
        if match:
            values[match.group(1)] = match.group(2)

    if not values:
        raise MeasurementError(f"could not parse any PCR from: {result.stdout!r}")
    return values
