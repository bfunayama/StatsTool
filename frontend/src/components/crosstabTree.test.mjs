import { deepStrictEqual, strictEqual } from 'node:assert'
import { test } from 'node:test'
import {
  applyCategoryEdits,
  applyCategorySettings,
  applyTreeClick,
  categoryJson,
  categoryKeyForColumn,
  categoryKeyForColumnValue,
  categoryKeyForRow,
  columnKeyOf,
  countAnalyses,
  flattenTree,
  selectionAnalyses,
  sharedValue,
  statState,
  topLevelSelection,
} from './crosstabTree.ts'

const table = (id, children = []) => ({ id, name: id, kind: 'crosstab', children, spec: null, version: 1 })
const folder = (id, children = []) => ({ id, name: id, kind: 'folder', children, spec: null, version: 1 })

const tree = [
  table('t1'),
  folder('f1', [table('t2'), folder('f2', [table('t3')]), table('t4')]),
  table('t5'),
]

test('flattenTree marks items inside collapsed folders as hidden', () => {
  const items = flattenTree(tree, new Set(['f1']))
  const visible = items.filter((i) => i.visible).map((i) => i.id)
  deepStrictEqual(visible, ['t1', 'f1', 't5'])
  deepStrictEqual(
    flattenTree(tree, new Set()).map((i) => i.id),
    ['t1', 'f1', 't2', 'f2', 't3', 't4', 't5'],
  )
})

test('plain click selects one item and sets the anchor', () => {
  const items = flattenTree(tree, new Set())
  deepStrictEqual(applyTreeClick(items, { ids: ['t1'], anchor: 't1' }, 't5', { toggle: false, range: false }), {
    ids: ['t5'],
    anchor: 't5',
  })
})

test('cmd/ctrl click toggles items of the same kind', () => {
  const items = flattenTree(tree, new Set())
  let sel = applyTreeClick(items, { ids: [], anchor: null }, 't1', { toggle: true, range: false })
  sel = applyTreeClick(items, sel, 't5', { toggle: true, range: false })
  deepStrictEqual(sel.ids, ['t1', 't5'])
  sel = applyTreeClick(items, sel, 't1', { toggle: true, range: false })
  deepStrictEqual(sel.ids, ['t5'])
})

test('folders and tables never mix in one selection', () => {
  const items = flattenTree(tree, new Set())
  let sel = applyTreeClick(items, { ids: [], anchor: null }, 't1', { toggle: true, range: false })
  sel = applyTreeClick(items, sel, 'f1', { toggle: true, range: false })
  deepStrictEqual(sel, { ids: ['f1'], anchor: 'f1' })
})

test('shift click selects the visible run of same-kind items from the anchor', () => {
  const items = flattenTree(tree, new Set())
  const sel = applyTreeClick(items, { ids: ['t1'], anchor: 't1' }, 't4', { toggle: false, range: true })
  deepStrictEqual(sel.ids, ['t1', 't2', 't3', 't4'])
  strictEqual(sel.anchor, 't1')
})

test('shift click skips items hidden inside collapsed folders', () => {
  const items = flattenTree(tree, new Set(['f1']))
  const sel = applyTreeClick(items, { ids: ['t1'], anchor: 't1' }, 't5', { toggle: false, range: true })
  deepStrictEqual(sel.ids, ['t1', 't5'])
})

test('topLevelSelection drops nodes whose ancestor is also selected', () => {
  deepStrictEqual(
    topLevelSelection(tree, ['f1', 't2', 't5']).map((n) => n.id),
    ['f1', 't5'],
  )
})

test('selectionAnalyses: a selected folder covers its direct analysis children only', () => {
  deepStrictEqual(
    selectionAnalyses(tree, ['f1']).map((n) => n.id),
    ['t2', 't4'],
  )
  deepStrictEqual(
    selectionAnalyses(tree, ['t5', 't3']).map((n) => n.id),
    ['t3', 't5'],
  )
})

test('countAnalyses counts tables without folders', () => {
  strictEqual(countAnalyses(tree[1]), 3)
  strictEqual(countAnalyses(table('x')), 1)
})

test('sharedValue reports mixed values', () => {
  deepStrictEqual(sharedValue(['a', 'a']), { value: 'a', mixed: false })
  deepStrictEqual(sharedValue(['a', 'b']), { value: undefined, mixed: true })
  deepStrictEqual(sharedValue([]), { value: undefined, mixed: false })
})

test('statState distinguishes all, none and some', () => {
  strictEqual(statState(0, 3), 'none')
  strictEqual(statState(3, 3), 'all')
  strictEqual(statState(1, 3), 'some')
  strictEqual(statState(0, 0), 'none')
})

test('columnKeyOf treats a single Pick-Any segment as its question', () => {
  strictEqual(columnKeyOf({ column: null, banner: [{ variables: [], question: 'Q1' }] }, '__total__'), 'q:Q1')
  strictEqual(columnKeyOf({ column: 'age', banner: [] }, '__total__'), 'age')
  strictEqual(columnKeyOf({ column: null, banner: [] }, '__total__'), '__total__')
})

test('category keys follow the row and column variable or Pick-Any question', () => {
  strictEqual(categoryKeyForRow({ kind: 'variable', ref: 'Age' }), 'v:Age')
  strictEqual(categoryKeyForRow({ kind: 'question', ref: 'Q1' }), 'q:Q1')
  strictEqual(categoryKeyForRow({ kind: 'total', ref: '' }), null)
  strictEqual(categoryKeyForColumn({ column: 'Gender', banner: [] }), 'v:Gender')
  strictEqual(categoryKeyForColumn({ column: null, banner: [{ variables: [], question: 'Q1' }] }), 'q:Q1')
  strictEqual(categoryKeyForColumn({ column: null, banner: [] }), null)
  strictEqual(
    categoryKeyForColumn({ column: null, banner: [{ variables: ['Age'] }] }),
    null,
  )
  strictEqual(categoryKeyForColumnValue('__total__', '__total__'), null)
  strictEqual(categoryKeyForColumnValue('q:Q1', '__total__'), 'q:Q1')
  strictEqual(categoryKeyForColumnValue('Gender', '__total__'), 'v:Gender')
})

test('categoryJson ignores key and hidden order but not group order', () => {
  const a = { groups: [], renames: { x: 'X', y: 'Y' }, hidden: ['a', 'b'], order: [] }
  const b = { groups: [], renames: { y: 'Y', x: 'X' }, hidden: ['b', 'a'], order: [] }
  strictEqual(categoryJson(a), categoryJson(b))
  const c = { ...a, order: ['y', 'x'] }
  strictEqual(categoryJson(a) === categoryJson(c), false)
})

const specFor = (row, column, extra = {}) => ({
  row,
  column,
  banner: [],
  filter_id: null,
  weight: null,
  display: { cell_stats: [], summary_rows: [], summary_cols: [], significance: [] },
  row_groups: [],
  column_groups: [],
  row_renames: {},
  column_renames: {},
  row_hidden: [],
  column_hidden: [],
  row_order: [],
  column_order: [],
  ...extra,
})
const tableNode = (id, spec) => ({ id, name: id, kind: 'crosstab', children: [], spec, version: 1 })
const NET = { groups: [{ id: 'g1', label: 'Top', members: ['A', 'B'], mode: 'net' }], renames: { A: 'Alpha' }, hidden: ['C'], order: ['B', 'A'] }

test('applyCategorySettings writes to matching rows and columns, recursively', () => {
  const tree = [
    {
      id: 'folder',
      name: 'Folder',
      kind: 'folder',
      spec: null,
      version: 1,
      children: [
        tableNode('rowMatch', specFor({ kind: 'variable', ref: 'Sat' }, 'Gender')),
        tableNode('colMatch', specFor({ kind: 'total', ref: '' }, 'Sat')),
        tableNode('other', specFor({ kind: 'variable', ref: 'Age' }, 'Gender')),
      ],
    },
  ]
  const out = applyCategorySettings(tree, 'v:Sat', NET)
  const [rowT, colT, other] = out[0].children
  deepStrictEqual(rowT.spec.row_groups, NET.groups)
  deepStrictEqual(rowT.spec.row_renames, NET.renames)
  deepStrictEqual(rowT.spec.row_hidden, ['C'])
  deepStrictEqual(rowT.spec.row_order, ['B', 'A'])
  deepStrictEqual(rowT.spec.column_groups, [])
  deepStrictEqual(colT.spec.column_groups, NET.groups)
  deepStrictEqual(colT.spec.column_hidden, ['C'])
  deepStrictEqual(colT.spec.row_groups, [])
  deepStrictEqual(other.spec, tree[0].children[2].spec)
  // The input tree is not mutated.
  deepStrictEqual(tree[0].children[0].spec.row_groups, [])
})

test('applyCategoryEdits applies each key in turn', () => {
  const tree = [tableNode('t', specFor({ kind: 'variable', ref: 'A' }, 'B'))]
  const out = applyCategoryEdits(tree, {
    'v:A': NET,
    'v:B': { groups: [], renames: { z: 'Z' }, hidden: [], order: [] },
  })
  deepStrictEqual(out[0].spec.row_groups, NET.groups)
  deepStrictEqual(out[0].spec.column_renames, { z: 'Z' })
})
