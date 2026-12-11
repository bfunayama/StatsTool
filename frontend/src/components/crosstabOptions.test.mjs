import { strictEqual, deepStrictEqual } from 'node:assert'
import { test } from 'node:test'
import { BULK_ADVANCED, TOTAL, colSelValue, decodeRow, encodeRow } from './crosstabOptions.ts'

const base = { row: { kind: 'total', ref: '' }, column: null, banner: [] }

test('decodeRow and encodeRow round-trip each row kind', () => {
  for (const value of ['total', 'v:Q1', 'q:Grid_2']) {
    strictEqual(encodeRow(decodeRow(value)), value)
  }
  deepStrictEqual(decodeRow('v:Q1'), { kind: 'variable', ref: 'Q1' })
  deepStrictEqual(decodeRow('q:Grid_2'), { kind: 'question', ref: 'Grid_2' })
  deepStrictEqual(decodeRow('total'), { kind: 'total', ref: '' })
})

test('decodeRow returns null for unknown encodings', () => {
  strictEqual(decodeRow(''), null)
  strictEqual(decodeRow('x:Q1'), null)
})

test('encodeRow keeps colons inside refs', () => {
  strictEqual(encodeRow({ kind: 'variable', ref: 'a:b' }), 'v:a:b')
})

test('colSelValue prefers an explicit column', () => {
  strictEqual(colSelValue({ ...base, column: 'Q5' }), 'Q5')
})

test('colSelValue maps a single question banner to q:<id>', () => {
  strictEqual(colSelValue({ ...base, banner: [{ question: 'G1' }] }), 'q:G1')
})

test('colSelValue flags advanced banners', () => {
  strictEqual(colSelValue({ ...base, banner: [{ question: 'G1', variables: ['A'] }] }), BULK_ADVANCED)
  strictEqual(colSelValue({ ...base, banner: [{ variables: ['A'] }, { variables: ['B'] }] }), BULK_ADVANCED)
})

test('colSelValue falls back to the total sample', () => {
  strictEqual(colSelValue({ ...base }), TOTAL)
})
