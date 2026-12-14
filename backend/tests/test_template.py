import unittest

from app.models import (
    BannerSegment,
    CoalesceRecode,
    Condition,
    CountRecode,
    CrosstabNode,
    CrosstabRowSpec,
    DataSet,
    DatasetMeta,
    DriverSpec,
    Question,
    QuestionItem,
    Rule,
    RulesRecode,
    SavedCrosstabSpec,
    SegmentationSpec,
    SegmentRecode,
    Variable,
)
from app.template import apply_template


def _raw(name):
    return Variable(name=name, label=name, type="categorical")


def _table(name, row, banner=()):
    return CrosstabNode(
        id=name,
        name=name,
        kind="crosstab",
        spec=SavedCrosstabSpec(
            row=CrosstabRowSpec(kind="variable", ref=row), banner=list(banner)
        ),
    )


class ApplyTemplateTests(unittest.TestCase):
    def setUp(self):
        variables = [
            _raw("a"),
            _raw("b"),
            Variable(name="combined", label="c", type="categorical",
                     recode=CoalesceRecode(sources=["a", "b"])),
            Variable(name="count", label="n", type="numeric",
                     recode=CountRecode(sources=["a", "b"])),
            # Built on a derived variable defined earlier.
            Variable(name="rule", label="r", type="categorical",
                     recode=RulesRecode(rules=[Rule(label="Yes", conditions=[
                         Condition(variable="combined", operator="not_missing")])])),
            Variable(name="opt_a", label="A", type="categorical", source_name="a"),
            Variable(name="opt_b", label="B", type="categorical", source_name="b"),
            Variable(name="seg", label="s", type="categorical",
                     recode=SegmentRecode(k=2, assignments=[1, 2])),
        ]
        self.template = DatasetMeta(
            id="tmpl",
            source_filename="old.csv",
            n_rows=2,
            n_cols=2,
            variables=variables,
            questions=[
                Question(id="q", name="Q", label="Q", kind="multi", items=[
                    QuestionItem(column="opt_a", label="A"),
                    QuestionItem(column="opt_b", label="B"),
                ])
            ],
            crosstabs=[
                _table("by rule", "rule"),
                _table("by count", "count"),
                _table("by question", "a", [BannerSegment(question="q")]),
                _table("by segment", "seg"),
                CrosstabNode(id="drv", name="drv", kind="driver",
                             driver=DriverSpec(outcome="count", driver_variables=["a", "b"])),
                CrosstabNode(id="lca", name="lca", kind="segmentation",
                             segmentation=SegmentationSpec(indicators=["a", "b"],
                                                           variable_name="seg")),
            ],
        )

    def apply(self, *raw):
        target = DataSet(
            id="new", source_filename="new.csv", n_rows=3, n_cols=len(raw),
            variables=[_raw(n) for n in raw],
        )
        return apply_template(self.template, target)

    def test_carries_combined_count_rule_and_derived_question(self):
        meta = self.apply("a", "b")
        names = [v.name for v in meta.variables]
        self.assertEqual(names, ["a", "b", "combined", "count", "rule", "opt_a", "opt_b"])
        self.assertEqual([q.id for q in meta.questions], ["q"])
        self.assertEqual(
            {v.name: v.question_id for v in meta.variables if v.question_id},
            {"opt_a": "q", "opt_b": "q"},
        )
        self.assertEqual(
            [n.name for n in meta.crosstabs],
            ["by rule", "by count", "by question", "drv", "lca"],
        )
        # The segment variable stays behind, so a re-save creates a new one.
        self.assertEqual(meta.crosstabs[-1].segmentation.variable_name, "")

    def test_drops_variables_whose_inputs_are_missing(self):
        meta = self.apply("a")
        names = [v.name for v in meta.variables]
        self.assertEqual(names, ["a", "opt_a"])
        self.assertEqual(meta.questions, [])
        self.assertEqual(meta.crosstabs, [])

    def test_template_recode_does_not_shadow_a_raw_column(self):
        meta = self.apply("a", "b", "count")
        count = next(v for v in meta.variables if v.name == "count")
        self.assertIsNone(count.recode)


if __name__ == "__main__":
    unittest.main()
