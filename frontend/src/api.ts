// Typed client for the StatsTool backend API.
// All requests go through the Vite dev proxy at /api (see vite.config.ts).

export type VariableType =
  | 'categorical'
  | 'numeric'
  | 'datetime'
  | 'text'
  | 'binary'
  | 'weight'

export interface ValueAttribute {
  source_value: string
  value: number | null
  label: string
  missing: boolean
}

export interface Band {
  min: number | null
  max: number | null
  label: string
}

export interface BandRecode {
  kind: 'band'
  bands: Band[]
}

export interface BinaryRecode {
  kind: 'binary'
  true_values: string[]
  true_label: string
  false_label: string
}

export interface CompactSelectRecode {
  kind: 'compact_select'
  value: string
  delimiter: string
}

export interface CoalesceRecode {
  kind: 'coalesce'
  sources: string[]
}

export interface CodeOneRecode {
  kind: 'code_one'
  categories: string[]
  assignments: Record<string, string>
}

export interface CodeAnyRecode {
  kind: 'code_any'
  category: string
  values: string[]
}

export interface CountRecode {
  kind: 'count'
  sources: string[]
  mode: 'selected' | 'equals' | 'mode_freq'
  values: string[]
}

// Relabelled copy of a numeric/categorical variable: source value -> label.
export interface ValueMapRecode {
  kind: 'value_map'
  categories: string[]
  assignments: Record<string, string>
}

export interface Rule {
  conditions: Condition[]
  label: string
}

export interface RulesRecode {
  kind: 'rules'
  rules: Rule[]
  else_label: string | null
}

// Class membership from a saved segmentation: one entry per data row (class
// number, or null where the respondent was not classified).
export interface SegmentRecode {
  kind: 'segment'
  k: number
  assignments: (number | null)[]
  sources?: string[]
}

export type Recode =
  | BandRecode
  | BinaryRecode
  | CompactSelectRecode
  | CoalesceRecode
  | CodeOneRecode
  | CodeAnyRecode
  | CountRecode
  | RulesRecode
  | SegmentRecode
  | ValueMapRecode

export interface WeightCell {
  values: string[]
  percent: number
}

export interface WeightRim {
  id: string
  variables: string[]
  missing: 'exclude' | 'category'
  // 'overall' = cells are joint shares (grid sums to 100%); 'column' = cells are
  // distributions within each column variable category (each column sums to 100%).
  basis: 'overall' | 'column'
  cells: WeightCell[]
}

export interface WeightSpec {
  rims: WeightRim[]
  max_iter: number
}

export interface Variable {
  name: string
  label: string
  type: VariableType
  source_name: string | null
  values: ValueAttribute[]
  recode: Recode | null
  question_id?: string | null
  weighting?: WeightSpec | null
  hidden?: boolean
}

export interface Combination {
  values: string[]
  count: number
  percent: number
}

export type QuestionKind = 'multi' | 'grid' | 'grid2d'

export interface QuestionItem {
  column: string
  label: string
  row?: string | null
  col?: string | null
}

export interface AxisLabel {
  key: string
  label: string
}

export interface Question {
  id: string
  name: string
  label: string
  kind: QuestionKind
  items: QuestionItem[]
  categories: string[]
  rows: AxisLabel[]
  columns: AxisLabel[]
}

export interface DatasetMeta {
  id: string
  source_filename: string
  n_rows: number
  n_cols: number
  data_id?: string
  name?: string
  variables: Variable[]
  questions: Question[]
  filters: Filter[]
  crosstabs: CrosstabNode[]
  category_defaults?: Record<string, CategorySettings>
}

// Category settings shared across tables that use the same variable (or
// Pick-Any question) on a dimension. Keys: "v:<variable>" or "q:<question id>".
export interface CategorySettings {
  groups: CrosstabGroup[]
  renames: Record<string, string>
  hidden: string[]
  order: string[]
}

export type Operator =
  | 'in'
  | 'not_in'
  | 'eq'
  | 'ne'
  | 'lt'
  | 'le'
  | 'gt'
  | 'ge'
  | 'between'
  | 'is_missing'
  | 'not_missing'

export interface Condition {
  variable: string
  operator: Operator
  values: string[]
  number: number | null
  number2: number | null
  connector?: 'and' | 'or'
}

export interface Filter {
  id: string
  name: string
  match: 'all' | 'any'
  conditions: Condition[]
}

export interface FilterCountResponse {
  count: number
  total: number
}

export interface DatasetSummary {
  id: string
  source_filename: string
  n_rows: number
  n_cols: number
  data_id?: string
  name?: string
}

export interface DataGroup {
  data_id: string
  source_filename: string
  n_rows: number
  n_cols: number
  source_format: SourceFormat
  projects: DatasetSummary[]
}

export interface PreviewResponse {
  columns: string[]
  rows: Record<string, string | number | null>[]
  total_rows: number
}

export interface DistinctValue {
  value: string
  count: number
}

export interface DistinctResponse {
  values: DistinctValue[]
  numeric: boolean
  min: number | null
  max: number | null
}

export interface CrosstabRowSpec {
  kind: 'variable' | 'question' | 'total'
  ref: string
}

export interface CrosstabCell {
  count: number
  column_pct: number | null
  corr?: number | null
  corr_sig?: boolean | null
  sig_higher?: string[]
  sig_arrow?: 'up' | 'down' | null
}

export interface CrosstabColumn {
  label: string
  base: number
  eff_base?: number | null
  letter?: string | null
  top_label?: string
  group?: string
  seg?: number
}

export interface CrosstabResponse {
  row_labels: string[]
  row_values: (number | null)[]
  columns: CrosstabColumn[]
  cells: CrosstabCell[][]
  total_base: number
  total_eff_base?: number | null
  weighted: boolean
  row_kind: 'variable' | 'multi' | 'grid' | 'grid2d'
  row_base?: number[]
  row_eff_base?: (number | null)[]
  row_count?: number[]
  col_values?: (number | null)[]
}

export interface CrosstabDisplay {
  cell_stats: string[]
  summary_rows: string[]
  summary_cols: string[]
  significance?: string[]
}

export interface CrosstabGroup {
  id: string
  label: string
  members: string[]
  mode: 'net' | 'merge'
}

export interface BannerSegment {
  variables: string[]
  question?: string | null
}

export interface BannerColumnGroup {
  id: string
  seg: number
  label: string
  members: string[]
  mode: 'net' | 'merge'
}

export interface SavedCrosstabSpec {
  row: CrosstabRowSpec
  column: string | null
  banner?: BannerSegment[]
  banner_groups?: BannerColumnGroup[]
  filter_id: string | null
  weight: string | null
  display: CrosstabDisplay
  row_groups: CrosstabGroup[]
  column_groups: CrosstabGroup[]
  row_renames: Record<string, string>
  column_renames: Record<string, string>
  row_hidden: string[]
  column_hidden: string[]
  banner_cat_renames?: Record<string, string>
  banner_cat_hidden?: string[]
  banner_parent_renames?: Record<string, string>
  banner_parent_hidden?: string[]
  row_order?: string[]
  column_order?: string[]
  correlation?: boolean
  corr_with?: string | null
  // Subsets of the *_hidden lists that also rebase out of the bases.
  row_removed?: string[]
  column_removed?: string[]
  banner_cat_removed?: string[]
  banner_parent_removed?: string[]
}

export interface DriverSpec {
  outcome: string
  driver_kind: 'question' | 'variables'
  driver_question: string
  driver_variables: string[]
  method: 'relative_weights' | 'shapley' | 'logit' | 'ordered_logit'
  weight: string | null
  filter_id: string | null
  trim_outliers: boolean
  outlier_pct: number
}

export interface DriverRow {
  name: string
  label: string
  importance: number
  importance_pct: number
  signed_pct: number
  correlation: number
  beta: number
  mean: number | null
}

export interface DriverResponse {
  outcome_label: string
  rows: DriverRow[]
  r2: number
  adj_r2: number | null
  base_n: number
  eff_base_n: number | null
  weighted: boolean
  method: string
  weight_label: string | null
  filter_label: string | null
  trimmed: number
  n_drivers: number
}

export interface SegmentationSpec {
  indicators: string[]
  classes_mode: 'auto' | 'fixed'
  n_classes: number
  max_classes: number
  weight: string | null
  filter_id: string | null
  variable_name: string
}

export interface SegmentationFitRow {
  k: number
  log_likelihood: number
  npar: number
  aic: number
  bic: number
  entropy_r2: number | null
}

export interface SegmentClass {
  number: number
  size_pct: number
}

export interface SegmentProfileRow {
  label: string
  overall_pct: number
  class_pcts: number[]
  class_index: (number | null)[]
}

export interface SegmentProfile {
  name: string
  label: string
  rows: SegmentProfileRow[]
}

export interface SegmentationResponse {
  k: number
  k_mode: 'auto' | 'fixed'
  fit: SegmentationFitRow[]
  classes: SegmentClass[]
  profiles: SegmentProfile[]
  entropy_r2: number | null
  base_n: number
  eff_base_n: number | null
  excluded_missing: number
  classified_n: number
  weighted: boolean
  weight_label: string | null
  filter_label: string | null
}

export interface SegmentationSaveResponse {
  meta: DatasetMeta
  variable_name: string
  result: SegmentationResponse
}

export interface CrosstabNode {
  id: string
  name: string
  kind: 'folder' | 'crosstab' | 'driver' | 'segmentation'
  children: CrosstabNode[]
  spec: SavedCrosstabSpec | null
  driver?: DriverSpec | null
  segmentation?: SegmentationSpec | null
  version: number
  name_manual?: boolean | null
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (body?.detail) detail = body.detail
    } catch {
      // response had no JSON body; keep the status text
    }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(handle<T>)
}

export function listDatasets(): Promise<DatasetSummary[]> {
  return fetch('/api/datasets').then(handle<DatasetSummary[]>)
}

export function listDataGroups(): Promise<DataGroup[]> {
  return fetch('/api/data').then(handle<DataGroup[]>)
}

export function newProject(dataId: string, name = ''): Promise<DatasetMeta> {
  return fetch(`/api/data/${dataId}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then(handle<DatasetMeta>)
}

export function duplicateProject(
  projectId: string,
  name = '',
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${projectId}/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then(handle<DatasetMeta>)
}

export function renameProject(
  projectId: string,
  name: string,
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${projectId}/name`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  }).then(handle<DatasetMeta>)
}

export function deleteProject(projectId: string): Promise<void> {
  return fetch(`/api/datasets/${projectId}`, { method: 'DELETE' }).then((r) => {
    if (!r.ok) throw new Error('Could not delete project.')
  })
}

export function projectExportUrl(projectId: string, includeData = true): string {
  return `/api/datasets/${projectId}/export/project?include_data=${includeData}`
}

export type ImportResult =
  | { status: 'imported'; project: DatasetMeta }
  | { status: 'needs_target'; name: string }

export function importProjectFile(file: File): Promise<ImportResult> {
  const form = new FormData()
  form.append('file', file)
  return fetch('/api/projects/import', { method: 'POST', body: form }).then(
    handle<ImportResult>,
  )
}

export function applyTemplate(
  dataId: string,
  file: File,
  name = '',
): Promise<DatasetMeta> {
  const form = new FormData()
  form.append('file', file)
  form.append('name', name)
  return fetch(`/api/data/${dataId}/apply-template`, {
    method: 'POST',
    body: form,
  }).then(handle<DatasetMeta>)
}

export type SourceFormat = 'medallia' | 'askable'

export interface RefreshProjectImpact {
  id: string
  name: string
  dropped_questions: number
  dropped_filters: number
  dropped_crosstabs: number
}

export interface RefreshReport {
  old_rows: number
  new_rows: number
  old_cols: number
  new_cols: number
  added: string[]
  removed: string[]
  source_filename: string
  committed: boolean
  projects: RefreshProjectImpact[]
}

export function refreshData(
  dataId: string,
  file: File,
  sourceFormat: SourceFormat,
  commit: boolean,
): Promise<RefreshReport> {
  const form = new FormData()
  form.append('file', file)
  form.append('source_format', sourceFormat)
  form.append('commit', String(commit))
  return fetch(`/api/data/${dataId}/refresh`, {
    method: 'POST',
    body: form,
  }).then(handle<RefreshReport>)
}

export function uploadDataset(
  file: File,
  sourceFormat: SourceFormat = 'medallia',
): Promise<DatasetMeta> {
  const form = new FormData()
  form.append('file', file)
  form.append('source_format', sourceFormat)
  return fetch('/api/datasets', { method: 'POST', body: form }).then(
    handle<DatasetMeta>,
  )
}

export function getDataset(id: string): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${id}`).then(handle<DatasetMeta>)
}

export function updateVariables(
  id: string,
  variables: Variable[],
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${id}/variables`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ variables }),
  }).then(handle<DatasetMeta>)
}

export function getPreview(
  id: string,
  limit = 50,
  filterId?: string,
): Promise<PreviewResponse> {
  const query = new URLSearchParams({ limit: String(limit) })
  if (filterId) query.set('filter', filterId)
  return fetch(`/api/datasets/${id}/preview?${query.toString()}`).then(
    handle<PreviewResponse>,
  )
}

export function saveFilters(
  id: string,
  filters: Filter[],
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${id}/filters`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filters }),
  }).then(handle<DatasetMeta>)
}

export function saveQuestions(
  id: string,
  questions: Question[],
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${id}/questions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ questions }),
  }).then(handle<DatasetMeta>)
}

export function filterCount(
  id: string,
  filter: Filter,
): Promise<FilterCountResponse> {
  return postJson(`/api/datasets/${id}/filter-count`, filter)
}

export function runCrosstab(
  id: string,
  req: {
    row: CrosstabRowSpec
    column: string | null
    banner?: BannerSegment[]
    bannerGroups?: BannerColumnGroup[]
    filterId?: string | null
    weight?: string | null
    rowGroups?: CrosstabGroup[]
    columnGroups?: CrosstabGroup[]
    correlation?: boolean
    corrWith?: string | null
    rowRemoved?: string[]
    columnRemoved?: string[]
    bannerCatRemoved?: string[]
    bannerParentRemoved?: string[]
  },
): Promise<CrosstabResponse> {
  return postJson(`/api/datasets/${id}/crosstab`, {
    row: req.row,
    column: req.column ?? null,
    banner: req.banner ?? [],
    banner_groups: req.bannerGroups ?? [],
    filter_id: req.filterId ?? null,
    weight: req.weight ?? null,
    row_groups: req.rowGroups ?? [],
    column_groups: req.columnGroups ?? [],
    correlation: req.correlation ?? false,
    corr_with: req.corrWith ?? null,
    row_removed: req.rowRemoved ?? [],
    column_removed: req.columnRemoved ?? [],
    banner_cat_removed: req.bannerCatRemoved ?? [],
    banner_parent_removed: req.bannerParentRemoved ?? [],
  })
}

export function computeDrivers(
  id: string,
  spec: DriverSpec,
): Promise<DriverResponse> {
  return postJson(`/api/datasets/${id}/drivers`, spec)
}

export function computeSegmentation(
  id: string,
  spec: SegmentationSpec,
): Promise<SegmentationResponse> {
  return postJson(`/api/datasets/${id}/segmentation`, spec)
}

// Saves class membership as a categorical variable. Re-saving the same
// spec.variable_name updates that variable in place.
export function saveSegmentationVariable(
  id: string,
  spec: SegmentationSpec,
  newLabel: string,
): Promise<SegmentationSaveResponse> {
  return postJson(`/api/datasets/${id}/segmentation/save`, {
    spec,
    new_label: newLabel,
  })
}

export function getCombinations(
  id: string,
  variables: string[],
  includeMissing: boolean,
): Promise<Combination[]> {
  return postJson<{ combinations: Combination[] }>(
    `/api/datasets/${id}/combinations`,
    { variables, include_missing: includeMissing },
  ).then((r) => r.combinations)
}

export function saveWeight(
  id: string,
  spec: WeightSpec,
  newLabel: string,
  name?: string | null,
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/weight`, {
    name: name ?? null,
    new_label: newLabel,
    spec,
  })
}

export interface WeightPreview {
  total_sample: number
  effective_sample: number
  efficiency: number
}

export function previewWeight(
  id: string,
  spec: WeightSpec,
  newLabel: string,
): Promise<WeightPreview> {
  return postJson(`/api/datasets/${id}/weight-preview`, {
    name: null,
    new_label: newLabel,
    spec,
  })
}

export function saveCrosstabs(
  id: string,
  crosstabs: CrosstabNode[],
  categoryDefaults?: Record<string, CategorySettings>,
): Promise<DatasetMeta> {
  const body: { crosstabs: CrosstabNode[]; category_defaults?: Record<string, CategorySettings> } =
    { crosstabs }
  if (categoryDefaults !== undefined) body.category_defaults = categoryDefaults
  return fetch(`/api/datasets/${id}/crosstabs`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(handle<DatasetMeta>)
}

// Replace the whole analysis state at once (used by undo/redo).
export function replaceMeta(
  id: string,
  meta: DatasetMeta,
): Promise<DatasetMeta> {
  return fetch(`/api/datasets/${id}/meta`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  }).then(handle<DatasetMeta>)
}

// Export tables to a single .xlsx workbook and trigger a download. Each sheet
// holds one or more tables (stacked); the caller decides the grouping.
export interface ExportTable {
  name: string
  spec?: SavedCrosstabSpec | null
  driver?: DriverSpec | null
  segmentation?: SegmentationSpec | null
}

export async function exportXlsx(
  id: string,
  sheets: { name: string; tables: ExportTable[] }[],
): Promise<void> {
  const res = await fetch(`/api/datasets/${id}/export/xlsx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sheets }),
  })
  if (!res.ok) {
    const detail = await res.json().catch(() => null)
    throw new Error(detail?.detail ?? 'Export failed')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'statstool-export.xlsx'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function getDistinct(
  id: string,
  variable: string,
): Promise<DistinctResponse> {
  return fetch(
    `/api/datasets/${id}/variables/${encodeURIComponent(variable)}/distinct`,
  ).then(handle<DistinctResponse>)
}

export function getSourceValues(
  id: string,
  variable: string,
): Promise<DistinctResponse> {
  return fetch(
    `/api/datasets/${id}/variables/${encodeURIComponent(variable)}/source-values`,
  ).then(handle<DistinctResponse>)
}

export function createValueMap(
  id: string,
  payload: {
    source_variable: string
    new_label: string
    categories: { label: string; values: string[] }[]
    replace?: string | null
  },
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/value-map`, {
    ...payload,
    replace: payload.replace ?? null,
  })
}

export function copyVariable(
  id: string,
  source_variable: string,
  new_label?: string,
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/copy`, {
    source_variable,
    new_label: new_label ?? null,
  })
}

export function bandVariable(
  id: string,
  source_variable: string,
  bands: Band[],
  new_label?: string,
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/band`, {
    source_variable,
    bands,
    new_label: new_label ?? null,
  })
}

export function binaryVariable(
  id: string,
  source_variable: string,
  true_values: string[],
  options?: { true_label?: string; false_label?: string; new_label?: string },
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/binary`, {
    source_variable,
    true_values,
    true_label: options?.true_label ?? 'Selected',
    false_label: options?.false_label ?? 'Not selected',
    new_label: options?.new_label ?? null,
  })
}

export interface CompactOption {
  label: string
  count: number
}

export interface PickAnyCompactPreview {
  delimiter: string | null
  options: CompactOption[]
  respondents: number
  multi_selected: number
}

export function previewPickAnyCompact(
  id: string,
  source_variable: string,
  delimiter?: string | null,
): Promise<PickAnyCompactPreview> {
  return postJson(`/api/datasets/${id}/variables/pick-any-compact/preview`, {
    source_variable,
    delimiter: delimiter ?? null,
  })
}

export function pickAnyCompact(
  id: string,
  source_variable: string,
  delimiter?: string | null,
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/pick-any-compact`, {
    source_variable,
    delimiter: delimiter ?? null,
  })
}

export interface VerbatimItem {
  value: string
  count: number
}

export interface VerbatimsResponse {
  total: number
  verbatims: VerbatimItem[]
}

export function getVerbatims(
  id: string,
  variable: string,
): Promise<VerbatimsResponse> {
  return fetch(
    `/api/datasets/${id}/variables/${encodeURIComponent(variable)}/verbatims`,
  ).then(handle<VerbatimsResponse>)
}

export interface TextCodeCategory {
  label: string
  values: string[]
}

export function createTextCode(
  id: string,
  payload: {
    source_variable: string
    mode: 'one' | 'any'
    new_label: string
    categories: TextCodeCategory[]
    replace?: string | null
  },
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/text-code`, {
    ...payload,
    replace: payload.replace ?? null,
  })
}

export function createCountVariable(
  id: string,
  payload: {
    sources: string[]
    mode: 'selected' | 'equals' | 'mode_freq'
    values: string[]
    new_label: string
  },
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/count`, payload)
}

export function createRulesVariable(
  id: string,
  payload: { rules: Rule[]; else_label: string | null; new_label: string },
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/rules`, payload)
}

export interface CoalesceSourceInfo {
  name: string
  label: string
  answered: number
}

export interface CoalesceLabelInfo {
  label: string
  in_sources: number
}

export interface CoalescePreview {
  suggested_label: string
  base_n: number
  conflict_n: number
  sources: CoalesceSourceInfo[]
  labels: CoalesceLabelInfo[]
  numeric: boolean
}

export function previewCoalesce(
  id: string,
  sources: string[],
): Promise<CoalescePreview> {
  return postJson(`/api/datasets/${id}/variables/coalesce/preview`, { sources })
}

export function coalesceVariable(
  id: string,
  sources: string[],
  new_label?: string,
  mode: 'merge' | 'grid' = 'merge',
): Promise<DatasetMeta> {
  return postJson(`/api/datasets/${id}/variables/coalesce`, {
    sources,
    new_label: new_label ?? null,
    mode,
  })
}

export function deleteVariable(id: string, name: string): Promise<DatasetMeta> {
  return fetch(
    `/api/datasets/${id}/variables/${encodeURIComponent(name)}`,
    { method: 'DELETE' },
  ).then(handle<DatasetMeta>)
}

/** Delete a question made of derived columns, along with those columns. */
export function deleteQuestion(id: string, questionId: string): Promise<DatasetMeta> {
  return fetch(
    `/api/datasets/${id}/questions/${encodeURIComponent(questionId)}`,
    { method: 'DELETE' },
  ).then(handle<DatasetMeta>)
}
