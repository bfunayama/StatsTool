import unittest
from unittest.mock import patch

import pandas as pd

from app import compute, drivers
from app.models import (
    Condition,
    DatasetMeta,
    DriverSpec,
    Filter,
    Variable,
    WeightCell,
    WeightRim,
    WeightSpec,
)


class DriverWeightTests(unittest.TestCase):
    def setUp(self):
        self.df = pd.DataFrame(
            {
                "segment": ["A"] * 6 + ["B"] * 4,
                "age": ["Young", "Young", "Older", "Older", "Older", "Young"]
                + ["Young", "Young", "Young", "Older"],
                "x1": [1, 2, 3, 4, 5, 2, 1, 2, 3, 4],
                "x2": [2, 1, 4, 3, 5, 3, 2, 2, 1, 5],
                "y": [1, 3, 2, 5, 4, 2, 1, 2, 2, 5],
            }
        )
        self.weight = Variable(
            name="weight",
            label="weight",
            type="weight",
            weighting=WeightSpec(
                rims=[
                    WeightRim(
                        id="age",
                        variables=["age"],
                        cells=[
                            WeightCell(values=["Young"], percent=25),
                            WeightCell(values=["Older"], percent=75),
                        ],
                    )
                ]
            ),
        )
        self.meta = DatasetMeta(
            id="test",
            source_filename="test.csv",
            n_rows=len(self.df),
            n_cols=5,
            variables=[
                Variable(name="segment", label="segment", type="categorical"),
                Variable(name="age", label="age", type="categorical"),
                *(Variable(name=n, label=n, type="numeric") for n in ("x1", "x2", "y")),
                self.weight,
            ],
            filters=[
                Filter(
                    id="a",
                    name="A",
                    conditions=[Condition(variable="segment", operator="in", values=["A"])],
                )
            ],
        )
        self.spec = DriverSpec(
            outcome="y", driver_variables=["x1", "x2"], weight="weight", filter_id="a"
        )

    def test_filtered_drivers_use_full_sample_weights(self):
        with patch.object(compute, "compute_weights", wraps=compute.compute_weights) as calc:
            result = drivers.compute_driver_analysis(self.df, self.meta, self.spec)
        self.assertEqual(calc.call_count, 1)
        self.assertIs(calc.call_args.args[0], self.df)

        full = compute.compute_weights(
            self.df, compute.build_index(self.meta.variables), self.weight
        )
        subset = full[self.df["segment"] == "A"]
        self.assertEqual(result.base_n, 6)
        self.assertAlmostEqual(result.eff_base_n, compute.effective_n(subset))
        # Re-raking only segment A would weight it evenly (3 Young, 3 Older → n_eff 4.8).
        self.assertNotAlmostEqual(result.eff_base_n, 4.8, places=3)


if __name__ == "__main__":
    unittest.main()
