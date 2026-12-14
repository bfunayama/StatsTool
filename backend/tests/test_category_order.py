import unittest

import pandas as pd

from app import compute, crosstab
from app.models import CrosstabRequest, CrosstabRowSpec, DatasetMeta, ValueAttribute, Variable


class CategoryOrderTests(unittest.TestCase):
    def test_numeric_values_sort_numerically(self):
        series = pd.Series(["10", "2", "1", "2", "0", "10"])
        pairs, numeric, _, _ = compute.distinct_values(series)
        self.assertTrue(numeric)
        self.assertEqual([v for v, _ in pairs], ["0", "1", "2", "10"])

    def test_text_values_still_sort_alphabetically(self):
        pairs, numeric, _, _ = compute.distinct_values(pd.Series(["b", "a", "c"]))
        self.assertFalse(numeric)
        self.assertEqual([v for v, _ in pairs], ["a", "b", "c"])

    def test_crosstab_rows_of_unlabelled_counts_are_numeric(self):
        df = pd.DataFrame({"n": ["1", "10", "2", "3", "10", "2"]})
        meta = DatasetMeta(
            id="t", source_filename="t.csv", n_rows=6, n_cols=1,
            variables=[Variable(name="n", label="n", type="numeric")],
        )
        result = crosstab.compute_crosstab(
            df, meta, CrosstabRequest(row=CrosstabRowSpec(kind="variable", ref="n"))
        )
        self.assertEqual(result.row_labels, ["1", "2", "3", "10"])

    def test_unlabelled_values_keep_numeric_order_after_labelled_ones(self):
        var = Variable(
            name="n", label="n", type="categorical",
            values=[ValueAttribute(source_value="0", value=0, label="None")],
        )
        series = pd.Series(["None"] + [str(n) for n in (10, 2, 3, 4, 5, 6, 7, 8, 9, 11)])
        self.assertEqual(
            crosstab._ordered_categories(series, var),
            ["None", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        )


if __name__ == "__main__":
    unittest.main()
