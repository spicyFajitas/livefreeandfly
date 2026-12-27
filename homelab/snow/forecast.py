"""Serve prepared assets from shared storage, refreshing due regions without replacing good data on failure."""
import json
import os
import shutil
import socketserver
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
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


def due_regions():
    index = public / "data/index.json"
    entries = json.loads(index.read_text())["regions"] if index.exists() else {}
    for region in regions:
        path = public / "data/forecast" / f"{region}.json"
        info = entries.get(region)
        if not info or not path.exists():
            yield region
            continue
        # A resort edit rewrites the file without advancing the regional schedule.
        stamp = info.get("published_utc")
        last = datetime.fromisoformat(stamp).timestamp() if stamp else path.stat().st_mtime
        if time.time() - last >= info["every_h"] * 3600:
            yield region


def manual_refreshes(region):
    # Read in the single worker, after any overlapping Mountain or Summary job has run.
    path = work / ".cache" / f"manual-{region}.json"
    hour = int(time.time() // 3600)
    record = json.loads(path.read_text()) if path.exists() else {}
    used = set(record["resorts"]) if record.get("hour") == hour else set()
    return path, hour, used


def build(region, manual=False, resort=None):
    relative = Path("data/forecast") / f"{region}.json"
    budget_flags = ["--by-hand"] if manual else []
    run_flags = ["--fresh"] if manual else []
    if resort:
        budget_flags.append("--single")
        run_flags.extend(["--resort", resort])
    try:
        if manual:
            from tahoe_snow.config import resorts_in

            path, hour, used = manual_refreshes(region)
            targets = {resort} if resort else {r.key for r in resorts_in(region)}
            if targets <= used:
                return "cached"
        try:
            engine("budget", region, *budget_flags)
        except subprocess.CalledProcessError as error:
            if error.returncode == 1:
                return "limited"
            raise
        if manual:
            # The budget subprocess may have crossed into a new hour.
            if hour != int(time.time() // 3600):
                path, hour, used = manual_refreshes(region)
            if reused := targets & used:
                run_flags.extend(["--reuse", *sorted(reused)])
            # Reserve before fetching. A timeout can still spend provider quota.
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"hour": hour, "resorts": sorted(used | targets)}))
            tmp.replace(path)
        engine("run", region, *run_flags)
        forecast = json.loads((work / relative).read_text())
        if not forecast.get("resorts"):
            raise ValueError("Empty forecast")
        publish(work / relative, relative)
        if resort:
            return "updated"
        publish(work / "data/index.json", "data/index.json")
        return "partial" if forecast.get("failed_resorts") else "updated"
    except (subprocess.SubprocessError, ValueError, OSError) as error:
        print(f"{resort or region} refresh failed, keeping previous forecast. {error}", flush=True)
        return "failed"


def prune():
    engine("prune")
    # The upstream collector normally runs in short-lived workspaces.
    for path in (work / ".cache/raw").rglob("*"):
        if path.is_file() and time.time() - path.stat().st_mtime > 2 * 86400:
            path.unlink()


def refresh():
    for region in due_regions():
        build(region)
    prune()


class RefreshRequest(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(3)
        target = self.rfile.readline(128).decode("ascii").strip()
        if target == "?":
            keys = self.server.jobs.keys()
        elif target == "all":
            keys = regions
            for key in keys:
                self.server.enqueue(key, manual=True)
        elif target in self.server.resorts:
            keys = [target]
            resort = self.server.resorts[target]
            self.server.enqueue(resort.region, manual=True, resort=resort.key)
        else:
            keys = []
        states = {key: self.server.status(key) for key in keys}
        self.wfile.write(json.dumps(states).encode())


class Collector(socketserver.UnixStreamServer):
    # The listener owns the job list. One worker serializes access to the cache, ledger and published index.
    def __init__(self, path, worker, resorts):
        super().__init__(str(path), RefreshRequest)
        self.worker = worker
        self.resorts = {f"resort:{r.key}": r for r in resorts}
        self.jobs = {}
        self.next_check = 0

    def enqueue(self, region, manual=False, resort=None):
        key = f"resort:{resort}" if resort else region
        if key not in self.jobs or self.jobs[key].done():
            self.jobs[key] = self.worker.submit(build, region, manual, resort)

    def status(self, key):
        job = self.jobs.get(key)
        if not job:
            return "idle"
        if not job.done():
            return "running" if job.running() else "queued"
        return "failed" if job.exception() else job.result()

    def service_actions(self):
        if time.monotonic() >= self.next_check:
            for key in due_regions():
                self.enqueue(key)
            self.worker.submit(prune)
            self.next_check = time.monotonic() + 1800


if __name__ == "__main__":
    assets()
    if "--once" in sys.argv:
        refresh()
        sys.exit(int(any(not (public / f"data/forecast/{r}.json").exists() for r in regions)))
    sys.path.insert(0, str(source))
    from tahoe_snow.config import RESORTS

    socket_path = work / "refresh.sock"
    socket_path.unlink(missing_ok=True)
    with ThreadPoolExecutor(max_workers=1) as worker, Collector(socket_path, worker, RESORTS.values()) as collector:
        socket_path.chmod(0o600)
        collector.serve_forever()
