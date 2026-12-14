import { deepStrictEqual, strictEqual } from 'node:assert'
import { test } from 'node:test'
import { columnLetter, remapSigLetters, visibleLetterMap } from './crosstabStats.ts'

test('column letters follow the spreadsheet scheme', () => {
  deepStrictEqual([0, 1, 25, 26, 27, 51, 52].map(columnLetter), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA'])
})

test('visible columns are re-lettered in display order without gaps', () => {
  // Server letters A–D; B is hidden and D was moved before C.
  const map = visibleLetterMap(['A', 'D', 'C'])
  deepStrictEqual([...map], [['A', 'A'], ['D', 'B'], ['C', 'C']])
  deepStrictEqual(remapSigLetters(['B', 'C', 'D'], map), ['B', 'C'])
  strictEqual(remapSigLetters(['B'], map).length, 0)
})
