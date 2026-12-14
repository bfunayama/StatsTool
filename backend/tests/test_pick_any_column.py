import unittest

import pandas as pd

from app import crosstab
from app.models import (
    BannerColumnGroup,
    BannerSegment,
    CrosstabGroup,
    CrosstabRequest,
    CrosstabRowSpec,
    DatasetMeta,
    Question,
    QuestionItem,
    Variable,
)


class PickAnyColumnTests(unittest.TestCase):
    def setUp(self):
        self.df = pd.DataFrame(
            {
                "seg": ["X", "X", "Y", "Y", "Y"],
                "opt_a": ["A", None, "A", None, "A"],
                "opt_b": [None, "B", "B", None, None],
                "opt_c": [None, None, None, "C", "C"],
            }
        )
        self.meta = DatasetMeta(
            id="t",
            source_filename="t.csv",
            n_rows=5,
            n_cols=4,
            variables=[
                Variable(name=n, label=n, type="categorical") for n in self.df.columns
            ],
            questions=[
                Question(
                    id="q",
                    name="Q",
                    label="Which options?",
                    kind="multi",
                    items=[
                        QuestionItem(column="opt_a", label="A"),
                        QuestionItem(column="opt_b", label="B"),
                        QuestionItem(column="opt_c", label="C"),
                    ],
                )
            ],
        )

    def run_table(self, **changes):
        request = CrosstabRequest(
            row=CrosstabRowSpec(kind="variable", ref="seg"),
            banner=[BannerSegment(question="q")],
        ).model_copy(update=changes)
        return crosstab.compute_crosstab(self.df, self.meta, request)

    def counts(self, result, row):
        ri = result.row_labels.index(row)
        return {c.label: result.cells[ri][ci].count for ci, c in enumerate(result.columns)}

    def test_lone_pick_any_column_is_a_flat_simple_column(self):
        result = self.run_table()
        self.assertEqual([c.label for c in result.columns], ["A", "B", "C"])
        self.assertTrue(all(not c.top_label for c in result.columns))
        self.assertEqual({c.group for c in result.columns}, {"__all__"})

    def test_column_groups_net_and_merge_apply(self):
        result = self.run_table(
            column_groups=[
                CrosstabGroup(id="n", label="A or B", members=["A", "B"], mode="net"),
                CrosstabGroup(id="m", label="B+C", members=["B", "C"], mode="merge"),
            ]
        )
        self.assertEqual([c.label for c in result.columns], ["A", "B+C", "A or B"])
        # Union of respondents, not a sum: Y-row respondents 3,4,5 pick A or B → 2.
        self.assertEqual(self.counts(result, "Y"), {"A": 2, "B+C": 3, "A or B": 2})

    def test_column_removed_rebases_by_label(self):
        self.assertEqual(self.run_table().total_base, 5)
        # Respondents 4 and 5 picked C, so removing it rebases them out.
        self.assertEqual(self.run_table(column_removed=["C"]).total_base, 3)

    def test_pick_any_in_advanced_banner_keeps_banner_groups(self):
        result = self.run_table(
            banner=[BannerSegment(variables=[]), BannerSegment(question="q")],
            banner_groups=[
                BannerColumnGroup(id="n", seg=1, label="A or B", members=["A", "B"], mode="net")
            ],
            column_groups=[
                CrosstabGroup(id="x", label="ignored", members=["A", "C"], mode="net")
            ],
        )
        labels = [c.label for c in result.columns]
        self.assertEqual(labels, ["Total", "A", "B", "C", "A or B"])
        self.assertEqual(result.columns[1].top_label, "Which options?")


if __name__ == "__main__":
    unittest.main()
