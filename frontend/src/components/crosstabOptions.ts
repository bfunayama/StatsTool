import type { CrosstabRowSpec, SavedCrosstabSpec } from '../api'

// Statistics the user can toggle. All are derived from cell counts + bases.
export type CellStat = 'count' | 'col_pct' | 'row_pct' | 'total_pct' | 'correlation'
export type SummaryRowStat = 'base_n' | 'eff_n' | 'total_count' | 'total_sum' | 'mean'
export type SummaryColStat = 'row_n' | 'base_n' | 'eff_n' | 'total_sum' | 'mean'
export type SigStat = 'letters' | 'arrows'

export const CELL_STATS: { key: CellStat; label: string }[] = [
  { key: 'count', label: 'Count' },
  { key: 'col_pct', label: 'Column %' },
  { key: 'row_pct', label: 'Row %' },
  { key: 'total_pct', label: 'Total %' },
  { key: 'correlation', label: 'Correlation (r)' },
]
export const SUMMARY_ROW_STATS: { key: SummaryRowStat; label: string }[] = [
  { key: 'base_n', label: 'Base n' },
  { key: 'eff_n', label: 'Effective n' },
  { key: 'total_count', label: 'Column n' },
  { key: 'total_sum', label: 'Total Sum' },
  { key: 'mean', label: 'Mean' },
]
export const SUMMARY_COL_STATS: { key: SummaryColStat; label: string }[] = [
  { key: 'row_n', label: 'Row n' },
  { key: 'base_n', label: 'Base n' },
  { key: 'eff_n', label: 'Effective n' },
  { key: 'total_sum', label: 'Total Sum' },
  { key: 'mean', label: 'Mean' },
]
export const SIG_STATS: { key: SigStat; label: string }[] = [
  { key: 'arrows', label: 'Arrows (vs. rest)' },
  { key: 'letters', label: 'Column letters' },
]
// Total Sum / Mean only make sense when the row has numeric values.
export const NUMERIC_SUMMARY_ROW: Set<SummaryRowStat> = new Set(['total_sum', 'mean'])
// Total Sum / Mean summary columns need the column to have numeric values.
export const NUMERIC_SUMMARY_COL: Set<SummaryColStat> = new Set(['total_sum', 'mean'])

// Bulk editing: shared-value placeholders and the canonical stat order.
export const MIXED = '__mixed__'
export const BULK_ADVANCED = '__advanced__'
export type StatGroup = 'cell_stats' | 'summary_rows' | 'summary_cols'
export const BULK_STAT_ORDER: Record<StatGroup, string[]> = {
  cell_stats: CELL_STATS.map((s) => s.key),
  summary_rows: SUMMARY_ROW_STATS.map((s) => s.key),
  summary_cols: SUMMARY_COL_STATS.map((s) => s.key),
}

// Column value meaning "no crossing variable" — a single Total-sample banner.
export const TOTAL = '__total__'
// Separator for sub-column keys: `${segmentIndex}\u0001${categoryLabel}`.
export const CATSEP = '\u0001'

// The column picker's value for a saved spec (mirrors columnPayload).
export function colSelValue(spec: SavedCrosstabSpec): string {
  if (spec.column) return spec.column
  const banner = spec.banner ?? []
  if (banner.length === 1 && banner[0].question && !banner[0].variables?.length)
    return `q:${banner[0].question}`
  if (banner.length > 0) return BULK_ADVANCED
  return TOTAL
}

// Encode a row choice as "v:<name>" (variable), "q:<id>" (grouped variable),
// or "total" (the whole sample as a single row).
export function decodeRow(value: string): CrosstabRowSpec | null {
  if (value === 'total') return { kind: 'total', ref: '' }
  if (value.startsWith('v:')) return { kind: 'variable', ref: value.slice(2) }
  if (value.startsWith('q:')) return { kind: 'question', ref: value.slice(2) }
  return null
}

export function encodeRow(row: CrosstabRowSpec): string {
  if (row.kind === 'total') return 'total'
  return `${row.kind === 'question' ? 'q' : 'v'}:${row.ref}`
}
