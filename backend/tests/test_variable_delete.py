import unittest
from unittest.mock import patch

import pandas as pd
from fastapi import HTTPException

from app import main
from app.models import (
    Condition,
    CountRecode,
    DatasetMeta,
    Rule,
    RulesRecode,
    ValueAttribute,
    Variable,
    WeightCell,
    WeightRim,
    WeightSpec,
)


def _derived(name):
    return Variable(
        name=name,
        label=name,
        type="categorical",
        source_name="raw",
        values=[ValueAttribute(source_value="1", value=1, label="One")],
    )


class DeleteVariableDependencyTests(unittest.TestCase):
    def meta(self, *extra):
        return DatasetMeta(
            id="test",
            source_filename="test.csv",
            n_rows=1,
            n_cols=1,
            variables=[
                Variable(name="raw", label="raw", type="categorical"),
                _derived("band"),
                *extra,
            ],
        )

    def delete(self, meta, name):
        with (
            patch.object(main, "_load", return_value=(meta, pd.DataFrame())),
            patch.object(main.storage, "save_meta") as save,
        ):
            try:
                return main.delete_variable("test", name), save
            except HTTPException as err:
                self.assertFalse(save.called)
                return err, save

    def assert_blocked(self, meta, by):
        err, _ = self.delete(meta, "band")
        self.assertIsInstance(err, HTTPException)
        self.assertEqual(err.status_code, 400)
        self.assertIn(by, err.detail)

    def test_weight_rim_blocks_delete(self):
        weight = Variable(
            name="wt",
            label="wt",
            type="weight",
            weighting=WeightSpec(
                rims=[
                    WeightRim(
                        id="r",
                        variables=["band"],
                        cells=[WeightCell(values=["One"], percent=100)],
                    )
                ]
            ),
        )
        self.assert_blocked(self.meta(weight), "wt")

    def test_count_source_blocks_delete(self):
        count = Variable(
            name="cnt", label="cnt", type="numeric", recode=CountRecode(sources=["band"])
        )
        self.assert_blocked(self.meta(count), "cnt")

    def test_rule_condition_blocks_delete(self):
        rules = Variable(
            name="rul",
            label="rul",
            type="categorical",
            recode=RulesRecode(
                rules=[
                    Rule(
                        label="Yes",
                        conditions=[Condition(variable="band", operator="in", values=["One"])],
                    )
                ]
            ),
        )
        self.assert_blocked(self.meta(rules), "rul")

    def test_unused_variable_is_deleted(self):
        result, save = self.delete(self.meta(), "band")
        self.assertTrue(save.called)
        self.assertEqual([v.name for v in result.variables], ["raw"])


if __name__ == "__main__":
    unittest.main()
