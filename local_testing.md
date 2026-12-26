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
sh homelab/snow/local.sh --once
```

Open **Snow** and switch between Tahoe and Northern Michigan. The first run needs Python 3.12 and internet. Later runs reuse fresh forecasts.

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

Press **Ctrl+C** in the server terminal. Restart with `npm run demo`. This resets demo bookings and keeps the snow cache.
