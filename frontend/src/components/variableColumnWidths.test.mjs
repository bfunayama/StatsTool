import { deepStrictEqual, ok } from 'node:assert'
import { test } from 'node:test'
import { DEFAULT_COLUMN_WIDTHS, readColumnWidths, resizeColumns } from './variableColumnWidths.ts'

test('stored widths are validated and invalid layouts fall back to defaults', () => {
  deepStrictEqual(readColumnWidths(null), DEFAULT_COLUMN_WIDTHS)
  deepStrictEqual(readColumnWidths('{bad'), DEFAULT_COLUMN_WIDTHS)
  deepStrictEqual(readColumnWidths('[1,2,3]'), DEFAULT_COLUMN_WIDTHS)
  deepStrictEqual(readColumnWidths('[4,30,28,12,26]'), DEFAULT_COLUMN_WIDTHS)
  deepStrictEqual(readColumnWidths('[4,40,18,12,26]'), [4, 40, 18, 12, 26])
})

test('resizing transfers width only between adjacent columns', () => {
  deepStrictEqual(resizeColumns(DEFAULT_COLUMN_WIDTHS, 1, 100, 1000), [4, 40, 18, 12, 26])
  deepStrictEqual(DEFAULT_COLUMN_WIDTHS, [4, 30, 28, 12, 26])
})

test('dragging is clamped so columns remain usable', () => {
  const wider = resizeColumns(DEFAULT_COLUMN_WIDTHS, 1, 10000, 1000)
  const narrower = resizeColumns(DEFAULT_COLUMN_WIDTHS, 1, -10000, 1000)
  ok(wider[2] >= 10)
  ok(narrower[1] >= 10)
  ok(Math.abs(wider.reduce((a, b) => a + b) - 100) < 1e-8)
  deepStrictEqual(resizeColumns(DEFAULT_COLUMN_WIDTHS, 4, 100, 1000), DEFAULT_COLUMN_WIDTHS)
})
