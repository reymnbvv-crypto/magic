"""Publish a clean combat-lab commit as a fast-forward of the gh-pages static branch."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from build_arena import ROOT, DIST, build


def git(directory, *args):
    return subprocess.check_output(["git", *args], cwd=directory, text=True).strip()


def publish():
    if git(ROOT, "branch", "--show-current") != "combat-lab" or git(ROOT, "status", "--porcelain"):
        raise SystemExit("請先在 combat-lab 提交並推送已驗證的變更，再發布。")
    sha = git(ROOT, "rev-parse", "HEAD")
    remote = git(ROOT, "remote", "get-url", "origin")
    refs = git(ROOT, "ls-remote", "origin", "refs/heads/combat-lab").split()
    if not refs or refs[0] != sha:
        raise SystemExit("請先推送此 combat-lab 提交。")
    files = build()
    exists = bool(git(ROOT, "ls-remote", "origin", "refs/heads/gh-pages"))
    with tempfile.TemporaryDirectory(prefix=".pages-publish-", dir=ROOT) as tmp:
        checkout = Path(tmp)
        git(checkout, "init", "-q", "-b", "gh-pages")
        git(checkout, "remote", "add", "origin", remote)
        if exists:
            git(checkout, "fetch", "-q", "--depth=1", "origin", "refs/heads/gh-pages")
            git(checkout, "checkout", "-q", "--detach", "FETCH_HEAD")
            marker = checkout / "build.json"
            if not marker.is_file() or json.loads(marker.read_text()).get("site") != "eclipse-court":
                raise SystemExit("gh-pages 目前存放其他網站，已停止發布。")
            for rel in map(Path, git(checkout, "ls-files").splitlines()):
                if rel.parts[0] in ("arena", "combat", "data") and rel not in files:
                    (checkout / rel).unlink()
        for rel in files:
            (checkout / rel).parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(DIST / rel, checkout / rel)
        git(checkout, "add", "--all")
        if exists and not git(checkout, "diff", "--cached", "--name-only"):
            print("Pages 發布分支已包含相同版本。")
            return
        # Use the source checkout's configured author, including checkout-local identity.
        git(checkout, "-c", "user.name=" + git(ROOT, "config", "user.name"),
            "-c", "user.email=" + git(ROOT, "config", "user.email"),
            "commit", "-qm", "deploy: 月蝕庭 " + sha[:8])
        git(checkout, "push", "origin", "HEAD:refs/heads/gh-pages")
        print("已推送 gh-pages", git(checkout, "rev-parse", "HEAD"), "來源", sha)


if __name__ == "__main__":
    publish()
