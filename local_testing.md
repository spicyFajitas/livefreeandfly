# Test Cabin locally

Use the modified checkout below. A fresh upstream checkout can contact the original Supabase project.

## Start the demo

```sh
cd /Users/adam/Documents/code/livefreeandfly/homelab
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
```

Open [http://127.0.0.1:8080/cabin/](http://127.0.0.1:8080/cabin/). The demo uses a temporary host account. No Google login or Docker needed.

## Refresh Turbo Snow in a second terminal

```sh
cd /Users/adam/Documents/code/livefreeandfly
sh homelab/snow/local.sh
```

Open **Snow** and switch between Tahoe and Northern Michigan. The first run needs Python 3.12 and internet. Leave the collector running for manual refreshes. Add `--once` for a single scheduled check without the refresh service.

**Mountain** refreshes the selected resort. **Summary** covers every configured region and reuses any resorts already requested this clock hour. All users share one manual attempt per resort per hour. Repeat clicks show the same completion message and read the saved forecast without spending more weather API calls.

## Check the server

```sh
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/snow/data/index.json | python3.12 -c 'import json,sys;print(list(json.load(sys.stdin)["regions"]))'
```

## Run the tests

```sh
cd /Users/adam/Documents/code/livefreeandfly/homelab
npm test
python3.12 -B snow_test.py
```

The Python test simulates two failures and should finish with **OK**.

## Stop or reset

Press **Ctrl+C** in both terminals. Restarting the server with `npm run demo` resets demo bookings and keeps the snow cache.
