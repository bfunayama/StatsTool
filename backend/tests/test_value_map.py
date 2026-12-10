import unittest

import pandas as pd

from app import compute
from app.models import Variable, ValueMapRecode, VariableType


def _value_map(source: str, assignments: dict[str, str], categories: list[str]) -> Variable:
    return Variable(
        name="relabelled",
        label="Relabelled",
        type=VariableType.categorical,
        source_name=source,
        recode=ValueMapRecode(categories=categories, assignments=assignments),
    )


class ValueMapTests(unittest.TestCase):
    def test_numeric_source_merges_labels_and_drops_unassigned(self):
        df = pd.DataFrame({"rating": [1.0, 2.0, 3.0, 4.0, 5.0, None]})
        source = Variable(name="rating", label="Rating", type=VariableType.numeric)
        var = _value_map(
            "rating",
            assignments={"1.0": "Disagree", "2.0": "Disagree", "3.0": "Disagree", "5.0": "Agree"},
            categories=["Disagree", "Agree"],
        )
        index = compute.build_index([source, var])

        out = compute.compute_display_series(df, index, var).tolist()

        self.assertEqual(out[:3], ["Disagree", "Disagree", "Disagree"])
        self.assertTrue(pd.isna(out[3]))  # 4 is not assigned, so missing
        self.assertEqual(out[4], "Agree")
        self.assertTrue(pd.isna(out[5]))

    def test_keys_from_source_values_match_the_derived_variable(self):
        df = pd.DataFrame({"rating": [1.0, 2.0, 2.0, 4.0]})
        source = Variable(name="rating", label="Rating", type=VariableType.numeric)
        index = compute.build_index([source])

        series = compute.source_series(df, index, "rating")
        keys = [value for value, _count in compute.distinct_values(series)[0]]

        self.assertEqual(keys, ["1.0", "2.0", "4.0"])
        var = _value_map("rating", {k: f"Label {k}" for k in keys}, [f"Label {k}" for k in keys])
        index = compute.build_index([source, var])
        out = compute.compute_display_series(df, index, var).tolist()
        self.assertEqual(out, ["Label 1.0", "Label 2.0", "Label 2.0", "Label 4.0"])

    def test_categorical_source_relabels_display_values(self):
        df = pd.DataFrame({"tier": ["Gold", "Silver", "Bronze", "Gold"]})
        source = Variable(name="tier", label="Tier", type=VariableType.categorical)
        var = _value_map(
            "tier",
            assignments={"Gold": "Top", "Silver": "Top", "Bronze": "Other"},
            categories=["Top", "Other"],
        )
        index = compute.build_index([source, var])

        out = compute.compute_display_series(df, index, var).tolist()

        self.assertEqual(out, ["Top", "Top", "Other", "Top"])

    def test_source_can_be_a_derived_variable(self):
        df = pd.DataFrame({"tier": ["Gold", "Silver", "Bronze", "Gold"]})
        tier = Variable(name="tier", label="Tier", type=VariableType.categorical)
        top_other = _value_map(
            "tier",
            assignments={"Gold": "Top", "Silver": "Top", "Bronze": "Other"},
            categories=["Top", "Other"],
        )
        top_other.name = "top_other"
        index = compute.build_index([tier, top_other])

        series = compute.source_series(df, index, "top_other")

        self.assertEqual(series.tolist(), ["Top", "Top", "Other", "Top"])

    def test_label_order_follows_categories(self):
        var = _value_map("rating", {"1.0": "Low", "2.0": "High"}, ["High", "Low"])

        self.assertEqual(compute.label_order(var), ["High", "Low"])


class ValueMapRouteWiringTests(unittest.TestCase):
    def test_route_module_resolves_value_map_names(self):
        import inspect

        from app import main

        source = inspect.getsource(main.value_map)
        for name in ("ValueMapRequest", "ValueMapRecode"):
            self.assertTrue(hasattr(main, name), f"app.main is missing {name}")
            self.assertIn(name, source)


if __name__ == "__main__":
    unittest.main()
