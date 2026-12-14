import unittest
from unittest.mock import patch

import pandas as pd

from app import compute, crosstab
from app.models import (
    CrosstabDisplay,
    CrosstabRequest,
    CrosstabRowSpec,
    DatasetMeta,
    Variable,
    WeightSpec,
)


class CorrelationSignificanceTests(unittest.TestCase):
    def test_t_critical_values_match_tables(self):
        for df, expected in ((1, 12.706), (8, 2.306), (30, 2.042), (40, 2.021), (100, 1.984), (1000, 1.962)):
            with self.subTest(df=df):
                self.assertAlmostEqual(crosstab._t_crit_95(df), expected, places=3)

    def test_small_samples_need_a_larger_t(self):
        # r = 0.6 with n = 10: t ≈ 2.12, above 1.96 but below t(8) = 2.306.
        self.assertFalse(crosstab._corr_significant(0.6, 10))
        self.assertTrue(crosstab._corr_significant(0.6, 200))

    def test_weighted_tables_use_the_effective_sample_size(self):
        x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        y = [2, 1, 4, 3, 6, 5, 8, 7, 9, 12, 10, 11]
        df = pd.DataFrame({"x": x, "y": y})
        meta = DatasetMeta(
            id="t", source_filename="t.csv", n_rows=12, n_cols=2,
            variables=[
                Variable(name="x", label="x", type="numeric"),
                Variable(name="y", label="y", type="numeric"),
                Variable(name="w", label="w", type="weight", weighting=WeightSpec()),
            ],
        )
        request = CrosstabRequest(
            row=CrosstabRowSpec(kind="variable", ref="x"),
            correlation=True, corr_with="y", weight="w",
        )
        even = pd.Series(1.0, index=df.index)
        # One respondent carries almost all the weight: effective n ≈ 1.2.
        skewed = pd.Series([50.0] + [0.1] * 11, index=df.index)
        with patch.object(compute, "compute_weights", return_value=even):
            self.assertTrue(crosstab.compute_crosstab(df, meta, request).cells[0][0].corr_sig)
        with patch.object(compute, "compute_weights", return_value=skewed):
            cell = crosstab.compute_crosstab(df, meta, request).cells[0][0]
        self.assertEqual(cell.count, 12)
        self.assertFalse(cell.corr_sig)


if __name__ == "__main__":
    unittest.main()
