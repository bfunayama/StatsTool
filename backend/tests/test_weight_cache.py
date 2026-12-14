import unittest
from unittest.mock import patch

import pandas as pd

from app import compute
from app.models import (
    Band,
    BandRecode,
    Variable,
    WeightCell,
    WeightRim,
    WeightSpec,
)


def _weight(young=25.0):
    return Variable(
        name="w", label="w", type="weight",
        weighting=WeightSpec(rims=[WeightRim(id="r", variables=["band"], cells=[
            WeightCell(values=["Young"], percent=young),
            WeightCell(values=["Older"], percent=100 - young),
        ])]),
    )


class WeightCacheTests(unittest.TestCase):
    def setUp(self):
        compute._WEIGHT_CACHE.clear()
        self.df = pd.DataFrame({"age": [20, 30, 40, 50, 60, 70]})
        self.df.attrs[compute.FULL_ROWS_ATTR] = len(self.df)
        self.df.attrs[compute.DATA_KEY_ATTR] = "data:1"
        self.band = Variable(
            name="band", label="band", type="categorical", source_name="age",
            recode=BandRecode(bands=[Band(label="Young", max=35), Band(label="Older", min=36)]),
        )
        self.index = compute.build_index([Variable(name="age", label="age", type="numeric"), self.band])

    def weights(self, df=None, index=None, weight=None):
        with patch.object(compute, "_rake_weights", wraps=compute._rake_weights) as rake:
            w = compute.compute_weights(
                self.df if df is None else df, index or self.index, weight or _weight()
            )
        return w, rake.call_count

    def test_repeat_calls_reuse_the_result(self):
        first, raked = self.weights()
        self.assertEqual(raked, 1)
        second, raked = self.weights()
        self.assertEqual(raked, 0)
        pd.testing.assert_series_equal(first, second)
        # Callers get their own copy.
        second.iloc[0] = 99
        third, _ = self.weights()
        self.assertNotEqual(third.iloc[0], 99)

    def test_changed_definitions_or_data_recompute(self):
        self.weights()
        self.assertEqual(self.weights(weight=_weight(young=40))[1], 1)
        rebanded = self.band.model_copy(
            update={"recode": BandRecode(bands=[Band(label="Young", max=45), Band(label="Older", min=46)])}
        )
        self.assertEqual(self.weights(index={**self.index, "band": rebanded})[1], 1)
        refreshed = self.df.copy()
        refreshed.attrs[compute.DATA_KEY_ATTR] = "data:2"
        self.assertEqual(self.weights(df=refreshed)[1], 1)

    def test_subsets_and_unkeyed_frames_are_not_cached(self):
        subset = self.df[self.df["age"] > 30]
        self.assertEqual(self.weights(df=subset)[1], 1)
        self.assertEqual(self.weights(df=subset)[1], 1)
        plain = pd.DataFrame({"age": [20, 30, 40]})
        self.assertEqual(self.weights(df=plain)[1], 1)
        self.assertEqual(self.weights(df=plain)[1], 1)
        self.assertEqual(len(compute._WEIGHT_CACHE), 0)


if __name__ == "__main__":
    unittest.main()
