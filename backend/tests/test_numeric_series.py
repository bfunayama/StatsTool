import unittest

import pandas as pd

from app import compute, crosstab
from app.models import ValueAttribute, Variable


class NumericSeriesTests(unittest.TestCase):
    def test_uncoded_numeric_labels_are_kept(self):
        var = Variable(
            name="score", label="score", type="categorical",
            values=[
                ValueAttribute(source_value="Low", value=1, label="Low"),
                ValueAttribute(source_value="High", value=5, label="High"),
            ],
        )
        df = pd.DataFrame({"score": ["Low", "High", "3", "n/a", None]})
        s = crosstab._variable_numeric_series(df, compute.build_index([var]), var)
        self.assertEqual(s.iloc[:3].tolist(), [1.0, 5.0, 3.0])
        self.assertTrue(s.iloc[3:].isna().all())


if __name__ == "__main__":
    unittest.main()
