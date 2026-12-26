"""Exercise the local publisher without calling a weather provider."""
import importlib.util
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


class ForecastTest(unittest.TestCase):
    def test_failure_preserves_last_good_region_and_retries_only_missing_data(self):
        module_path = Path(__file__).resolve().parent / "snow/forecast.py"
        spec = importlib.util.spec_from_file_location("forecast", module_path)
        publisher = importlib.util.module_from_spec(spec)
        with TemporaryDirectory() as tmp, patch.dict(os.environ, SNOW_WORK=tmp, SNOW_REGIONS="tahoe,michigan"), \
                patch.object(sys, "argv", ["forecast.py", tmp]):
            spec.loader.exec_module(publisher)
            data = Path(tmp) / "data"
            (data / "forecast").mkdir(parents=True)
            results = {"tahoe": ["Palisades"], "michigan": []}
            runs = []

            def engine(command, *args):
                if command == "run":
                    region = args[0]
                    runs.append(region)
                    index = {"regions": {name: {"every_h": 8} for name in results}}
                    (data / "index.json").write_text(json.dumps(index))
                    (data / "forecast" / f"{region}.json").write_text(json.dumps({"resorts": results[region]}))

            publisher.engine = engine
            publisher.refresh()
            output = publisher.public / "data/forecast"
            self.assertFalse((output / "michigan.json").exists())
            results["michigan"] = ["Boyne"]
            publisher.refresh()
            self.assertEqual(runs, ["tahoe", "michigan", "michigan"])
            tahoe = output / "tahoe.json"
            os.utime(tahoe, (0, 0))
            results["tahoe"] = []
            publisher.refresh()
            self.assertEqual(runs[-1], "tahoe")
            self.assertEqual(json.loads(tahoe.read_text())["resorts"], ["Palisades"])
            self.assertEqual(json.loads((output / "michigan.json").read_text())["resorts"], ["Boyne"])


if __name__ == "__main__":
    unittest.main()
