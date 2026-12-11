import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import {
  runCrosstab,
  saveCrosstabs,
  saveFilters,
  exportXlsx,
  type BannerColumnGroup,
  type BannerSegment,
  type CategorySettings,
  type Condition,
  type CrosstabColumn,
  type CrosstabGroup,
  type CrosstabNode,
  type CrosstabResponse,
  type CrosstabRowSpec,
  type DatasetMeta,
  type DriverSpec,
  type ExportTable,
  type Filter,
  type SavedCrosstabSpec,
  type SegmentationSpec,
} from '../api'
import { DriverPanel, defaultDriverSpec } from './DriverPanel'
import {
  NO_SELECTION,
  applyCategoryEdits,
  applyTreeClick,
  categoryJson,
  categoryKeyForColumn,
  categoryKeyForColumnValue,
  categoryKeyForRow,
  categorySettingsFor,
  countAnalyses,
  flattenTree,
  selectionAnalyses,
  sharedValue,
  statState,
  topLevelSelection,
  type StatState,
  type TreeSelection,
} from './crosstabTree'
import {
  SegmentationPanel,
  defaultSegmentationSpec,
} from './SegmentationPanel'
import { useBackdropDismiss } from '../useBackdropDismiss'
import { convertNetToMerge, groupSelectedHeaders } from './crosstabGroups'

// Snapshot of the open table's row and column category settings, used to spot edits.
interface CategoryBase {
  id: string
  rowKey: string | null
  colKey: string | null
  rowJson: string
  colJson: string
}

interface Props {
  meta: DatasetMeta
  onChanged: (meta: DatasetMeta) => void
}

// Statistics the user can toggle. All are derived from cell counts + bases.
type CellStat = 'count' | 'col_pct' | 'row_pct' | 'total_pct' | 'correlation'
type SummaryRowStat = 'base_n' | 'eff_n' | 'total_count' | 'total_sum' | 'mean'
type SummaryColStat = 'row_n' | 'base_n' | 'eff_n' | 'total_sum' | 'mean'
type SigStat = 'letters' | 'arrows'

const CELL_STATS: { key: CellStat; label: string }[] = [
  { key: 'count', label: 'Count' },
  { key: 'col_pct', label: 'Column %' },
  { key: 'row_pct', label: 'Row %' },
  { key: 'total_pct', label: 'Total %' },
  { key: 'correlation', label: 'Correlation (r)' },
]
const SUMMARY_ROW_STATS: { key: SummaryRowStat; label: string }[] = [
  { key: 'base_n', label: 'Base n' },
  { key: 'eff_n', label: 'Effective n' },
  { key: 'total_count', label: 'Column n' },
  { key: 'total_sum', label: 'Total Sum' },
  { key: 'mean', label: 'Mean' },
]
const SUMMARY_COL_STATS: { key: SummaryColStat; label: string }[] = [
  { key: 'row_n', label: 'Row n' },
  { key: 'base_n', label: 'Base n' },
  { key: 'eff_n', label: 'Effective n' },
  { key: 'total_sum', label: 'Total Sum' },
  { key: 'mean', label: 'Mean' },
]
const SIG_STATS: { key: SigStat; label: string }[] = [
  { key: 'arrows', label: 'Arrows (vs. rest)' },
  { key: 'letters', label: 'Column letters' },
]
// Total Sum / Mean only make sense when the row has numeric values.
const NUMERIC_SUMMARY_ROW: Set<SummaryRowStat> = new Set(['total_sum', 'mean'])
// Total Sum / Mean summary columns need the column to have numeric values.
const NUMERIC_SUMMARY_COL: Set<SummaryColStat> = new Set(['total_sum', 'mean'])

// Bulk editing: shared-value placeholders and the canonical stat order.
const MIXED = '__mixed__'
const BULK_ADVANCED = '__advanced__'
type StatGroup = 'cell_stats' | 'summary_rows' | 'summary_cols'
const BULK_STAT_ORDER: Record<StatGroup, string[]> = {
  cell_stats: CELL_STATS.map((s) => s.key),
  summary_rows: SUMMARY_ROW_STATS.map((s) => s.key),
  summary_cols: SUMMARY_COL_STATS.map((s) => s.key),
}

// The column picker's value for a saved spec (mirrors columnPayload).
function colSelValue(spec: SavedCrosstabSpec): string {
  if (spec.column) return spec.column
  const banner = spec.banner ?? []
  if (banner.length === 1 && banner[0].question && !banner[0].variables?.length)
    return `q:${banner[0].question}`
  if (banner.length > 0) return BULK_ADVANCED
  return TOTAL
}

// Column value meaning "no crossing variable" — a single Total-sample banner.
const TOTAL = '__total__'
// Separator for sub-column keys: `${segmentIndex}\u0001${categoryLabel}`.
const CATSEP = '\u0001'

const Z_CRIT_95 = 1.959963985 // two-tailed critical value at 95% confidence

// Standard normal CDF (Abramowitz & Stegun 26.2.17); good to ~1e-7.
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2)
  let p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  if (z > 0) p = 1 - p
  return p
}

// Pooled two-proportion z statistic, or null when it cannot be computed.
function twoPropZ(
  p1: number,
  n1: number,
  p2: number,
  n2: number,
): number | null {
  if (n1 <= 0 || n2 <= 0) return null
  const pooled = (p1 * n1 + p2 * n2) / (n1 + n2)
  const variance = pooled * (1 - pooled) * (1 / n1 + 1 / n2)
  if (variance <= 0) return null
  return (p1 - p2) / Math.sqrt(variance)
}

// Result of a manual cell-vs-cell significance test (or an error message).
type SigTestResult =
  | { error: string }
  | {
      kind: 'proportion' | 'mean'
      labelA: string
      labelB: string
      valueA: number
      valueB: number
      nA: number
      nB: number
      z: number
      p: number
      significant: boolean
    }

function fmtPct(value: number | null): string {
  return value === null ? '' : `${value.toFixed(1)}%`
}

function fmtNumber(value: number | null): string {
  if (value === null) return ''
  return Number.isInteger(value) ? `${value}` : value.toFixed(2)
}

function fmtCount(value: number | null): string {
  return value === null ? '' : `${Math.round(value)}`
}

// Encode a row choice as "v:<name>" (variable), "q:<id>" (grouped variable),
// or "total" (the whole sample as a single row).
function decodeRow(value: string): CrosstabRowSpec | null {
  if (value === 'total') return { kind: 'total', ref: '' }
  if (value.startsWith('v:')) return { kind: 'variable', ref: value.slice(2) }
  if (value.startsWith('q:')) return { kind: 'question', ref: value.slice(2) }
  return null
}

function encodeRow(row: CrosstabRowSpec): string {
  if (row.kind === 'total') return 'total'
  return `${row.kind === 'question' ? 'q' : 'v'}:${row.ref}`
}

// --- Saved-crosstab tree helpers (immutable operations on the node list) ---
// Compares specs regardless of key order: the backend returns fields in a
// different order from the builder's, so a plain JSON string never matches.
function specKey(spec: unknown): string {
  return JSON.stringify(spec, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : value,
  )
}

function findNode(nodes: CrosstabNode[], id: string): CrosstabNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const inChild = findNode(node.children, id)
    if (inChild) return inChild
  }
  return null
}

// Id of the folder that contains `childId` (null = top level; undefined = absent).
function findParentId(
  nodes: CrosstabNode[],
  childId: string,
  parent: string | null,
): string | null | undefined {
  for (const node of nodes) {
    if (node.id === childId) return parent
    const found = findParentId(node.children, childId, node.id)
    if (found !== undefined) return found
  }
  return undefined
}

function updateNode(
  nodes: CrosstabNode[],
  id: string,
  patch: Partial<CrosstabNode>,
): CrosstabNode[] {
  return nodes.map((node) =>
    node.id === id
      ? { ...node, ...patch }
      : { ...node, children: updateNode(node.children, id, patch) },
  )
}

function removeNode(nodes: CrosstabNode[], id: string): CrosstabNode[] {
  return nodes
    .filter((node) => node.id !== id)
    .map((node) => ({ ...node, children: removeNode(node.children, id) }))
}

function insertNode(
  nodes: CrosstabNode[],
  parentId: string | null,
  node: CrosstabNode,
): CrosstabNode[] {
  if (parentId === null) return [...nodes, node]
  return nodes.map((n) =>
    n.id === parentId
      ? { ...n, children: [...n.children, node] }
      : { ...n, children: insertNode(n.children, parentId, node) },
  )
}

// Deep copy of a node (and its descendants) with fresh ids and a cloned spec.
function duplicateNode(node: CrosstabNode, rename = true): CrosstabNode {
  return {
    ...node,
    id: crypto.randomUUID(),
    name: rename ? `Copy of ${node.name}` : node.name,
    spec: node.spec ? structuredClone(node.spec) : null,
    children: node.children.map((c) => duplicateNode(c, false)),
  }
}

// Starting spec for "+ Table" when there is nothing to copy yet.
function defaultTableSpec(): SavedCrosstabSpec {
  return {
    row: { kind: 'total', ref: '' },
    column: null,
    banner: [],
    filter_id: null,
    weight: null,
    display: {
      cell_stats: ['col_pct'],
      summary_rows: ['total_count'],
      summary_cols: [],
      significance: [],
    },
    row_groups: [],
    column_groups: [],
    row_renames: {},
    column_renames: {},
    row_hidden: [],
    column_hidden: [],
    row_removed: [],
    column_removed: [],
    banner_cat_removed: [],
    banner_parent_removed: [],
    row_order: [],
    column_order: [],
    correlation: false,
    corr_with: null,
  }
}

type DropPosition = 'before' | 'after' | 'inside'

// Insert `node` immediately before/after the sibling identified by targetId,
// searching recursively. Returns a new tree, or null if target wasn't found.
function insertRelative(
  nodes: CrosstabNode[],
  targetId: string,
  node: CrosstabNode,
  position: 'before' | 'after',
): CrosstabNode[] | null {
  const idx = nodes.findIndex((n) => n.id === targetId)
  if (idx >= 0) {
    const at = position === 'before' ? idx : idx + 1
    return [...nodes.slice(0, at), node, ...nodes.slice(at)]
  }
  let changed = false
  const mapped = nodes.map((n) => {
    const res = insertRelative(n.children, targetId, node, position)
    if (res) {
      changed = true
      return { ...n, children: res }
    }
    return n
  })
  return changed ? mapped : null
}

// Move a node within the tree relative to a target (reorder or into a folder).
// A folder can never be dropped into itself or one of its descendants.
function moveNode(
  tree: CrosstabNode[],
  dragId: string,
  targetId: string | null,
  position: DropPosition,
): CrosstabNode[] {
  if (dragId === targetId) return tree
  const node = findNode(tree, dragId)
  if (!node) return tree
  // Reject dropping onto own subtree.
  if (targetId && findNode([node], targetId)) return tree
  const removed = removeNode(tree, dragId)
  if (position === 'inside') return insertNode(removed, targetId, node)
  if (targetId === null) return [...removed, node]
  return insertRelative(removed, targetId, node, position) ?? tree
}

export function CrosstabView({ meta, onChanged }: Props) {
  const backdrop = useBackdropDismiss()
  const memberless = useMemo(
    () =>
      meta.variables.filter(
        (v) => !v.question_id && v.type !== 'weight' && !v.hidden,
      ),
    [meta.variables],
  )
  const weightVars = useMemo(
    () => meta.variables.filter((v) => v.type === 'weight' && !v.hidden),
    [meta.variables],
  )
  const multiQuestions = useMemo(
    () => (meta.questions ?? []).filter((q) => q.kind === 'multi'),
    [meta.questions],
  )
  // Row choices in data-file order: standalone variables and Pick-any questions
  // interleaved (a question takes the slot of its first member column).
  const rowChoices = useMemo(() => {
    const byColumn = new Map<string, string>()
    for (const q of meta.questions ?? [])
      for (const it of q.items) byColumn.set(it.column, q.id)
    const out: { value: string; label: string }[] = []
    const emitted = new Set<string>()
    for (const v of meta.variables) {
      if (v.type === 'weight') continue
      const qid = byColumn.get(v.name)
      if (qid) {
        const q = (meta.questions ?? []).find((x) => x.id === qid)
        if (q && (q.kind === 'multi' || q.kind === 'grid') && !emitted.has(q.id)) {
          emitted.add(q.id)
          out.push({ value: `q:${q.id}`, label: q.label })
        }
        continue
      }
      if (v.hidden) continue
      out.push({ value: `v:${v.name}`, label: v.label })
    }
    return out
  }, [meta.variables, meta.questions])

  // Column choices in data-file order: standalone variables and Pick-any
  // questions interleaved, just like the row picker (variables keep a plain
  // name value; a question uses "q:<id>"). Grid questions can't be a column.
  const colChoices = useMemo(() => {
    const byColumn = new Map<string, string>()
    for (const q of meta.questions ?? [])
      for (const it of q.items) byColumn.set(it.column, q.id)
    const out: { value: string; label: string }[] = []
    const emitted = new Set<string>()
    for (const v of meta.variables) {
      if (v.type === 'weight') continue
      const qid = byColumn.get(v.name)
      if (qid) {
        const q = (meta.questions ?? []).find((x) => x.id === qid)
        if (q && q.kind === 'multi' && !emitted.has(q.id)) {
          emitted.add(q.id)
          out.push({ value: `q:${q.id}`, label: q.label })
        }
        continue
      }
      if (v.hidden) continue
      out.push({ value: v.name, label: v.label })
    }
    return out
  }, [meta.variables, meta.questions])

  const [rowValue, setRowValue] = useState('')
  const [colValue, setColValue] = useState(TOTAL)
  // Correlation: the column grid question id ('' = correlate the row grid with
  // itself). Active only when the 'correlation' cell stat is on.
  const [corrWith, setCorrWith] = useState('')
  // Advanced banner: side-by-side segments, each 1 variable or a 2-level nest.
  // Empty = simple mode (use the single Column dropdown, with column NET/hide).
  const [bannerSegments, setBannerSegments] = useState<BannerSegment[]>([])
  // Sub-column operations (advanced banner mode only), keyed by segment+category.
  const [bannerGroups, setBannerGroups] = useState<BannerColumnGroup[]>([])
  const [selCats, setSelCats] = useState<Set<string>>(new Set())
  const [catHidden, setCatHidden] = useState<Set<string>>(new Set())
  const [catRemoved, setCatRemoved] = useState<Set<string>>(new Set())
  const [catRenames, setCatRenames] = useState<Record<string, string>>({})
  const [parentHidden, setParentHidden] = useState<Set<string>>(new Set())
  const [parentRemoved, setParentRemoved] = useState<Set<string>>(new Set())
  const [parentRenames, setParentRenames] = useState<Record<string, string>>({})
  const [advMenu, setAdvMenu] = useState<{
    x: number
    y: number
    kind: 'leaf' | 'parent'
    seg: number
    label: string
    group: string
  } | null>(null)
  const [advEdit, setAdvEdit] = useState<{ kind: 'leaf' | 'parent'; key: string } | null>(
    null,
  )
  const [advDraft, setAdvDraft] = useState('')
  const [filterId, setFilterId] = useState('')
  const [weightId, setWeightId] = useState('')
  const [result, setResult] = useState<CrosstabResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cellStats, setCellStats] = useState<Set<CellStat>>(
    () => new Set<CellStat>(['col_pct']),
  )
  const [summaryRows, setSummaryRows] = useState<Set<SummaryRowStat>>(
    () => new Set<SummaryRowStat>(['total_count']),
  )
  const [summaryCols, setSummaryCols] = useState<Set<SummaryColStat>>(
    () => new Set<SummaryColStat>(),
  )
  const [sig, setSig] = useState<Set<SigStat>>(() => new Set<SigStat>())
  // NET/merge groupings applied to the current table's rows and columns.
  const [rowGroups, setRowGroups] = useState<CrosstabGroup[]>([])
  const [columnGroups, setColumnGroups] = useState<CrosstabGroup[]>([])
  // Drag-and-drop + right-click state for building/undoing groups.
  const [dropTarget, setDropTarget] = useState<
    { key: string; mode: 'before' | 'after' | 'group' } | null
  >(null)
  const [menu, setMenu] = useState<
    { x: number; y: number; dim: 'row' | 'col'; label: string } | null
  >(null)
  // Right-click a data cell to act on the current cell selection.
  const [cellMenu, setCellMenu] = useState<{ x: number; y: number } | null>(
    null,
  )
  const [notice, setNotice] = useState<string | null>(null)
  // Header multi-select (shift/cmd), inline rename, and hidden categories.
  const [selRows, setSelRows] = useState<Set<string>>(new Set())
  const [selCols, setSelCols] = useState<Set<string>>(new Set())
  // Cell selection: click, shift-click (rectangle), ⌘/Ctrl-click (toggle).
  const [selCells, setSelCells] = useState<Set<string>>(new Set())
  const [cellAnchor, setCellAnchor] = useState<string | null>(null)
  const [sigTest, setSigTest] = useState<SigTestResult | null>(null)
  const [anchorRow, setAnchorRow] = useState<string | null>(null)
  const [anchorCol, setAnchorCol] = useState<string | null>(null)
  const [headerEdit, setHeaderEdit] = useState<
    { dim: 'row' | 'col'; label: string } | null
  >(null)
  const [headerDraft, setHeaderDraft] = useState('')
  const [rowRenames, setRowRenames] = useState<Record<string, string>>({})
  const [colRenames, setColRenames] = useState<Record<string, string>>({})
  const [rowHidden, setRowHidden] = useState<Set<string>>(new Set())
  const [colHidden, setColHidden] = useState<Set<string>>(new Set())
  // Removed items are also hidden; they additionally rebase out of the bases.
  const [rowRemoved, setRowRemoved] = useState<Set<string>>(new Set())
  const [colRemoved, setColRemoved] = useState<Set<string>>(new Set())
  // Display-only reorder: labels in chosen order (others keep natural order).
  const [rowOrderList, setRowOrderList] = useState<string[]>([])
  const [colOrderList, setColOrderList] = useState<string[]>([])

  // Saved-crosstab tree (folders + saved tables), persisted on the dataset.
  const [tree, setTree] = useState<CrosstabNode[]>(meta.crosstabs ?? [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [treeError, setTreeError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  // Nodes queued for the delete confirmation (one for ✕, many for "Delete selected").
  const [pendingDelete, setPendingDelete] = useState<CrosstabNode[] | null>(null)
  const [dragNodeId, setDragNodeId] = useState<string | null>(null)
  const [dropInfo, setDropInfo] = useState<{
    targetId: string | null
    position: DropPosition
  } | null>(null)
  // Highlighted tree items (tables or folders, never both), plus export progress/error.
  const [treeSel, setTreeSel] = useState<TreeSelection>(NO_SELECTION)
  const [bulkNote, setBulkNote] = useState<string | null>(null)
  // Last valid builder spec, copied by "+ Table" when no table is selected.
  const lastSpecRef = useRef<SavedCrosstabSpec | null>(null)
  // Latest tree and shared category settings, read by timers and handlers.
  const treeRef = useRef<CrosstabNode[]>(meta.crosstabs ?? [])
  const defaultsRef = useRef<Record<string, CategorySettings>>(
    meta.category_defaults ?? {},
  )
  // The meta object this view last saved; a matching meta prop is its own echo.
  const ownMetaRef = useRef<DatasetMeta | null>(null)
  const saveSeqRef = useRef(0)
  const categoryBaseRef = useRef<CategoryBase | null>(null)
  const pendingCategoryRef = useRef<Record<string, CategorySettings>>({})
  const categoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportChoice, setExportChoice] = useState<'all' | 'selected' | null>(
    null,
  )
  const [titleDraft, setTitleDraft] = useState('')
  const [sidebarWidth, setSidebarWidth] = useState(
    () => Number(localStorage.getItem('statstool.ctSidebar')) || 240,
  )

  // Advanced banner active → send segments and disable per-column NET/hide/rename.
  const advancedBanner = bannerSegments.length > 0
  const bannerKey = JSON.stringify(bannerSegments)
  const bannerGroupsKey = JSON.stringify(bannerGroups)
  // A grid question on rows forms its own 2-D table (items × scale); the scale
  // takes the column axis so the banner/column is disabled.
  const isGridRow = (() => {
    const row = decodeRow(rowValue)
    if (!row || row.kind !== 'question') return false
    return (
      (meta.questions ?? []).find((q) => q.id === row.ref)?.kind === 'grid'
    )
  })()
  // A grid is "numeric" (usable for correlation) when ≥2 of its scale categories
  // map to numbers (via value codes or by parsing the label).
  function gridIsNumeric(q: { items: { column: string }[]; categories: string[] }) {
    const first = q.items[0]
    const v = first ? meta.variables.find((x) => x.name === first.column) : undefined
    const coded = new Map<string, number | null>()
    v?.values.forEach((a) => {
      if (!a.missing) coded.set(a.label, a.value)
    })
    let n = 0
    for (const cat of q.categories) {
      const c = coded.get(cat)
      if (c != null || !Number.isNaN(parseFloat(cat))) n += 1
    }
    return n >= 2
  }
  const numericGrids = useMemo(
    () =>
      (meta.questions ?? []).filter(
        (q) => q.kind === 'grid' && gridIsNumeric(q),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta.questions, meta.variables],
  )
  const rowGrid = (() => {
    const row = decodeRow(rowValue)
    if (!row || row.kind !== 'question') return undefined
    return numericGrids.find((q) => q.id === row.ref)
  })()
  // A variable is correlatable when it is a numeric type or has ≥2 numeric codes.
  function varIsNumeric(v?: { type: string; values: { value: number | null; label: string; missing: boolean }[] }) {
    if (!v) return false
    if (v.type === 'numeric') return true
    let n = 0
    for (const a of v.values) {
      if (a.missing) continue
      if (a.value != null || !Number.isNaN(parseFloat(a.label))) n += 1
    }
    return n >= 2
  }
  const rowNumericVar = (() => {
    const row = decodeRow(rowValue)
    if (!row || row.kind !== 'variable') return undefined
    const v = meta.variables.find((x) => x.name === row.ref)
    return varIsNumeric(v) ? v : undefined
  })()
  // Standalone numeric variables usable as a correlation operand (not grid items).
  const numericVars = useMemo(
    () =>
      meta.variables.filter(
        (v) => v.question_id == null && !v.hidden && varIsNumeric(v),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta.variables],
  )
  const canCorrelate = !!rowGrid || !!rowNumericVar
  const correlationOn = canCorrelate && cellStats.has('correlation')
  // Correlation's second operand (the "Correlate with" picker): a numeric
  // variable name or a grid question id. Empty = a grid row's self-matrix.
  const corrTarget = correlationOn ? corrWith || null : null
  const corrNeedsColumn = correlationOn && !rowGrid && !corrTarget
  const hasColumn = advancedBanner || !!colValue || isGridRow

  useEffect(() => {
    localStorage.setItem('statstool.ctSidebar', String(sidebarWidth))
  }, [sidebarWidth])

  useEffect(() => {
    setTree(meta.crosstabs ?? [])
    treeRef.current = meta.crosstabs ?? []
    defaultsRef.current = meta.category_defaults ?? {}
  }, [meta.crosstabs, meta.category_defaults])

  // Undo/redo (or another panel) can change the open table's saved spec. Reload
  // the builder from it, otherwise the next auto-save writes the stale spec back.
  useEffect(() => {
    // Clear the echo once used, so a later undo/redo back to this object still reloads.
    if (meta === ownMetaRef.current) {
      ownMetaRef.current = null
      return
    }
    if (!selectedId) return
    const node = findNode(meta.crosstabs ?? [], selectedId)
    if (!node) {
      setSelectedId(null)
      return
    }
    if (!node.spec || specKey(node.spec) === builderSpecKey) return
    loadSpec(node.spec)
    setTitleDraft(node.name_manual === false ? '' : node.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta])

  // Only the newest save may refresh the view: an older reply would revert newer edits.
  function persistTree(next: CrosstabNode[]) {
    treeRef.current = next
    setTree(next)
    setTreeError(null)
    const seq = ++saveSeqRef.current
    saveCrosstabs(meta.id, next, defaultsRef.current)
      .then((saved) => {
        if (seq !== saveSeqRef.current) return
        ownMetaRef.current = saved
        onChanged(saved)
      })
      .catch((err) =>
        setTreeError(err instanceof Error ? err.message : 'Could not save'),
      )
  }

  // Translate the column picker into the request's column/banner. A Pick-Any
  // question (colValue "q:<id>") becomes a one-segment banner of its options.
  function columnPayload(): { column: string | null; banner: BannerSegment[] } {
    if (advancedBanner) return { column: null, banner: bannerSegments }
    if (colValue.startsWith('q:'))
      return { column: null, banner: [{ variables: [], question: colValue.slice(2) }] }
    return { column: colValue === TOTAL ? null : colValue, banner: [] }
  }

  function currentSpec(): SavedCrosstabSpec | null {
    const row = decodeRow(rowValue)
    if (!row || !hasColumn) return null
    const colPay = columnPayload()
    return {
      row,
      column: colPay.column,
      banner: colPay.banner,
      filter_id: filterId || null,
      weight: weightId || null,
      display: {
        cell_stats: CELL_STATS.filter((s) => cellStats.has(s.key)).map((s) => s.key),
        summary_rows: SUMMARY_ROW_STATS.filter((s) => summaryRows.has(s.key)).map(
          (s) => s.key,
        ),
        summary_cols: SUMMARY_COL_STATS.filter((s) => summaryCols.has(s.key)).map(
          (s) => s.key,
        ),
        significance: SIG_STATS.filter((s) => sig.has(s.key)).map((s) => s.key),
      },
      row_groups: rowGroups,
      column_groups: columnGroups,
      banner_groups: bannerGroups,
      row_renames: rowRenames,
      column_renames: colRenames,
      row_hidden: [...rowHidden],
      column_hidden: [...colHidden],
      row_removed: [...rowRemoved],
      column_removed: [...colRemoved],
      banner_cat_renames: catRenames,
      banner_cat_hidden: [...catHidden],
      banner_cat_removed: [...catRemoved],
      banner_parent_renames: parentRenames,
      banner_parent_hidden: [...parentHidden],
      banner_parent_removed: [...parentRemoved],
      row_order: rowOrderList,
      column_order: colOrderList,
      correlation: correlationOn,
      corr_with: correlationOn ? corrWith || null : null,
    }
  }

  function loadSpec(spec: SavedCrosstabSpec) {
    // Freshly loaded settings are not edits; the next save re-takes the snapshot.
    categoryBaseRef.current = null
    setRowValue(encodeRow(spec.row))
    const b = spec.banner ?? []
    // A single Pick-Any question segment shows in the Column picker, not the
    // advanced banner builder.
    if (
      !spec.column &&
      b.length === 1 &&
      b[0].question &&
      (b[0].variables?.length ?? 0) === 0
    ) {
      setColValue(`q:${b[0].question}`)
      setBannerSegments([])
    } else {
      setColValue(spec.column ?? TOTAL)
      setBannerSegments(b)
    }
    setBannerGroups(spec.banner_groups ?? [])
    setFilterId(spec.filter_id ?? '')
    setWeightId(spec.weight ?? '')
    setCellStats(new Set(spec.display.cell_stats as CellStat[]))
    setSummaryRows(new Set(spec.display.summary_rows as SummaryRowStat[]))
    setSummaryCols(new Set(spec.display.summary_cols as SummaryColStat[]))
    setSig(new Set((spec.display.significance ?? []) as SigStat[]))
    setRowGroups(spec.row_groups ?? [])
    setColumnGroups(spec.column_groups ?? [])
    setRowRenames(spec.row_renames ?? {})
    setColRenames(spec.column_renames ?? {})
    setRowHidden(new Set(spec.row_hidden ?? []))
    setColHidden(new Set(spec.column_hidden ?? []))
    setRowRemoved(new Set(spec.row_removed ?? []))
    setColRemoved(new Set(spec.column_removed ?? []))
    setCatRenames(spec.banner_cat_renames ?? {})
    setCatHidden(new Set(spec.banner_cat_hidden ?? []))
    setCatRemoved(new Set(spec.banner_cat_removed ?? []))
    setParentRenames(spec.banner_parent_renames ?? {})
    setParentHidden(new Set(spec.banner_parent_hidden ?? []))
    setParentRemoved(new Set(spec.banner_parent_removed ?? []))
    setRowOrderList(spec.row_order ?? [])
    setColOrderList(spec.column_order ?? [])
    setCorrWith(spec.corr_with ?? '')
    setSelCats(new Set())
    setSelRows(new Set())
    setSelCols(new Set())
    setAnchorRow(null)
    setAnchorCol(null)
    setHeaderEdit(null)
  }

  const selectedNode = selectedId ? findNode(tree, selectedId) : null
  const builderSpec = currentSpec()
  const builderSpecKey = specKey(builderSpec)
  const dirty =
    selectedNode?.spec != null &&
    (builderSpecKey !== specKey(selectedNode.spec) ||
      (titleDraft.trim() || (builderSpec ? specName(builderSpec) : '')) !==
        selectedNode.name)

  const driverNode =
    selectedNode && selectedNode.kind === 'driver' ? selectedNode : null
  const segmentationNode =
    selectedNode && selectedNode.kind === 'segmentation' ? selectedNode : null

  // Folder or multi-selection: the bulk panel edits every table it covers.
  const selectedRoot = treeSel.ids.length === 1 ? findNode(tree, treeSel.ids[0]) : null
  const bulkMode = treeSel.ids.length > 1 || selectedRoot?.kind === 'folder'
  const selAnalyses = selectionAnalyses(tree, treeSel.ids)
  const pickedIds = new Set(treeSel.ids)
  const bulkSpecs = selAnalyses.flatMap((n) =>
    n.kind === 'crosstab' && n.spec ? [{ node: n, spec: n.spec }] : [],
  )

  // Table name from its spec: "Row by Column", or just the row when no column.
  function specName(spec: SavedCrosstabSpec): string {
    const rowLabel = rowLabelFor(encodeRow(spec.row))
    const banner = spec.banner ?? []
    let colLabel: string | null = null
    if (spec.column) colLabel = colLabelFor(spec.column)
    else if (banner.length === 1 && banner[0].question && !banner[0].variables?.length)
      colLabel = colLabelFor(`q:${banner[0].question}`)
    else if (banner.length > 0) colLabel = 'Advanced banner'
    return colLabel ? `${rowLabel} by ${colLabel}` : rowLabel
  }

  function setRowCategory(s: CategorySettings) {
    setRowGroups(s.groups)
    setRowRenames(s.renames)
    setRowHidden(new Set(s.hidden))
    setRowOrderList(s.order)
  }

  function setColumnCategory(s: CategorySettings) {
    setColumnGroups(s.groups)
    setColRenames(s.renames)
    setColHidden(new Set(s.hidden))
    setColOrderList(s.order)
  }

  // Applies queued category edits to every table that uses those variables.
  function flushCategoryEdits() {
    categoryTimerRef.current = null
    const edits = pendingCategoryRef.current
    if (Object.keys(edits).length === 0) return
    pendingCategoryRef.current = {}
    defaultsRef.current = { ...defaultsRef.current, ...edits }
    persistTree(applyCategoryEdits(treeRef.current, edits))
  }

  function scheduleCategoryFlush() {
    if (categoryTimerRef.current) clearTimeout(categoryTimerRef.current)
    categoryTimerRef.current = setTimeout(flushCategoryEdits, 500)
  }

  // Compares the open table's category settings with the last snapshot. A change
  // is an edit, queued to apply to every table that uses the same variable or
  // Pick-Any question on that dimension.
  function trackCategoryEdits(spec: SavedCrosstabSpec, id: string) {
    const rowKey = categoryKeyForRow(spec.row)
    const colKey = categoryKeyForColumn(spec)
    const rowSettings: CategorySettings = {
      groups: rowGroups,
      renames: rowRenames,
      hidden: [...rowHidden],
      order: rowOrderList,
    }
    const colSettings: CategorySettings = {
      groups: columnGroups,
      renames: colRenames,
      hidden: [...colHidden],
      order: colOrderList,
    }
    const rowJson = categoryJson(rowSettings)
    const colJson = categoryJson(colSettings)
    const base = categoryBaseRef.current
    let snapshotRow = rowJson
    let snapshotCol = colJson
    if (base && base.id === id && base.rowKey === rowKey && base.colKey === colKey) {
      const rowChanged = rowKey !== null && rowJson !== base.rowJson
      const colChanged = colKey !== null && colJson !== base.colJson
      const edits: Record<string, CategorySettings> = {}
      if (rowChanged && rowKey) edits[rowKey] = rowSettings
      if (colChanged && colKey && !(rowChanged && colKey === rowKey))
        edits[colKey] = colSettings
      if (Object.keys(edits).length > 0) {
        pendingCategoryRef.current = { ...pendingCategoryRef.current, ...edits }
        scheduleCategoryFlush()
      }
      // The same variable on both axes shares one setting, so mirror it onto both.
      const shared = rowKey !== null && rowKey === colKey ? edits[rowKey] : undefined
      if (shared) {
        setRowCategory(shared)
        setColumnCategory(shared)
        snapshotRow = categoryJson(shared)
        snapshotCol = snapshotRow
      }
    }
    categoryBaseRef.current = {
      id,
      rowKey,
      colKey,
      rowJson: snapshotRow,
      colJson: snapshotCol,
    }
  }

  // Auto-save the open table. A manual title (non-empty titleDraft) is kept
  // as-is; an empty title keeps the name in step with the row and column.
  useEffect(() => {
    if (driverNode || segmentationNode || !builderSpec) return
    lastSpecRef.current = builderSpec
    if (!selectedId) {
      categoryBaseRef.current = null
      return
    }
    trackCategoryEdits(builderSpec, selectedId)
    const manual = titleDraft.trim()
    const name = manual || specName(builderSpec)
    const nameManual = manual !== ''
    const t = setTimeout(() => {
      const node = findNode(treeRef.current, selectedId)
      if (!node) return
      if (
        specKey(node.spec) !== builderSpecKey ||
        node.name !== name ||
        (node.name_manual ?? true) !== nameManual
      )
        persistTree(
          updateNode(treeRef.current, selectedId, {
            spec: builderSpec,
            name,
            name_manual: nameManual,
          }),
        )
    }, 500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [builderSpecKey, titleDraft, selectedId])

  function selectCrosstab(node: CrosstabNode) {
    if (!node.spec) return
    loadSpec(node.spec)
    setSelectedId(node.id)
    // Dynamic tables (name_manual false) keep an empty title so the name follows the spec.
    setTitleDraft(node.name_manual === false ? '' : node.name)
    // New tables should save alongside the one you opened.
    setActiveFolderId(findParentId(tree, node.id, null) ?? null)
  }

  // Click on a tree item: modifiers build the selection; a single selection opens it.
  function onNodeClick(e: ReactMouseEvent, node: CrosstabNode) {
    const next = applyTreeClick(flattenTree(tree, collapsed), treeSel, node.id, {
      toggle: e.metaKey || e.ctrlKey,
      range: e.shiftKey,
    })
    if (next.ids.length === 0) return
    setTreeSel(next)
    setBulkNote(null)
    if (next.ids.length > 1) {
      setSelectedId(null)
      return
    }
    const target = findNode(tree, next.ids[0])
    if (!target) return
    if (target.kind === 'folder') {
      setSelectedId(null)
      setActiveFolderId(target.id)
    } else if (target.kind === 'driver') selectDriver(target)
    else if (target.kind === 'segmentation') selectSegmentation(target)
    else selectCrosstab(target)
  }

  // ----- Bulk edits across the selected tables -----
  const bulkSkipped = selAnalyses.length - bulkSpecs.length

  function isGridRowSpec(spec: SavedCrosstabSpec): boolean {
    if (spec.row.kind !== 'question') return false
    const q = (meta.questions ?? []).find((x) => x.id === spec.row.ref)
    return q?.kind === 'grid'
  }

  // Whether a row/column is numeric per the metadata (approximates the builder's runtime check).
  function rowAllowsNumeric(row: CrosstabRowSpec): boolean {
    if (row.kind === 'total') return true
    if (row.kind === 'variable')
      return varIsNumeric(meta.variables.find((v) => v.name === row.ref))
    return numericGrids.some((q) => q.id === row.ref)
  }
  function colAllowsNumeric(spec: SavedCrosstabSpec): boolean {
    if (!spec.column) return !(spec.banner ?? []).length
    return varIsNumeric(meta.variables.find((v) => v.name === spec.column))
  }

  // Applies one change to every crosstab in the selection, in a single save.
  // `only` limits which tables change; the rest are left as they are.
  function applyBulk(
    change: (spec: SavedCrosstabSpec) => SavedCrosstabSpec,
    only?: (spec: SavedCrosstabSpec) => boolean,
  ): number {
    let next = tree
    let applied = 0
    for (const { node, spec } of bulkSpecs) {
      if (only && !only(spec)) continue
      const updated = change(spec)
      const patch: Partial<CrosstabNode> = { spec: updated }
      // Dynamic names follow the new spec; manually named tables keep theirs.
      if (node.name_manual === false) patch.name = specName(updated)
      next = updateNode(next, node.id, patch)
      applied += 1
    }
    if (applied > 0) persistTree(next)
    return applied
  }

  // Mirrors changeRow: a new row resets its own groups, renames, hidden and order.
  function bulkChangeRow(value: string) {
    const row = decodeRow(value)
    if (!row) return
    const q =
      row.kind === 'question'
        ? (meta.questions ?? []).find((x) => x.id === row.ref)
        : undefined
    const isGrid = q?.kind === 'grid'
    const d = categorySettingsFor(defaultsRef.current, categoryKeyForRow(row))
    applyBulk((spec) => {
      const base: SavedCrosstabSpec = {
        ...spec,
        row,
        row_groups: d.groups,
        row_renames: d.renames,
        row_hidden: d.hidden,
        row_order: d.order,
        corr_with: null,
      }
      if (!isGrid) return base
      return {
        ...base,
        column: null,
        banner: [],
        banner_groups: [],
        display: { ...spec.display, cell_stats: ['row_pct'] },
      }
    })
    setBulkNote(null)
  }

  // Mirrors changeColumn. Grid-row and correlation tables keep their own columns.
  function bulkChangeColumn(value: string) {
    const d = categorySettingsFor(
      defaultsRef.current,
      categoryKeyForColumnValue(value, TOTAL),
    )
    const applied = applyBulk(
      (spec) => {
        const base: SavedCrosstabSpec = {
          ...spec,
          column_groups: d.groups,
          column_renames: d.renames,
          column_hidden: d.hidden,
          column_order: d.order,
        }
        if (value === TOTAL) return { ...base, column: null, banner: [], banner_groups: [] }
        if (value.startsWith('q:'))
          return {
            ...base,
            column: null,
            banner: [{ variables: [], question: value.slice(2) }],
            banner_groups: [],
          }
        return { ...base, column: value, banner: [], banner_groups: [] }
      },
      (spec) => !isGridRowSpec(spec) && !spec.display.cell_stats.includes('correlation'),
    )
    const skipped = bulkSpecs.length - applied
    setBulkNote(
      skipped > 0
        ? `Column set on ${applied} table${applied === 1 ? '' : 's'}; ${skipped} grid-row or correlation table${skipped === 1 ? '' : 's'} kept ${skipped === 1 ? 'its' : 'their'} own columns.`
        : null,
    )
  }

  function bulkSetFilter(id: string) {
    applyBulk((spec) => ({ ...spec, filter_id: id || null }))
  }

  function bulkSetWeight(id: string) {
    applyBulk((spec) => ({ ...spec, weight: id || null }))
  }

  // Tri-state toggle: "all" removes the stat everywhere; otherwise it is added everywhere.
  function bulkStat(group: StatGroup, key: string, state: StatState) {
    const adding = state !== 'all'
    applyBulk((spec) => {
      const cur = new Set<string>(spec.display[group] as string[])
      if (adding) cur.add(key)
      else cur.delete(key)
      const list = BULK_STAT_ORDER[group].filter((k) => cur.has(k))
      return {
        ...spec,
        display: { ...spec.display, [group]: list } as SavedCrosstabSpec['display'],
      }
    })
  }

  function bulkStatState(group: StatGroup, key: string): StatState {
    const count = bulkSpecs.filter(({ spec }) =>
      (spec.display[group] as string[]).includes(key),
    ).length
    return statState(count, bulkSpecs.length)
  }

  function renderBulkStat(
    group: StatGroup,
    key: string,
    label: string,
    disabled: boolean,
  ) {
    const st = bulkStatState(group, key)
    return (
      <label
        key={key}
        className={disabled ? 'ct-check ct-check-disabled' : 'ct-check'}
        title={
          disabled
            ? 'Not available: some tables have a non-numeric row or column.'
            : undefined
        }
      >
        <input
          type="checkbox"
          disabled={disabled}
          checked={st === 'all'}
          ref={(el) => {
            if (el) el.indeterminate = st === 'some'
          }}
          onChange={() => bulkStat(group, key, st)}
        />
        {label}
        {st === 'some' && ' (some tables)'}
      </label>
    )
  }

  function renderBulkPanel() {
    const rowShared = sharedValue(bulkSpecs.map(({ spec }) => encodeRow(spec.row)))
    const colShared = sharedValue(bulkSpecs.map(({ spec }) => colSelValue(spec)))
    const filterShared = sharedValue(bulkSpecs.map(({ spec }) => spec.filter_id ?? ''))
    const weightShared = sharedValue(bulkSpecs.map(({ spec }) => spec.weight ?? ''))
    const rowNumOk = bulkSpecs.every(({ spec }) => rowAllowsNumeric(spec.row))
    const colNumOk = bulkSpecs.every(({ spec }) => colAllowsNumeric(spec))
    const count = bulkSpecs.length
    const heading =
      selectedRoot?.kind === 'folder'
        ? `Folder “${selectedRoot.name}”: ${count} table${count === 1 ? '' : 's'}`
        : `${count} table${count === 1 ? '' : 's'} selected`

    if (count === 0)
      return (
        <div className="ct-main ct-bulk">
          <p className="muted">
            The selection has no crosstabs to edit. Drivers and segmentations are edited one at a time.
          </p>
        </div>
      )

    return (
      <div className="ct-main ct-bulk">
        <div className="ct-builder-head">
          <strong>{heading}</strong>
          <span className="muted">Changes apply to every table listed.</span>
          <span className="spacer" />
          {bulkNote && <span className="muted">{bulkNote}</span>}
        </div>
        {bulkSkipped > 0 && (
          <p className="muted ct-bulk-note">
            {bulkSkipped} driver or segmentation item{bulkSkipped === 1 ? '' : 's'} in the selection{' '}
            {bulkSkipped === 1 ? 'is' : 'are'} skipped by bulk edits.
          </p>
        )}

        <div className="ct-controls">
          <label className="field">
            Row
            <select
              value={rowShared.mixed ? MIXED : (rowShared.value ?? '')}
              onChange={(e) => bulkChangeRow(e.target.value)}
            >
              {rowShared.mixed && <option value={MIXED} disabled>(mixed)</option>}
              <option value="total">Total sample (no row split)</option>
              {rowChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Column
            <select
              value={colShared.mixed ? MIXED : (colShared.value ?? '')}
              onChange={(e) => bulkChangeColumn(e.target.value)}
            >
              {colShared.mixed && <option value={MIXED} disabled>(mixed)</option>}
              {colShared.value === BULK_ADVANCED && (
                <option value={BULK_ADVANCED} disabled>Advanced banner</option>
              )}
              <option value={TOTAL}>Total sample (no column)</option>
              {colChoices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Filter
            <select
              value={filterShared.mixed ? MIXED : (filterShared.value ?? '')}
              onChange={(e) => bulkSetFilter(e.target.value)}
            >
              {filterShared.mixed && <option value={MIXED} disabled>(mixed)</option>}
              <option value="">None (all respondents)</option>
              {meta.filters.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Weight
            <select
              value={weightShared.mixed ? MIXED : (weightShared.value ?? '')}
              onChange={(e) => bulkSetWeight(e.target.value)}
            >
              {weightShared.mixed && <option value={MIXED} disabled>(mixed)</option>}
              <option value="">Unweighted</option>
              {weightVars.map((w) => (
                <option key={w.name} value={w.name}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {colShared.value === BULK_ADVANCED && (
          <p className="ct-bulk-warn">
            Choosing a column here replaces the advanced banner on these tables.
          </p>
        )}

        <div className="ct-stat-groups">
          <fieldset className="ct-stat-group">
            <legend>Cell statistics</legend>
            {CELL_STATS.filter((s) => s.key !== 'correlation').map((s) =>
              renderBulkStat('cell_stats', s.key, s.label, false),
            )}
          </fieldset>
          <fieldset className="ct-stat-group">
            <legend>Summary row</legend>
            {SUMMARY_ROW_STATS.map((s) =>
              renderBulkStat(
                'summary_rows',
                s.key,
                s.label,
                !rowNumOk && NUMERIC_SUMMARY_ROW.has(s.key),
              ),
            )}
          </fieldset>
          <fieldset className="ct-stat-group">
            <legend>Summary column</legend>
            {SUMMARY_COL_STATS.map((s) =>
              renderBulkStat(
                'summary_cols',
                s.key,
                s.label,
                !colNumOk && NUMERIC_SUMMARY_COL.has(s.key),
              ),
            )}
          </fieldset>
        </div>
        <p className="muted ct-bulk-note">
          Significance tests and correlation are set per table, not in bulk.
        </p>
      </div>
    )
  }

  function deleteMessage(nodes: CrosstabNode[]): string {
    if (nodes.length > 1)
      return `Delete ${nodes.length} selected items? Folders delete everything in them. This cannot be undone.`
    const node = nodes[0]
    if (node.kind !== 'folder') return `Delete "${node.name}"? This cannot be undone.`
    const n = countAnalyses(node)
    return `Delete "${node.name}" and everything in it${n > 0 ? ` (${n} table${n === 1 ? '' : 's'})` : ''}? This cannot be undone.`
  }

  function selectDriver(node: CrosstabNode) {
    setSelectedId(node.id)
    setActiveFolderId(findParentId(tree, node.id, null) ?? null)
  }

  function newDriver() {
    const node: CrosstabNode = {
      id: crypto.randomUUID(),
      name: 'Driver analysis',
      kind: 'driver',
      children: [],
      spec: null,
      driver: defaultDriverSpec(),
      version: 1,
    }
    persistTree(insertNode(tree, activeFolderId, node))
    setSelectedId(node.id)
  }

  function saveDriverNode(node: CrosstabNode, name: string, spec: DriverSpec) {
    persistTree(updateNode(tree, node.id, { name, driver: spec }))
  }

  function selectSegmentation(node: CrosstabNode) {
    setSelectedId(node.id)
    setActiveFolderId(findParentId(tree, node.id, null) ?? null)
  }

  function newSegmentation() {
    const node: CrosstabNode = {
      id: crypto.randomUUID(),
      name: 'Segmentation',
      kind: 'segmentation',
      children: [],
      spec: null,
      segmentation: defaultSegmentationSpec(),
      version: 1,
    }
    persistTree(insertNode(tree, activeFolderId, node))
    setSelectedId(node.id)
  }

  function saveSegmentationNode(
    node: CrosstabNode,
    name: string,
    spec: SegmentationSpec,
  ) {
    persistTree(updateNode(tree, node.id, { name, segmentation: spec }))
  }

  function closeTable() {
    setSelectedId(null)
    setTitleDraft('')
    setTreeSel(NO_SELECTION)
  }

  // "+ Table": copy the single selected table (or the last one built, else the
  // default) into the current folder. It gets a dynamic name until renamed.
  function newCrosstab() {
    const single = treeSel.ids.length === 1 ? findNode(tree, treeSel.ids[0]) : null
    const source =
      single?.kind === 'crosstab' && single.spec
        ? single.spec
        : (lastSpecRef.current ?? defaultTableSpec())
    const parent =
      single?.kind === 'crosstab'
        ? (findParentId(tree, single.id, null) ?? null)
        : activeFolderId
    const spec = structuredClone(source)
    const node: CrosstabNode = {
      id: crypto.randomUUID(),
      name: specName(spec),
      kind: 'crosstab',
      children: [],
      spec,
      name_manual: false,
      version: 1,
    }
    persistTree(insertNode(tree, parent, node))
    setTreeSel({ ids: [node.id], anchor: node.id })
    setBulkNote(null)
    setActiveFolderId(parent)
    loadSpec(spec)
    setSelectedId(node.id)
    setTitleDraft('')
  }

  function newFolder() {
    const node: CrosstabNode = {
      id: crypto.randomUUID(),
      name: 'New folder',
      kind: 'folder',
      children: [],
      spec: null,
      version: 1,
    }
    persistTree(insertNode(tree, activeFolderId, node))
    setActiveFolderId(node.id)
    setEditingId(node.id)
    setEditingName(node.name)
  }

  function startRename(node: CrosstabNode) {
    setEditingId(node.id)
    setEditingName(node.name)
  }

  function commitRename() {
    if (editingId && editingName.trim())
      persistTree(updateNode(tree, editingId, { name: editingName.trim() }))
    setEditingId(null)
  }

  function deleteNode(node: CrosstabNode) {
    setPendingDelete([node])
  }

  function deleteSelected() {
    const tops = topLevelSelection(tree, treeSel.ids)
    if (tops.length > 0) setPendingDelete(tops)
  }

  function confirmDeleteNode() {
    if (!pendingDelete) return
    const gone = new Set(flattenTree(pendingDelete, new Set()).map((i) => i.id))
    let next = tree
    for (const node of pendingDelete) next = removeNode(next, node.id)
    persistTree(next)
    if (selectedId && gone.has(selectedId)) {
      setSelectedId(null)
      setTitleDraft('')
    }
    if (activeFolderId && gone.has(activeFolderId)) setActiveFolderId(null)
    const ids = treeSel.ids.filter((id) => !gone.has(id))
    setTreeSel(ids.length ? { ids, anchor: null } : NO_SELECTION)
    setBulkNote(null)
    setPendingDelete(null)
  }

  // All saved crosstab nodes (flattened) that carry a spec.
  function collectCrosstabNodes(nodes: CrosstabNode[]): CrosstabNode[] {
    const out: CrosstabNode[] = []
    for (const node of nodes) {
      if (node.kind === 'crosstab' && node.spec) out.push(node)
      else if (node.kind === 'driver' && node.driver) out.push(node)
      else if (node.kind === 'segmentation' && node.segmentation) out.push(node)
      out.push(...collectCrosstabNodes(node.children))
    }
    return out
  }

  // A saved node becomes a crosstab table or a driver table for export.
  function nodeToTable(n: CrosstabNode): ExportTable {
    if (n.kind === 'driver') return { name: n.name, driver: n.driver }
    if (n.kind === 'segmentation')
      return { name: n.name, segmentation: n.segmentation }
    return { name: n.name, spec: n.spec }
  }

  async function doExport(
    sheets: { name: string; tables: ExportTable[] }[],
  ) {
    if (!sheets.some((s) => s.tables.length > 0)) {
      setTreeError('No tables to export.')
      return
    }
    setExporting(true)
    setTreeError(null)
    try {
      await exportXlsx(meta.id, sheets)
    } catch (err) {
      setTreeError(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  // Group tables into one sheet per folder (plus "Top level"), tree order.
  function sheetsByFolder(include: (id: string) => boolean) {
    const groups = new Map<string, ExportTable[]>()
    const walk = (nodes: CrosstabNode[], folder: string) => {
      for (const n of nodes) {
        if (n.kind === 'folder') walk(n.children, n.name)
        else if (
          (n.spec || n.driver || n.segmentation) &&
          include(n.id)
        ) {
          const arr = groups.get(folder) ?? []
          arr.push(nodeToTable(n))
          groups.set(folder, arr)
        }
      }
    }
    walk(tree, 'Top level')
    return [...groups.entries()].map(([name, tables]) => ({ name, tables }))
  }

  // Turn the chosen scope + layout into the sheet grouping the backend expects.
  function runExport(layout: 'sheets' | 'single' | 'folders') {
    const scope = exportChoice
    setExportChoice(null)
    if (!scope) return
    const chosen = new Set(selAnalyses.map((n) => n.id))
    const include = (id: string) => scope === 'all' || chosen.has(id)
    if (layout === 'folders') {
      doExport(sheetsByFolder(include))
      return
    }
    const tables = collectCrosstabNodes(tree)
      .filter((n) => include(n.id))
      .map(nodeToTable)
    doExport(
      layout === 'single'
        ? [{ name: 'Tables', tables }]
        : tables.map((t) => ({ name: t.name, tables: [t] })),
    )
  }

  function exportAll() {
    setExportChoice('all')
  }

  function exportSelected() {
    setExportChoice('selected')
  }

  function exportCurrent() {
    const spec = currentSpec()
    if (!spec) return
    const name = titleDraft.trim() || specName(spec)
    doExport([{ name, tables: [{ name, spec }] }])
  }

  // Duplicate the top-level selected items beside themselves; the copies become
  // the selection. Dynamic tables keep their name so it keeps tracking the spec.
  function copySelected() {
    const tops = topLevelSelection(tree, treeSel.ids)
    if (tops.length === 0) return
    let next = tree
    const copies: { node: CrosstabNode; parent: string | null }[] = []
    for (const node of tops) {
      const parent = findParentId(next, node.id, null) ?? null
      const copy =
        node.kind === 'folder'
          ? { ...duplicateNode(node, false), name: `${node.name} (copy)` }
          : duplicateNode(node, node.name_manual !== false)
      next = insertNode(next, parent, copy)
      copies.push({ node: copy, parent })
    }
    persistTree(next)
    setBulkNote(null)
    setTreeSel({
      ids: copies.map((c) => c.node.id),
      anchor: copies[copies.length - 1].node.id,
    })
    const only = copies.length === 1 ? copies[0] : null
    if (only && only.node.kind === 'crosstab' && only.node.spec) {
      loadSpec(only.node.spec)
      setSelectedId(only.node.id)
      setTitleDraft(only.node.name_manual === false ? '' : only.node.name)
      setActiveFolderId(only.parent)
    } else {
      setSelectedId(null)
    }
  }

  function rowLabelFor(value: string): string {
    const row = decodeRow(value)
    if (!row) return value
    if (row.kind === 'total') return 'Total sample'
    if (row.kind === 'question')
      return meta.questions.find((q) => q.id === row.ref)?.label ?? row.ref
    return meta.variables.find((v) => v.name === row.ref)?.label ?? row.ref
  }

  function colLabelFor(name: string): string {
    if (name.startsWith('q:')) {
      const id = name.slice(2)
      return (meta.questions ?? []).find((q) => q.id === id)?.label ?? name
    }
    return meta.variables.find((v) => v.name === name)?.label ?? name
  }

  // Removal changes the numbers, so it is part of the fetch key.
  const removedKey = JSON.stringify([
    [...rowRemoved],
    [...colRemoved],
    [...catRemoved],
    [...parentRemoved],
  ])

  useEffect(() => {
    const row = decodeRow(rowValue)
    if (!row || !hasColumn) {
      setResult(null)
      setError(null)
      return
    }
    // Correlating a numeric variable needs a column variable to pair it with.
    if (corrNeedsColumn) {
      setResult(null)
      setError(null)
      return
    }
    let ignore = false
    setLoading(true)
    setError(null)
    const colPay = columnPayload()
    runCrosstab(meta.id, {
      row,
      column: colPay.column,
      banner: colPay.banner,
      bannerGroups: advancedBanner ? bannerGroups : [],
      filterId: filterId || null,
      weight: weightId || null,
      rowGroups,
      columnGroups: advancedBanner ? [] : columnGroups,
      correlation: correlationOn,
      corrWith: corrTarget,
      rowRemoved: [...rowRemoved],
      columnRemoved: [...colRemoved],
      bannerCatRemoved: [...catRemoved],
      bannerParentRemoved: [...parentRemoved],
    })
      .then((res) => {
        if (!ignore) setResult(res)
      })
      .catch((err) => {
        if (!ignore) {
          setResult(null)
          setError(err instanceof Error ? err.message : 'Crosstab failed')
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false)
      })
    return () => {
      ignore = true
    }
  }, [meta.id, rowValue, colValue, bannerKey, bannerGroupsKey, filterId, weightId, rowGroups, columnGroups, correlationOn, corrWith, corrTarget, corrNeedsColumn, removedKey])

  // A new/rebuilt table invalidates any cell selection (indices shift).
  useEffect(() => {
    setSelCells(new Set())
    setCellAnchor(null)
  }, [result])
  // Escape clears the cell selection and closes any open cell menu.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSelCells(new Set())
        setCellAnchor(null)
        setCellMenu(null)
        setSelRows(new Set())
        setSelCols(new Set())
        setSelCats(new Set())
        setAnchorRow(null)
        setAnchorCol(null)
        setMenu(null)
        setAdvMenu(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Clicking outside the table (and not on a context menu) clears the selection.
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const t = e.target as HTMLElement | null
      if (!t || t.closest('table.crosstab') || t.closest('.ct-menu')) return
      setSelCells(new Set())
      setCellAnchor(null)
      setSelRows(new Set())
      setSelCols(new Set())
      setSelCats(new Set())
      setAnchorRow(null)
      setAnchorCol(null)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [])
  // Row/column totals derived from cell counts (used for row %, total %, margins).
  const margins = useMemo(() => {
    if (!result) return null
    const rowTotals = result.cells.map((row) =>
      row.reduce((sum, cell) => sum + cell.count, 0),
    )
    const colTotals = result.columns.map((_c, ci) =>
      result.cells.reduce((sum, row) => sum + row[ci].count, 0),
    )
    // Sum of (value × count) and count of numeric responses, per column.
    const colSums = result.columns.map((_c, ci) =>
      result.cells.reduce((sum, row, ri) => {
        const value = result.row_values[ri]
        return value === null ? sum : sum + value * row[ci].count
      }, 0),
    )
    const colValidCounts = result.columns.map((_c, ci) =>
      result.cells.reduce((sum, row, ri) => {
        const value = result.row_values[ri]
        return value === null ? sum : sum + row[ci].count
      }, 0),
    )
    const hasNumeric = result.row_values.some((v) => v !== null)
    const grandCount = colTotals.reduce((a, b) => a + b, 0)
    const grandSum = colSums.reduce((a, b) => a + b, 0)
    const grandValid = colValidCounts.reduce((a, b) => a + b, 0)
    return {
      rowTotals,
      colTotals,
      colSums,
      colValidCounts,
      hasNumeric,
      grandCount,
      grandSum,
      grandMean: grandValid ? grandSum / grandValid : null,
    }
  }, [result])

  function toggle<T>(setter: (fn: (prev: Set<T>) => Set<T>) => void, key: T) {
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // Correlation is a whole-table mode: turning it on shows r alone (the scale
  // percentages and column-n margin are meaningless against a grid axis);
  // turning it off restores the grid default (Row %).
  function toggleCorrelation() {
    if (cellStats.has('correlation')) {
      setCellStats(new Set<CellStat>([rowGrid ? 'row_pct' : 'col_pct']))
      setSummaryRows(new Set<SummaryRowStat>(['total_count']))
    } else {
      setCellStats(new Set<CellStat>(['correlation']))
      setSummaryRows(new Set<SummaryRowStat>())
    }
  }

  function cond(variable: string, values: string[]): Condition {
    return {
      variable,
      operator: 'in',
      values,
      number: null,
      number2: null,
      connector: 'and',
    }
  }

  // Build the column condition(s) for a cell's column, or null for a Total
  // column, or a string when the column type isn't supported yet.
  function columnConditions(col: CrosstabColumn): Condition[] | null | string {
    // Pick-Any question column: each option maps to its member variable.
    if (!advancedBanner && colValue.startsWith('q:')) {
      const q = multiQuestions.find((x) => x.id === colValue.slice(2))
      const item = q?.items.find((it) => it.label === col.label)
      return item ? [cond(item.column, [col.label])] : null
    }
    const seg = col.seg ?? -1
    if (seg < 0) {
      // Legacy single-column path.
      if (!colValue || colValue === TOTAL) return null
      const grp = columnGroups.find((g) => g.label === col.label)
      return [cond(colValue, grp ? grp.members : [col.label])]
    }
    const segment = bannerSegments[seg]
    if (!segment || segment.variables.length === 0) return null // Total segment
    const rest = (col.group ?? '').split(CATSEP)[1] ?? ''
    if (rest === '__total__') return null
    if (segment.variables.length === 1 || rest === '__var__') {
      const grp = bannerGroups.find((g) => g.seg === seg && g.label === col.label)
      return [cond(segment.variables[0], grp ? grp.members : [col.label])]
    }
    // Nested [parent, child]: parent from top_label, child from leaf label.
    const grp = bannerGroups.find((g) => g.seg === seg && g.label === col.label)
    return [
      cond(segment.variables[0], [col.top_label ?? rest]),
      cond(segment.variables[1], grp ? grp.members : [col.label]),
    ]
  }

  // Cells selected between two body cells, as a rectangle in display order.
  function cellRangeBlock(aKey: string, bKey: string): string[] {
    const [ar, ac] = aKey.split(':').map(Number)
    const [br, bc] = bKey.split(':').map(Number)
    const rp0 = visRowIdx.indexOf(ar)
    const rp1 = visRowIdx.indexOf(br)
    const cp0 = visColIdx.indexOf(ac)
    const cp1 = visColIdx.indexOf(bc)
    if (rp0 < 0 || rp1 < 0 || cp0 < 0 || cp1 < 0) return [bKey]
    const [rlo, rhi] = rp0 < rp1 ? [rp0, rp1] : [rp1, rp0]
    const [clo, chi] = cp0 < cp1 ? [cp0, cp1] : [cp1, cp0]
    const out: string[] = []
    for (let r = rlo; r <= rhi; r++)
      for (let c = clo; c <= chi; c++)
        out.push(`${visRowIdx[r]}:${visColIdx[c]}`)
    return out
  }

  // Keep only one kind of selection active at a time (row/col headers, cells,
  // or banner sub-columns), so they never overlap.
  function keepOnly(kind: 'row' | 'col' | 'cell' | 'cat') {
    if (kind !== 'cell') {
      setSelCells(new Set())
      setCellAnchor(null)
    }
    if (kind !== 'cat') setSelCats(new Set())
    if (kind !== 'row') {
      setSelRows(new Set())
      setAnchorRow(null)
    }
    if (kind !== 'col') {
      setSelCols(new Set())
      setAnchorCol(null)
    }
  }

  function selectBodyCell(ri: number, ci: number, e: ReactMouseEvent) {
    const key = `${ri}:${ci}`
    if (e.shiftKey && cellAnchor && !cellAnchor.startsWith('mean:')) {
      setSelCells(new Set(cellRangeBlock(cellAnchor, key)))
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(selCells)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      setSelCells(next)
      setCellAnchor(key)
    } else {
      setSelCells(new Set([key]))
      setCellAnchor(key)
    }
    keepOnly('cell')
  }

  // Mean summary cells are selectable individually (for the two-mean sig test).
  function selectMeanCell(ci: number, e: ReactMouseEvent) {
    const key = `mean:${ci}`
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(selCells)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      setSelCells(next)
      setCellAnchor(key)
    } else {
      setSelCells(new Set([key]))
      setCellAnchor(key)
    }
    keepOnly('cell')
  }

  // Right-click: a cell outside the selection becomes the whole selection.
  function openCellMenu(ri: number, ci: number, e: ReactMouseEvent) {
    e.preventDefault()
    const key = `${ri}:${ci}`
    if (!selCells.has(key)) {
      setSelCells(new Set([key]))
      setCellAnchor(key)
      keepOnly('cell')
    }
    setCellMenu({ x: e.clientX, y: e.clientY })
  }

  function openMeanMenu(ci: number, e: ReactMouseEvent) {
    e.preventDefault()
    const key = `mean:${ci}`
    if (!selCells.has(key)) {
      setSelCells(new Set([key]))
      setCellAnchor(key)
      keepOnly('cell')
    }
    setCellMenu({ x: e.clientX, y: e.clientY })
  }

  // Conditions describing one body cell (row category AND column), or an error.
  function cellConditionsFor(
    ri: number,
    ci: number,
  ): { conds: Condition[]; label: string } | string {
    if (!result) return 'No table.'
    if (result.row_kind === 'grid') {
      const rowSpec = decodeRow(rowValue)
      const q = (meta.questions ?? []).find((x) => x.id === rowSpec?.ref)
      const item = q?.items[ri]
      if (!item) return 'Cannot build a filter for this grid cell.'
      const scale = result.columns[ci].label
      return {
        conds: [cond(item.column, [scale])],
        label: `${item.label}: ${scale}`,
      }
    }
    if (result.row_kind === 'multi') {
      return 'Creating a filter from a pick-any (multi-response) row isn’t supported yet.'
    }
    const rowSpec = decodeRow(rowValue)
    if (!rowSpec || rowSpec.kind !== 'variable') {
      return 'Creating a filter from this row isn’t supported yet.'
    }
    const rowLabel = result.row_labels[ri]
    const rowGroup = rowGroups.find((g) => g.label === rowLabel)
    const conds: Condition[] = [
      cond(rowSpec.ref, rowGroup ? rowGroup.members : [rowLabel]),
    ]
    const col = result.columns[ci]
    const colConds = columnConditions(col)
    if (typeof colConds === 'string') return colConds
    let colName = ''
    if (colConds) {
      conds.push(...colConds)
      colName =
        colConds.length === 2
          ? ` · ${col.top_label} · ${col.label}`
          : ` · ${col.label}`
    }
    return { conds, label: `${rowLabelFor(rowValue)}: ${rowLabel}${colName}` }
  }

  // OR together the selected body cells (AND within each cell) into one filter.
  function createFilterFromSelection() {
    if (!result) return
    const bodyCells = [...selCells]
      .filter((k) => !k.startsWith('mean:'))
      .map((k) => k.split(':').map(Number) as [number, number])
    if (bodyCells.length === 0) {
      setNotice('Select one or more data cells first.')
      return
    }
    const perCell: { conds: Condition[]; label: string }[] = []
    for (const [ri, ci] of bodyCells) {
      const built = cellConditionsFor(ri, ci)
      if (typeof built === 'string') {
        setNotice(built)
        return
      }
      perCell.push(built)
    }
    const conditions: Condition[] = []
    perCell.forEach((pc, idx) => {
      pc.conds.forEach((c, k) => {
        conditions.push({ ...c, connector: idx > 0 && k === 0 ? 'or' : 'and' })
      })
    })
    const base =
      perCell.length === 1
        ? perCell[0].label
        : `${perCell.length} cells: ${perCell.map((p) => p.label).join(' OR ')}`
    const trimmed = base.length > 80 ? `${base.slice(0, 77)}…` : base
    const existing = new Set(meta.filters.map((f) => f.name))
    let name = trimmed
    let n = 2
    while (existing.has(name)) name = `${trimmed} (${n++})`
    const filter: Filter = {
      id: crypto.randomUUID(),
      name,
      match: 'all',
      conditions,
    }
    saveFilters(meta.id, [...meta.filters, filter])
      .then((next) => {
        onChanged(next)
        setNotice(`Created filter “${name}”.`)
      })
      .catch((err) =>
        setNotice(err instanceof Error ? err.message : 'Could not save filter.'),
      )
  }

  // Combined display text of one selected cell (body or mean), for copying.
  function cellTextAt(key: string): string {
    if (!result || !margins) return ''
    if (key.startsWith('mean:')) {
      const ci = Number(key.slice(5))
      return summaryRowValue('mean', ci)
    }
    const [ri, ci] = key.split(':').map(Number)
    const cell = result.cells[ri]?.[ci]
    if (!cell) return ''
    return cellLines(
      cell.count,
      result.columns[ci].base,
      margins.rowTotals[ri],
      cell.corr,
    )
      .map((l) => l.text)
      .join(' / ')
  }

  // Copy selected values: a rectangle as a tab/newline grid, else a list.
  function copyCells() {
    const keys = [...selCells]
    if (keys.length === 0) return
    const body = keys
      .filter((k) => !k.startsWith('mean:'))
      .map((k) => k.split(':').map(Number) as [number, number])
    let text: string
    if (body.length) {
      const rows = [...new Set(body.map(([r]) => r))].sort(
        (a, b) => visRowIdx.indexOf(a) - visRowIdx.indexOf(b),
      )
      const cols = [...new Set(body.map(([, c]) => c))].sort(
        (a, b) => visColIdx.indexOf(a) - visColIdx.indexOf(b),
      )
      const picked = new Set(body.map(([r, c]) => `${r}:${c}`))
      text = rows
        .map((r) =>
          cols
            .map((c) => (picked.has(`${r}:${c}`) ? cellTextAt(`${r}:${c}`) : ''))
            .join('\t'),
        )
        .join('\n')
    } else {
      text = keys.map((k) => cellTextAt(k)).join('\n')
    }
    navigator.clipboard
      .writeText(text)
      .then(() =>
        setNotice(`Copied ${keys.length} cell${keys.length === 1 ? '' : 's'}.`),
      )
      .catch(() => setNotice('Could not copy to the clipboard.'))
  }

  // Per-column mean, sample variance, and (effective) n from the frequency table.
  function columnMeanStats(
    ci: number,
  ): { mean: number; variance: number; n: number } | null {
    if (!result) return null
    let sw = 0
    let swx = 0
    let swx2 = 0
    for (let ri = 0; ri < result.row_values.length; ri++) {
      const v = result.row_values[ri]
      if (v == null) continue
      const f = result.cells[ri][ci].count
      sw += f
      swx += f * v
      swx2 += f * v * v
    }
    if (sw <= 0) return null
    const mean = swx / sw
    const popVar = Math.max(0, swx2 / sw - mean * mean)
    const col = result.columns[ci]
    const n = result.weighted
      ? col.base
        ? (col.eff_base ?? col.base) * (sw / col.base)
        : 0
      : sw
    if (n <= 1) return null
    return { mean, variance: (popVar * n) / (n - 1), n }
  }

  const netOverlap = (ci: number) =>
    !!result &&
    columnGroups.some(
      (g) => g.mode === 'net' && g.label === result.columns[ci].label,
    )

  // Compare the two selected cells; two %s → proportion test, two Means → mean
  // test. Result (or an error) is shown in a popup.
  function runCellSigTest() {
    if (!result || selCells.size !== 2) return
    const [ka, kb] = [...selCells]
    const fail = (error: string) => setSigTest({ error })
    const isMean = (k: string) => k.startsWith('mean:')

    if (isMean(ka) !== isMean(kb)) {
      fail(
        'A significance test could not be conducted — select two cells of the same kind (two percentages, or two Means).',
      )
      return
    }

    if (isMean(ka)) {
      const ca = Number(ka.slice(5))
      const cb = Number(kb.slice(5))
      if (netOverlap(ca) || netOverlap(cb)) {
        fail(
          'A significance test could not be conducted between these cells — NET columns overlap other columns, so the samples are not independent.',
        )
        return
      }
      const a = columnMeanStats(ca)
      const b = columnMeanStats(cb)
      if (!a || !b) {
        fail('A significance test could not be conducted between these means.')
        return
      }
      const se = Math.sqrt(a.variance / a.n + b.variance / b.n)
      if (!(se > 0)) {
        fail('A significance test could not be conducted between these means.')
        return
      }
      const z = (a.mean - b.mean) / se
      setSigTest({
        kind: 'mean',
        labelA: `Mean · ${dispCol(result.columns[ca].label)}`,
        labelB: `Mean · ${dispCol(result.columns[cb].label)}`,
        valueA: a.mean,
        valueB: b.mean,
        nA: a.n,
        nB: b.n,
        z,
        p: 2 * (1 - normalCdf(Math.abs(z))),
        significant: Math.abs(z) >= Z_CRIT_95,
      })
      return
    }

    const [ra, ca] = ka.split(':').map(Number)
    const [rb, cb] = kb.split(':').map(Number)
    if (ca === cb) {
      fail(
        'A significance test could not be conducted between these cells — they are in the same column, so their bases are not independent.',
      )
      return
    }
    if (netOverlap(ca) || netOverlap(cb)) {
      fail(
        'A significance test could not be conducted between these cells — NET columns overlap other columns, so the samples are not independent.',
      )
      return
    }
    const cellA = result.cells[ra][ca]
    const cellB = result.cells[rb][cb]
    const colA = result.columns[ca]
    const colB = result.columns[cb]
    if (cellA.column_pct == null || cellB.column_pct == null) {
      fail('A significance test could not be conducted between these cells.')
      return
    }
    const nA = result.weighted ? colA.eff_base ?? colA.base : colA.base
    const nB = result.weighted ? colB.eff_base ?? colB.base : colB.base
    const z = twoPropZ(cellA.column_pct / 100, nA, cellB.column_pct / 100, nB)
    if (z == null) {
      fail('A significance test could not be conducted between these cells.')
      return
    }
    setSigTest({
      kind: 'proportion',
      labelA: `${dispRow(result.row_labels[ra])} · ${dispCol(colA.label)}`,
      labelB: `${dispRow(result.row_labels[rb])} · ${dispCol(colB.label)}`,
      valueA: cellA.column_pct,
      valueB: cellB.column_pct,
      nA,
      nB,
      z,
      p: 2 * (1 - normalCdf(Math.abs(z))),
      significant: Math.abs(z) >= Z_CRIT_95,
    })
  }

  // Ordered list of cell-stat lines to render inside one cell.
  function cellLines(
    count: number,
    colBase: number,
    rowTotal: number,
    corr?: number | null,
  ) {
    const lines: { key: CellStat; label: string; text: string }[] = []
    for (const stat of CELL_STATS) {
      if (!cellStats.has(stat.key)) continue
      let text = ''
      if (stat.key === 'count') text = fmtCount(count)
      else if (stat.key === 'col_pct')
        text = fmtPct(colBase ? (count / colBase) * 100 : null)
      else if (stat.key === 'row_pct')
        text = fmtPct(rowTotal ? (count / rowTotal) * 100 : null)
      else if (stat.key === 'total_pct')
        text = fmtPct(
          result && result.total_base
            ? (count / result.total_base) * 100
            : null,
        )
      else if (stat.key === 'correlation')
        text = corr == null ? '–' : corr.toFixed(2)
      lines.push({ key: stat.key, label: stat.label, text })
    }
    return lines
  }

  // Value of a summary-row statistic for one banner column.
  function summaryRowValue(key: SummaryRowStat, ci: number): string {
    if (!margins || !result) return ''
    if (key === 'base_n') return fmtCount(result.columns[ci].base)
    if (key === 'eff_n') {
      const eff = result.columns[ci].eff_base
      return fmtCount(eff ?? result.columns[ci].base)
    }
    if (key === 'total_count') return fmtCount(margins.colTotals[ci])
    if (key === 'total_sum') return fmtNumber(margins.colSums[ci])
    const valid = margins.colValidCounts[ci]
    return fmtNumber(valid ? margins.colSums[ci] / valid : null)
  }

  // Overall value of a summary-row statistic (shown in the summary column).
  function summaryRowCorner(key: SummaryRowStat): string {
    if (!margins || !result) return ''
    if (key === 'base_n') return fmtCount(result.total_base)
    if (key === 'eff_n') return fmtCount(result.total_eff_base ?? result.total_base)
    if (key === 'total_count') return fmtCount(margins.grandCount)
    if (key === 'total_sum') return fmtNumber(margins.grandSum)
    return fmtNumber(margins.grandMean)
  }

  // Value of a summary-column statistic for one row (aggregated across columns).
  function summaryColValue(key: SummaryColStat, ri: number): string {
    if (!margins || !result) return ''
    if (key === 'row_n')
      return fmtCount(result.row_count?.[ri] ?? margins.rowTotals[ri])
    if (key === 'base_n')
      return fmtCount(result.row_base?.[ri] ?? margins.rowTotals[ri])
    if (key === 'eff_n')
      return fmtCount(
        result.row_eff_base?.[ri] ??
          result.row_base?.[ri] ??
          margins.rowTotals[ri],
      )
    // Total Sum / Mean use the columns' numeric values.
    const cv = result.col_values ?? []
    let sum = 0
    let n = 0
    for (let ci = 0; ci < result.columns.length; ci++) {
      const v = cv[ci]
      if (v == null) continue
      const count = result.cells[ri][ci].count
      sum += v * count
      n += count
    }
    if (key === 'total_sum') return fmtNumber(sum)
    return fmtNumber(n ? sum / n : null)
  }

  const numericOk = margins ? margins.hasNumeric : true
  const colNumericOk = !!result?.col_values?.some((v) => v != null)
  const activeSummaryRows = SUMMARY_ROW_STATS.filter(
    (s) => summaryRows.has(s.key) && (numericOk || !NUMERIC_SUMMARY_ROW.has(s.key)),
  )
  const activeSummaryCols = SUMMARY_COL_STATS.filter(
    (s) =>
      summaryCols.has(s.key) && (colNumericOk || !NUMERIC_SUMMARY_COL.has(s.key)),
  )
  const cellStatLabels = CELL_STATS.filter((s) => cellStats.has(s.key)).map(
    (s) => s.label,
  )
  const lettersOn = sig.has('letters')
  const arrowsOn = sig.has('arrows')
  const sigOn = (lettersOn || arrowsOn) && !!result && result.columns.length >= 2
  const rowGroupLabels = new Set(rowGroups.map((g) => g.label))
  const colGroupLabels = new Set(columnGroups.map((g) => g.label))
  // Display order of base categories, used to keep group labels readable.
  const rowOrder = new Map<string, number>()
  const colOrder = new Map<string, number>()
  if (result) {
    let i = 0
    for (const l of result.row_labels)
      if (!rowGroupLabels.has(l)) rowOrder.set(l, i++)
    let j = 0
    for (const c of result.columns)
      if (!colGroupLabels.has(c.label)) colOrder.set(c.label, j++)
  }
  // Apply the user's display reorder (labels not listed keep natural order).
  function orderRank(list: string[], label: string): number {
    const i = list.indexOf(label)
    return i < 0 ? Infinity : i
  }
  function orderRows(idx: number[]): number[] {
    if (!result || rowOrderList.length === 0) return idx
    const nat = new Map(idx.map((v, i) => [v, i]))
    return [...idx].sort((a, b) => {
      const ra = orderRank(rowOrderList, result!.row_labels[a])
      const rb = orderRank(rowOrderList, result!.row_labels[b])
      if (ra !== rb) return ra - rb
      return nat.get(a)! - nat.get(b)!
    })
  }
  function orderColumns(idx: number[]): number[] {
    if (!result || colOrderList.length === 0) return idx
    // Reorder leaves only within contiguous runs sharing a banner group.
    const runs: number[][] = []
    for (const ci of idx) {
      const g = result!.columns[ci].group ?? ''
      const last = runs[runs.length - 1]
      if (last && (result!.columns[last[0]].group ?? '') === g) last.push(ci)
      else runs.push([ci])
    }
    const out: number[] = []
    for (const run of runs) {
      const nat = new Map(run.map((v, i) => [v, i]))
      run.sort((a, b) => {
        const ra = orderRank(colOrderList, result!.columns[a].label)
        const rb = orderRank(colOrderList, result!.columns[b].label)
        if (ra !== rb) return ra - rb
        return nat.get(a)! - nat.get(b)!
      })
      out.push(...run)
    }
    return out
  }
  // Visible (not hidden) row/column indices into the result.
  const visColIdx = result
    ? orderColumns(
        result.columns
          .map((_c, i) => i)
          .filter((i) => {
            const c = result.columns[i]
            if (advancedBanner)
              return !catHidden.has(catKey(c)) && !parentHidden.has(c.group ?? '')
            return !colHidden.has(c.label)
          }),
      )
    : []
  const visRowIdx = result
    ? orderRows(
        result.row_labels
          .map((_l, i) => i)
          .filter((i) => !rowHidden.has(result.row_labels[i])),
      )
    : []
  const hiddenRowList = result
    ? result.row_labels.filter((l) => rowHidden.has(l))
    : []
  const hiddenColList = result
    ? result.columns.map((c) => c.label).filter((l) => colHidden.has(l))
    : []
  // Hidden sub-columns / parents (advanced banner mode).
  const hiddenCatList = [...catHidden].map((k) => ({
    key: k,
    label: k.split(CATSEP).slice(1).join(CATSEP),
  }))
  const hiddenParentList = result
    ? [...parentHidden].map((g) => ({
        group: g,
        label: result.columns.find((c) => (c.group ?? '') === g)?.top_label ?? g,
      }))
    : []

  // Two-level banner → render a spanning top header row. Top spans group
  // contiguous visible columns that share a banner sub-group.
  const twoLevel = !!result && result.columns.some((c) => c.top_label)
  const topSpans: { key: string; label: string; count: number; group: string }[] = []
  if (result && twoLevel) {
    for (const ci of visColIdx) {
      const c = result.columns[ci]
      const gid = c.group ?? ''
      const last = topSpans[topSpans.length - 1]
      if (last && last.key === gid) last.count += 1
      else topSpans.push({ key: gid, label: dispTop(c), count: 1, group: gid })
    }
  }

  function toggleCollapse(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function startResize(e: ReactMouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const startW = sidebarWidth
    function onMove(ev: MouseEvent) {
      setSidebarWidth(Math.min(480, Math.max(160, startW + (ev.clientX - startX))))
    }
    function onUp() {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  // Swap the row and column. Works for plain variables and the Total sample on
  // either axis (a grouped/Pick-any row can't move to the column banner).
  const canSwap = (() => {
    const row = decodeRow(rowValue)
    if (advancedBanner || !row || !colValue || colValue.startsWith('q:'))
      return false
    const rowOk = row.kind === 'variable' || row.kind === 'total'
    const rowIsVar = row.kind === 'variable'
    const colIsVar = colValue !== TOTAL
    // At least one side must be a real variable for the swap to mean anything.
    return rowOk && (rowIsVar || colIsVar)
  })()

  function swapRowColumn() {
    const row = decodeRow(rowValue)
    if (!canSwap || !row) return
    setRowValue(colValue === TOTAL ? 'total' : `v:${colValue}`)
    setColValue(row.kind === 'total' ? TOTAL : row.ref)
    // The variables trade places, so their groupings/overrides follow.
    setRowGroups(columnGroups)
    setColumnGroups(rowGroups)
    setRowRenames(colRenames)
    setColRenames(rowRenames)
    setRowHidden(colHidden)
    setColHidden(rowHidden)
    setRowRemoved(colRemoved)
    setColRemoved(rowRemoved)
    setRowOrderList(colOrderList)
    setColOrderList(rowOrderList)
    setSelRows(new Set())
    setSelCols(new Set())
  }

  // Changing a variable invalidates that dimension's groupings.
  function changeRow(value: string) {
    setRowValue(value)
    const r = decodeRow(value)
    // A new variable starts from its shared category settings, if it has any.
    setRowCategory(categorySettingsFor(defaultsRef.current, r ? categoryKeyForRow(r) : null))
    setSelRows(new Set())
    setAnchorRow(null)
    setCorrWith('')
    // A grid row owns the column axis (its scale): clear banner, default to Row %.
    const q =
      r?.kind === 'question'
        ? (meta.questions ?? []).find((x) => x.id === r.ref)
        : undefined
    if (q?.kind === 'grid') {
      setBannerSegments([])
      setBannerGroups([])
      setColValue(TOTAL)
      setCellStats(new Set<CellStat>(['row_pct']))
    }
  }

  function changeColumn(value: string) {
    setColValue(value)
    setColumnCategory(
      categorySettingsFor(defaultsRef.current, categoryKeyForColumnValue(value, TOTAL)),
    )
    setSelCols(new Set())
    setAnchorCol(null)
  }

  // Set a banner segment's primary (level 0) or nested (level 1) variable.
  function setSegmentVar(si: number, level: 0 | 1, value: string) {
    setBannerSegments((prev) =>
      prev.map((seg, i) => {
        if (i !== si) return seg
        if (level === 0) {
          if (!value) return { variables: [] }
          // A pick-any question fills the segment with its options (no nesting).
          if (value.startsWith('q:')) return { variables: [], question: value.slice(2) }
          const nested = seg.variables[1]
          return {
            variables: nested && nested !== value ? [value, nested] : [value],
          }
        }
        const primary = seg.variables[0]
        if (!primary) return seg
        return { variables: value ? [primary, value] : [primary] }
      }),
    )
  }

  function removeSegment(si: number) {
    setBannerSegments((prev) => prev.filter((_, i) => i !== si))
  }

  // --- Sub-column (advanced banner) helpers, keyed by segment + category ---
  function catKey(c: CrosstabColumn) {
    return `${c.seg ?? -1}${CATSEP}${c.label}`
  }
  function dispLeaf(c: CrosstabColumn) {
    return catRenames[catKey(c)] ?? c.label
  }
  function dispTop(c: CrosstabColumn) {
    return parentRenames[c.group ?? ''] ?? c.top_label ?? ''
  }
  function bannerGroupOf(c: CrosstabColumn) {
    return bannerGroups.find((g) => g.seg === (c.seg ?? -1) && g.label === c.label)
  }

  function toggleCat(key: string, additive: boolean) {
    keepOnly('cat')
    setSelCats((prev) => {
      const next = additive ? new Set(prev) : new Set<string>()
      if (prev.has(key) && additive) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function uniqueBannerLabel(base: string, seg: number): string {
    const labels = new Set(
      bannerGroups.filter((g) => g.seg === seg).map((g) => g.label),
    )
    if (!labels.has(base)) return base
    let n = 2
    while (labels.has(`${base} ${n}`)) n += 1
    return `${base} ${n}`
  }

  // Merge or NET the selected leaf categories (must all be in one segment).
  function makeBannerGroup(mode: 'net' | 'merge') {
    const keys = [...selCats]
    if (keys.length < 2) return
    const segs = new Set(keys.map((k) => Number(k.split(CATSEP)[0])))
    if (segs.size !== 1) return
    const seg = [...segs][0]
    const members = keys.map((k) => k.split(CATSEP).slice(1).join(CATSEP))
    const label = uniqueBannerLabel(
      mode === 'net' ? 'NET' : members.join(' / '),
      seg,
    )
    setBannerGroups([
      ...bannerGroups,
      { id: crypto.randomUUID(), seg, label, members, mode },
    ])
    setSelCats(new Set())
  }

  // Merge a dragged banner sub-column onto another, within the same segment.
  function bannerMerge(seg: number, srcLabel: string, target: CrosstabColumn) {
    if (seg !== (target.seg ?? -1) || srcLabel === target.label) return
    const sg = bannerGroups.find((g) => g.seg === seg && g.label === srcLabel)
    const tg = bannerGroups.find((g) => g.seg === seg && g.label === target.label)
    const srcMembers = sg ? sg.members : [srcLabel]
    const tgtMembers = tg ? tg.members : [target.label]
    const members = Array.from(new Set([...tgtMembers, ...srcMembers]))
    const relabel = (mode: 'net' | 'merge', current: string) =>
      mode === 'net' ? current : members.join(' / ')
    if (!sg && !tg) {
      const label = uniqueBannerLabel(members.join(' / '), seg)
      setBannerGroups([
        ...bannerGroups,
        { id: crypto.randomUUID(), seg, label, members, mode: 'merge' },
      ])
    } else if (tg && !sg) {
      setBannerGroups(
        bannerGroups.map((g) =>
          g.id === tg.id ? { ...g, members, label: relabel(g.mode, g.label) } : g,
        ),
      )
    } else if (sg && !tg) {
      setBannerGroups(
        bannerGroups.map((g) =>
          g.id === sg.id ? { ...g, members, label: relabel(g.mode, g.label) } : g,
        ),
      )
    } else if (sg && tg && sg.id !== tg.id) {
      // Combine both groups into the target, drop the source group.
      setBannerGroups(
        bannerGroups
          .filter((g) => g.id !== sg.id)
          .map((g) =>
            g.id === tg.id ? { ...g, members, label: relabel(g.mode, g.label) } : g,
          ),
      )
    }
    setSelCats(new Set())
  }

  function ungroupBanner(seg: number, label: string) {
    setBannerGroups((prev) =>
      prev.filter((g) => !(g.seg === seg && g.label === label)),
    )
  }

  function toggleBannerMode(seg: number, label: string) {
    setBannerGroups((prev) =>
      prev.map((g) => {
        if (g.seg !== seg || g.label !== label) return g
        const mode = g.mode === 'net' ? 'merge' : 'net'
        return { ...g, mode, label: mode === 'net' ? 'NET' : g.members.join(' / ') }
      }),
    )
  }

  function hideCat(key: string) {
    setCatHidden((prev) => new Set(prev).add(key))
  }
  function hideParent(group: string) {
    setParentHidden((prev) => new Set(prev).add(group))
  }
  // Remove = hide + rebase out of the bases.
  function removeCat(key: string) {
    setCatHidden((prev) => new Set(prev).add(key))
    setCatRemoved((prev) => new Set(prev).add(key))
  }
  function removeParent(group: string) {
    setParentHidden((prev) => new Set(prev).add(group))
    setParentRemoved((prev) => new Set(prev).add(group))
  }
  function unhideCat(key: string) {
    setCatHidden((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
    setCatRemoved((prev) => {
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  }
  function unhideParent(group: string) {
    setParentHidden((prev) => {
      const next = new Set(prev)
      next.delete(group)
      return next
    })
    setParentRemoved((prev) => {
      const next = new Set(prev)
      next.delete(group)
      return next
    })
  }
  function removeCats(keys: string[]) {
    setCatHidden((prev) => new Set([...prev, ...keys]))
    setCatRemoved((prev) => new Set([...prev, ...keys]))
  }
  function unhideCats(keys: string[]) {
    const drop = (prev: Set<string>) => {
      const next = new Set(prev)
      keys.forEach((k) => next.delete(k))
      return next
    }
    setCatHidden(drop)
    setCatRemoved(drop)
  }
  function unhideAllBanner() {
    setCatHidden(new Set())
    setCatRemoved(new Set())
    setParentHidden(new Set())
    setParentRemoved(new Set())
  }

  function startAdvEdit(kind: 'leaf' | 'parent', key: string, current: string) {
    setAdvEdit({ kind, key })
    setAdvDraft(current)
  }
  function commitAdvEdit() {
    if (!advEdit) return
    const draft = advDraft.trim()
    const setter = advEdit.kind === 'leaf' ? setCatRenames : setParentRenames
    setter((prev) => {
      const next = { ...prev }
      if (!draft) delete next[advEdit.key]
      else next[advEdit.key] = draft
      return next
    })
    setAdvEdit(null)
  }

  function uniqueGroupLabel(base: string, existing: CrosstabGroup[]): string {
    const labels = new Set(existing.map((g) => g.label))
    if (!labels.has(base)) return base
    let n = 2
    while (labels.has(`${base} ${n}`)) n += 1
    return `${base} ${n}`
  }

  function autoLabel(
    members: string[],
    mode: 'net' | 'merge',
    order: Map<string, number>,
  ): string {
    if (mode === 'net') return 'NET'
    return [...members]
      .sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9))
      .join(' / ')
  }

  // Add a category to a group, refreshing an auto-generated (not renamed) label.
  function withMember(
    g: CrosstabGroup,
    member: string,
    order: Map<string, number>,
  ): CrosstabGroup {
    if (g.members.includes(member)) return g
    const members = [...g.members, member]
    const wasAuto = g.label === autoLabel(g.members, g.mode, order)
    return { ...g, members, label: wasAuto ? autoLabel(members, g.mode, order) : g.label }
  }

  // Drop the dragged header `source` onto `target` within one dimension.
  function applyDrop(dim: 'row' | 'col', source: string, target: string) {
    if (source === target) return
    const groups = dim === 'row' ? rowGroups : columnGroups
    const setGroups = dim === 'row' ? setRowGroups : setColumnGroups
    // Dragging a member of a multi-selection merges the whole selection.
    const sel = dim === 'row' ? selRows : selCols
    if (sel.size >= 2 && sel.has(source)) {
      createGroupFromMembers(dim, [...sel, target], 'merge')
      return
    }
    const order = dim === 'row' ? rowOrder : colOrder
    const sg = groups.find((g) => g.label === source)
    const tg = groups.find((g) => g.label === target)
    if (!sg && !tg) {
      const members = [source, target].sort(
        (a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9),
      )
      const label = uniqueGroupLabel(autoLabel(members, 'merge', order), groups)
      setGroups([
        ...groups,
        { id: crypto.randomUUID(), label, members, mode: 'merge' },
      ])
    } else if (sg && !tg) {
      setGroups(groups.map((g) => (g.id === sg.id ? withMember(g, target, order) : g)))
    } else if (!sg && tg) {
      setGroups(groups.map((g) => (g.id === tg.id ? withMember(g, source, order) : g)))
    } else if (sg && tg && sg.id !== tg.id) {
      const members = Array.from(new Set([...sg.members, ...tg.members]))
      const wasAuto = sg.label === autoLabel(sg.members, sg.mode, order)
      setGroups(
        groups
          .filter((g) => g.id !== tg.id)
          .map((g) =>
            g.id === sg.id
              ? {
                  ...g,
                  members,
                  label: wasAuto ? autoLabel(members, g.mode, order) : g.label,
                }
              : g,
          ),
      )
    }
  }

  function startDrag(
    e: ReactDragEvent,
    dim: 'row' | 'col',
    label: string,
    seg?: number,
  ) {
    e.dataTransfer.setData('text/plain', JSON.stringify({ dim, label, seg }))
    e.dataTransfer.effectAllowed = 'move'
  }

  // Which third of a header the pointer is over: edges reorder, centre groups.
  function headerDropMode(
    e: ReactDragEvent,
    orient: 'h' | 'v',
    allowGroup: boolean,
  ): 'before' | 'after' | 'group' {
    const r = e.currentTarget.getBoundingClientRect()
    const f =
      orient === 'h'
        ? (e.clientX - r.left) / r.width
        : (e.clientY - r.top) / r.height
    if (!allowGroup) return f < 0.5 ? 'before' : 'after'
    if (f < 0.34) return 'before'
    if (f > 0.66) return 'after'
    return 'group'
  }

  function dropClass(key: string): string {
    if (!dropTarget || dropTarget.key !== key) return ''
    if (dropTarget.mode === 'group') return ' ct-drop'
    return dropTarget.mode === 'before' ? ' ct-drop-before' : ' ct-drop-after'
  }

  function onHeaderDragOver(
    e: ReactDragEvent,
    key: string,
    orient: 'h' | 'v',
    allowGroup: boolean,
  ) {
    e.preventDefault()
    const mode = headerDropMode(e, orient, allowGroup)
    setDropTarget((t) =>
      t && t.key === key && t.mode === mode ? t : { key, mode },
    )
  }

  function onHeaderDragLeave(key: string) {
    setDropTarget((t) => (t && t.key === key ? null : t))
  }

  function onHeaderDrop(
    e: ReactDragEvent,
    dim: 'row' | 'col',
    targetIdx: number,
    orient: 'h' | 'v',
    allowGroup: boolean,
  ) {
    e.preventDefault()
    setDropTarget(null)
    if (!result) return
    let data: { dim: string; label: string; seg?: number } | null = null
    try {
      data = JSON.parse(e.dataTransfer.getData('text/plain'))
    } catch {
      return
    }
    if (!data || data.dim !== dim) return
    const mode = headerDropMode(e, orient, allowGroup)
    if (mode === 'group') {
      // Advanced banner sub-columns merge into a banner group, not a legacy one.
      if (dim === 'col' && advancedBanner) {
        const target = result.columns[targetIdx]
        bannerMerge(data.seg ?? (target.seg ?? -1), data.label, target)
        return
      }
      const targetLabel =
        dim === 'row'
          ? result.row_labels[targetIdx]
          : result.columns[targetIdx].label
      applyDrop(dim, data.label, targetLabel)
      return
    }
    if (dim === 'row') reorderRow(data.label, result.row_labels[targetIdx], mode)
    else reorderCol(data.label, targetIdx, mode)
  }

  // Move a row label before/after another in the display order.
  function reorderRow(source: string, target: string, pos: 'before' | 'after') {
    if (!result || source === target) return
    const nat = new Map(result.row_labels.map((l, i) => [l, i]))
    const cur = [...result.row_labels].sort((a, b) => {
      const ra = orderRank(rowOrderList, a)
      const rb = orderRank(rowOrderList, b)
      if (ra !== rb) return ra - rb
      return nat.get(a)! - nat.get(b)!
    })
    const without = cur.filter((l) => l !== source)
    const ti = without.indexOf(target)
    if (ti < 0) return
    without.splice(pos === 'before' ? ti : ti + 1, 0, source)
    setRowOrderList(without)
  }

  // Move a column leaf before/after another within its banner parent/segment.
  function reorderCol(source: string, targetIdx: number, pos: 'before' | 'after') {
    if (!result) return
    const g = result.columns[targetIdx].group ?? ''
    const target = result.columns[targetIdx].label
    if (source === target) return
    const runLabels = visColIdx
      .filter((ci) => (result!.columns[ci].group ?? '') === g)
      .map((ci) => result!.columns[ci].label)
    if (!runLabels.includes(source)) return // within-parent only
    const without = runLabels.filter((l) => l !== source)
    const ti = without.indexOf(target)
    if (ti < 0) return
    without.splice(pos === 'before' ? ti : ti + 1, 0, source)
    const runSet = new Set(runLabels)
    const others = colOrderList.filter((l) => !runSet.has(l))
    setColOrderList([...others, ...without])
  }

  function ungroup(dim: 'row' | 'col', label: string) {
    if (dim === 'row') setRowGroups(rowGroups.filter((g) => g.label !== label))
    else setColumnGroups(columnGroups.filter((g) => g.label !== label))
  }

  function toggleGroupMode(dim: 'row' | 'col', label: string) {
    const groups = dim === 'row' ? rowGroups : columnGroups
    const setGroups = dim === 'row' ? setRowGroups : setColumnGroups
    const selected = groups.find((group) => group.label === label)
    if (selected?.mode === 'net') {
      setGroups(convertNetToMerge(groups, selected))
      return
    }
    const order = dim === 'row' ? rowOrder : colOrder
    const flip = (g: CrosstabGroup): CrosstabGroup => {
      if (g.label !== label) return g
      const mode = g.mode === 'net' ? 'merge' : 'net'
      const wasAuto = g.label === autoLabel(g.members, g.mode, order)
      return { ...g, mode, label: wasAuto ? autoLabel(g.members, mode, order) : g.label }
    }
    setGroups(groups.map(flip))
  }

  function dispRow(l: string): string {
    return rowRenames[l] ?? l
  }
  function dispCol(l: string): string {
    return colRenames[l] ?? l
  }

  // Header click selection: shift = range from anchor, cmd/ctrl = toggle.
  function selectHeader(
    dim: 'row' | 'col',
    label: string,
    e: ReactMouseEvent,
  ) {
    const sel = dim === 'row' ? selRows : selCols
    const setSel = dim === 'row' ? setSelRows : setSelCols
    const anchor = dim === 'row' ? anchorRow : anchorCol
    const setAnchor = dim === 'row' ? setAnchorRow : setAnchorCol
    const labels = dim === 'row'
      ? visRowIdx.map((i) => result!.row_labels[i])
      : visColIdx.map((i) => result!.columns[i].label)
    const order = new Map(labels.map((item, index) => [item, index]))
    if (e.shiftKey && anchor && order.has(anchor) && order.has(label)) {
      const a = order.get(anchor) as number
      const b = order.get(label) as number
      const [lo, hi] = a < b ? [a, b] : [b, a]
      const next = new Set(sel)
      for (const [l, i] of order) if (i >= lo && i <= hi) next.add(l)
      setSel(next)
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(sel)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      setSel(next)
      setAnchor(label)
    } else {
      setSel(new Set([label]))
      setAnchor(label)
    }
    keepOnly(dim)
  }

  function clearSel(dim: 'row' | 'col') {
    if (dim === 'row') {
      setSelRows(new Set())
      setAnchorRow(null)
    } else {
      setSelCols(new Set())
      setAnchorCol(null)
    }
  }

  function createGroupFromMembers(
    dim: 'row' | 'col',
    members: string[],
    mode: 'net' | 'merge',
  ) {
    if (members.length < 2) return
    const groups = dim === 'row' ? rowGroups : columnGroups
    const setGroups = dim === 'row' ? setRowGroups : setColumnGroups
    const labels = dim === 'row'
      ? visRowIdx.map((i) => result!.row_labels[i])
      : visColIdx.map((i) => result!.columns[i].label)
    const order = new Map(labels.map((item, index) => [item, index]))
    const ordered = [...new Set(members)].sort(
      (a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9),
    )
    setGroups(groupSelectedHeaders(groups, ordered, mode, crypto.randomUUID()))
    clearSel(dim)
  }

  function mergeSelected(dim: 'row' | 'col') {
    createGroupFromMembers(dim, [...(dim === 'row' ? selRows : selCols)], 'merge')
  }

  function netSelected(dim: 'row' | 'col') {
    createGroupFromMembers(dim, [...(dim === 'row' ? selRows : selCols)], 'net')
  }

  // Hide every selected header at once, then drop the selection.
  function hideSelected(dim: 'row' | 'col') {
    const sel = dim === 'row' ? selRows : selCols
    if (dim === 'row') setRowHidden(new Set([...rowHidden, ...sel]))
    else setColHidden(new Set([...colHidden, ...sel]))
    clearSel(dim)
  }

  // Remove the given headers: hidden, and rebased out of the bases.
  function removeLabels(dim: 'row' | 'col', labels: string[]) {
    if (dim === 'row') {
      setRowHidden(new Set([...rowHidden, ...labels]))
      setRowRemoved(new Set([...rowRemoved, ...labels]))
    } else {
      setColHidden(new Set([...colHidden, ...labels]))
      setColRemoved(new Set([...colRemoved, ...labels]))
    }
  }

  // Remove every selected header at once, then drop the selection.
  function removeSelected(dim: 'row' | 'col') {
    removeLabels(dim, [...(dim === 'row' ? selRows : selCols)])
    clearSel(dim)
  }

  // Right-click a header: if it isn't in the selection, select just it first.
  function openHeaderMenu(dim: 'row' | 'col', label: string, e: ReactMouseEvent) {
    e.preventDefault()
    const sel = dim === 'row' ? selRows : selCols
    if (!sel.has(label)) {
      if (dim === 'row') {
        setSelRows(new Set([label]))
        setAnchorRow(label)
      } else {
        setSelCols(new Set([label]))
        setAnchorCol(label)
      }
    }
    keepOnly(dim)
    setMenu({ x: e.clientX, y: e.clientY, dim, label })
  }

  // Right-click a banner sub-column: select it first if it isn't already.
  function openLeafMenu(c: CrosstabColumn, e: ReactMouseEvent) {
    e.preventDefault()
    const key = catKey(c)
    if (!selCats.has(key)) setSelCats(new Set([key]))
    keepOnly('cat')
    setAdvMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'leaf',
      seg: c.seg ?? -1,
      label: c.label,
      group: c.group ?? '',
    })
  }

  function startHeaderEdit(dim: 'row' | 'col', label: string) {
    setHeaderEdit({ dim, label })
    setHeaderDraft(dim === 'row' ? dispRow(label) : dispCol(label))
  }

  function commitHeaderEdit() {
    if (!headerEdit) return
    const { dim, label } = headerEdit
    const draft = headerDraft.trim()
    const isGroup = (dim === 'row' ? rowGroupLabels : colGroupLabels).has(label)
    if (isGroup) {
      const groups = dim === 'row' ? rowGroups : columnGroups
      const setGroups = dim === 'row' ? setRowGroups : setColumnGroups
      setGroups(
        groups.map((g) => (g.label === label ? { ...g, label: draft || g.label } : g)),
      )
    } else {
      const ren = dim === 'row' ? rowRenames : colRenames
      const setRen = dim === 'row' ? setRowRenames : setColRenames
      const next = { ...ren }
      if (!draft || draft === label) delete next[label]
      else next[label] = draft
      setRen(next)
    }
    setHeaderEdit(null)
  }

  function hideItem(dim: 'row' | 'col', label: string) {
    if (dim === 'row') setRowHidden(new Set([...rowHidden, label]))
    else setColHidden(new Set([...colHidden, label]))
  }

  // Unhide clears the removed flag too, so the item rejoins the bases.
  function unhideMany(dim: 'row' | 'col', labels: string[]) {
    const drop = (prev: Set<string>) => {
      const next = new Set(prev)
      labels.forEach((l) => next.delete(l))
      return next
    }
    if (dim === 'row') {
      setRowHidden(drop(rowHidden))
      setRowRemoved(drop(rowRemoved))
    } else {
      setColHidden(drop(colHidden))
      setColRemoved(drop(colRemoved))
    }
  }

  function unhide(dim: 'row' | 'col', label: string) {
    unhideMany(dim, [label])
  }

  // Unhide every hidden item in one dimension.
  function unhideAll(dim: 'row' | 'col') {
    if (dim === 'row') {
      setRowHidden(new Set())
      setRowRemoved(new Set())
    } else {
      setColHidden(new Set())
      setColRemoved(new Set())
    }
  }

  function removeRowGroup(id: string) {
    setRowGroups(rowGroups.filter((g) => g.id !== id))
  }

  function removeColGroup(id: string) {
    setColumnGroups(columnGroups.filter((g) => g.id !== id))
  }

  function renameRowGroup(id: string, label: string) {
    setRowGroups(rowGroups.map((g) => (g.id === id ? { ...g, label } : g)))
  }

  function renameColGroup(id: string, label: string) {
    setColumnGroups(columnGroups.map((g) => (g.id === id ? { ...g, label } : g)))
  }

  // True when nodeId is inside the currently-dragged node's subtree.
  function draggedContains(nodeId: string): boolean {
    if (!dragNodeId) return false
    const dragged = findNode(tree, dragNodeId)
    return !!dragged && !!findNode([dragged], nodeId)
  }

  function onNodeDragStart(e: React.DragEvent, node: CrosstabNode) {
    setDragNodeId(node.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', node.id)
  }

  function onNodeDragOver(e: React.DragEvent, node: CrosstabNode) {
    if (!dragNodeId || dragNodeId === node.id || draggedContains(node.id)) return
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const y = e.clientY - rect.top
    const h = rect.height
    let position: DropPosition
    if (node.kind === 'folder') {
      if (y < h * 0.25) position = 'before'
      else if (y > h * 0.75) position = 'after'
      else position = 'inside'
    } else {
      position = y < h / 2 ? 'before' : 'after'
    }
    setDropInfo({ targetId: node.id, position })
  }

  function onNodeDrop(e: React.DragEvent, node: CrosstabNode) {
    e.preventDefault()
    if (dragNodeId && dropInfo && dropInfo.targetId === node.id) {
      persistTree(moveNode(tree, dragNodeId, node.id, dropInfo.position))
    }
    setDragNodeId(null)
    setDropInfo(null)
  }

  function onNodeDragEnd() {
    setDragNodeId(null)
    setDropInfo(null)
  }

  function onRootDragOver(e: React.DragEvent) {
    if (!dragNodeId) return
    e.preventDefault()
    setDropInfo({ targetId: null, position: 'inside' })
  }

  function onRootDrop(e: React.DragEvent) {
    e.preventDefault()
    if (dragNodeId && dropInfo && dropInfo.targetId === null) {
      persistTree(moveNode(tree, dragNodeId, null, 'inside'))
    }
    setDragNodeId(null)
    setDropInfo(null)
  }

  function renderNodes(nodes: CrosstabNode[], depth: number): ReactNode[] {
    return nodes.flatMap((node) => {
      const isFolder = node.kind === 'folder'
      const isCollapsed = collapsed.has(node.id)
      const drop = dropInfo && dropInfo.targetId === node.id ? dropInfo.position : null
      const classes = [
        'ct-node',
        node.id === selectedId ? 'selected' : '',
        pickedIds.has(node.id) ? 'picked' : '',
        isFolder && node.id === activeFolderId ? 'active-folder' : '',
        node.id === dragNodeId ? 'dragging' : '',
        drop === 'before' ? 'drop-before' : '',
        drop === 'after' ? 'drop-after' : '',
        drop === 'inside' ? 'drop-inside' : '',
      ]
        .filter(Boolean)
        .join(' ')
      const row = (
        <div
          key={node.id}
          className={classes}
          style={{ paddingLeft: `${depth * 1.1 + 0.25}rem` }}
          draggable={editingId !== node.id}
          onDragStart={(e) => onNodeDragStart(e, node)}
          onDragOver={(e) => onNodeDragOver(e, node)}
          onDrop={(e) => onNodeDrop(e, node)}
          onDragEnd={onNodeDragEnd}
        >
          {isFolder ? (
            <button
              className="ct-twisty"
              onClick={() => toggleCollapse(node.id)}
              aria-label="Toggle folder"
            >
              {isCollapsed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="ct-twisty-spacer" aria-hidden="true" />
          )}
          {editingId === node.id ? (
            <input
              className="ct-node-input"
              autoFocus
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename()
                if (e.key === 'Escape') setEditingId(null)
              }}
            />
          ) : (
            <button
              className={isFolder ? 'ct-node-name ct-folder' : 'ct-node-name'}
              onClick={(e) => onNodeClick(e, node)}
              onDoubleClick={() => startRename(node)}
              title={
                isFolder
                  ? 'Click to select; Shift/Cmd-click to select more. Double-click to rename'
                  : 'Click to open; Shift/Cmd-click to select more. Double-click to rename'
              }
            >
              {node.kind === 'driver' && <span className="ct-node-tag">Driver</span>}
              {node.kind === 'segmentation' && (
                <span className="ct-node-tag">Segment</span>
              )}
              {node.name}
            </button>
          )}
          <button
            className="ct-node-del"
            onClick={() => deleteNode(node)}
            title="Delete"
          >
            ✕
          </button>
        </div>
      )
      if (isFolder && !isCollapsed) {
        return [row, ...renderNodes(node.children, depth + 1)]
      }
      return [row]
    })
  }

  return (
    <div className="ct-layout">
      <aside className="ct-tree" style={{ width: sidebarWidth }}>
        <div className="ct-tree-head">
          <strong>Tables</strong>
          <span className="spacer" />
          <button
            onClick={newCrosstab}
            title="Start a new blank crosstab with default selections"
          >
            + Table
          </button>
          <button
            onClick={newDriver}
            title="Add a driver (relative importance) analysis"
          >
            + Driver
          </button>
          <button
            onClick={newSegmentation}
            title="Add a latent class segmentation"
          >
            + Segmentation
          </button>
          <button onClick={newFolder} title="New folder">
            + Folder
          </button>
        </div>
        <div className="ct-tree-export">
          <button
            onClick={exportAll}
            disabled={exporting || collectCrosstabNodes(tree).length === 0}
            title="Export every saved table to one Excel workbook"
          >
            Export all
          </button>
          <button
            onClick={exportSelected}
            disabled={exporting || selAnalyses.length === 0}
            title="Export the selected tables to one Excel workbook"
          >
            Export selected{selAnalyses.length > 0 ? ` (${selAnalyses.length})` : ''}
          </button>
          <button
            onClick={copySelected}
            disabled={treeSel.ids.length === 0}
            title="Duplicate the selected tables or folders beside themselves"
          >
            Duplicate selected{treeSel.ids.length > 0 ? ` (${treeSel.ids.length})` : ''}
          </button>
          <button
            className="danger"
            onClick={deleteSelected}
            disabled={treeSel.ids.length === 0}
            title="Delete the selected tables or folders (asks for confirmation)"
          >
            Delete selected{treeSel.ids.length > 0 ? ` (${treeSel.ids.length})` : ''}
          </button>
          {exporting && <span className="muted">Exporting…</span>}
        </div>
        {treeError && <p className="error">{treeError}</p>}
        <div className="ct-tree-body">
          {tree.length === 0 && (
            <p className="muted ct-tree-empty">
              No saved tables yet. Build one, name it, then “Save as table”.
            </p>
          )}
          {renderNodes(tree, 0)}
          <button
            className={`ct-root-target${activeFolderId === null ? ' active-folder' : ''}${
              dropInfo && dropInfo.targetId === null ? ' drop-inside' : ''
            }`}
            onClick={() => setActiveFolderId(null)}
            onDragOver={onRootDragOver}
            onDrop={onRootDrop}
            title="New items go to the top level"
          >
            Top level
          </button>
        </div>
      </aside>

      <div
        className="ct-resizer"
        onMouseDown={startResize}
        role="separator"
        aria-orientation="vertical"
      />

      {driverNode ? (
        <DriverPanel
          key={driverNode.id}
          datasetId={meta.id}
          meta={meta}
          name={driverNode.name}
          spec={driverNode.driver ?? defaultDriverSpec()}
          onSave={(nm, sp) => saveDriverNode(driverNode, nm, sp)}
        />
      ) : segmentationNode ? (
        <SegmentationPanel
          key={segmentationNode.id}
          datasetId={meta.id}
          meta={meta}
          name={segmentationNode.name}
          spec={segmentationNode.segmentation ?? defaultSegmentationSpec()}
          onSave={(nm, sp) => saveSegmentationNode(segmentationNode, nm, sp)}
          onChanged={onChanged}
        />
      ) : bulkMode ? (
        renderBulkPanel()
      ) : !selectedNode ? (
        <div className="ct-main ct-empty">
          <p className="muted">
            Select a table to edit it, or click “+ Table” to create one. Shift or ⌘/Ctrl
            click selects several tables; select a folder to edit every table in it.
          </p>
        </div>
      ) : (
      <div className="ct-main">
        <div className="ct-builder-head">
          <label className="field ct-title-field">
            Title
            <input
              className="cell-input"
              placeholder={builderSpec ? specName(builderSpec) : 'Untitled table'}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
            />
          </label>
          {weightId && (
            <span className="badge ct-weighted" title="This table is weighted">
              Weighted: {weightVars.find((w) => w.name === weightId)?.label ?? weightId}
            </span>
          )}
          <span className="muted ct-savestate">
            {dirty ? 'Saving…' : 'All changes saved'}
          </span>
          <button onClick={closeTable}>Close</button>
          <button
            disabled={!builderSpec || exporting}
            onClick={exportCurrent}
            title="Export this table to Excel"
          >
            Export
          </button>
          <span className="spacer" />
          {loading && <span className="muted">Computing…</span>}
        </div>

        <div className="ct-controls">
        <label className="field">
          Row
          <select value={rowValue} onChange={(e) => changeRow(e.target.value)}>
            <option value="">Choose a variable…</option>
            <option value="total">Total sample (no row split)</option>
            {rowChoices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Column
          <select
            value={colValue}
            onChange={(e) => changeColumn(e.target.value)}
            disabled={advancedBanner || isGridRow || correlationOn}
            title={
              correlationOn
                ? 'Correlation uses the “Correlate with” picker below.'
                : isGridRow
                  ? 'A grid row uses its scale as the columns.'
                  : advancedBanner
                    ? 'Using the banner builder below. Clear it to use a single column.'
                    : undefined
            }
          >
            <option value="">Choose a variable…</option>
            <option value={TOTAL}>Total sample (no column)</option>
            {colChoices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="ct-swap"
          onClick={swapRowColumn}
          disabled={!canSwap}
          title={
            canSwap
              ? 'Switch rows and columns'
              : 'Switching needs a plain variable in the row (grouped variables can’t be a column)'
          }
        >
          ⇅ Switch Rows &amp; Columns
        </button>
        <label className="field">
          Filter
          <select value={filterId} onChange={(e) => setFilterId(e.target.value)}>
            <option value="">None (all respondents)</option>
            {meta.filters.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Weight
          <select value={weightId} onChange={(e) => setWeightId(e.target.value)}>
            <option value="">Unweighted</option>
            {weightVars.map((w) => (
              <option key={w.name} value={w.name}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <span className="spacer" />
        {loading && <span className="muted">Computing…</span>}
      </div>

      <div className="ct-banner">
        <span className="ct-banner-label">
          Banner
          <span className="muted"> (side-by-side / nested columns)</span>
        </span>
        {isGridRow ? (
          <span className="muted">
            A grid row uses its scale categories as the columns.
          </span>
        ) : bannerSegments.length === 0 ? (
          <button
            onClick={() => {
              changeColumn('')
              setBannerSegments([{ variables: [] }])
            }}
          >
            + Build banner
          </button>
        ) : (
          <>
            {bannerSegments.map((seg, si) => (
              <span key={si} className="ct-banner-seg">
                <select
                  value={seg.question ? `q:${seg.question}` : seg.variables[0] ?? ''}
                  onChange={(e) => setSegmentVar(si, 0, e.target.value)}
                  title="Banner column variable"
                >
                  <option value="">Total sample</option>
                  {memberless.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.label}
                    </option>
                  ))}
                  {multiQuestions.length > 0 && (
                    <optgroup label="Multi-response questions">
                      {multiQuestions.map((q) => (
                        <option key={q.id} value={`q:${q.id}`}>
                          {q.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {!seg.question && seg.variables.length >= 1 && (
                  <select
                    value={seg.variables[1] ?? ''}
                    onChange={(e) => setSegmentVar(si, 1, e.target.value)}
                    title="Nest a second variable under each category"
                  >
                    <option value="">— no nesting —</option>
                    {memberless
                      .filter((v) => v.name !== seg.variables[0])
                      .map((v) => (
                        <option key={v.name} value={v.name}>
                          ↳ {v.label}
                        </option>
                      ))}
                  </select>
                )}
                <button
                  className="ct-banner-del"
                  onClick={() => removeSegment(si)}
                  title="Remove this banner column"
                >
                  ✕
                </button>
              </span>
            ))}
            <button
              onClick={() => setBannerSegments([...bannerSegments, { variables: [] }])}
            >
              + Add column
            </button>
            <button
              className="ct-banner-clear"
              onClick={() => {
                setBannerSegments([])
                setBannerGroups([])
                setSelCats(new Set())
                setCatHidden(new Set())
                setCatRemoved(new Set())
                setCatRenames({})
                setParentHidden(new Set())
                setParentRemoved(new Set())
                setParentRenames({})
              }}
            >
              Use single column
            </button>
          </>
        )}
      </div>

      <div className="ct-stat-groups">
        <fieldset className="ct-stat-group">
          <legend>Cell statistics</legend>
          {CELL_STATS.map((s) => {
            const disabled = s.key === 'correlation' && !canCorrelate
            return (
              <label
                key={s.key}
                className={disabled ? 'ct-check ct-check-disabled' : 'ct-check'}
                title={
                  disabled
                    ? 'Put a numeric variable or grid question on the Row to enable correlation.'
                    : undefined
                }
              >
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={!disabled && cellStats.has(s.key)}
                  onChange={() =>
                    s.key === 'correlation'
                      ? toggleCorrelation()
                      : toggle(setCellStats, s.key)
                  }
                />
                {s.label}
              </label>
            )
          })}
          {correlationOn && (
            <label className="ct-check ct-corr-with">
              Correlate with
              <select
                value={corrWith}
                onChange={(e) => setCorrWith(e.target.value)}
              >
                {rowGrid ? (
                  <option value="">{rowGrid.label} (self)</option>
                ) : (
                  <option value="">Choose a variable or grid…</option>
                )}
                <optgroup label="Numeric variables">
                  {numericVars
                    .filter((v) => v.name !== rowNumericVar?.name)
                    .map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.label}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Grid questions">
                  {numericGrids
                    .filter((q) => q.id !== rowGrid?.id)
                    .map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.label}
                      </option>
                    ))}
                </optgroup>
              </select>
            </label>
          )}
        </fieldset>
        <fieldset className="ct-stat-group">
          <legend>Summary row</legend>
          {SUMMARY_ROW_STATS.map((s) => {
            const disabled = !numericOk && NUMERIC_SUMMARY_ROW.has(s.key)
            return (
              <label
                key={s.key}
                className="ct-check"
                title={disabled ? 'Needs a row with numeric values' : undefined}
              >
                <input
                  type="checkbox"
                  checked={summaryRows.has(s.key)}
                  disabled={disabled}
                  onChange={() => toggle(setSummaryRows, s.key)}
                />
                {s.label}
              </label>
            )
          })}
        </fieldset>
        <fieldset className="ct-stat-group">
          <legend>Summary column</legend>
          {SUMMARY_COL_STATS.map((s) => {
            const disabled = !colNumericOk && NUMERIC_SUMMARY_COL.has(s.key)
            return (
              <label
                key={s.key}
                className="ct-check"
                title={disabled ? 'Needs a column with numeric values' : undefined}
              >
                <input
                  type="checkbox"
                  checked={summaryCols.has(s.key)}
                  disabled={disabled}
                  onChange={() => toggle(setSummaryCols, s.key)}
                />
                {s.label}
              </label>
            )
          })}
        </fieldset>
        <fieldset className="ct-stat-group">
          <legend>Significance (95%)</legend>
          {SIG_STATS.map((s) => {
            const disabled = colValue === TOTAL
            return (
              <label
                key={s.key}
                className="ct-check"
                title={
                  disabled ? 'Needs a column variable (two or more columns)' : undefined
                }
              >
                <input
                  type="checkbox"
                  checked={sig.has(s.key)}
                  disabled={disabled}
                  onChange={() => toggle(setSig, s.key)}
                />
                {s.label}
              </label>
            )
          })}
        </fieldset>
      </div>

      {error && <p className="error">{error}</p>}

      {result && margins && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            Click headers (Shift or ⌘/Ctrl for multiple) then Merge or NET, or drag
            one header onto another. Double-click a header to rename; right-click to
            hide, ungroup, or switch NET/merge. ⌘/Ctrl+click two cells to run a
            significance test between them (two percentages, or two Mean cells).
          </p>
          {(selRows.size >= 2 || selCols.size >= 2) && (
            <p className="muted ct-select-hint">
              {selRows.size >= 2 && `${selRows.size} rows selected`}
              {selRows.size >= 2 && selCols.size >= 2 && ' · '}
              {selCols.size >= 2 && `${selCols.size} columns selected`}
              {' — right-click a selected header for Merge / NET / Hide.'}
            </p>
          )}

          <div className="table-scroll">
          <table className="grid crosstab">
            <thead>
              {twoLevel ? (
                <>
                  <tr>
                    <th className="ct-corner" rowSpan={2}>
                      {cellStatLabels.map((label) => (
                        <span key={label} className="ct-legend-line">
                          {label}
                        </span>
                      ))}
                    </th>
                    {topSpans.map((span) => {
                      const editing =
                        advEdit?.kind === 'parent' && advEdit.key === span.group
                      return (
                        <th
                          key={span.key}
                          className="ct-colhead ct-top-head"
                          colSpan={span.count}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            setAdvMenu({
                              x: e.clientX,
                              y: e.clientY,
                              kind: 'parent',
                              seg: -1,
                              label: span.label,
                              group: span.group,
                            })
                          }}
                        >
                          {editing ? (
                            <input
                              className="cell-input ct-head-input"
                              autoFocus
                              value={advDraft}
                              onChange={(e) => setAdvDraft(e.target.value)}
                              onBlur={commitAdvEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitAdvEdit()
                                else if (e.key === 'Escape') setAdvEdit(null)
                              }}
                            />
                          ) : (
                            <span
                              onDoubleClick={() =>
                                startAdvEdit('parent', span.group, span.label)
                              }
                            >
                              {span.label}
                            </span>
                          )}
                        </th>
                      )
                    })}
                    {activeSummaryCols.map((s) => (
                      <th
                        key={s.key}
                        rowSpan={2}
                        className="ct-colhead ct-summary-head"
                      >
                        {s.label}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {visColIdx.map((ci) => {
                      const c = result.columns[ci]
                      const key = catKey(c)
                      const grp = bannerGroupOf(c)
                      const editing =
                        advEdit?.kind === 'leaf' && advEdit.key === key
                      return (
                        <th
                          key={ci}
                          className={`ct-colhead${
                            selCats.has(key) ? ' ct-selected' : ''
                          }${dropClass(`leaf:${ci}`)}`}
                          onDragOver={(e) =>
                            onHeaderDragOver(e, `leaf:${ci}`, 'h', true)
                          }
                          onDragLeave={() => onHeaderDragLeave(`leaf:${ci}`)}
                          onDrop={(e) => onHeaderDrop(e, 'col', ci, 'h', true)}
                          onClick={(e) => {
                            if (!editing)
                              toggleCat(key, e.metaKey || e.ctrlKey || e.shiftKey)
                          }}
                          onContextMenu={(e) => openLeafMenu(c, e)}
                        >
                          {editing ? (
                            <input
                              className="cell-input ct-head-input"
                              autoFocus
                              value={advDraft}
                              onChange={(e) => setAdvDraft(e.target.value)}
                              onBlur={commitAdvEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitAdvEdit()
                                else if (e.key === 'Escape') setAdvEdit(null)
                              }}
                            />
                          ) : (
                            <span
                              className={grp ? 'ct-drag ct-group-head' : 'ct-drag'}
                              draggable
                              onDragStart={(e) => startDrag(e, 'col', c.label, c.seg)}
                              onDoubleClick={() =>
                                startAdvEdit('leaf', key, dispLeaf(c))
                              }
                            >
                              {dispLeaf(c)}
                              {sigOn && lettersOn && c.letter && (
                                <span className="ct-col-letter">{c.letter}</span>
                              )}
                            </span>
                          )}
                        </th>
                      )
                    })}
                  </tr>
                </>
              ) : (
              <tr>
                <th className="ct-corner">
                  {cellStatLabels.map((label) => (
                    <span key={label} className="ct-legend-line">
                      {label}
                    </span>
                  ))}
                </th>
                {visColIdx.map((ci) => {
                  const c = result.columns[ci]
                  const isGroup = colGroupLabels.has(c.label)
                  const key = `col:${ci}`
                  const editing =
                    headerEdit?.dim === 'col' && headerEdit.label === c.label
                  return (
                    <th
                      key={c.label}
                      className={`ct-colhead${dropClass(key)}${
                        selCols.has(c.label) ? ' ct-selected' : ''
                      }`}
                      onDragOver={(e) => onHeaderDragOver(e, key, 'h', true)}
                      onDragLeave={() => onHeaderDragLeave(key)}
                      onDrop={(e) => onHeaderDrop(e, 'col', ci, 'h', true)}
                      onClick={(e) => {
                        if (!editing) selectHeader('col', c.label, e)
                      }}
                      onContextMenu={(e) => openHeaderMenu('col', c.label, e)}
                    >
                      {editing ? (
                        <input
                          className="cell-input ct-head-input"
                          autoFocus
                          value={headerDraft}
                          onChange={(e) => setHeaderDraft(e.target.value)}
                          onBlur={commitHeaderEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitHeaderEdit()
                            else if (e.key === 'Escape') setHeaderEdit(null)
                          }}
                        />
                      ) : (
                        <span
                          className={isGroup ? 'ct-drag ct-group-head' : 'ct-drag'}
                          draggable
                          onDragStart={(e) => startDrag(e, 'col', c.label)}
                          onDoubleClick={() => startHeaderEdit('col', c.label)}
                        >
                          {dispCol(c.label)}
                          {sigOn && lettersOn && c.letter && (
                            <span className="ct-col-letter">{c.letter}</span>
                          )}
                        </span>
                      )}
                    </th>
                  )
                })}
                {activeSummaryCols.map((s) => (
                  <th key={s.key} className="ct-colhead ct-summary-head">
                    {s.label}
                  </th>
                ))}
              </tr>
              )}
            </thead>
            <tbody>
              {visRowIdx.map((ri) => {
                const label = result.row_labels[ri]
                const isGroup = rowGroupLabels.has(label)
                const key = `row:${ri}`
                const editing =
                  headerEdit?.dim === 'row' && headerEdit.label === label
                return (
                  <tr key={label}>
                    <th
                      className={`ct-rowhead${dropClass(key)}${
                        selRows.has(label) ? ' ct-selected' : ''
                      }`}
                      onDragOver={(e) => onHeaderDragOver(e, key, 'v', true)}
                      onDragLeave={() => onHeaderDragLeave(key)}
                      onDrop={(e) => onHeaderDrop(e, 'row', ri, 'v', true)}
                      onClick={(e) => {
                        if (!editing) selectHeader('row', label, e)
                      }}
                      onContextMenu={(e) => openHeaderMenu('row', label, e)}
                    >
                      {editing ? (
                        <input
                          className="cell-input ct-head-input"
                          autoFocus
                          value={headerDraft}
                          onChange={(e) => setHeaderDraft(e.target.value)}
                          onBlur={commitHeaderEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitHeaderEdit()
                            else if (e.key === 'Escape') setHeaderEdit(null)
                          }}
                        />
                      ) : (
                        <span
                          className={isGroup ? 'ct-drag ct-group-head' : 'ct-drag'}
                          draggable
                          onDragStart={(e) => startDrag(e, 'row', label)}
                          onDoubleClick={() => startHeaderEdit('row', label)}
                        >
                          {dispRow(label)}
                        </span>
                      )}
                    </th>
                    {visColIdx.map((ci) => {
                      const cell = result.cells[ri][ci]
                      const lines = cellLines(
                        cell.count,
                        result.columns[ci].base,
                        margins.rowTotals[ri],
                        cell.corr,
                      )
                      const arrow = arrowsOn ? cell.sig_arrow : null
                      const beats =
                        lettersOn && cell.sig_higher ? cell.sig_higher : []
                      const cellKey = `${ri}:${ci}`
                      return (
                        <td
                          key={ci}
                          className={`ct-cell${
                            selCells.has(cellKey) ? ' ct-cell-selected' : ''
                          }`}
                          onClick={(e) => selectBodyCell(ri, ci, e)}
                          onContextMenu={(e) => openCellMenu(ri, ci, e)}
                        >
                          {lines.map((ln) => (
                            <span
                              key={ln.key}
                              className={
                                ln.key === 'correlation' && cell.corr_sig
                                  ? `ct-stat-line ct-corr-sig ${
                                      (cell.corr ?? 0) < 0
                                        ? 'ct-corr-neg'
                                        : 'ct-corr-pos'
                                    }`
                                  : 'ct-stat-line'
                              }
                            >
                              {ln.text}
                            </span>
                          ))}
                          {sigOn && (arrow || beats.length > 0) && (
                            <span className="ct-sig-line">
                              {arrow === 'up' && (
                                <span className="ct-arrow ct-arrow-up">▲</span>
                              )}
                              {arrow === 'down' && (
                                <span className="ct-arrow ct-arrow-down">▼</span>
                              )}
                              {beats.length > 0 && (
                                <span className="ct-sig-letters">
                                  {beats.join(' ')}
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                      )
                    })}
                    {activeSummaryCols.map((s) => (
                      <td key={s.key} className="ct-cell ct-summary">
                        {summaryColValue(s.key, ri)}
                      </td>
                    ))}
                  </tr>
                )
              })}
              {activeSummaryRows.map((s) => (
                <tr key={s.key} className="ct-summary-row">
                  <th className="ct-rowhead ct-summary">{s.label}</th>
                  {visColIdx.map((ci) => {
                    const selectable = s.key === 'mean'
                    const meanKey = `mean:${ci}`
                    return (
                      <td
                        key={ci}
                        className={`ct-cell ct-summary${
                          selectable && selCells.has(meanKey)
                            ? ' ct-cell-selected'
                            : ''
                        }`}
                        onClick={
                          selectable ? (e) => selectMeanCell(ci, e) : undefined
                        }
                        onContextMenu={
                          selectable ? (e) => openMeanMenu(ci, e) : undefined
                        }
                      >
                        {summaryRowValue(s.key, ci)}
                      </td>
                    )
                  })}
                  {activeSummaryCols.map((sc) => (
                    <td key={sc.key} className="ct-cell ct-summary">
                      {summaryRowCorner(s.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <p className="ct-caption">
            {result.weighted ? (
              <>
                Weighted
                {weightId
                  ? ` – ${
                      weightVars.find((w) => w.name === weightId)?.label ??
                      weightId
                    }`
                  : ''}
                , Total sample = {fmtCount(result.total_base)}
                {result.total_eff_base != null && (
                  <>
                    , Effective sample = {fmtCount(result.total_eff_base)},
                    Weighting efficiency ={' '}
                    {result.total_base
                      ? (
                          (result.total_eff_base / result.total_base) *
                          100
                        ).toFixed(1)
                      : '0.0'}
                    %
                  </>
                )}
              </>
            ) : (
              <>Unweighted, Total sample = {fmtCount(result.total_base)}</>
            )}
            {filterId && (
              <>
                , Filter:{' '}
                {meta.filters.find((f) => f.id === filterId)?.name ?? filterId}
              </>
            )}
          </p>

          {notice && (
            <p className="ct-notice" onClick={() => setNotice(null)} title="Dismiss">
              {notice}
            </p>
          )}

          {sigOn && (
            <p className="ct-sig-legend">
              Significance at 95%:{' '}
              {arrowsOn && (
                <>
                  <span className="ct-arrow ct-arrow-up">▲</span>/
                  <span className="ct-arrow ct-arrow-down">▼</span> = higher/lower
                  than the rest of the sample
                </>
              )}
              {arrowsOn && lettersOn && '; '}
              {lettersOn && (
                <>letters = columns this cell is significantly higher than</>
              )}
              .
            </p>
          )}

          {(rowGroups.length > 0 || columnGroups.length > 0) && (
            <div className="ct-groups-panel">
              {rowGroups.length > 0 && (
                <div className="ct-group-col">
                  <strong>Row groups</strong>
                  {rowGroups.map((g) => (
                    <div key={g.id} className="ct-group-item">
                      <span className="badge">{g.mode}</span>
                      <input
                        className="cell-input"
                        value={g.label}
                        onChange={(e) => renameRowGroup(g.id, e.target.value)}
                      />
                      <span className="muted ct-group-members">
                        {g.members.join(', ')}
                      </span>
                      <button onClick={() => removeRowGroup(g.id)} title="Remove">
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {columnGroups.length > 0 && (
                <div className="ct-group-col">
                  <strong>Column groups</strong>
                  {columnGroups.map((g) => (
                    <div key={g.id} className="ct-group-item">
                      <span className="badge">{g.mode}</span>
                      <input
                        className="cell-input"
                        value={g.label}
                        onChange={(e) => renameColGroup(g.id, e.target.value)}
                      />
                      <span className="muted ct-group-members">
                        {g.members.join(', ')}
                      </span>
                      <button onClick={() => removeColGroup(g.id)} title="Remove">
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(hiddenRowList.length > 0 || hiddenColList.length > 0) && (
            <div className="ct-hidden-panel">
              {hiddenRowList.length > 0 && (
                <div className="ct-hidden-line">
                  <strong>Hidden rows:</strong>
                  {hiddenRowList.map((l) => (
                    <button
                      key={l}
                      className="ct-chip"
                      onClick={() => unhide('row', l)}
                      title={rowRemoved.has(l) ? 'Show (removed from bases)' : 'Show'}
                    >
                      {dispRow(l)}
                      {rowRemoved.has(l) ? ' (removed)' : ''} ✕
                    </button>
                  ))}
                </div>
              )}
              {hiddenColList.length > 0 && (
                <div className="ct-hidden-line">
                  <strong>Hidden columns:</strong>
                  {hiddenColList.map((l) => (
                    <button
                      key={l}
                      className="ct-chip"
                      onClick={() => unhide('col', l)}
                      title={colRemoved.has(l) ? 'Show (removed from bases)' : 'Show'}
                    >
                      {dispCol(l)}
                      {colRemoved.has(l) ? ' (removed)' : ''} ✕
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {(hiddenCatList.length > 0 || hiddenParentList.length > 0) && (
            <div className="ct-hidden-panel">
              {hiddenParentList.length > 0 && (
                <div className="ct-hidden-line">
                  <strong>Hidden banner groups:</strong>
                  {hiddenParentList.map((p) => (
                    <button
                      key={p.group}
                      className="ct-chip"
                      onClick={() => unhideParent(p.group)}
                      title="Show"
                    >
                      {p.label} ✕
                    </button>
                  ))}
                </div>
              )}
              {hiddenCatList.length > 0 && (
                <div className="ct-hidden-line">
                  <strong>Hidden sub-columns:</strong>
                  {hiddenCatList.map((c) => (
                    <button
                      key={c.key}
                      className="ct-chip"
                      onClick={() => unhideCat(c.key)}
                      title="Show"
                    >
                      {c.label} ✕
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {!result && !error && !loading && (
        <p className="muted">Choose a row and a column variable to build a table.</p>
      )}
      {menu &&
        (() => {
          const sel = menu.dim === 'row' ? selRows : selCols
          const multi = sel.size >= 2 && sel.has(menu.label)
          const isGroup = (menu.dim === 'row' ? rowGroupLabels : colGroupLabels).has(
            menu.label,
          )
          const mode = (menu.dim === 'row' ? rowGroups : columnGroups).find(
            (g) => g.label === menu.label,
          )?.mode
          // Total has no sub-base to rebase against: removing it would drop every respondent.
          const isTotalHeader = (label: string) =>
            menu.dim === 'row'
              ? rowValue === 'total' && label === 'Total'
              : label === 'Total' &&
                (colValue === TOTAL ||
                  (result?.columns.find((c) => c.label === 'Total')?.group ?? '').endsWith(
                    '__total__',
                  ))
          const removeTargets = multi ? [...sel] : [menu.label]
          const removeBlockReason = correlationOn
            ? 'Not available on correlation tables: there is no base to rebase. Use Hide instead.'
            : removeTargets.some(isTotalHeader)
              ? 'Total cannot be removed because that would remove every respondent. Use Hide instead.'
              : null
          return (
            <>
              <div className="ct-menu-backdrop" onClick={() => setMenu(null)} />
              <div className="ct-menu" style={{ left: menu.x, top: menu.y }}>
                {multi && (
                  <>
                    <button
                      onClick={() => {
                        mergeSelected(menu.dim)
                        setMenu(null)
                      }}
                    >
                      Merge {sel.size} {menu.dim === 'row' ? 'rows' : 'columns'}
                    </button>
                    <button
                      onClick={() => {
                        netSelected(menu.dim)
                        setMenu(null)
                      }}
                    >
                      NET {sel.size} {menu.dim === 'row' ? 'rows' : 'columns'}
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    if (multi) hideSelected(menu.dim)
                    else hideItem(menu.dim, menu.label)
                    setMenu(null)
                  }}
                >
                  {multi
                    ? `Hide ${sel.size} selected`
                    : 'Hide'}
                </button>
                {!multi && (
                  <button
                    onClick={() => {
                      setMenu(null)
                      startHeaderEdit(menu.dim, menu.label)
                    }}
                  >
                    Rename
                  </button>
                )}
                <button
                  disabled={removeBlockReason !== null}
                  title={removeBlockReason ?? undefined}
                  onClick={() => {
                    if (multi) removeSelected(menu.dim)
                    else removeLabels(menu.dim, [menu.label])
                    setMenu(null)
                  }}
                >
                  {multi ? `Remove ${sel.size} selected` : 'Remove'}
                </button>
                {(() => {
                  const hiddenSet = menu.dim === 'row' ? rowHidden : colHidden
                  const targets = multi ? [...sel] : [menu.label]
                  const hiddenTargets = targets.filter((l) => hiddenSet.has(l))
                  const noun = menu.dim === 'row' ? 'rows' : 'columns'
                  return (
                    <>
                      {hiddenTargets.length > 0 && (
                        <button
                          onClick={() => {
                            unhideMany(menu.dim, hiddenTargets)
                            setMenu(null)
                          }}
                        >
                          {multi
                            ? `Unhide ${hiddenTargets.length} selected`
                            : 'Unhide'}
                        </button>
                      )}
                      {hiddenSet.size > 0 && (
                        <button
                          onClick={() => {
                            unhideAll(menu.dim)
                            setMenu(null)
                          }}
                        >
                          Unhide all hidden {noun} ({hiddenSet.size})
                        </button>
                      )}
                    </>
                  )
                })()}
                {isGroup && !multi && (
                  <>
                    <button
                      onClick={() => {
                        toggleGroupMode(menu.dim, menu.label)
                        setMenu(null)
                      }}
                    >
                      {mode === 'net' ? 'Show as merge' : 'Show as NET'}
                    </button>
                    <button
                      onClick={() => {
                        ungroup(menu.dim, menu.label)
                        setMenu(null)
                      }}
                    >
                      Ungroup
                    </button>
                  </>
                )}
              </div>
            </>
          )
        })()}
      {cellMenu &&
        (() => {
          const keys = [...selCells]
          const means = keys.filter((k) => k.startsWith('mean:')).length
          const body = keys.length - means
          const sameKind = means === 0 || body === 0
          const sigEnabled = !correlationOn && keys.length === 2 && sameKind
          const filterEnabled = !correlationOn && body > 0
          return (
            <>
              <div
                className="ct-menu-backdrop"
                onClick={() => setCellMenu(null)}
              />
              <div
                className="ct-menu"
                style={{ left: cellMenu.x, top: cellMenu.y }}
              >
                <button
                  disabled={!sigEnabled}
                  title={
                    correlationOn
                      ? 'Not available on correlation tables.'
                      : 'Select exactly two percentages, or two Means.'
                  }
                  onClick={() => {
                    runCellSigTest()
                    setCellMenu(null)
                  }}
                >
                  Significance test
                </button>
                <button
                  disabled={!filterEnabled}
                  title={
                    correlationOn
                      ? 'Not available on correlation tables.'
                      : undefined
                  }
                  onClick={() => {
                    createFilterFromSelection()
                    setCellMenu(null)
                  }}
                >
                  Create filter from selection
                </button>
                <button
                  onClick={() => {
                    copyCells()
                    setCellMenu(null)
                  }}
                >
                  Copy value{selCells.size === 1 ? '' : 's'}
                </button>
              </div>
            </>
          )
        })()}
      {advMenu &&
        (() => {
          const grp =
            advMenu.kind === 'leaf'
              ? bannerGroups.find(
                  (g) => g.seg === advMenu.seg && g.label === advMenu.label,
                )
              : undefined
          const leafKey = `${advMenu.seg}${CATSEP}${advMenu.label}`
          const multi =
            advMenu.kind === 'leaf' &&
            selCats.size >= 2 &&
            selCats.has(leafKey)
          return (
            <>
              <div className="ct-menu-backdrop" onClick={() => setAdvMenu(null)} />
              <div className="ct-menu" style={{ left: advMenu.x, top: advMenu.y }}>
                {multi && (
                  <>
                    <button
                      onClick={() => {
                        makeBannerGroup('merge')
                        setAdvMenu(null)
                      }}
                    >
                      Merge {selCats.size} sub-columns
                    </button>
                    <button
                      onClick={() => {
                        makeBannerGroup('net')
                        setAdvMenu(null)
                      }}
                    >
                      NET {selCats.size} sub-columns
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    if (advMenu.kind === 'leaf')
                      hideCat(`${advMenu.seg}${CATSEP}${advMenu.label}`)
                    else hideParent(advMenu.group)
                    setAdvMenu(null)
                  }}
                >
                  {advMenu.kind === 'parent' ? 'Hide group' : 'Hide'}
                </button>
                {!multi && (
                  <button
                    onClick={() => {
                      setAdvMenu(null)
                      if (advMenu.kind === 'leaf') {
                        const key = `${advMenu.seg}${CATSEP}${advMenu.label}`
                        startAdvEdit('leaf', key, catRenames[key] ?? advMenu.label)
                      } else {
                        startAdvEdit('parent', advMenu.group, advMenu.label)
                      }
                    }}
                  >
                    Rename
                  </button>
                )}
                <button
                  onClick={() => {
                    if (multi) removeCats([...selCats])
                    else if (advMenu.kind === 'leaf')
                      removeCat(`${advMenu.seg}${CATSEP}${advMenu.label}`)
                    else removeParent(advMenu.group)
                    setAdvMenu(null)
                  }}
                >
                  {multi
                    ? `Remove ${selCats.size} selected`
                    : advMenu.kind === 'parent'
                      ? 'Remove group'
                      : 'Remove'}
                </button>
                {(() => {
                  const catTargets = multi
                    ? [...selCats]
                    : advMenu.kind === 'leaf'
                      ? [leafKey]
                      : []
                  const hiddenCats = catTargets.filter((k) => catHidden.has(k))
                  const groupHidden =
                    advMenu.kind === 'parent' && parentHidden.has(advMenu.group)
                  const totalHidden = catHidden.size + parentHidden.size
                  return (
                    <>
                      {hiddenCats.length > 0 && (
                        <button
                          onClick={() => {
                            unhideCats(hiddenCats)
                            setAdvMenu(null)
                          }}
                        >
                          {multi
                            ? `Unhide ${hiddenCats.length} selected`
                            : 'Unhide'}
                        </button>
                      )}
                      {groupHidden && (
                        <button
                          onClick={() => {
                            unhideParent(advMenu.group)
                            setAdvMenu(null)
                          }}
                        >
                          Unhide group
                        </button>
                      )}
                      {totalHidden > 0 && (
                        <button
                          onClick={() => {
                            unhideAllBanner()
                            setAdvMenu(null)
                          }}
                        >
                          Unhide all hidden banner items ({totalHidden})
                        </button>
                      )}
                    </>
                  )
                })()}
                {grp && !multi && (
                  <>
                    <button
                      onClick={() => {
                        toggleBannerMode(advMenu.seg, advMenu.label)
                        setAdvMenu(null)
                      }}
                    >
                      {grp.mode === 'net' ? 'Show as merge' : 'Show as NET'}
                    </button>
                    <button
                      onClick={() => {
                        ungroupBanner(advMenu.seg, advMenu.label)
                        setAdvMenu(null)
                      }}
                    >
                      Ungroup
                    </button>
                  </>
                )}
              </div>
            </>
          )
        })()}
      </div>
      )}

      {sigTest && (
        <div className="modal-backdrop" {...backdrop(() => setSigTest(null))}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Significance test</h3>
              <button
                className="expand"
                onClick={() => setSigTest(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {'error' in sigTest ? (
              <p className="error">{sigTest.error}</p>
            ) : (
              <>
                <p className="muted">
                  {sigTest.kind === 'mean'
                    ? 'Two-sample test of the two selected column means:'
                    : 'Two-proportion test of the two selected cells (column %):'}
                </p>
                <ul className="sig-compare">
                  <li>
                    {sigTest.labelA}:{' '}
                    <strong>
                      {sigTest.kind === 'mean'
                        ? sigTest.valueA.toFixed(2)
                        : `${sigTest.valueA.toFixed(1)}%`}
                    </strong>{' '}
                    (n = {Math.round(sigTest.nA)})
                  </li>
                  <li>
                    {sigTest.labelB}:{' '}
                    <strong>
                      {sigTest.kind === 'mean'
                        ? sigTest.valueB.toFixed(2)
                        : `${sigTest.valueB.toFixed(1)}%`}
                    </strong>{' '}
                    (n = {Math.round(sigTest.nB)})
                  </li>
                </ul>
                <p className={sigTest.significant ? 'sig-yes' : 'sig-no'}>
                  <strong>
                    {sigTest.significant ? 'Significant' : 'Not significant'}
                  </strong>{' '}
                  at the 95% confidence level (z = {sigTest.z.toFixed(2)}, p ={' '}
                  {sigTest.p < 0.001 ? '< 0.001' : sigTest.p.toFixed(3)}).
                </p>
              </>
            )}
            <div className="modal-actions">
              <button className="primary" onClick={() => setSigTest(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingDelete && (
        <div className="modal-backdrop" {...backdrop(() => setPendingDelete(null))}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {pendingDelete.length === 1
                  ? `Delete ${pendingDelete[0].kind === 'folder' ? 'folder' : 'table'}`
                  : `Delete ${pendingDelete.length} items`}
              </h3>
              <button
                className="expand"
                onClick={() => setPendingDelete(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="muted">{deleteMessage(pendingDelete)}</p>
            <div className="modal-actions">
              <button onClick={() => setPendingDelete(null)}>Cancel</button>
              <button className="danger" onClick={confirmDeleteNode}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {exportChoice && (
        <div className="modal-backdrop" {...backdrop(() => setExportChoice(null))}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                Export {exportChoice === 'all' ? 'all tables' : 'selected tables'}
              </h3>
              <button
                className="expand"
                onClick={() => setExportChoice(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="muted">Choose how to lay out the workbook:</p>
            <div className="ct-export-options">
              <button onClick={() => runExport('single')}>
                <strong>One worksheet</strong>
                <span className="muted">
                  All tables on a single tab, separated by blank rows
                </span>
              </button>
              <button onClick={() => runExport('folders')}>
                <strong>One worksheet per folder</strong>
                <span className="muted">
                  A tab per folder (and “Top level”), tables stacked on each
                </span>
              </button>
              <button onClick={() => runExport('sheets')}>
                <strong>Multiple worksheets</strong>
                <span className="muted">One table per tab</span>
              </button>
            </div>
            <div className="modal-actions">
              <button onClick={() => setExportChoice(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
