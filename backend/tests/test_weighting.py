import unittest

import pandas as pd

from app import compute
from app.models import Variable, WeightCell, WeightRim, WeightSpec


def _weight(*rims):
    return Variable(name="w", label="w", type="weight", weighting=WeightSpec(rims=list(rims)))


def _shares(df, weights, column):
    totals = weights.groupby(df[column]).sum()
    return (totals / totals.sum()).to_dict()


class EmptyTargetCellTests(unittest.TestCase):
    def setUp(self):
        self.df = pd.DataFrame(
            {
                "age": ["Young"] * 6 + ["Older"] * 4,
                "sex": ["M", "F", "M", "F", "M", "M", "F", "F", "M", "F"],
            }
        )
        self.index = {
            name: Variable(name=name, label=name, type="categorical") for name in self.df
        }

    def weights(self, *rims):
        return compute.compute_weights(self.df, self.index, _weight(*rims))

    def test_empty_cell_renormalises_remaining_targets(self):
        rim = WeightRim(
            id="age",
            variables=["age"],
            cells=[
                WeightCell(values=["Young"], percent=50),
                WeightCell(values=["Older"], percent=30),
                WeightCell(values=["Senior"], percent=20),
            ],
        )
        shares = _shares(self.df, self.weights(rim), "age")
        self.assertAlmostEqual(shares["Young"], 0.625)
        self.assertAlmostEqual(shares["Older"], 0.375)

    def test_empty_cell_does_not_stop_other_rims_converging(self):
        age = WeightRim(
            id="age",
            variables=["age"],
            cells=[
                WeightCell(values=["Young"], percent=40),
                WeightCell(values=["Older"], percent=40),
                WeightCell(values=["Senior"], percent=20),
            ],
        )
        sex = WeightRim(
            id="sex",
            variables=["sex"],
            cells=[WeightCell(values=["M"], percent=30), WeightCell(values=["F"], percent=70)],
        )
        w = self.weights(age, sex)
        self.assertAlmostEqual(_shares(self.df, w, "age")["Young"], 0.5, places=6)
        self.assertAlmostEqual(_shares(self.df, w, "sex")["M"], 0.3, places=6)
        self.assertAlmostEqual(w.sum(), len(self.df))

    def test_column_basis_ignores_empty_cell_within_column(self):
        rim = WeightRim(
            id="sex_by_age",
            variables=["sex", "age"],
            basis="column",
            cells=[
                WeightCell(values=["M", "Young"], percent=40),
                WeightCell(values=["F", "Young"], percent=40),
                WeightCell(values=["X", "Young"], percent=20),
                WeightCell(values=["M", "Older"], percent=50),
                WeightCell(values=["F", "Older"], percent=50),
            ],
        )
        w = self.weights(rim)
        young = self.df["age"] == "Young"
        self.assertAlmostEqual(_shares(self.df[young], w[young], "sex")["M"], 0.5, places=6)
        # The column variable's observed split is preserved.
        self.assertAlmostEqual(_shares(self.df, w, "age")["Young"], 0.6, places=6)


if __name__ == "__main__":
    unittest.main()
