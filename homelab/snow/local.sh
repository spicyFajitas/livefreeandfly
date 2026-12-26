#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
base="$HOME/.cache/cabin-snow"
export SNOW_WORK="${SNOW_WORK:-$base/work}"
export SNOW_REGIONS="${SNOW_REGIONS:-tahoe,michigan}"
export OPENBLAS_NUM_THREADS=1
venv="$base/python-$(shasum -a 256 snow/requirements.txt | cut -d ' ' -f1)"
if [ ! -f "$venv/ready" ]; then
  python3.12 -m venv "$venv"
  "$venv/bin/python" -m pip install --only-binary=:all: -r snow/requirements.txt
  touch "$venv/ready"
fi
exec "$venv/bin/python" -u homelab/snow/forecast.py . "$@"
