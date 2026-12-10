"""Data models for datasets and their metadata.

The metadata model is the backbone of StatsTool: variables, their human-friendly
labels, their type, and (Displayr-style) "value attributes" mapping stored values
to a value used in calculations, a label, and an optional Missing flag.

Variables are either:
  * raw       - read straight from an imported column (``source_name is None``)
  * derived   - computed from another column (``source_name`` set), optionally
                transformed by a ``recode`` (banding or binary).
"""

from __future__ import annotations

from enum import Enum
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field


class VariableType(str, Enum):
    """How a variable should be treated in analysis."""

    categorical = "categorical"
    numeric = "numeric"
    datetime = "datetime"
    text = "text"
    binary = "binary"
    weight = "weight"  # a computed rim/rake weight (see WeightSpec)


class ValueAttribute(BaseModel):
    """One stored value plus how it should be treated (Displayr value attributes).

    ``source_value`` is the raw value found in the data (as text). ``value`` is the
    number used in averages/nets. ``label`` is what analysis displays. ``missing``
    excludes the value from analysis.
    """

    source_value: str
    value: float | None = None
    label: str
    missing: bool = False


class Band(BaseModel):
    """An inclusive numeric range mapped to a label (e.g. 18-34 -> 'Young').

    ``min``/``max`` of ``None`` mean open-ended on that side.
    """

    min: float | None = None
    max: float | None = None
    label: str


class BandRecode(BaseModel):
    """Turn a numeric source column into labelled ranges."""

    kind: Literal["band"] = "band"
    bands: list[Band] = Field(default_factory=list)


class BinaryRecode(BaseModel):
    """Turn a column into 1/0 by choosing which values count as True."""

    kind: Literal["binary"] = "binary"
    true_values: list[str] = Field(default_factory=list)
    true_label: str = "Selected"
    false_label: str = "Not selected"


class CompactSelectRecode(BaseModel):
    """One option of a compact pick-any: selected when the source cell lists
    ``value`` among its ``delimiter``-separated parts (Displayr 'Pick Any - Compact').
    """

    kind: Literal["compact_select"] = "compact_select"
    value: str
    delimiter: str = "|"


class CoalesceRecode(BaseModel):
    """Merge parallel columns (e.g. a between-subjects variant split) into one:
    each respondent's value is the first non-missing among ``sources`` in order.
    """

    kind: Literal["coalesce"] = "coalesce"
    sources: list[str] = Field(default_factory=list)


class CodeOneRecode(BaseModel):
    """Manual Pick One coding of an open-ended text column: each distinct verbatim
    value maps to a single analyst category. Unmapped verbatims become missing.
    The empty-string key ("") stands for blank / no-answer responses.
    """

    kind: Literal["code_one"] = "code_one"
    categories: list[str] = Field(default_factory=list)  # display order
    assignments: dict[str, str] = Field(default_factory=dict)  # verbatim -> category


class CodeAnyRecode(BaseModel):
    """One category of a manual Pick Any text coding: selected when the respondent's
    verbatim is among ``values`` (else missing). "" stands for blank responses.
    """

    kind: Literal["code_any"] = "code_any"
    category: str
    values: list[str] = Field(default_factory=list)  # verbatims assigned here


class ValueMapRecode(BaseModel):
    """Relabelled copy of a numeric or categorical variable: each source value
    maps to one analyst label, and values sharing a label merge. Unassigned
    values become missing.
    """

    kind: Literal["value_map"] = "value_map"
    categories: list[str] = Field(default_factory=list)  # display order
    assignments: dict[str, str] = Field(default_factory=dict)  # source value -> label


class CountRecode(BaseModel):
    """Count, per respondent, how many of ``sources`` meet a condition.

    ``selected`` counts non-missing columns (e.g. brands selected); ``equals``
    counts columns whose value is in ``values`` (e.g. top-box count); ``mode_freq``
    returns the frequency of each respondent's most-common answer across the
    columns (a straightlining data-quality metric). Respondents with no answers
    get 0. The result is numeric.
    """

    kind: Literal["count"] = "count"
    sources: list[str] = Field(default_factory=list)
    mode: Literal["selected", "equals", "mode_freq"] = "selected"
    values: list[str] = Field(default_factory=list)  # for ``equals``


class Rule(BaseModel):
    """One IF rule of a rule-based variable: conditions (AND/OR) → output label.

    ``conditions`` reuse the filter ``Condition`` model, combined left-to-right by
    each one's ``connector`` (AND binds tighter than OR). An empty list matches
    everyone (a catch-all rule).
    """

    conditions: list["Condition"] = Field(default_factory=list)
    label: str


class RulesRecode(BaseModel):
    """Build a categorical variable from ordered IF/AND/OR rules (first match wins).

    Unmatched respondents get ``else_label`` when set, otherwise missing.
    """

    kind: Literal["rules"] = "rules"
    rules: list[Rule] = Field(default_factory=list)
    else_label: str | None = None


class SegmentRecode(BaseModel):
    """Class membership saved from a latent class segmentation.

    ``assignments`` holds each respondent's class number (1 = largest class) in
    dataset row order, or None where the respondent was not classified (missing
    answers, zero weight). ``k`` is the number of classes in that solution.
    """

    kind: Literal["segment"] = "segment"
    k: int = 0
    assignments: list[int | None] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)


Recode = Annotated[
    Union[
        BandRecode,
        BinaryRecode,
        CompactSelectRecode,
        CoalesceRecode,
        CodeOneRecode,
        CodeAnyRecode,
        CountRecode,
        RulesRecode,
        SegmentRecode,
        ValueMapRecode,
    ],
    Field(discriminator="kind"),
]


class WeightCell(BaseModel):
    """One target proportion within a rim.

    ``values`` holds one display label per variable in the rim (length 1 for a
    marginal rim, longer for an interlocked rim). ``percent`` is the target share.
    """

    values: list[str]
    percent: float


class WeightRim(BaseModel):
    """A control the weights must match: a variable (marginal) or several
    variables crossed (interlocked). ``missing`` chooses how blanks are treated.

    ``basis`` controls how an interlocked rim's targets are read. ``overall``
    (default) treats each cell's percent as a joint share (all cells sum to
    100%). ``column`` (only for two crossed variables) treats the percents as
    distributions *within* each category of the second variable (each column
    sums to 100%); the backend rebases them by that variable's observed share,
    so its marginal split is preserved.
    """

    id: str
    variables: list[str]
    missing: Literal["exclude", "category"] = "exclude"
    basis: Literal["overall", "column"] = "overall"
    cells: list[WeightCell] = Field(default_factory=list)


class WeightSpec(BaseModel):
    """Definition of a rim/rake weight: target proportions raked via IPF."""

    rims: list[WeightRim] = Field(default_factory=list)
    max_iter: int = 50


class Variable(BaseModel):
    """A column plus its editable metadata.

    ``name`` is the stable identifier. ``source_name`` links a derived variable to
    the column it is computed from. ``values`` holds value attributes (for
    categorical/binary and value-labelled variables). ``recode`` transforms a
    derived variable (band or binary); when ``None`` a derived variable simply
    maps its source values through ``values``.
    """

    name: str
    label: str
    type: VariableType
    source_name: str | None = None
    values: list[ValueAttribute] = Field(default_factory=list)
    recode: Recode | None = None
    # Set when this column belongs to a detected matrix/grid question.
    question_id: str | None = None
    # Set only for type == weight: how the rake weight is defined.
    weighting: WeightSpec | None = None
    # Hide from analysis dropdowns (filters/crosstabs/drivers); data is kept.
    hidden: bool = False


class QuestionKind(str, Enum):
    """Shape of a matrix/grid question."""

    multi = "multi"  # pick-any: each column is one selectable option
    grid = "grid"  # single-select matrix: columns share one categorical scale
    grid2d = "grid2d"  # two-dimensional grid: each column is a (row, col) cell


class AxisLabel(BaseModel):
    """A row or column of a 2-D grid: a stable ``key`` and its display ``label``."""

    key: str
    label: str


class QuestionItem(BaseModel):
    """One member column of a question, with its display label.

    For ``multi`` the label is the option; for ``grid`` it is the row/statement.
    For ``grid2d`` ``row``/``col`` locate the cell in the matrix (axis keys).
    """

    column: str
    label: str
    row: str | None = None
    col: str | None = None


class Question(BaseModel):
    """A matrix/grid question grouping several columns (a Displayr-style set).

    Source columns stay intact as variables; a question is a view over them so the
    grouping is reversible and existing features keep working.
    """

    id: str
    name: str
    label: str
    kind: QuestionKind
    items: list[QuestionItem] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)  # shared scale for grid
    rows: list[AxisLabel] = Field(default_factory=list)  # grid2d row axis
    columns: list[AxisLabel] = Field(default_factory=list)  # grid2d column axis


class DataSet(BaseModel):
    """The imported raw data shared by one or more projects (analyses).

    Holds the import-time base ``variables``/``questions`` so a fresh project can
    start from the data's original structure.
    """

    id: str
    source_filename: str
    n_rows: int
    n_cols: int
    source_format: str = "medallia"  # how the file was read (medallia | askable)
    variables: list[Variable] = Field(default_factory=list)
    questions: list["Question"] = Field(default_factory=list)


class DatasetMeta(BaseModel):
    """A project (analysis) over a DataSet: its variables, labels, and saved work.

    ``data_id`` links to the ``DataSet`` holding the raw rows; several projects can
    reference the same data.
    """

    id: str
    source_filename: str
    n_rows: int
    n_cols: int
    data_id: str = ""
    name: str = ""
    variables: list[Variable]
    questions: list["Question"] = Field(default_factory=list)
    filters: list["Filter"] = Field(default_factory=list)
    crosstabs: list["CrosstabNode"] = Field(default_factory=list)
    # Keyed "v:<variable>" or "q:<question id>"; see CategorySettings.
    category_defaults: dict[str, "CategorySettings"] = Field(default_factory=dict)


class DatasetSummary(BaseModel):
    """Lightweight project entry for listing available projects."""

    id: str
    source_filename: str
    n_rows: int
    n_cols: int
    data_id: str = ""
    name: str = ""


class DataGroup(BaseModel):
    """A data set together with the projects (analyses) built on it."""

    data_id: str
    source_filename: str
    n_rows: int
    n_cols: int
    source_format: str = "medallia"
    projects: list[DatasetSummary] = Field(default_factory=list)


class ProjectCreate(BaseModel):
    """Name for a new, duplicated, or renamed project (blank = default)."""

    name: str = ""


class RefreshProjectImpact(BaseModel):
    """How a data refresh affected one analysis (what the new data pruned)."""

    id: str
    name: str
    dropped_questions: int = 0
    dropped_filters: int = 0
    dropped_crosstabs: int = 0


class RefreshReport(BaseModel):
    """Summary of refreshing a data set: row/column changes and per-analysis impact.

    ``committed`` is False for a dry-run preview and True once written.
    """

    old_rows: int
    new_rows: int
    old_cols: int
    new_cols: int
    added: list[str] = Field(default_factory=list)
    removed: list[str] = Field(default_factory=list)
    source_filename: str = ""
    committed: bool = False
    projects: list[RefreshProjectImpact] = Field(default_factory=list)


class VariablesUpdate(BaseModel):
    """Payload for saving edited variable metadata."""

    variables: list[Variable]


class PreviewResponse(BaseModel):
    """A page of rows for previewing a dataset (values shown as labels)."""

    columns: list[str]
    rows: list[dict]
    total_rows: int


class DistinctValue(BaseModel):
    """A distinct value in a column and how often it occurs."""

    value: str
    count: int


class DistinctResponse(BaseModel):
    """Distinct values of a variable, used to build recode editors."""

    values: list[DistinctValue]
    numeric: bool
    min: float | None = None
    max: float | None = None


class CopyRequest(BaseModel):
    """Duplicate a variable into a new, independently editable one."""

    source_variable: str
    new_label: str | None = None


class BandRequest(BaseModel):
    """Create a banded (ranged) variable from a numeric source."""

    source_variable: str
    new_label: str | None = None
    bands: list[Band]


class BinaryRequest(BaseModel):
    """Create a binary variable by choosing which values count as True."""

    source_variable: str
    new_label: str | None = None
    true_values: list[str]
    true_label: str = "Selected"
    false_label: str = "Not selected"


class PickAnyCompactRequest(BaseModel):
    """Split a compact multi-answer column into a pick-any question.

    ``delimiter`` of ``None`` auto-detects the separator (e.g. Askable's ``|``).
    """

    source_variable: str
    delimiter: str | None = None


class CompactOption(BaseModel):
    """One detected option in a compact pick-any column, with its count."""

    label: str
    count: int


class VerbatimItem(BaseModel):
    """One distinct open-ended response with how many respondents gave it.

    ``value`` is the trimmed verbatim text; an empty string represents blank /
    no-answer responses so they can be coded too.
    """

    value: str
    count: int


class VerbatimsResponse(BaseModel):
    """Distinct verbatims of a text column (for the coding tool's left pane)."""

    total: int  # total respondents (denominator for category %)
    verbatims: list[VerbatimItem]


class TextCodeCategory(BaseModel):
    """An analyst category and the verbatims assigned to it ("" = blank responses)."""

    label: str
    values: list[str] = Field(default_factory=list)


class ValueMapCategory(BaseModel):
    """An analyst label and the source values assigned to it."""

    label: str
    values: list[str] = Field(default_factory=list)


class ValueMapRequest(BaseModel):
    """Create (or re-save in place) a relabelled variable from a source variable.

    ``categories`` lists the labels in display order; source values not listed
    under any label become missing.
    """

    source_variable: str
    new_label: str = ""
    categories: list[ValueMapCategory] = Field(default_factory=list)
    replace: str | None = None


class TextCodeRequest(BaseModel):
    """Create (or re-save) a coded variable from an open-ended text column.

    ``mode`` is ``one`` for a mutually exclusive categorical variable or ``any``
    for a pick-any question of binary members. ``replace`` re-saves an existing
    coding in place: the variable name for ``one``, or the question id for ``any``.
    """

    source_variable: str
    mode: Literal["one", "any"]
    new_label: str
    categories: list[TextCodeCategory] = Field(default_factory=list)
    replace: str | None = None


class CountRequest(BaseModel):
    """Create a numeric 'count across columns' variable from a set of columns."""

    sources: list[str]
    mode: Literal["selected", "equals", "mode_freq"] = "selected"
    values: list[str] = Field(default_factory=list)
    new_label: str


class RulesRequest(BaseModel):
    """Create a categorical variable from ordered IF/AND/OR rules."""

    rules: list[Rule] = Field(default_factory=list)
    else_label: str | None = None
    new_label: str


class PickAnyCompactPreview(BaseModel):
    """What a compact pick-any split would produce, without saving it."""

    delimiter: str | None  # None → no multi-answer separator detected
    options: list[CompactOption]
    respondents: int  # answered the question
    multi_selected: int  # chose more than one option


class CoalesceRequest(BaseModel):
    """Combine parallel variables: ``merge`` into one (first non-missing wins)
    or ``grid`` into a side-by-side comparison set (one item per source).
    """

    sources: list[str]
    new_label: str | None = None
    mode: Literal["merge", "grid"] = "merge"


class CoalesceSourceInfo(BaseModel):
    """One source column in a coalesce, with how many respondents answered it."""

    name: str
    label: str
    answered: int


class CoalesceLabelInfo(BaseModel):
    """A value label in the merged scale; ``in_sources`` = how many sources use it."""

    label: str
    in_sources: int


class CoalescePreview(BaseModel):
    """What a coalesce would produce, without saving it."""

    suggested_label: str
    base_n: int  # answered at least one source
    conflict_n: int  # answered more than one source (first-wins applies)
    sources: list[CoalesceSourceInfo]
    labels: list[CoalesceLabelInfo]
    numeric: bool  # every source is numeric


class WeightRequest(BaseModel):
    """Create (or replace) a weight variable from a rim/rake definition."""

    name: str | None = None  # None → create a new weight; else update this one
    new_label: str
    spec: WeightSpec


class WeightPreview(BaseModel):
    """Sample-size diagnostics for a candidate weight, without saving it."""

    total_sample: float
    effective_sample: float
    efficiency: float  # effective / total, as a percentage


class CombinationsRequest(BaseModel):
    """Ask for the observed category combinations across some variables."""

    variables: list[str]
    include_missing: bool = False


class Combination(BaseModel):
    """One observed combination of category labels, with its sample share."""

    values: list[str]
    count: int
    percent: float


class CombinationsResponse(BaseModel):
    """Observed combinations for building weight targets."""

    combinations: list[Combination]


class Operator(str, Enum):
    """Comparison used by a filter condition."""

    is_in = "in"  # value is one of `values`
    not_in = "not_in"  # value is not one of `values`
    eq = "eq"
    ne = "ne"
    lt = "lt"
    le = "le"
    gt = "gt"
    ge = "ge"
    between = "between"  # number <= x <= number2
    is_missing = "is_missing"
    not_missing = "not_missing"


class Condition(BaseModel):
    """A single test on one variable within a filter."""

    variable: str
    operator: Operator
    values: list[str] = Field(default_factory=list)  # for in / not_in
    number: float | None = None  # for eq..ge, and lower bound of between
    number2: float | None = None  # upper bound of between
    # How this condition joins to the previous one. Ignored on the first
    # condition. None on older saved filters, which fall back to Filter.match.
    connector: Literal["and", "or"] | None = None


class Filter(BaseModel):
    """A named, reusable subset of respondents."""

    id: str
    name: str
    match: Literal["all", "any"] = "all"
    conditions: list[Condition] = Field(default_factory=list)


class FiltersUpdate(BaseModel):
    """Payload for saving the dataset's filters."""

    filters: list[Filter]


class FilterCountResponse(BaseModel):
    """How many respondents a filter selects."""

    count: int
    total: int


class QuestionsUpdate(BaseModel):
    """Payload for saving the dataset's matrix/grid questions."""

    questions: list[Question]


class CrosstabRowSpec(BaseModel):
    """What goes down the side of a crosstab: a variable, a grouped variable, or
    the whole sample as a single "Total" row."""

    kind: Literal["variable", "question", "total"]
    ref: str = ""  # variable name, or question id when kind == "question"


class BannerSegment(BaseModel):
    """One side-by-side block of the banner (columns).

    ``variables`` holds 0, 1, or 2 variable names: [] is a Total column, [v] is
    one variable's categories side by side, and [v1, v2] nests v2 under each of
    v1's categories (two levels). Segments sit next to each other in the banner.
    ``question`` (when set) instead expands a pick-any question's options into
    columns (its items side by side); ``variables`` is ignored in that case.
    """

    variables: list[str] = Field(default_factory=list)
    question: str | None = None


class BannerColumnGroup(BaseModel):
    """A NET or merge of leaf categories within one banner segment.

    ``seg`` is the segment index; ``members`` are leaf-category labels. For a
    nested segment the group is applied within each parent category.
    """

    id: str
    seg: int
    label: str
    members: list[str]
    mode: Literal["net", "merge"]


class CrosstabGroup(BaseModel):
    """A NET or merge of several row/column categories.

    ``members`` are underlying category labels. ``merge`` replaces those
    categories with one combined category; ``net`` adds a subtotal while keeping
    the originals. Combining uses the union of respondents, so it is correct for
    pick-any rows (a respondent in two merged options is counted once).
    """

    id: str
    label: str
    members: list[str]
    mode: Literal["net", "merge"]


class CategorySettings(BaseModel):
    """Category settings shared by every table that uses the same variable (or
    Pick-Any question) as a row or column."""

    groups: list[CrosstabGroup] = Field(default_factory=list)
    renames: dict[str, str] = Field(default_factory=dict)
    hidden: list[str] = Field(default_factory=list)
    order: list[str] = Field(default_factory=list)


class CrosstabRequest(BaseModel):
    """Request a crosstab of one row source against one column variable."""

    row: CrosstabRowSpec
    column: str | None = None  # None → a single "Total" banner (whole sample)
    banner: list[BannerSegment] = Field(default_factory=list)  # nested/side-by-side
    banner_groups: list[BannerColumnGroup] = Field(default_factory=list)
    filter_id: str | None = None  # optional saved filter to restrict respondents
    weight: str | None = None  # optional weight-variable name
    row_groups: list[CrosstabGroup] = Field(default_factory=list)
    column_groups: list[CrosstabGroup] = Field(default_factory=list)
    # Correlation mode: Pearson r matrix between two grid questions' items.
    correlation: bool = False
    corr_with: str | None = None  # column grid question id (None = same as row)
    # Removed categories: hidden in the table and rebased out of the bases, so
    # Column % uses respondents in the visible rows and Row % uses respondents
    # in the visible columns. Banner lists apply only in advanced-banner mode.
    row_removed: list[str] = Field(default_factory=list)
    column_removed: list[str] = Field(default_factory=list)
    banner_cat_removed: list[str] = Field(default_factory=list)
    banner_parent_removed: list[str] = Field(default_factory=list)


class CrosstabCell(BaseModel):
    """One cell of a crosstab. Extra statistics can be added over time."""

    count: float
    column_pct: float | None = None  # count / column base, as a percentage
    corr: float | None = None  # Pearson r (correlation tables only)
    corr_sig: bool | None = None  # r differs from 0 at 95% (correlation tables)
    # Significance testing (column proportions, 95%):
    sig_higher: list[str] = Field(default_factory=list)  # letters of columns beaten
    sig_arrow: Literal["up", "down"] | None = None  # vs. rest of the sample


class CrosstabColumn(BaseModel):
    """A banner column: its label and valid base (denominator for column %)."""

    label: str
    base: float
    eff_base: float | None = None  # Kish effective sample size (weighted tables)
    letter: str | None = None  # column id (A, B, C…) for significance letters
    top_label: str = ""  # parent header (nested/side-by-side banners); "" = flat
    group: str = ""  # sub-group id: header span + significance comparison scope
    seg: int = -1  # banner segment index (-1 = legacy single-column mode)


class CrosstabResponse(BaseModel):
    """A computed crosstab: row labels, banner columns, and a grid of cells."""

    row_labels: list[str]
    row_values: list[float | None]  # numeric value per row (for mean/sum), or None
    columns: list[CrosstabColumn]
    cells: list[list[CrosstabCell]]  # cells[row][column]
    total_base: float
    total_eff_base: float | None = None  # overall Kish effective sample size
    weighted: bool = False
    row_kind: Literal["variable", "multi", "grid", "grid2d"]
    # Per-row summaries (summary columns): true unweighted n, weighted base, and
    # Kish effective n; col_values are the columns' numeric values (row Sum/Mean).
    row_base: list[float] = Field(default_factory=list)
    row_eff_base: list[float | None] = Field(default_factory=list)
    row_count: list[float] = Field(default_factory=list)
    col_values: list[float | None] = Field(default_factory=list)


class CrosstabDisplay(BaseModel):
    """Which statistics a saved crosstab shows (see CrosstabView)."""

    cell_stats: list[str] = Field(default_factory=lambda: ["count", "col_pct"])
    summary_rows: list[str] = Field(default_factory=lambda: ["base_n"])
    summary_cols: list[str] = Field(default_factory=list)
    significance: list[str] = Field(default_factory=list)  # "letters", "arrows"


class SavedCrosstabSpec(BaseModel):
    """Everything needed to reproduce a saved crosstab."""

    row: CrosstabRowSpec
    column: str | None = None  # None → Total-sample table (no column)
    banner: list[BannerSegment] = Field(default_factory=list)  # nested/side-by-side
    banner_groups: list[BannerColumnGroup] = Field(default_factory=list)
    filter_id: str | None = None
    weight: str | None = None
    display: CrosstabDisplay = Field(default_factory=CrosstabDisplay)
    row_groups: list[CrosstabGroup] = Field(default_factory=list)
    column_groups: list[CrosstabGroup] = Field(default_factory=list)
    # Display-only overrides (renames and hiding do not affect computation;
    # removed items do, see CrosstabRequest).
    row_renames: dict[str, str] = Field(default_factory=dict)
    column_renames: dict[str, str] = Field(default_factory=dict)
    row_hidden: list[str] = Field(default_factory=list)
    column_hidden: list[str] = Field(default_factory=list)
    # Sub-column (advanced banner) display-only overrides.
    banner_cat_renames: dict[str, str] = Field(default_factory=dict)
    banner_cat_hidden: list[str] = Field(default_factory=list)
    banner_parent_renames: dict[str, str] = Field(default_factory=dict)
    banner_parent_hidden: list[str] = Field(default_factory=list)
    # Removed categories are hidden and also rebased out of the bases (see
    # CrosstabRequest). Each is a subset of the matching *_hidden list.
    row_removed: list[str] = Field(default_factory=list)
    column_removed: list[str] = Field(default_factory=list)
    banner_cat_removed: list[str] = Field(default_factory=list)
    banner_parent_removed: list[str] = Field(default_factory=list)
    # Display-only reorder: labels in the user's chosen order (others follow
    # natural order). Columns reorder within their banner parent/segment.
    row_order: list[str] = Field(default_factory=list)
    column_order: list[str] = Field(default_factory=list)
    # Correlation mode (grid r-matrix).
    correlation: bool = False
    corr_with: str | None = None


class DriverSpec(BaseModel):
    """A saved driver (key-driver / relative importance) analysis.

    One numeric ``outcome`` is explained by a set of drivers: either a grid
    question's items (``driver_kind='question'``) or a hand-picked set of numeric
    variables (``driver_kind='variables'``). ``method`` selects the algorithm
    (only ``relative_weights`` is implemented today).
    """

    outcome: str = ""
    driver_kind: Literal["question", "variables"] = "variables"
    driver_question: str = ""
    driver_variables: list[str] = Field(default_factory=list)
    method: Literal["relative_weights", "shapley", "logit", "ordered_logit"] = (
        "relative_weights"
    )
    weight: str | None = None
    filter_id: str | None = None
    trim_outliers: bool = False  # drop the most extreme respondents (Mahalanobis)
    outlier_pct: float = 5.0


class DriverRow(BaseModel):
    """One driver's importance plus reference statistics."""

    name: str
    label: str
    importance: float  # raw relative weight (sums to R² across drivers)
    importance_pct: float  # share of explained importance, 0..100
    signed_pct: float  # importance_pct signed by the driver's correlation
    correlation: float  # zero-order Pearson r with the outcome
    beta: float  # standardised regression coefficient (reference)
    mean: float | None = None  # mean driver score (performance axis)


class DriverResponse(BaseModel):
    """A computed driver analysis: ranked drivers plus a model-fit footer."""

    outcome_label: str
    rows: list[DriverRow]
    r2: float
    adj_r2: float | None = None
    base_n: int
    eff_base_n: float | None = None
    weighted: bool = False
    method: str = "relative_weights"
    weight_label: str | None = None
    filter_label: str | None = None
    trimmed: int = 0  # respondents removed as outliers
    n_drivers: int = 0


class SegmentationSpec(BaseModel):
    """A saved latent class segmentation (categorical mixture model).

    ``indicators`` are the variables the classes are built from. ``classes_mode``
    is ``auto`` (the analysis suggests the number of classes by BIC, testing 2 to
    ``max_classes``) or ``fixed`` (exactly ``n_classes``). ``variable_name`` is the
    membership variable last saved from this segmentation, re-saved in place.
    """

    indicators: list[str] = Field(default_factory=list)
    classes_mode: Literal["auto", "fixed"] = "auto"
    n_classes: int = 3
    max_classes: int = 6
    weight: str | None = None
    filter_id: str | None = None
    variable_name: str = ""


class SegmentationFitRow(BaseModel):
    """Fit statistics for one candidate number of classes."""

    k: int
    log_likelihood: float
    npar: int
    aic: float
    bic: float
    entropy_r2: float | None = None  # None for a single class


class SegmentClass(BaseModel):
    """One class of the chosen solution (1 = largest)."""

    number: int
    size_pct: float  # model-based share of the base, 0..100


class SegmentProfileRow(BaseModel):
    """One answer category: its overall share and the share/index in each class."""

    label: str
    overall_pct: float
    class_pcts: list[float]
    class_index: list[float | None]  # class share / overall share × 100


class SegmentProfile(BaseModel):
    """The class profile for one indicator variable."""

    name: str
    label: str
    rows: list[SegmentProfileRow]


class SegmentationResponse(BaseModel):
    """A computed segmentation: fit table, class sizes, and class profiles."""

    k: int
    k_mode: Literal["auto", "fixed"] = "auto"
    fit: list[SegmentationFitRow]
    classes: list[SegmentClass]
    profiles: list[SegmentProfile]
    entropy_r2: float | None = None
    base_n: int
    eff_base_n: float | None = None
    excluded_missing: int = 0  # base respondents dropped for missing answers
    classified_n: int = 0  # respondents assigned to a class
    weighted: bool = False
    weight_label: str | None = None
    filter_label: str | None = None


class SegmentationSaveRequest(BaseModel):
    """Save the class membership of a segmentation as a categorical variable."""

    spec: SegmentationSpec
    new_label: str = "Segment"


class SegmentationSaveResponse(BaseModel):
    """The updated dataset, the saved variable's name, and the fitted result."""

    meta: DatasetMeta
    variable_name: str
    result: SegmentationResponse


class CrosstabNode(BaseModel):
    """A node in the saved-crosstab tree: a folder, a crosstab, a driver, or a
    segmentation.

    Folders hold ``children``; a crosstab holds a ``spec``; a driver holds a
    ``driver`` spec; a segmentation holds a ``segmentation`` spec. ``version``
    lets specs grow while older saves still load.
    """

    id: str
    name: str
    kind: Literal["folder", "crosstab", "driver", "segmentation"]
    children: list["CrosstabNode"] = Field(default_factory=list)
    spec: SavedCrosstabSpec | None = None
    driver: DriverSpec | None = None
    segmentation: SegmentationSpec | None = None
    version: int = 1
    # True once the user has typed a table name. Unset or false means the name
    # follows the row/column selections.
    name_manual: bool | None = None


class CrosstabsUpdate(BaseModel):
    """Payload for saving the dataset's saved-crosstab tree."""

    crosstabs: list[CrosstabNode]
    # Omitted (None) leaves the stored category defaults unchanged.
    category_defaults: dict[str, CategorySettings] | None = None


class ExportTable(BaseModel):
    """One item to write to an Excel sheet: a crosstab ``spec``, a ``driver``, or a
    ``segmentation``."""

    name: str
    spec: SavedCrosstabSpec | None = None
    driver: DriverSpec | None = None
    segmentation: SegmentationSpec | None = None


class ExportSheet(BaseModel):
    """A worksheet holding one or more tables, stacked with blank-row gaps."""

    name: str
    tables: list[ExportTable]


class ExportRequest(BaseModel):
    """Export crosstabs to a workbook; each sheet holds one or more tables."""

    sheets: list[ExportSheet]


# DatasetMeta references Filter before it is defined; resolve the forward ref.
CrosstabNode.model_rebuild()
DatasetMeta.model_rebuild()
# Rule references Condition, which is defined later in this module.
Rule.model_rebuild()
