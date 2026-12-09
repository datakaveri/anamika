"""Concurrency and power management against the real fleet.

Run on the middleware host:

    .venv/bin/python tools/fleet_soak.py --jobs 7

Answers two questions the mock tests cannot, because they turn on Azure actually
powering machines up and down:

  1. With more jobs than enclaves, does the scheduler use EVERY enclave, run
     exactly one job on each, and queue the rest in submission order?
  2. When the queue drains, does every enclave get deallocated — i.e. do we stop
     paying for idle confidential VMs?

Deliberately stops at assignment rather than running pipelines. What is under
test is the scheduler and the power manager; running SKALD would add its config
and its runtime to the failure surface for no extra coverage of either. Jobs are
submitted without wrapped keys so each parks in ASSIGNED holding its enclave,
which is exactly the state that reveals the distribution — then they are
cancelled and the fleet is watched powering down.

Exit code 0 only if every assertion holds.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time

import requests

BASE = os.getenv("MIDDLEWARE_URL", "http://127.0.0.1:4000")


def token(sub: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).decode().rstrip("=")
    return f"e30.{payload}.sig"


def headers(sub: str) -> dict:
    return {"Authorization": f"Bearer {token(sub)}"}


def fleet() -> dict:
    return requests.get(f"{BASE}/fleet", headers=headers("soak"), timeout=30).json()


def job(job_id: str, sub: str) -> dict:
    return requests.get(f"{BASE}/jobs/{job_id}", headers=headers(sub), timeout=30).json()


def submit(sub: str) -> str:
    body = {
        "application": "skald",
        "ingest_mode": "blob",
        "config_ciphertext": "gAAAAA-soak-probe",
    }
    r = requests.post(f"{BASE}/jobs", json=body, headers=headers(sub), timeout=30)
    if r.status_code != 201:
        raise SystemExit(f"submit failed: {r.status_code} {r.text}")
    return r.json()["job_id"]


def wait_for(predicate, timeout: int, label: str, poll: int = 10) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(poll)
    print(f"   timed out after {timeout}s waiting for {label}")
    return predicate()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", type=int, default=7)
    ap.add_argument("--start-timeout", type=int, default=900,
                    help="cold-starting a deallocated confidential VM takes minutes")
    ap.add_argument("--stop-timeout", type=int, default=1200)
    args = ap.parse_args()

    failures: list[str] = []

    tees = fleet()["tees"]
    enabled = [t for t in tees if t["enabled"]]
    n_tees = len(enabled)
    print(f"fleet: {n_tees} enclaves configured")
    for t in enabled:
        print(f"   {t['tee_id']:7s} power={t['power_state']:12s} health={t['health']}")
    if n_tees < 2:
        raise SystemExit("need at least two enclaves to test distribution")
    if args.jobs <= n_tees:
        raise SystemExit(f"--jobs must exceed {n_tees} to produce a queue")

    print(f"\n1. submitting {args.jobs} jobs from {args.jobs} distinct users")
    job_ids = [submit(f"soak-user-{i}") for i in range(args.jobs)]
    owners = {jid: f"soak-user-{i}" for i, jid in enumerate(job_ids)}
    for i, jid in enumerate(job_ids):
        print(f"   [{i}] {jid}")

    print(f"\n2. waiting for the scheduler to fill all {n_tees} enclaves")
    print("   (deallocated nodes must cold-start first — this takes minutes)")

    def all_assigned() -> bool:
        states = [job(j, owners[j])["state"] for j in job_ids]
        return sum(1 for s in states if s == "ASSIGNED") >= n_tees

    wait_for(all_assigned, args.start_timeout, "every enclave to take a job")

    states = {j: job(j, owners[j]) for j in job_ids}
    assigned = {j: s for j, s in states.items() if s["state"] == "ASSIGNED"}
    queued = [j for j, s in states.items() if s["state"] == "QUEUED"]

    used = {s["assignment"]["tee_id"] for s in assigned.values() if s.get("assignment")}
    print(f"\n   assigned : {len(assigned)}  -> enclaves {sorted(used)}")
    print(f"   queued   : {len(queued)}")

    # Every enclave working.
    if len(used) != n_tees:
        failures.append(f"only {len(used)} of {n_tees} enclaves were used: {sorted(used)}")
    else:
        print(f"   PASS every one of the {n_tees} enclaves took work")

    # One job per enclave, never two.
    if len(assigned) != len(used):
        failures.append(f"{len(assigned)} jobs across {len(used)} enclaves — an enclave "
                        "took more than one job, which corrupts both")
    else:
        print("   PASS exactly one job per enclave")

    # The excess queued rather than being dropped or double-assigned.
    if len(queued) != args.jobs - n_tees:
        failures.append(f"expected {args.jobs - n_tees} queued, found {len(queued)}")
    else:
        print(f"   PASS the remaining {len(queued)} queued")

    # FIFO: the jobs holding enclaves must be the oldest ones submitted.
    expected_front = set(job_ids[:n_tees])
    if set(assigned) != expected_front:
        failures.append("queue is not FIFO — later submissions jumped ahead of earlier ones")
    else:
        print("   PASS oldest jobs got the enclaves (FIFO)")

    # Queue positions should be dense and ordered, so a waiting user is told
    # something true.
    positions = sorted(states[j].get("queue_position") for j in queued)
    if positions and positions != list(range(1, len(queued) + 1)):
        failures.append(f"queue positions are not 1..{len(queued)}: {positions}")
    elif positions:
        print(f"   PASS queue positions are 1..{len(queued)}")

    print("\n3. cancelling every job to drain the queue")
    for jid in job_ids:
        requests.delete(f"{BASE}/jobs/{jid}", headers=headers(owners[jid]), timeout=30)
    remaining = [j for j in job_ids
                 if job(j, owners[j])["state"] not in
                 ("CANCELLED", "COMPLETED", "FAILED", "EXPIRED")]
    if remaining:
        failures.append(f"{len(remaining)} jobs did not reach a terminal state")
    else:
        print(f"   PASS all {len(job_ids)} jobs terminal")

    print("\n4. waiting for idle enclaves to be deallocated")
    print("   (SCHED_IDLE_DEALLOCATE_SECONDS, then Azure's own deallocate)")

    def all_off() -> bool:
        return all(t["power_state"] == "deallocated" for t in fleet()["tees"] if t["enabled"])

    wait_for(all_off, args.stop_timeout, "every enclave to power down", poll=20)

    final = fleet()["tees"]
    still_on = [t["tee_id"] for t in final if t["enabled"] and t["power_state"] != "deallocated"]
    for t in final:
        print(f"   {t['tee_id']:7s} {t['power_state']}")
    if still_on:
        failures.append(f"still running with an empty queue: {still_on} — these are billing")
    else:
        print(f"\n   PASS all {n_tees} enclaves deallocated; nothing is billing compute")

    print("\n" + "=" * 60)
    if failures:
        print(f"FAILED ({len(failures)})")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("PASSED — the fleet distributes work across every enclave, queues the "
          "excess in order, and powers down when idle")
    return 0


if __name__ == "__main__":
    sys.exit(main())
