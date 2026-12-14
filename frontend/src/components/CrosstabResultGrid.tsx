import {
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import type {
  BannerColumnGroup,
  CrosstabColumn,
  CrosstabGroup,
  CrosstabResponse,
} from '../api'
import type { CellStat, SummaryColStat, SummaryRowStat } from './crosstabOptions'
import { fmtCount, remapSigLetters } from './crosstabStats'

export interface CrosstabResultGridProps {
  result: CrosstabResponse
  margins: { rowTotals: number[] }
  twoLevel: boolean
  cellStatLabels: string[]
  topSpans: { key: string; label: string; count: number; group: string }[]
  activeSummaryCols: { key: SummaryColStat; label: string }[]
  activeSummaryRows: { key: SummaryRowStat; label: string }[]
  visColIdx: number[]
  visRowIdx: number[]

  // Sub-column (advanced banner) rename and menus.
  advEdit: { kind: 'leaf' | 'parent'; key: string } | null
  advDraft: string
  setAdvDraft: (value: string) => void
  startAdvEdit: (kind: 'leaf' | 'parent', key: string, current: string) => void
  commitAdvEdit: () => void
  cancelAdvEdit: () => void
  openParentMenu: (e: ReactMouseEvent, span: { label: string; group: string }) => void
  catKey: (c: CrosstabColumn) => string
  dispLeaf: (c: CrosstabColumn) => string
  bannerGroupOf: (c: CrosstabColumn) => BannerColumnGroup | undefined
  openLeafMenu: (c: CrosstabColumn, e: ReactMouseEvent) => void

  // Header selection, rename and drag-and-drop.
  selCats: Set<string>
  toggleCat: (key: string, additive: boolean) => void
  selRows: Set<string>
  selCols: Set<string>
  selectHeader: (dim: 'row' | 'col', label: string, e: ReactMouseEvent) => void
  openHeaderMenu: (dim: 'row' | 'col', label: string, e: ReactMouseEvent) => void
  headerEdit: { dim: 'row' | 'col'; label: string } | null
  headerDraft: string
  setHeaderDraft: (value: string) => void
  startHeaderEdit: (dim: 'row' | 'col', label: string) => void
  commitHeaderEdit: () => void
  cancelHeaderEdit: () => void
  rowGroupLabels: Set<string>
  colGroupLabels: Set<string>
  dispRow: (label: string) => string
  dispCol: (label: string) => string
  dropClass: (key: string) => string
  onHeaderDragOver: (
    e: ReactDragEvent,
    key: string,
    orient: 'h' | 'v',
    allowGroup: boolean,
  ) => void
  onHeaderDragLeave: (key: string) => void
  onHeaderDrop: (
    e: ReactDragEvent,
    dim: 'row' | 'col',
    targetIdx: number,
    orient: 'h' | 'v',
    allowGroup: boolean,
  ) => void
  startDrag: (e: ReactDragEvent, dim: 'row' | 'col', label: string, seg?: number) => void

  // Body cells and summary cells.
  selCells: Set<string>
  selectBodyCell: (ri: number, ci: number, e: ReactMouseEvent) => void
  openCellMenu: (ri: number, ci: number, e: ReactMouseEvent) => void
  selectMeanCell: (ci: number, e: ReactMouseEvent) => void
  openMeanMenu: (ci: number, e: ReactMouseEvent) => void
  cellLines: (
    count: number,
    colBase: number,
    rowTotal: number,
    corr?: number | null,
  ) => { key: CellStat; text: string }[]
  summaryColValue: (key: SummaryColStat, ri: number) => string
  summaryRowValue: (key: SummaryRowStat, ci: number) => string
  summaryRowCorner: (key: SummaryRowStat) => string
  sigOn: boolean
  letterMap: Map<string, string>
  arrowsOn: boolean
  lettersOn: boolean

  // NET/merge groups and hidden items.
  rowGroups: CrosstabGroup[]
  columnGroups: CrosstabGroup[]
  renameRowGroup: (id: string, label: string) => boolean
  removeRowGroup: (id: string) => void
  renameColGroup: (id: string, label: string) => boolean
  removeColGroup: (id: string) => void
  hiddenRowList: string[]
  hiddenColList: string[]
  rowRemoved: Set<string>
  colRemoved: Set<string>
  unhide: (dim: 'row' | 'col', label: string) => void
  hiddenCatList: { key: string; label: string }[]
  hiddenParentList: { group: string; label: string }[]
  unhideCat: (key: string) => void
  unhideParent: (group: string) => void

  // Caption and notice.
  weightLabel: string | null
  filterLabel: string | null
  notice: string | null
  dismissNotice: () => void
}

export function CrosstabResultGrid({
  result,
  margins,
  twoLevel,
  cellStatLabels,
  topSpans,
  activeSummaryCols,
  activeSummaryRows,
  visColIdx,
  visRowIdx,
  advEdit,
  advDraft,
  setAdvDraft,
  startAdvEdit,
  commitAdvEdit,
  cancelAdvEdit,
  openParentMenu,
  catKey,
  dispLeaf,
  bannerGroupOf,
  openLeafMenu,
  selCats,
  toggleCat,
  selRows,
  selCols,
  selectHeader,
  openHeaderMenu,
  headerEdit,
  headerDraft,
  setHeaderDraft,
  startHeaderEdit,
  commitHeaderEdit,
  cancelHeaderEdit,
  rowGroupLabels,
  colGroupLabels,
  dispRow,
  dispCol,
  dropClass,
  onHeaderDragOver,
  onHeaderDragLeave,
  onHeaderDrop,
  startDrag,
  selCells,
  selectBodyCell,
  openCellMenu,
  selectMeanCell,
  openMeanMenu,
  cellLines,
  summaryColValue,
  summaryRowValue,
  summaryRowCorner,
  sigOn,
  letterMap,
  arrowsOn,
  lettersOn,
  rowGroups,
  columnGroups,
  renameRowGroup,
  removeRowGroup,
  renameColGroup,
  removeColGroup,
  hiddenRowList,
  hiddenColList,
  rowRemoved,
  colRemoved,
  unhide,
  hiddenCatList,
  hiddenParentList,
  unhideCat,
  unhideParent,
  weightLabel,
  filterLabel,
  notice,
  dismissNotice,
}: CrosstabResultGridProps) {
  return (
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
                      onContextMenu={(e) => openParentMenu(e, span)}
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
                            else if (e.key === 'Escape') cancelAdvEdit()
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
                            else if (e.key === 'Escape') cancelAdvEdit()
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
                          {sigOn && lettersOn && c.letter && letterMap.has(c.letter) && (
                            <span className="ct-col-letter">{letterMap.get(c.letter)}</span>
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
                        else if (e.key === 'Escape') cancelHeaderEdit()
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
                      {sigOn && lettersOn && c.letter && letterMap.has(c.letter) && (
                        <span className="ct-col-letter">{letterMap.get(c.letter)}</span>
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
                        else if (e.key === 'Escape') cancelHeaderEdit()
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
                    lettersOn && cell.sig_higher
                      ? remapSigLetters(cell.sig_higher, letterMap)
                      : []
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
            {weightLabel ? ` – ${weightLabel}` : ''}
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
        {filterLabel && <>, Filter: {filterLabel}</>}
      </p>

      {notice && (
        <p className="ct-notice" onClick={dismissNotice} title="Dismiss">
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
                  <GroupLabelInput
                    key={g.label}
                    label={g.label}
                    onCommit={(label) => renameRowGroup(g.id, label)}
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
                  <GroupLabelInput
                    key={g.label}
                    label={g.label}
                    onCommit={(label) => renameColGroup(g.id, label)}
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
  )
}

// A group label keys its settings and refetches the table, so it is committed
// on Enter/blur rather than per keystroke. A refused name reverts.
function GroupLabelInput({
  label,
  onCommit,
}: {
  label: string
  onCommit: (label: string) => boolean
}) {
  const [draft, setDraft] = useState(label)
  function commit() {
    if (draft !== label && !onCommit(draft)) setDraft(label)
  }
  return (
    <input
      className="cell-input"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') setDraft(label)
      }}
    />
  )
}
