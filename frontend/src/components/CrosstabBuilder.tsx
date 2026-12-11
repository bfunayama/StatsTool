import type { Filter, Question, Variable, BannerSegment } from '../api'
import { TOTAL } from './crosstabOptions'

interface Choice {
  value: string
  label: string
}

export interface CrosstabBuilderHeadProps {
  titleDraft: string
  titlePlaceholder: string
  weightLabel: string | null
  dirty: boolean
  loading: boolean
  exportDisabled: boolean
  onTitleChange: (value: string) => void
  onClose: () => void
  onExport: () => void
}

export function CrosstabBuilderHead({
  titleDraft,
  titlePlaceholder,
  weightLabel,
  dirty,
  loading,
  exportDisabled,
  onTitleChange,
  onClose,
  onExport,
}: CrosstabBuilderHeadProps) {
  return (
    <div className="ct-builder-head">
      <label className="field ct-title-field">
        Title
        <input
          className="cell-input"
          placeholder={titlePlaceholder}
          value={titleDraft}
          onChange={(e) => onTitleChange(e.target.value)}
        />
      </label>
      {weightLabel !== null && (
        <span className="badge ct-weighted" title="This table is weighted">
          Weighted: {weightLabel}
        </span>
      )}
      <span className="muted ct-savestate">
        {dirty ? 'Saving…' : 'All changes saved'}
      </span>
      <button onClick={onClose}>Close</button>
      <button
        disabled={exportDisabled}
        onClick={onExport}
        title="Export this table to Excel"
      >
        Export
      </button>
      <span className="spacer" />
      {loading && <span className="muted">Computing…</span>}
    </div>
  )
}

export interface CrosstabBuilderControlsProps {
  rowValue: string
  rowChoices: Choice[]
  onRowChange: (value: string) => void
  colValue: string
  colChoices: Choice[]
  onColChange: (value: string) => void
  correlationOn: boolean
  isGridRow: boolean
  advancedBanner: boolean
  canSwap: boolean
  onSwap: () => void
  filterId: string
  filters: Filter[]
  onFilterChange: (value: string) => void
  weightId: string
  weightVars: Variable[]
  onWeightChange: (value: string) => void
  loading: boolean
}

export function CrosstabBuilderControls({
  rowValue,
  rowChoices,
  onRowChange,
  colValue,
  colChoices,
  onColChange,
  correlationOn,
  isGridRow,
  advancedBanner,
  canSwap,
  onSwap,
  filterId,
  filters,
  onFilterChange,
  weightId,
  weightVars,
  onWeightChange,
  loading,
}: CrosstabBuilderControlsProps) {
  return (
    <div className="ct-controls">
      <label className="field">
        Row
        <select value={rowValue} onChange={(e) => onRowChange(e.target.value)}>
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
          onChange={(e) => onColChange(e.target.value)}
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
        onClick={onSwap}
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
        <select value={filterId} onChange={(e) => onFilterChange(e.target.value)}>
          <option value="">None (all respondents)</option>
          {filters.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Weight
        <select value={weightId} onChange={(e) => onWeightChange(e.target.value)}>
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
  )
}

export interface CrosstabBannerProps {
  isGridRow: boolean
  bannerSegments: BannerSegment[]
  memberless: Variable[]
  multiQuestions: Question[]
  onBuildBanner: () => void
  onAddSegment: () => void
  onUseSingleColumn: () => void
  onSetSegmentVar: (si: number, level: 0 | 1, value: string) => void
  onRemoveSegment: (si: number) => void
}

export function CrosstabBanner({
  isGridRow,
  bannerSegments,
  memberless,
  multiQuestions,
  onBuildBanner,
  onAddSegment,
  onUseSingleColumn,
  onSetSegmentVar,
  onRemoveSegment,
}: CrosstabBannerProps) {
  return (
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
        <button onClick={onBuildBanner}>+ Build banner</button>
      ) : (
        <>
          {bannerSegments.map((seg, si) => (
            <span key={si} className="ct-banner-seg">
              <select
                value={seg.question ? `q:${seg.question}` : seg.variables[0] ?? ''}
                onChange={(e) => onSetSegmentVar(si, 0, e.target.value)}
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
                  onChange={(e) => onSetSegmentVar(si, 1, e.target.value)}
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
                onClick={() => onRemoveSegment(si)}
                title="Remove this banner column"
              >
                ✕
              </button>
            </span>
          ))}
          <button onClick={onAddSegment}>+ Add column</button>
          <button className="ct-banner-clear" onClick={onUseSingleColumn}>
            Use single column
          </button>
        </>
      )}
    </div>
  )
}
