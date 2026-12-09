#!/usr/bin/env python3
"""Download / verify the exact model versions listed in versions.lock.

    python models/fetch_models.py download <model|all|all+chandra>
    python models/fetch_models.py verify   <model|all|all+chandra>
    python models/fetch_models.py list

Destinations come from the environment (source env.sh first):
    HF_HOME                 -> target "hf"       ($HF_HOME/hub, Hugging Face cache layout)
    PADDLE_PDX_CACHE_HOME   -> target "paddlex"  ($PADDLE_PDX_CACHE_HOME/official_models/<model>)
    CHANDRA_HF_HOME         -> target "chandra"  ($CHANDRA_HF_HOME/hub, mounted into the vLLM container)

Only the files listed in versions.lock are fetched, each at its pinned commit, and every
file is checked against its SHA-256 and size. Set HF_TOKEN if a repo requires login.
"""
import hashlib
import os
import sys
from collections import OrderedDict
from pathlib import Path

LOCK = Path(__file__).with_name("versions.lock")
os.environ.pop("HF_HUB_OFFLINE", None)          # the app runs offline; downloading must not


def load_lock():
    models = OrderedDict()
    for ln in LOCK.read_text("utf-8").splitlines():
        if not ln.strip() or ln.startswith("#"):
            continue
        name, target, repo, rev, fname, sha, size = ln.split("\t")
        m = models.setdefault(name, {"target": target, "repo": repo, "rev": rev, "files": []})
        m["files"].append((fname, sha, int(size)))
    return models


def _env_dir(var):
    v = os.environ.get(var)
    if not v:
        sys.exit(f"{var} is not set - run:  source env.sh")
    return Path(v)


def cache_dir(target):
    """Hugging Face cache root (hub/) for hf / chandra targets."""
    return _env_dir("CHANDRA_HF_HOME" if target == "chandra" else "HF_HOME") / "hub"


def file_path(name, m, fname):
    if m["target"] == "paddlex":
        return _env_dir("PADDLE_PDX_CACHE_HOME") / "official_models" / name / fname
    repo_dir = cache_dir(m["target"]) / ("models--" + m["repo"].replace("/", "--"))
    return repo_dir / "snapshots" / m["rev"] / fname


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 24), b""):
            h.update(chunk)
    return h.hexdigest()


def verify(name, m):
    bad = 0
    for fname, sha, size in m["files"]:
        p = file_path(name, m, fname)
        if not p.exists():
            print(f"  MISSING  {p}")
            bad += 1
        elif p.stat().st_size != size:
            print(f"  SIZE     {p} ({p.stat().st_size} != {size})")
            bad += 1
        elif sha256(p) != sha:
            print(f"  SHA256   {p}")
            bad += 1
    print(f"{'OK  ' if not bad else 'FAIL'} {name} @ {m['rev'][:12]} ({len(m['files'])} files)")
    return bad == 0


def download(name, m):
    from huggingface_hub import hf_hub_download
    from huggingface_hub.errors import GatedRepoError
    print(f"downloading {name}: {m['repo']} @ {m['rev']}")
    for fname, _, _ in m["files"]:
        try:
            if m["target"] == "paddlex":
                hf_hub_download(m["repo"], fname, revision=m["rev"],
                                local_dir=str(file_path(name, m, "")))
            else:
                hf_hub_download(m["repo"], fname, revision=m["rev"], cache_dir=str(cache_dir(m["target"])))
        except GatedRepoError:
            sys.exit(f"\n{m['repo']} is a gated model. Accept its terms at https://huggingface.co/{m['repo']}\n"
                     f"with your Hugging Face account, then:  export HF_TOKEN=<your read token>  and re-run.")
    if m["target"] != "paddlex":
        # The app/vLLM load by repo id with no revision, offline -> point refs/main at the pinned commit.
        ref = cache_dir(m["target"]) / ("models--" + m["repo"].replace("/", "--")) / "refs" / "main"
        ref.parent.mkdir(parents=True, exist_ok=True)
        ref.write_text(m["rev"])
    return verify(name, m)


def select(models, which):
    if which == "all":
        return [k for k, m in models.items() if m["target"] != "chandra"]
    if which == "all+chandra":
        return list(models)
    if which not in models:
        sys.exit(f"unknown model '{which}'. choices: {', '.join(models)}, all, all+chandra")
    return [which]


def main(argv):
    models = load_lock()
    if len(argv) == 2 and argv[1] == "list":
        for k, m in models.items():
            gb = sum(s for _, _, s in m["files"]) / 1e9
            print(f"{k:32s} {m['target']:8s} {m['repo']:46s} {m['rev']}  {gb:.2f} GB")
        return 0
    if len(argv) != 3 or argv[1] not in ("download", "verify"):
        print(__doc__)
        return 2
    fn = download if argv[1] == "download" else verify
    ok = all([fn(k, models[k]) for k in select(models, argv[2])])
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
