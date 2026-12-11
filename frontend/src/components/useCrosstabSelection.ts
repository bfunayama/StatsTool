import { useCallback, useState, type MouseEvent as ReactMouseEvent } from 'react'

// Selection state for the crosstab result grid. Only one kind (row/column
// headers, sub-columns, or body cells) is active at a time; keepOnly clears
// the others so they never overlap.
export function useCrosstabSelection(visRowIdx: number[], visColIdx: number[]) {
  const [selCats, setSelCats] = useState<Set<string>>(new Set())
  const [selRows, setSelRows] = useState<Set<string>>(new Set())
  const [selCols, setSelCols] = useState<Set<string>>(new Set())
  const [anchorRow, setAnchorRow] = useState<string | null>(null)
  const [anchorCol, setAnchorCol] = useState<string | null>(null)
  // Cell selection: click, shift-click (rectangle), ⌘/Ctrl-click (toggle).
  const [selCells, setSelCells] = useState<Set<string>>(new Set())
  const [cellAnchor, setCellAnchor] = useState<string | null>(null)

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

  // Stable, so effects can depend on them without re-subscribing.
  const clearCellSelection = useCallback(() => {
    setSelCells(new Set())
    setCellAnchor(null)
  }, [])

  const clearAllSelection = useCallback(() => {
    clearCellSelection()
    setSelRows(new Set())
    setSelCols(new Set())
    setSelCats(new Set())
    setAnchorRow(null)
    setAnchorCol(null)
  }, [clearCellSelection])

  return {
    selCats,
    setSelCats,
    selRows,
    setSelRows,
    selCols,
    setSelCols,
    anchorRow,
    setAnchorRow,
    anchorCol,
    setAnchorCol,
    selCells,
    setSelCells,
    setCellAnchor,
    clearCellSelection,
    clearAllSelection,
    keepOnly,
    selectBodyCell,
    selectMeanCell,
  }
}
