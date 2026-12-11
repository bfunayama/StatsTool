import { test } from 'node:test'
import { strictEqual, notStrictEqual } from 'node:assert/strict'
import { specKey } from './specKey.ts'

test('specKey ignores object key order at every level', () => {
  const a = { kind: 'x', row: { ref: 'A', kind: 'v' }, list: [{ b: 1, a: 2 }] }
  const b = { list: [{ a: 2, b: 1 }], row: { kind: 'v', ref: 'A' }, kind: 'x' }
  strictEqual(specKey(a), specKey(b))
})

test('specKey is sensitive to array order', () => {
  notStrictEqual(specKey({ cols: ['a', 'b'] }), specKey({ cols: ['b', 'a'] }))
})

test('specKey detects a changed value', () => {
  notStrictEqual(specKey({ weight: null }), specKey({ weight: 'w1' }))
})
