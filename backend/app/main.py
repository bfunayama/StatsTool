"""FastAPI application entry point for StatsTool."""

from __future__ import annotations

import copy
import re
import uuid
from urllib.parse import quote

import pandas as pd
from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from . import (
    askable,
    compute,
    crosstab as crosstabbing,
    detect,
    drivers as driving,
    export as exporting,
    filters as filtering,
    ingest,
    segmentation as segmenting,
    storage,
)
from .models import (
    BandRecode,
    BandRequest,
    BinaryRecode,
    BinaryRequest,
    CoalesceLabelInfo,
    CoalescePreview,
    CoalesceRecode,
    CoalesceRequest,
    CoalesceSourceInfo,
    CodeAnyRecode,
    CodeOneRecode,
    Combination,
    CombinationsRequest,
    CombinationsResponse,
    CopyRequest,
    CountRecode,
    CountRequest,
    CrosstabNode,
    CrosstabRequest,
    CrosstabResponse,
    CrosstabsUpdate,
    DataGroup,
    DatasetMeta,
    DatasetSummary,
    DistinctResponse,
    DistinctValue,
    DriverResponse,
    DriverSpec,
    ExportRequest,
    Filter,
    FilterCountResponse,
    FiltersUpdate,
    PickAnyCompactPreview,
    PickAnyCompactRequest,
    CompactOption,
    PreviewResponse,
    ProjectCreate,
    Question,
    QuestionItem,
    QuestionKind,
    QuestionsUpdate,
    RefreshReport,
    RulesRecode,
    RulesRequest,
    SegmentationResponse,
    SegmentationSaveRequest,
    SegmentationSaveResponse,
    SegmentationSpec,
    SegmentRecode,
    TextCodeRequest,
    ValueAttribute,
    ValueMapRecode,
    ValueMapRequest,
    Variable,
    VariablesUpdate,
    VariableType,
    VerbatimItem,
    VerbatimsResponse,
    WeightPreview,
    WeightRequest,
    WeightSpec,
)

app = FastAPI(title="StatsTool API", version="0.1.0")

# Allow the local Vite dev server to call this API during development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    """Simple check so the frontend can confirm the backend is running."""
    return {"status": "ok", "service": "StatsTool API"}


@app.get("/api/datasets", response_model=list[DatasetSummary])
def list_datasets() -> list[DatasetSummary]:
    """List every project so the user can reopen one."""
    return storage.list_datasets()


@app.get("/api/data", response_model=list[DataGroup])
def list_data_groups() -> list[DataGroup]:
    """List data sets grouped with the projects (analyses) built on each."""
    return storage.list_data_groups()


@app.post("/api/data/{data_id}/projects", response_model=DatasetMeta)
def new_project(data_id: str, payload: ProjectCreate) -> DatasetMeta:
    """Create a fresh project on an existing data set."""
    if not storage.data_exists(data_id):
        raise HTTPException(status_code=404, detail="Data set not found.")
    return storage.new_project(data_id, payload.name)


@app.post("/api/datasets/{dataset_id}/duplicate", response_model=DatasetMeta)
def duplicate_project(dataset_id: str, payload: ProjectCreate) -> DatasetMeta:
    """Copy a project (all its analysis) under a new id."""
    if not storage.dataset_exists(dataset_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    return storage.duplicate_project(dataset_id, payload.name)


@app.put("/api/datasets/{dataset_id}/name", response_model=DatasetMeta)
def rename_project(dataset_id: str, payload: ProjectCreate) -> DatasetMeta:
    """Rename a project."""
    meta = _load_meta(dataset_id)
    meta.name = payload.name or meta.name
    storage.save_meta(meta)
    return meta


@app.delete("/api/datasets/{dataset_id}")
def delete_project(dataset_id: str) -> dict[str, str]:
    """Delete a project; also remove its data set when no projects remain."""
    if not storage.dataset_exists(dataset_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    data_id = storage.load_meta(dataset_id).data_id
    storage.delete_project(dataset_id)
    if data_id and not storage.projects_for_data(data_id):
        storage.delete_data(data_id)
    return {"deleted": dataset_id}


@app.get("/api/datasets/{dataset_id}/export/project")
def export_project(dataset_id: str, include_data: bool = True) -> Response:
    """Download a project as a portable ``.statstool`` file (a zip)."""
    if not storage.dataset_exists(dataset_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    meta = storage.load_meta(dataset_id)
    data = storage.export_project_zip(dataset_id, include_data)
    name = f"{meta.name or meta.source_filename or 'project'}.statstool"
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": _attachment(name)},
    )


def _attachment(filename: str) -> str:
    """Content-Disposition for a download. Headers must be Latin-1, so non-ASCII
    names (e.g. "–" or emoji) go in the RFC 5987 ``filename*`` form."""
    fallback = re.sub(r'[^\x20-\x7e]|["\\]', "", filename).strip() or "download"
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename)}"


@app.post("/api/projects/import")
async def import_project(file: UploadFile) -> dict:
    """Open a project from an uploaded ``.statstool`` file.

    Files that carry their raw data are imported straight away. Analysis-only
    files (saved without data) are templates: the caller must choose a data set
    to apply them to (``POST /api/data/{data_id}/apply-template``).
    """
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    try:
        info = storage.template_info(raw)
        if info["has_data"]:
            project = storage.import_project_zip(raw)
            return {"status": "imported", "project": project.model_dump()}
        return {"status": "needs_target", "name": info["name"]}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/data/{data_id}/apply-template", response_model=DatasetMeta)
async def apply_template(
    data_id: str, file: UploadFile, name: str = Form("")
) -> DatasetMeta:
    """Apply a project file's analysis onto an existing data set (by column name)."""
    if not storage.data_exists(data_id):
        raise HTTPException(status_code=404, detail="Data set not found.")
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    try:
        return storage.apply_template_zip(raw, data_id, name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc



@app.post("/api/datasets", response_model=DatasetMeta)
async def upload_dataset(
    file: UploadFile, source_format: str = Form("medallia")
) -> DatasetMeta:
    """Import a survey file: parse it, infer metadata, and store it.

    ``source_format`` selects how the file is read: ``medallia`` (standard
    one-column-per-variable) or ``askable`` (repeating block layout reshaped into
    one variable per question).
    """
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    filename = file.filename or "uploaded.csv"
    df, variables, questions = _parse_upload(raw, source_format, filename)
    meta = DatasetMeta(
        id=storage.new_dataset_id(),
        source_filename=filename,
        n_rows=int(df.shape[0]),
        n_cols=int(df.shape[1]),
        variables=variables,
    )
    meta.questions = questions
    storage.create_dataset(df, meta, source_format=source_format)
    return meta


def _parse_upload(
    raw: bytes, source_format: str, filename: str
) -> tuple[pd.DataFrame, list[Variable], list["Question"]]:
    """Parse an uploaded survey file into a dataframe plus base metadata.

    Shared by import and data refresh so both read files the same way.
    """
    if source_format == "askable":
        try:
            header, body = askable.read_askable(raw)
        except Exception as exc:  # noqa: BLE001 - surface parse errors to the user
            raise HTTPException(
                status_code=400, detail=f"Could not read file: {exc}"
            ) from exc
        if not askable.is_askable(header):
            raise HTTPException(
                status_code=400,
                detail=(
                    "This does not look like an Askable export (no 'Block type' "
                    "columns found). Try the Medallia/standard format."
                ),
            )
        df, variables, questions = askable.reshape_askable(header, body)
    else:
        try:
            df = ingest.read_table(raw)
        except Exception as exc:  # noqa: BLE001 - surface parse errors to the user
            raise HTTPException(
                status_code=400, detail=f"Could not read file: {exc}"
            ) from exc
        variables = ingest.infer_variables(df)
        questions = detect.detect_questions(df, variables)
    if df.empty or df.shape[1] == 0:
        raise HTTPException(status_code=400, detail="No rows or columns found.")
    detect.apply_membership(variables, questions)
    return df, variables, questions


@app.post("/api/data/{data_id}/refresh", response_model=RefreshReport)
async def refresh_data(
    data_id: str,
    file: UploadFile,
    source_format: str = Form(""),
    commit: bool = Form(False),
) -> RefreshReport:
    """Replace a data set's rows with a new export, re-fitting its analyses.

    ``commit=false`` previews the impact without writing. ``source_format``
    defaults to how the data set was first imported.
    """
    if not storage.data_exists(data_id):
        raise HTTPException(status_code=404, detail="Data set not found.")
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    filename = file.filename or "uploaded.csv"
    fmt = source_format or storage.load_data_record(data_id).source_format
    df, variables, questions = _parse_upload(raw, fmt, filename)
    try:
        return storage.refresh_data(
            data_id, df, variables, questions, filename, fmt, commit
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc



@app.get("/api/datasets/{dataset_id}", response_model=DatasetMeta)
def get_dataset(dataset_id: str) -> DatasetMeta:
    """Return a dataset's metadata (variables, labels, types)."""
    meta = _load_meta(dataset_id)
    return meta


@app.put("/api/datasets/{dataset_id}/variables", response_model=DatasetMeta)
def update_variables(dataset_id: str, payload: VariablesUpdate) -> DatasetMeta:
    """Save edited variable metadata (labels, types, values, recodes)."""
    meta, df = _load(dataset_id)
    _validate_variables(payload.variables, df)
    meta.variables = payload.variables
    # Questions are the source of truth for membership; keep tags in step.
    detect.apply_membership(meta.variables, meta.questions)
    storage.save_meta(meta)
    return meta


@app.put("/api/datasets/{dataset_id}/questions", response_model=DatasetMeta)
def update_questions(dataset_id: str, payload: QuestionsUpdate) -> DatasetMeta:
    """Save the dataset's matrix/grid questions (rename, retype, ungroup, edit)."""
    meta = _load_meta(dataset_id)
    names = {v.name for v in meta.variables}
    seen_ids: set[str] = set()
    for q in payload.questions:
        if q.id in seen_ids:
            raise HTTPException(status_code=400, detail=f"Duplicate question id: {q.id}")
        seen_ids.add(q.id)
        for item in q.items:
            if item.column not in names:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unknown column in question '{q.label}': {item.column}",
                )
    meta.questions = payload.questions
    detect.apply_membership(meta.variables, meta.questions)
    storage.save_meta(meta)
    return meta


@app.delete(
    "/api/datasets/{dataset_id}/questions/{question_id}", response_model=DatasetMeta
)
def delete_question(dataset_id: str, question_id: str) -> DatasetMeta:
    """Delete a question made of derived columns, together with those columns.

    Their source columns are kept (and unhidden). Refused while the question or
    any of its columns is still used, like deleting a single variable.
    """
    meta = _load_meta(dataset_id)
    question = next((q for q in meta.questions if q.id == question_id), None)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found.")
    by_name = {v.name: v for v in meta.variables}
    columns = list(dict.fromkeys(item.column for item in question.items))
    members = [by_name.get(col) for col in columns]
    if not members or any(v is None or v.source_name is None for v in members):
        raise HTTPException(
            status_code=400,
            detail="Only questions made of derived columns can be deleted. Ungroup it instead.",
        )
    member_names = set(columns)
    dependents = [
        d
        for col in columns
        for d in _variable_dependents(meta.variables, col)
        if d not in member_names
    ]
    if dependents:
        raise HTTPException(
            status_code=400,
            detail=f"Used by other variables: {', '.join(dict.fromkeys(dependents))}.",
        )
    usages = _question_usages(meta, question_id)
    for col in columns:
        usages += _variable_usages(meta, col)
    if usages:
        raise HTTPException(
            status_code=400,
            detail=f"Used by {', '.join(dict.fromkeys(usages))}. Remove or re-point them first.",
        )
    sources = {v.source_name for v in members if v is not None}
    meta.variables = [
        v.model_copy(update={"hidden": False}) if v.name in sources else v
        for v in meta.variables
        if v.name not in member_names
    ]
    meta.questions = [q for q in meta.questions if q.id != question_id]
    detect.apply_membership(meta.variables, meta.questions)
    storage.save_meta(meta)
    return meta


def _question_usages(meta: DatasetMeta, question_id: str) -> list[str]:
    """Saved tables/drivers that reference a question by id."""
    uses: list[str] = []

    def walk(nodes: list[CrosstabNode]) -> None:
        for node in nodes:
            spec = node.spec
            if spec is not None and (
                (spec.row.kind == "question" and spec.row.ref == question_id)
                or spec.corr_with == question_id
                or any(seg.question == question_id for seg in spec.banner)
            ):
                uses.append(f"table '{node.name}'")
            drv = node.driver
            if (
                drv is not None
                and drv.driver_kind == "question"
                and drv.driver_question == question_id
            ):
                uses.append(f"driver '{node.name}'")
            walk(node.children)

    walk(meta.crosstabs)
    return uses


@app.post("/api/datasets/{dataset_id}/variables/copy", response_model=DatasetMeta)
def copy_variable(dataset_id: str, payload: CopyRequest) -> DatasetMeta:
    """Duplicate a variable into a new, independently editable one."""
    meta, df = _load(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    existing = {v.name for v in meta.variables}

    if src.values:
        values = copy.deepcopy(src.values)
    else:
        underlying = compute.compute_display_series(
            df, compute.build_index(meta.variables), src
        )
        pairs, _, _, _ = compute.distinct_values(underlying)
        values = compute.seed_value_attributes(underlying) if len(pairs) <= 200 else []

    new_var = Variable(
        name=compute.unique_name(f"{src.name}_copy", existing),
        label=payload.new_label or f"{src.label} (copy)",
        type=src.type,
        source_name=src.name,
        values=values,
    )
    meta.variables.append(new_var)
    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/variables/band", response_model=DatasetMeta)
def band_variable(dataset_id: str, payload: BandRequest) -> DatasetMeta:
    """Create a banded (ranged) variable from a numeric source."""
    meta = _load_meta(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    if not payload.bands:
        raise HTTPException(status_code=400, detail="Provide at least one band.")

    recode = BandRecode(bands=payload.bands)
    existing = {v.name for v in meta.variables}
    new_var = Variable(
        name=compute.unique_name(f"{src.name}_band", existing),
        label=payload.new_label or f"{src.label} (banded)",
        type=VariableType.categorical,
        source_name=src.name,
        values=compute.band_value_attributes(payload.bands),
        recode=recode,
    )
    meta.variables.append(new_var)
    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/variables/binary", response_model=DatasetMeta)
def binary_variable(dataset_id: str, payload: BinaryRequest) -> DatasetMeta:
    """Create a binary variable by choosing which values count as True."""
    meta = _load_meta(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    if not payload.true_values:
        raise HTTPException(status_code=400, detail="Select at least one True value.")

    recode = BinaryRecode(
        true_values=payload.true_values,
        true_label=payload.true_label,
        false_label=payload.false_label,
    )
    existing = {v.name for v in meta.variables}
    new_var = Variable(
        name=compute.unique_name(f"{src.name}_binary", existing),
        label=payload.new_label or f"{src.label} ({payload.true_label})",
        type=VariableType.binary,
        source_name=src.name,
        values=compute.binary_value_attributes(recode),
        recode=recode,
    )
    meta.variables.append(new_var)
    storage.save_meta(meta)
    return meta


def _compact_source_series(meta: DatasetMeta, df, src: Variable):
    """Underlying text a compact pick-any member would be split from."""
    index = compute.build_index(meta.variables)
    return compute._source_series(df, index, src.name, set())


@app.post(
    "/api/datasets/{dataset_id}/variables/pick-any-compact/preview",
    response_model=PickAnyCompactPreview,
)
def preview_pick_any_compact(
    dataset_id: str, payload: PickAnyCompactRequest
) -> PickAnyCompactPreview:
    """Show the options a compact multi-answer column would split into."""
    meta, df = _load(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    series = _compact_source_series(meta, df, src)
    delimiter = payload.delimiter or compute.detect_compact_delimiter(series)
    if not delimiter:
        answered = int(series.map(lambda c: bool(compute._split_compact(c, "|"))).sum())
        return PickAnyCompactPreview(
            delimiter=None, options=[], respondents=answered, multi_selected=0
        )
    counts = series.map(lambda c: len(compute._split_compact(c, delimiter)))
    options = [
        CompactOption(label=label, count=count)
        for label, count in compute.compact_options(series, delimiter)
    ]
    return PickAnyCompactPreview(
        delimiter=delimiter,
        options=options,
        respondents=int((counts > 0).sum()),
        multi_selected=int((counts > 1).sum()),
    )


@app.post(
    "/api/datasets/{dataset_id}/variables/pick-any-compact",
    response_model=DatasetMeta,
)
def pick_any_compact(dataset_id: str, payload: PickAnyCompactRequest) -> DatasetMeta:
    """Turn a compact multi-answer column into a pick-any question."""
    meta, df = _load(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    series = _compact_source_series(meta, df, src)
    delimiter = payload.delimiter or compute.detect_compact_delimiter(series)
    if not delimiter:
        raise HTTPException(
            status_code=400,
            detail="No multi-answer separator found. Choose a delimiter.",
        )
    options = [label for label, _ in compute.compact_options(series, delimiter)]
    if not options:
        raise HTTPException(status_code=400, detail="No options to split out.")

    existing = {v.name for v in meta.variables}
    members, question = compute.build_compact_pickany(
        src.name, src.label, options, delimiter, existing
    )
    meta.variables.extend(members)
    meta.questions.append(question)
    src.hidden = True  # the pick-any question is now the analysable form
    detect.apply_membership(meta.variables, meta.questions)
    storage.save_meta(meta)
    return meta


def _verbatim_series(meta: DatasetMeta, df, var: Variable):
    """The trimmed text of a variable, resolving derived sources."""
    index = compute.build_index(meta.variables)
    return compute._source_series(df, index, var.name, set())


@app.get(
    "/api/datasets/{dataset_id}/variables/{name}/verbatims",
    response_model=VerbatimsResponse,
)
def variable_verbatims(dataset_id: str, name: str) -> VerbatimsResponse:
    """Distinct open-ended responses with counts, for the text-coding tool."""
    meta, df = _load(dataset_id)
    var = _require_variable(meta, name)
    series = _verbatim_series(meta, df, var)
    counts = series.dropna().astype(str).value_counts()
    items = [VerbatimItem(value=str(v), count=int(c)) for v, c in counts.items()]
    items.sort(key=lambda it: (-it.count, it.value.lower()))
    blank = int(len(df)) - int(series.notna().sum())
    if blank > 0:
        items.append(VerbatimItem(value="", count=blank))
    return VerbatimsResponse(total=int(len(df)), verbatims=items)


def _remove_text_code_target(meta: DatasetMeta, replace: str) -> None:
    """Remove an existing coded variable (Pick One name) or question (Pick Any id)
    so it can be re-saved in place, keeping the same identity."""
    q = next((q for q in meta.questions if q.id == replace), None)
    if q is not None:
        members = {it.column for it in q.items}
        meta.questions = [x for x in meta.questions if x.id != replace]
        meta.variables = [v for v in meta.variables if v.name not in members]
        return
    meta.variables = [v for v in meta.variables if v.name != replace]


@app.post("/api/datasets/{dataset_id}/variables/text-code", response_model=DatasetMeta)
def text_code(dataset_id: str, payload: TextCodeRequest) -> DatasetMeta:
    """Create (or re-save) a coded variable from an open-ended text column."""
    meta, df = _load(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    cats = [c for c in payload.categories if c.label.strip()]
    if not cats:
        raise HTTPException(status_code=400, detail="Add at least one category.")
    labels = [c.label.strip() for c in cats]
    if len(set(labels)) != len(labels):
        raise HTTPException(status_code=400, detail="Category names must be unique.")
    label = payload.new_label.strip() or src.label

    # Re-save in place (keep the same identity) when editing an existing coding.
    keep_qid: str | None = None
    if payload.replace:
        q = next((q for q in meta.questions if q.id == payload.replace), None)
        if q is not None:
            keep_qid = q.id
        _remove_text_code_target(meta, payload.replace)

    existing = {v.name for v in meta.variables}
    if payload.mode == "one":
        assignments: dict[str, str] = {}
        for cat in cats:
            for verbatim in cat.values:
                assignments[verbatim] = cat.label.strip()
        values = [
            ValueAttribute(source_value=lbl, value=float(i + 1), label=lbl)
            for i, lbl in enumerate(labels)
        ]
        var = Variable(
            name=compute.unique_name(label, existing),
            label=label,
            type=VariableType.categorical,
            source_name=src.name,
            values=values,
            recode=CodeOneRecode(categories=labels, assignments=assignments),
        )
        meta.variables.append(var)
    else:
        qid = keep_qid or uuid.uuid4().hex
        members: list[Variable] = []
        items: list[QuestionItem] = []
        for cat in cats:
            lbl = cat.label.strip()
            nm = compute.unique_name(f"{label}: {lbl}", existing)
            existing.add(nm)
            members.append(
                Variable(
                    name=nm,
                    label=lbl,
                    type=VariableType.categorical,
                    source_name=src.name,
                    values=[ValueAttribute(source_value=lbl, value=1.0, label=lbl)],
                    recode=CodeAnyRecode(category=lbl, values=list(cat.values)),
                    question_id=qid,
                )
            )
            items.append(QuestionItem(column=nm, label=lbl))
        meta.variables.extend(members)
        meta.questions.append(
            Question(id=qid, name=label, label=label, kind=QuestionKind.multi, items=items)
        )
        detect.apply_membership(meta.variables, meta.questions)

    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/variables/value-map", response_model=DatasetMeta)
def value_map(dataset_id: str, payload: ValueMapRequest) -> DatasetMeta:
    """Create (or re-save in place) a variable that relabels a source variable's values."""
    meta, _df = _load(dataset_id)
    src = _require_variable(meta, payload.source_variable)
    cats = [c for c in payload.categories if c.label.strip()]
    if not cats:
        raise HTTPException(status_code=400, detail="Label at least one value.")
    labels = [c.label.strip() for c in cats]
    if len(set(labels)) != len(labels):
        raise HTTPException(status_code=400, detail="Category names must be unique.")
    assignments = {value: c.label.strip() for c in cats for value in c.values}
    values = [
        ValueAttribute(source_value=lbl, value=float(i + 1), label=lbl)
        for i, lbl in enumerate(labels)
    ]
    label = payload.new_label.strip() or src.label
    recode = ValueMapRecode(categories=labels, assignments=assignments)

    target = (
        next((v for v in meta.variables if v.name == payload.replace), None)
        if payload.replace
        else None
    )
    if target is not None and isinstance(target.recode, ValueMapRecode):
        target.label = label
        target.type = VariableType.categorical
        target.source_name = src.name
        target.values = values
        target.recode = recode
    else:
        existing = {v.name for v in meta.variables}
        meta.variables.append(
            Variable(
                name=compute.unique_name(label, existing),
                label=label,
                type=VariableType.categorical,
                source_name=src.name,
                values=values,
                recode=recode,
            )
        )
    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/variables/count", response_model=DatasetMeta)
def count_variable(dataset_id: str, payload: CountRequest) -> DatasetMeta:
    """Create a numeric 'count across columns' variable."""
    meta, df = _load(dataset_id)
    if not payload.sources:
        raise HTTPException(status_code=400, detail="Pick at least one column.")
    names = {v.name for v in meta.variables}
    for s in payload.sources:
        if s not in names:
            raise HTTPException(status_code=400, detail=f"Unknown column: {s}")
    if payload.mode == "equals" and not payload.values:
        raise HTTPException(status_code=400, detail="Choose a value to count.")
    label = payload.new_label.strip() or "Count"
    var = Variable(
        name=compute.unique_name(label, names),
        label=label,
        type=VariableType.numeric,
        recode=CountRecode(
            sources=list(payload.sources), mode=payload.mode, values=list(payload.values)
        ),
    )
    meta.variables.append(var)
    try:
        compute.compute_display_series(df, compute.build_index(meta.variables), var)
    except Exception as err:
        raise HTTPException(
            status_code=400, detail=f"Count could not be computed: {err}"
        ) from err
    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/variables/rules", response_model=DatasetMeta)
def rules_variable(dataset_id: str, payload: RulesRequest) -> DatasetMeta:
    """Create a categorical variable from ordered IF/AND/OR rules (first match wins)."""
    meta, df = _load(dataset_id)
    rules = [r for r in payload.rules if r.label.strip()]
    if not rules:
        raise HTTPException(status_code=400, detail="Add at least one rule.")
    names = {v.name for v in meta.variables}
    for rule in rules:
        rule.label = rule.label.strip()
        for cond in rule.conditions:
            if cond.variable not in names:
                raise HTTPException(
                    status_code=400, detail=f"Unknown variable: {cond.variable}"
                )
    else_label = (payload.else_label or "").strip() or None
    # Value attributes in rule order (plus the else label), so rows sort sensibly.
    labels: list[str] = []
    for rule in rules:
        if rule.label not in labels:
            labels.append(rule.label)
    if else_label and else_label not in labels:
        labels.append(else_label)
    values = [
        ValueAttribute(source_value=lbl, value=float(i + 1), label=lbl)
        for i, lbl in enumerate(labels)
    ]
    label = payload.new_label.strip() or "Rule variable"
    var = Variable(
        name=compute.unique_name(label, names),
        label=label,
        type=VariableType.categorical,
        values=values,
        recode=RulesRecode(rules=rules, else_label=else_label),
    )
    meta.variables.append(var)
    try:
        compute.compute_display_series(df, compute.build_index(meta.variables), var)
    except Exception as err:
        raise HTTPException(
            status_code=400, detail=f"Rule variable could not be computed: {err}"
        ) from err
    storage.save_meta(meta)
    return meta


def _default_coalesce_label(labels: list[str]) -> str:
    """A sensible merged label: the shared stem after the first ' - ', else '(combined)'."""
    if labels and all(" - " in lbl for lbl in labels):
        stems = {lbl.split(" - ", 1)[1].strip() for lbl in labels}
        if len(stems) == 1:
            return next(iter(stems))
    return f"{labels[0]} (combined)" if labels else "Combined"


def _variant_item_label(full_label: str, stem: str) -> str:
    """The part of a source label that identifies its variant (stem removed)."""
    suffix = f" - {stem}"
    if full_label.endswith(suffix) and len(full_label) > len(suffix):
        return full_label[: -len(suffix)]
    return full_label


def _coalesce_sources(meta: DatasetMeta, names: list[str]) -> list[Variable]:
    if len(names) < 2:
        raise HTTPException(
            status_code=400, detail="Select at least two variables to combine."
        )
    return [_require_variable(meta, name) for name in names]


@app.post(
    "/api/datasets/{dataset_id}/variables/coalesce/preview",
    response_model=CoalescePreview,
)
def coalesce_preview(dataset_id: str, payload: CoalesceRequest) -> CoalescePreview:
    """Show what combining parallel variables would produce, without saving."""
    meta, df = _load(dataset_id)
    srcs = _coalesce_sources(meta, payload.sources)
    index = compute.build_index(meta.variables)
    series = [compute.compute_display_series(df, index, s) for s in srcs]
    answered = [s.notna() for s in series]

    answered_count = answered[0].astype(int).copy()
    for mask in answered[1:]:
        answered_count = answered_count + mask.astype(int)

    in_sources: dict[str, int] = {}
    order: list[str] = []
    for s in series:
        labels = s.dropna().astype(str)
        for label in labels:
            if label not in in_sources:
                in_sources[label] = 0
                order.append(label)
        for label in set(labels):
            in_sources[label] += 1

    return CoalescePreview(
        suggested_label=payload.new_label or _default_coalesce_label([s.label for s in srcs]),
        base_n=int((answered_count > 0).sum()),
        conflict_n=int((answered_count > 1).sum()),
        sources=[
            CoalesceSourceInfo(name=s.name, label=s.label, answered=int(a.sum()))
            for s, a in zip(srcs, answered)
        ],
        labels=[CoalesceLabelInfo(label=label, in_sources=in_sources[label]) for label in order],
        numeric=all(s.type is VariableType.numeric for s in srcs),
    )


@app.post(
    "/api/datasets/{dataset_id}/variables/coalesce", response_model=DatasetMeta
)
def coalesce_variable(dataset_id: str, payload: CoalesceRequest) -> DatasetMeta:
    """Combine parallel variables (e.g. a variant split): merge into one, or
    group into a side-by-side comparison grid (one item per source)."""
    meta, df = _load(dataset_id)
    srcs = _coalesce_sources(meta, payload.sources)
    index = compute.build_index(meta.variables)
    stem = _default_coalesce_label([s.label for s in srcs])

    if payload.mode == "grid":
        categories = [
            va.label
            for va in compute.coalesce_value_attributes(df, index, payload.sources)
        ]
        question = compute.build_comparison_grid(
            payload.sources,
            [_variant_item_label(s.label, stem) for s in srcs],
            payload.new_label or stem,
            categories,
        )
        meta.questions.append(question)
        detect.apply_membership(meta.variables, meta.questions)
        storage.save_meta(meta)
        return meta

    if all(s.type is VariableType.numeric for s in srcs):
        vtype, values = VariableType.numeric, []
    elif all(s.type is VariableType.text for s in srcs):
        vtype, values = VariableType.text, []
    else:
        vtype = VariableType.categorical
        values = compute.coalesce_value_attributes(df, index, payload.sources)

    existing = {v.name for v in meta.variables}
    new_var = Variable(
        name=compute.unique_name(f"{srcs[0].name}_combined", existing),
        label=payload.new_label or stem,
        type=vtype,
        source_name=None,
        values=values,
        recode=CoalesceRecode(sources=payload.sources),
    )
    meta.variables.append(new_var)
    storage.save_meta(meta)
    return meta


@app.post("/api/datasets/{dataset_id}/combinations", response_model=CombinationsResponse)
def variable_combinations(
    dataset_id: str, payload: CombinationsRequest
) -> CombinationsResponse:
    """Observed category combinations across variables, for building weight targets."""
    meta, df = _load(dataset_id)
    names = {v.name for v in meta.variables}
    for name in payload.variables:
        if name not in names:
            raise HTTPException(status_code=404, detail=f"Unknown variable: {name}")
    index = compute.build_index(meta.variables)
    combos = compute.combinations(
        df, index, payload.variables, payload.include_missing
    )
    total = sum(count for _values, count in combos) or 1
    return CombinationsResponse(
        combinations=[
            Combination(
                values=values, count=count, percent=round(count / total * 100, 2)
            )
            for values, count in combos
        ]
    )


def _validate_weight_spec(spec: WeightSpec, names: set[str]) -> None:
    """Reject an empty/invalid rim/rake spec (unknown vars, targets ≠ 100%)."""
    if not spec.rims:
        raise HTTPException(status_code=400, detail="Add at least one weighting rim.")
    for rim in spec.rims:
        if not rim.variables:
            raise HTTPException(status_code=400, detail="Each rim needs a variable.")
        for name in rim.variables:
            if name not in names:
                raise HTTPException(
                    status_code=400, detail=f"Unknown weighting variable: {name}"
                )
        # Targets must sum to 100% — reject rather than silently rescaling.
        if rim.cells:
            if rim.basis == "column" and len(rim.variables) == 2:
                col_totals: dict[str, float] = {}
                for c in rim.cells:
                    col_totals[c.values[1]] = col_totals.get(c.values[1], 0.0) + c.percent
                off = [b for b, t in col_totals.items() if abs(t - 100) > 0.5]
                if off:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Each column's targets must total 100%. "
                            f"Off: {', '.join(off)}."
                        ),
                    )
            else:
                total = sum(c.percent for c in rim.cells)
                if abs(total - 100) > 0.5:
                    where = " × ".join(rim.variables)
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Targets for {where} add to {total:.1f}%, not 100%. "
                            "Adjust them to total 100%."
                        ),
                    )


@app.post(
    "/api/datasets/{dataset_id}/weight-preview", response_model=WeightPreview
)
def weight_preview(dataset_id: str, payload: WeightRequest) -> WeightPreview:
    """Compute sample-size diagnostics for a candidate weight without saving it."""
    meta, df = _load(dataset_id)
    names = {v.name for v in meta.variables}
    _validate_weight_spec(payload.spec, names)
    probe = Variable(
        name="__preview__",
        label=payload.new_label,
        type=VariableType.weight,
        weighting=payload.spec,
    )
    try:
        weights = compute.compute_weights(
            df, compute.build_index(meta.variables), probe
        )
    except Exception as err:
        raise HTTPException(
            status_code=400, detail=f"Weight could not be computed: {err}"
        ) from err
    included = weights[weights > 0]
    total = float(included.sum())
    eff = compute.effective_n(included)
    efficiency = (eff / total * 100) if total else 0.0
    return WeightPreview(
        total_sample=total, effective_sample=eff, efficiency=efficiency
    )


@app.post("/api/datasets/{dataset_id}/variables/weight", response_model=DatasetMeta)
def weight_variable(dataset_id: str, payload: WeightRequest) -> DatasetMeta:
    """Create or replace a rim/rake weight variable from a target definition."""
    meta, df = _load(dataset_id)
    names = {v.name for v in meta.variables}
    _validate_weight_spec(payload.spec, names)
    if payload.name:
        var = _require_variable(meta, payload.name)
        if var.type is not VariableType.weight:
            raise HTTPException(status_code=400, detail="Not a weight variable.")
        var.label = payload.new_label
        var.weighting = payload.spec
    else:
        existing = {v.name for v in meta.variables}
        var = Variable(
            name=compute.unique_name("weight", existing),
            label=payload.new_label,
            type=VariableType.weight,
            weighting=payload.spec,
        )
        meta.variables.append(var)

    try:
        compute.compute_weights(df, compute.build_index(meta.variables), var)
    except Exception as err:  # bad targets, unknown categories, etc.
        raise HTTPException(
            status_code=400, detail=f"Weight could not be computed: {err}"
        ) from err

    storage.save_meta(meta)
    return meta


@app.delete("/api/datasets/{dataset_id}/variables/{name}", response_model=DatasetMeta)
def delete_variable(dataset_id: str, name: str) -> DatasetMeta:
    """Delete a derived variable (raw imported columns cannot be deleted)."""
    meta = _load_meta(dataset_id)
    target = _require_variable(meta, name)
    is_raw_import = target.source_name is None and target.recode is None
    if is_raw_import and target.type is not VariableType.weight:
        raise HTTPException(
            status_code=400, detail="Imported columns cannot be deleted."
        )
    dependents = _variable_dependents(meta.variables, name)
    if dependents:
        raise HTTPException(
            status_code=400,
            detail=f"Used by other variables: {', '.join(dependents)}.",
        )
    usages = _variable_usages(meta, name)
    if usages:
        raise HTTPException(
            status_code=400,
            detail=f"Used by {', '.join(usages)}. Remove or re-point them first.",
        )
    meta.variables = [v for v in meta.variables if v.name != name]
    storage.save_meta(meta)
    return meta


def _variable_dependents(variables: list[Variable], name: str) -> list[str]:
    """Other variables computed from a variable (they break if it is deleted)."""

    def uses(v: Variable) -> bool:
        recode = v.recode
        if v.source_name == name:
            return True
        if isinstance(recode, (CoalesceRecode, CountRecode)) and name in recode.sources:
            return True
        if isinstance(recode, RulesRecode) and any(
            cond.variable == name for rule in recode.rules for cond in rule.conditions
        ):
            return True
        return v.weighting is not None and any(
            name in rim.variables for rim in v.weighting.rims
        )

    return [v.name for v in variables if v.name != name and uses(v)]


def _variable_usages(meta: DatasetMeta, name: str) -> list[str]:
    """Saved tables/drivers/filters that reference a variable by name."""
    uses: list[str] = []

    def walk(nodes: list[CrosstabNode]) -> None:
        for node in nodes:
            spec = node.spec
            if spec is not None and (
                (spec.row.kind == "variable" and spec.row.ref == name)
                or spec.column == name
                or spec.weight == name
                or any(name in seg.variables for seg in spec.banner)
            ):
                uses.append(f"table '{node.name}'")
            drv = node.driver
            if drv is not None and (
                name in (drv.outcome, drv.weight) or name in drv.driver_variables
            ):
                uses.append(f"driver '{node.name}'")
            seg = node.segmentation
            if seg is not None and (name == seg.weight or name in seg.indicators):
                uses.append(f"segmentation '{node.name}'")
            walk(node.children)

    walk(meta.crosstabs)
    for filt in meta.filters:
        if any(cond.variable == name for cond in filt.conditions):
            uses.append(f"filter '{filt.name}'")
    return uses


@app.get(
    "/api/datasets/{dataset_id}/variables/{name}/distinct",
    response_model=DistinctResponse,
)
def distinct_variable(dataset_id: str, name: str) -> DistinctResponse:
    """List a variable's distinct values, to build recode editors."""
    meta, df = _load(dataset_id)
    var = _require_variable(meta, name)
    series = compute.compute_display_series(df, compute.build_index(meta.variables), var)
    pairs, numeric, vmin, vmax = compute.distinct_values(series)
    order = compute.label_order(var)
    if order is not None:
        rank = {label: i for i, label in enumerate(order)}
        pairs.sort(key=lambda p: rank.get(p[0], len(order)))
    return DistinctResponse(
        values=[DistinctValue(value=v, count=c) for v, c in pairs],
        numeric=numeric,
        min=vmin,
        max=vmax,
    )


@app.get(
    "/api/datasets/{dataset_id}/variables/{name}/source-values",
    response_model=DistinctResponse,
)
def source_values(dataset_id: str, name: str) -> DistinctResponse:
    """Distinct values a relabelled copy of this variable reads (its value-map keys)."""
    meta, df = _load(dataset_id)
    _require_variable(meta, name)
    series = compute.source_series(df, compute.build_index(meta.variables), name)
    pairs, numeric, vmin, vmax = compute.distinct_values(series)
    return DistinctResponse(
        values=[DistinctValue(value=v, count=c) for v, c in pairs],
        numeric=numeric,
        min=vmin,
        max=vmax,
    )


@app.put("/api/datasets/{dataset_id}/filters", response_model=DatasetMeta)
def update_filters(dataset_id: str, payload: FiltersUpdate) -> DatasetMeta:
    """Save the dataset's reusable filters."""
    meta = _load_meta(dataset_id)
    names = {v.name for v in meta.variables}
    ids = [f.id for f in payload.filters]
    if len(ids) != len(set(ids)):
        raise HTTPException(status_code=400, detail="Duplicate filter ids.")
    for filt in payload.filters:
        for cond in filt.conditions:
            if cond.variable not in names:
                raise HTTPException(
                    status_code=400,
                    detail=f"Filter '{filt.name}' uses unknown variable {cond.variable}.",
                )
    meta.filters = payload.filters
    storage.save_meta(meta)
    return meta


@app.post(
    "/api/datasets/{dataset_id}/filter-count", response_model=FilterCountResponse
)
def filter_count(dataset_id: str, filt: Filter) -> FilterCountResponse:
    """Count how many respondents an (unsaved) filter selects, for live feedback."""
    meta, df = _load(dataset_id)
    index = compute.build_index(meta.variables)
    mask = filtering.evaluate_filter(df, index, filt)
    return FilterCountResponse(count=int(mask.sum()), total=int(df.shape[0]))


@app.post(
    "/api/datasets/{dataset_id}/crosstab", response_model=CrosstabResponse
)
def crosstab(dataset_id: str, request: CrosstabRequest) -> CrosstabResponse:
    """Compute a crosstab of one row source against one column variable."""
    meta, df = _load(dataset_id)
    try:
        return crosstabbing.compute_crosstab(df, meta, request)
    except crosstabbing.CrosstabError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.post("/api/datasets/{dataset_id}/drivers", response_model=DriverResponse)
def drivers(dataset_id: str, request: DriverSpec) -> DriverResponse:
    """Compute a driver (relative importance) analysis for one outcome."""
    meta, df = _load(dataset_id)
    try:
        return driving.compute_driver_analysis(df, meta, request)
    except driving.DriverError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.post("/api/datasets/{dataset_id}/segmentation", response_model=SegmentationResponse)
def segmentation(dataset_id: str, request: SegmentationSpec) -> SegmentationResponse:
    """Fit a latent class segmentation over the chosen indicator variables."""
    meta, df = _load(dataset_id)
    try:
        return segmenting.compute_segmentation(df, meta, request)
    except segmenting.SegmentationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.post(
    "/api/datasets/{dataset_id}/segmentation/save",
    response_model=SegmentationSaveResponse,
)
def save_segmentation(
    dataset_id: str, payload: SegmentationSaveRequest
) -> SegmentationSaveResponse:
    """Save a segmentation's class membership as a categorical variable.

    Re-saving updates the variable named in ``spec.variable_name`` in place (same
    name), so repeated saves do not pile up copies.
    """
    meta, df = _load(dataset_id)
    try:
        result, classes = segmenting.segment_respondents(df, meta, payload.spec)
    except segmenting.SegmentationError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err

    label = payload.new_label.strip() or "Segment"
    values = [
        ValueAttribute(source_value=str(i), value=float(i), label=f"Class {i}")
        for i in range(1, result.k + 1)
    ]
    recode = SegmentRecode(
        k=result.k,
        assignments=[int(c) if c > 0 else None for c in classes],
        sources=payload.spec.indicators,
    )
    existing = next(
        (
            v
            for v in meta.variables
            if v.name == payload.spec.variable_name
            and isinstance(v.recode, SegmentRecode)
        ),
        None,
    )
    if existing is not None:
        existing.label = label
        existing.values = values
        existing.recode = recode
        var = existing
    else:
        names = {v.name for v in meta.variables}
        var = Variable(
            name=compute.unique_name(label, names),
            label=label,
            type=VariableType.categorical,
            values=values,
            recode=recode,
        )
        meta.variables.append(var)
    storage.save_meta(meta)
    return SegmentationSaveResponse(meta=meta, variable_name=var.name, result=result)


def _collect_node_ids(nodes: list[CrosstabNode], seen: set[str]) -> None:
    """Walk the crosstab tree, failing on duplicate ids or bad node shapes."""
    for node in nodes:
        if node.id in seen:
            raise HTTPException(
                status_code=400, detail=f"Duplicate crosstab id: {node.id}"
            )
        seen.add(node.id)
        if node.kind == "crosstab" and node.spec is None:
            raise HTTPException(
                status_code=400, detail=f"Crosstab '{node.name}' has no spec."
            )
        if node.kind == "driver" and node.driver is None:
            raise HTTPException(
                status_code=400, detail=f"Driver '{node.name}' has no spec."
            )
        if node.kind == "segmentation" and node.segmentation is None:
            raise HTTPException(
                status_code=400,
                detail=f"Segmentation '{node.name}' has no spec.",
            )
        _collect_node_ids(node.children, seen)


@app.put("/api/datasets/{dataset_id}/crosstabs", response_model=DatasetMeta)
def update_crosstabs(dataset_id: str, payload: CrosstabsUpdate) -> DatasetMeta:
    """Save the dataset's saved-crosstab tree (folders + crosstabs)."""
    meta = _load_meta(dataset_id)
    _collect_node_ids(payload.crosstabs, set())
    meta.crosstabs = payload.crosstabs
    if payload.category_defaults is not None:
        meta.category_defaults = payload.category_defaults
    storage.save_meta(meta)
    return meta


@app.put("/api/datasets/{dataset_id}/meta", response_model=DatasetMeta)
def replace_meta(dataset_id: str, payload: DatasetMeta) -> DatasetMeta:
    """Replace the whole analysis state at once (used by undo/redo)."""
    meta = _load_meta(dataset_id)  # 404s if the dataset doesn't exist
    if payload.id != dataset_id:
        raise HTTPException(status_code=400, detail="Dataset id mismatch.")
    # Undo/redo never moves a project to other data; a different data_id would
    # also let a later delete remove the wrong folder.
    if payload.data_id != meta.data_id:
        raise HTTPException(status_code=400, detail="Data set mismatch.")
    storage.save_meta(payload)
    return payload


@app.post("/api/datasets/{dataset_id}/export/xlsx")
def export_xlsx(dataset_id: str, payload: ExportRequest) -> Response:
    """Export crosstabs to a single .xlsx workbook (grouped into worksheets)."""
    meta, df = _load(dataset_id)
    if not payload.sheets or not any(s.tables for s in payload.sheets):
        raise HTTPException(status_code=400, detail="No tables to export.")
    data = exporting.build_workbook(meta, df, payload.sheets)
    return Response(
        content=data,
        media_type=(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ),
        headers={
            "Content-Disposition": 'attachment; filename="statstool-export.xlsx"'
        },
    )


@app.get("/api/datasets/{dataset_id}/preview", response_model=PreviewResponse)
def preview_dataset(
    dataset_id: str, limit: int = 50, filter: str | None = None
) -> PreviewResponse:
    """Return the first `limit` rows with labels/recodes applied.

    When `filter` names a saved filter id, only matching respondents are shown.
    """
    meta, df = _load(dataset_id)
    limit = max(1, min(limit, 500))

    if filter:
        saved = next((f for f in meta.filters if f.id == filter), None)
        if saved is None:
            raise HTTPException(status_code=404, detail="Filter not found.")
        mask = filtering.evaluate_filter(df, compute.build_index(meta.variables), saved)
        df = df[mask]

    display = _display_frame(df.head(limit), meta)
    rows = [_clean_row(row) for row in display.to_dict(orient="records")]
    return PreviewResponse(
        columns=[v.name for v in meta.variables],
        rows=rows,
        total_rows=int(df.shape[0]),
    )


def _load(dataset_id: str) -> tuple[DatasetMeta, pd.DataFrame]:
    meta = _load_meta(dataset_id)
    return meta, storage.load_data_frame(meta.data_id)


def _load_meta(dataset_id: str) -> DatasetMeta:
    """A project's metadata without reading its rows (for metadata-only edits)."""
    if not storage.dataset_exists(dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found.")
    meta = storage.load_meta(dataset_id)
    _prune_orphaned_questions(meta)
    return meta


def _prune_orphaned_questions(meta: DatasetMeta) -> None:
    """Drop grouped questions whose member columns no longer exist (self-heal).

    A leftover question pointing at deleted columns otherwise blocks every save.
    """
    names = {v.name for v in meta.variables}
    kept = [q for q in meta.questions if all(it.column in names for it in q.items)]
    if len(kept) != len(meta.questions):
        meta.questions = kept
        detect.apply_membership(meta.variables, meta.questions)



def _require_variable(meta: DatasetMeta, name: str) -> Variable:
    for var in meta.variables:
        if var.name == name:
            return var
    raise HTTPException(status_code=404, detail=f"Variable not found: {name}")


def _validate_variables(variables: list[Variable], df: pd.DataFrame) -> None:
    names = [v.name for v in variables]
    if len(names) != len(set(names)):
        raise HTTPException(status_code=400, detail="Duplicate variable names.")

    raw_columns = {str(c) for c in df.columns}
    # A raw import has no recode at all (weights and all derived/computed recodes
    # — coalesce, count, rules, … — are not raw columns).
    raw_names = {
        v.name
        for v in variables
        if v.source_name is None
        and v.recode is None
        and v.type is not VariableType.weight
    }
    if raw_names != raw_columns:
        raise HTTPException(
            status_code=400,
            detail="Every imported column must be present exactly once.",
        )
    name_set = set(names)
    for var in variables:
        if var.source_name is not None and var.source_name not in name_set:
            raise HTTPException(
                status_code=400,
                detail=f"{var.name} refers to a missing source: {var.source_name}.",
            )
        if isinstance(var.recode, CoalesceRecode):
            for source in var.recode.sources:
                if source not in name_set:
                    raise HTTPException(
                        status_code=400,
                        detail=f"{var.name} combines a missing variable: {source}.",
                    )


def _display_frame(df: pd.DataFrame, meta: DatasetMeta) -> pd.DataFrame:
    index = compute.build_index(meta.variables)
    data = {v.name: compute.compute_display_series(df, index, v) for v in meta.variables}
    return pd.DataFrame(data)


def _clean_row(row: dict) -> dict:
    """Convert pandas/NaN values into JSON-serialisable equivalents."""
    cleaned: dict = {}
    for key, value in row.items():
        if isinstance(value, pd.Timestamp):
            cleaned[str(key)] = value.isoformat()
            continue
        try:
            if pd.isna(value):
                cleaned[str(key)] = None
                continue
        except (TypeError, ValueError):
            pass
        cleaned[str(key)] = value
    return cleaned
