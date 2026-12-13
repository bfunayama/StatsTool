import unittest
from unittest.mock import patch

import pandas as pd
from fastapi import HTTPException

from app import main
from app.models import (
    BannerSegment,
    Condition,
    CountRecode,
    CrosstabNode,
    CrosstabRowSpec,
    DatasetMeta,
    Filter,
    Question,
    QuestionItem,
    Rule,
    RulesRecode,
    SavedCrosstabSpec,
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


class DeleteQuestionTests(unittest.TestCase):
    def meta(self, crosstabs=(), filters=()):
        members = [_derived("opt_a"), _derived("opt_b")]
        return DatasetMeta(
            id="test",
            source_filename="test.csv",
            n_rows=1,
            n_cols=1,
            variables=[
                Variable(name="raw", label="raw", type="categorical", hidden=True),
                *members,
                Variable(name="other", label="other", type="categorical"),
            ],
            questions=[
                Question(
                    id="q1",
                    name="Q1",
                    label="Q1",
                    kind="multi",
                    items=[
                        QuestionItem(column="opt_a", label="A"),
                        QuestionItem(column="opt_b", label="B"),
                    ],
                ),
                Question(
                    id="rawq",
                    name="RawQ",
                    label="RawQ",
                    kind="multi",
                    items=[QuestionItem(column="other", label="Other")],
                ),
            ],
            crosstabs=list(crosstabs),
            filters=list(filters),
        )

    def delete(self, meta, question_id="q1"):
        with (
            patch.object(main, "_load", return_value=(meta, pd.DataFrame())),
            patch.object(main.storage, "save_meta") as save,
        ):
            try:
                return main.delete_question("test", question_id), save
            except HTTPException as err:
                self.assertFalse(save.called)
                return err, save

    def test_deletes_members_and_unhides_source(self):
        result, save = self.delete(self.meta())
        self.assertTrue(save.called)
        self.assertEqual([v.name for v in result.variables], ["raw", "other"])
        self.assertFalse(result.variables[0].hidden)
        self.assertEqual([q.id for q in result.questions], ["rawq"])

    def test_raw_column_question_cannot_be_deleted(self):
        err, _ = self.delete(self.meta(), "rawq")
        self.assertEqual(err.status_code, 400)
        self.assertIn("Ungroup", err.detail)

    def test_table_using_question_blocks_delete(self):
        table = CrosstabNode(
            id="t",
            kind="crosstab",
            name="By Q1",
            spec=SavedCrosstabSpec(
                row=CrosstabRowSpec(kind="variable", ref="raw"),
                banner=[BannerSegment(question="q1")],
            ),
        )
        err, _ = self.delete(self.meta(crosstabs=[table]))
        self.assertEqual(err.status_code, 400)
        self.assertIn("table 'By Q1'", err.detail)

    def test_filter_on_member_blocks_delete(self):
        filt = Filter(
            id="f",
            name="Picked A",
            conditions=[Condition(variable="opt_a", operator="not_missing")],
        )
        err, _ = self.delete(self.meta(filters=[filt]))
        self.assertEqual(err.status_code, 400)
        self.assertIn("filter 'Picked A'", err.detail)


if __name__ == "__main__":
    unittest.main()
