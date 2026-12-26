"""Serve prepared assets from shared storage, refreshing due regions without replacing good data on failure."""
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

source = Path(sys.argv[1]).resolve() / "snow"
work = Path(os.environ["SNOW_WORK"]).resolve()
public = work / "public"
regions = os.environ["SNOW_REGIONS"].split(",")


def publish(path, relative):
    target = public / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".partial")
    shutil.copyfile(path, tmp)
    tmp.replace(target)


def assets():
    for name in ["icons", "logos", "vendor", "data"]:
        for path in (source / name).rglob("*"):
            if name == "data" and not (path.name.startswith(("roads", "terrain")) or path.name == "scorecard.json"):
                continue
            if path.is_file() and not path.is_symlink():
                publish(path, path.relative_to(source))
    for name in ["map3d.js", "manifest.webmanifest", "index.html"]:
        publish(source / name, name)
    publish(source.parent / "LICENSE", "LICENSE.txt")


def engine(*args):
    subprocess.run([sys.executable, "-m", "tahoe_snow", *args], check=True, cwd=source, timeout=1200)


def refresh():
    for region in regions:
        relative = Path("data/forecast") / f"{region}.json"
        index = public / "data/index.json"
        if (public / relative).exists() and index.exists():
            info = json.loads(index.read_text())["regions"].get(region)
            if info and time.time() - (public / relative).stat().st_mtime < info["every_h"] * 3600:
                continue
        try:
            engine("budget", region)
            engine("run", region)
            forecast = json.loads((work / relative).read_text())
            if not forecast.get("resorts"):
                raise ValueError("Empty forecast")
            publish(work / relative, relative)
            publish(work / "data/index.json", "data/index.json")
        except (subprocess.SubprocessError, ValueError, OSError) as error:
            print(f"{region} refresh failed, keeping previous forecast. {error}", flush=True)
    engine("prune")
    # The upstream collector normally runs in short-lived workspaces.
    for path in (work / ".cache/raw").rglob("*"):
        if path.is_file() and time.time() - path.stat().st_mtime > 2 * 86400:
            path.unlink()


if __name__ == "__main__":
    assets()
    while True:
        refresh()
        if "--once" in sys.argv:
            sys.exit(int(any(not (public / f"data/forecast/{r}.json").exists() for r in regions)))
        time.sleep(1800)
