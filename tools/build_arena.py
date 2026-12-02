"""Package the playable client and its shared combat data for static hosting."""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def build(output=DIST):
    paths = [ROOT / "index.html", *sorted((ROOT / "combat").glob("*.js")),
             *sorted((ROOT / "arena").glob("*.js")), ROOT / "arena/style.css",
             *sorted((ROOT / "arena/assets").glob("*.webp")),
             *(ROOT / "data/balance" / f"{name}.json" for name in ("rules", "spells", "learning"))]
    files = []
    for source in paths:
        rel = source.relative_to(ROOT)
        target = output / rel
        target.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(source, target)
        files.append(rel)
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    (output / "build.json").write_text(json.dumps({"site": "eclipse-court", "source": revision}) + "\n")
    (output / ".nojekyll").touch()
    return [*files, Path("build.json"), Path(".nojekyll")]


if __name__ == "__main__":
    print(f"已打包 {len(build())} 個公開檔案至 {DIST}")
