#!/usr/bin/env python3
"""Build the datakaveri/anamika monorepo from the live-architecture repos.

Reads only: bare clones in ./src (made with `git clone --bare`) and ./snapshots.
Writes only: ./tmp (scratch clones) and ./anamika (the new monorepo).
Never pushes, never touches the source repos on GitHub.

Per source repo: clone the chosen branches, rewrite history so every path sits
under the component folder (git filter-branch --index-filter), drop history-only
blobs >= BIG bytes (never anything present at an imported tip), prefix tags.
Then merge every component into one `main`, add the live-code snapshots as
commits, and build `anamika-compute` from the new-architecture branches.
"""
import os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, TMP, OUT = (os.path.join(HERE, d) for d in ("src", "tmp", "anamika"))
BIG = 2 * 1024 * 1024

# repo, folder, main branch, extra branches {source branch: monorepo branch}, tag prefix
COMPONENTS = [
    ("SPIDEr-ui", "ui", "master", {"release/anamika-golive": "feat/ui"}, "ui"),
    ("p3dx-buffer-middleware", "services/middleware", "main", {}, "middleware"),
    ("p3dx-aaa", "services/auth", "p3dx-aaa-spider-endpoints", {}, "auth"),
    ("P3DX-LLM-Service", "services/llm", "main", {}, "llm"),
    ("ocr-pipeline", "services/ocr", "vm-live", {}, "ocr"),  # vm-live = land-records-telangana + VM commit
    ("P3DX-SE-manager", "enclave/se-manager", "fleet/multi-tee", {}, "se-manager"),
    ("Docker-Compose", "enclave/compose", "main", {}, "compose"),
    ("k-anonymisation", "apps/skald", "main", {"feat/anamika-compute": "feat/skald"}, "skald"),
    ("DICOM-deidentifier", "apps/dicom", "main", {"feat/anamika-compute": "feat/dicom"}, "skald-dicom"),
    ("Image-deidentification", "apps/image", "main", {"feat/anamika-compute": "feat/image"}, "skald-image"),
    ("Grievance-data-anonymization", "apps/ner", "main",
     {"feat/anamika-compute": "feat/ner", "release/skald-fta-v1.4": "ner/release/skald-fta-v1.4"}, "ner"),
    ("differential-privacy", "apps/dp", "sample-exploration", {}, "dp"),
]


def git(*a, cwd=None, check=True, env=None, inp=None):
    r = subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True, env=env, input=inp)
    if check and r.returncode:
        sys.exit(f"git {' '.join(a)} failed in {cwd}:\n{r.stderr}")
    return r.stdout.strip()


def big_history_only_paths(repo, branches):
    """Paths whose blob is >= BIG somewhere in history but absent from every imported tip."""
    at_tip = set()
    for b in branches:
        at_tip |= set(git("ls-tree", "-r", "--name-only", b, cwd=repo).splitlines())
    objs = git("rev-list", "--objects", *branches, cwd=repo).splitlines()
    names = {l.split(" ", 1)[0]: l.split(" ", 1)[1] for l in objs if " " in l}
    out = git("cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)", cwd=repo,
              inp="\n".join(names) + "\n")
    big = {names[o] for o, t, s in (l.split() for l in out.splitlines()) if t == "blob" and int(s) >= BIG}
    return sorted(big - at_tip)


def prepare(repo, folder, main, extra, prefix):
    work = os.path.join(TMP, repo)
    shutil.rmtree(work, ignore_errors=True)
    git("clone", "-q", "--bare", os.path.join(SRC, repo + ".git"), work)
    branches = [main, *extra]
    if repo == "ocr-pipeline":  # the VM's branch plus its one commit that never reached GitHub
        git("fetch", "-q", os.path.join(HERE, "snapshots/ocr/unpushed.bundle"), "HEAD:refs/heads/vm-live", cwd=work)
    src_trees = {b: git("rev-parse", f"{b}^{{tree}}", cwd=work) for b in branches}
    drop = big_history_only_paths(work, branches)
    dropfile = os.path.join(TMP, repo + ".drop")
    with open(dropfile, "w") as f:
        f.write("\0".join(drop))
    # Remove history-only big blobs, then move everything under the folder.
    idx = (
        f'[ -s "{dropfile}" ] && xargs -0 -a "{dropfile}" git rm -q --cached --ignore-unmatch -- ; '
        f'git ls-files -s | sed "s#\\t\\"*#&{folder}/#" | '
        f'GIT_INDEX_FILE=$GIT_INDEX_FILE.new git update-index --index-info && '
        f'if [ -f "$GIT_INDEX_FILE.new" ]; then mv "$GIT_INDEX_FILE.new" "$GIT_INDEX_FILE"; fi'
    )
    env = dict(os.environ, FILTER_BRANCH_SQUELCH_WARNING="1")
    # filter-branch drops lightweight tags, so every tag rides along as a temporary branch and is
    # recreated afterwards as <prefix>-<tag> (tags already named after a product keep their name).
    tags = git("tag", "-l", cwd=work).splitlines()
    for t in tags:
        git("branch", "-f", f"__tag__/{t}", f"{t}^{{commit}}", cwd=work)
    git("filter-branch", "-f", "--index-filter", idx, "--", *branches,
        *[f"__tag__/{t}" for t in tags], cwd=work, env=env)
    for t in tags:
        git("tag", "-d", t, cwd=work)
        git("tag", t if t.startswith("skald-") else f"{prefix}-{t}", f"__tag__/{t}", cwd=work)
        git("branch", "-D", f"__tag__/{t}", cwd=work)
    for b in branches:  # the rewritten tip must hold exactly the source tree, under the folder
        if git("rev-parse", f"{b}:{folder}", cwd=work) != src_trees[b]:
            sys.exit(f"TREE MISMATCH {repo} {b}")
    return work, src_trees, drop


def main():
    os.makedirs(TMP, exist_ok=True)
    shutil.rmtree(OUT, ignore_errors=True)
    git("init", "-q", "-b", "main", OUT)
    with open(os.path.join(OUT, "README.md"), "w") as f:
        f.write("# Anamika\n\nMonorepo of the live anonymisation platform. See docs/IMPORT.md.\n")
    git("add", "README.md", cwd=OUT)
    git("commit", "-q", "-m", "chore: start the anamika monorepo", cwd=OUT)
    report, feats = [], []
    for repo, folder, main_b, extra, prefix in COMPONENTS:
        work, trees, drop = prepare(repo, folder, main_b, extra, prefix)
        # Only the rewritten branches (and their prefixed tags); other source branches stay out.
        git("fetch", "-q", "--no-tags", work, *[f"refs/heads/{b}:refs/import/{repo}/{b}" for b in [main_b, *extra]],
            *[f"refs/tags/{t}:refs/tags/{t}" for t in git("tag", "-l", cwd=work).splitlines()], cwd=OUT)
        sha = git("rev-parse", "--short", f"{trees[main_b]}", cwd=work)
        git("merge", "-q", "--allow-unrelated-histories", "--no-ff", "-m",
            f"import: {repo} ({main_b}) into {folder}/\n\nSource tree {sha}; history-only blobs >= 2 MB dropped: {len(drop)}.",
            f"refs/import/{repo}/{main_b}", cwd=OUT)
        for src_b, mono_b in extra.items():
            feats.append((repo, folder, src_b, mono_b))
        report.append((repo, folder, main_b, len(drop)))
        print(f"imported {repo:30s} -> {folder:22s} ({main_b}; dropped {len(drop)} big history-only paths)", flush=True)
    # Live code that is in no git branch: copied read-only from the VMs / the image (see SNAPSHOTS).
    for folder, src, msg in SNAPSHOTS:
        subprocess.run(["rsync", "-a", "--exclude=__pycache__", "--exclude=*.pyc", src.rstrip("/") + "/",
                        os.path.join(OUT, folder) + "/"], check=True)
        # apps/dp: the live image ships its configs and demo datasets, which the DP repo .gitignores.
        git("add", "-A", *(["-f"] if folder == "apps/dp" else []), folder, cwd=OUT)
        ignored = [l for l in git("status", "--porcelain", "--ignored", "--", folder, cwd=OUT).splitlines() if l.startswith("!!")]
        if ignored:
            print(f"  not committed (matched .gitignore) in {folder}: " + " ".join(l[3:] for l in ignored))
            git("clean", "-fdqX", "--", folder, cwd=OUT)
        git("commit", "-q", "-m", msg, cwd=OUT)
        print(f"snapshot {folder}: {git('diff', '--shortstat', 'HEAD~1', 'HEAD', cwd=OUT)}", flush=True)
    # Branches = main with some component folders replaced by another branch's tree.
    groups = {}
    for repo, folder, src_b, mono_b in feats:
        groups.setdefault("anamika-compute" if mono_b.startswith("feat/") else mono_b, []).append((repo, folder, src_b))
    for branch, parts in groups.items():
        git("checkout", "-q", "-B", branch, "main", cwd=OUT)
        for repo, folder, src_b in parts:
            ref = f"refs/import/{repo}/{src_b}"
            git("merge", "-q", "-s", "ours", "--no-commit", "--allow-unrelated-histories", ref, cwd=OUT)
            git("rm", "-rq", "--cached", folder, cwd=OUT)
            git("read-tree", f"--prefix={folder}/", f"{ref}:{folder}", cwd=OUT)
            git("commit", "-q", "-m", f"{branch}: {folder}/ from {repo} {src_b}", cwd=OUT)
            git("reset", "-q", "--hard", cwd=OUT)
            git("clean", "-fdq", "--", folder, cwd=OUT)
            assert git("rev-parse", f"HEAD:{folder}", cwd=OUT) == git("rev-parse", f"{ref}:{folder}", cwd=OUT)
        print(f"branch {branch}: {', '.join(f for _, f, _ in parts)}", flush=True)
    git("checkout", "-q", "main", cwd=OUT)
    with open(os.path.join(HERE, "import-report.tsv"), "w") as f:
        f.writelines("\t".join(map(str, r)) + "\n" for r in report)


SNAPSHOTS = [
    ("services/middleware", os.path.join(HERE, "snapshots/middleware"),
     "snapshot(middleware): live code from BufferMiddleware-CVM, 2026-12-09\n\n"
     "The VM runs code edited in place since main 35dde4f (10 files differ, 4 exist only there).\n"
     "Copied read-only from ~/p3dx-buffer-middleware; keys/, DPconfig.json, fleet.json, .venv,\n"
     "*.bak*, *.db and guest_attestation/build were left out."),
    ("services/auth", os.path.join(HERE, "snapshots/auth"),
     "snapshot(auth): live code from AuthVM, 2026-12-09\n\n"
     "AuthVM runs ~/p3dx-aaa-local at 3778aea (p3dx-aaa-spider-endpoints) plus 5 edited and 5 new\n"
     "files. Copied read-only; .env and its backups were left out."),
    ("services/ocr", os.path.join(HERE, "snapshots/ocr/edits"),
     "snapshot(ocr): uncommitted edits on the OCRPipeline VM, 2026-12-09\n\n"
     "/data/ocr-redact on land-records-telangana; its unpushed commit f3ea03a is already in history.\n"
     "These are the two files edited on top of it (app/ner.py, env.sh)."),
    ("apps/dp", os.path.join(HERE, "dp-image-src/layer/app"),
     "snapshot(dp): source of the live DP image, which is in no git branch\n\n"
     "Extracted from the COPY layer (sha256:2371306796ab) of ghcr.io/kailash-reddy/differential-privacy:latest,\n"
     "built 2026-09-08 (config sha256:cd78e22c4226). Overlaid on sample-exploration d339689;\n"
     "compiled .pyc files left out."),
]


if __name__ == "__main__":
    main()
