import type { Question, Variable } from '../api'
import {
  CELL_STATS,
  NUMERIC_SUMMARY_COL,
  NUMERIC_SUMMARY_ROW,
  SIG_STATS,
  SUMMARY_COL_STATS,
  SUMMARY_ROW_STATS,
  TOTAL,
  type CellStat,
  type SigStat,
  type SummaryColStat,
  type SummaryRowStat,
} from './crosstabOptions'

export interface CrosstabStatGroupsProps {
  cellStats: Set<CellStat>
  summaryRows: Set<SummaryRowStat>
  summaryCols: Set<SummaryColStat>
  sig: Set<SigStat>
  correlationOn: boolean
  canCorrelate: boolean
  corrWith: string
  rowGrid?: Question
  rowNumericVar?: Variable
  numericVars: Variable[]
  numericGrids: Question[]
  numericOk: boolean
  colNumericOk: boolean
  colValue: string
  onToggleCell: (key: CellStat) => void
  onToggleCorrelation: () => void
  onCorrWithChange: (value: string) => void
  onToggleSummaryRow: (key: SummaryRowStat) => void
  onToggleSummaryCol: (key: SummaryColStat) => void
  onToggleSig: (key: SigStat) => void
}

export function CrosstabStatGroups({
  cellStats,
  summaryRows,
  summaryCols,
  sig,
  correlationOn,
  canCorrelate,
  corrWith,
  rowGrid,
  rowNumericVar,
  numericVars,
  numericGrids,
  numericOk,
  colNumericOk,
  colValue,
  onToggleCell,
  onToggleCorrelation,
  onCorrWithChange,
  onToggleSummaryRow,
  onToggleSummaryCol,
  onToggleSig,
}: CrosstabStatGroupsProps) {
  return (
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
                    ? onToggleCorrelation()
                    : onToggleCell(s.key)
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
              onChange={(e) => onCorrWithChange(e.target.value)}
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
                onChange={() => onToggleSummaryRow(s.key)}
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
                onChange={() => onToggleSummaryCol(s.key)}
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
                onChange={() => onToggleSig(s.key)}
              />
              {s.label}
            </label>
          )
        })}
      </fieldset>
    </div>
  )
}
