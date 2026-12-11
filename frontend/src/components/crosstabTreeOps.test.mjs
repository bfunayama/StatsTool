import { deepStrictEqual, notStrictEqual, strictEqual } from 'node:assert'
import { test } from 'node:test'
import {
  duplicateNode,
  findNode,
  findParentId,
  insertRelative,
  moveNode,
  removeNode,
} from './crosstabTreeOps.ts'

const table = (id, children = []) => ({ id, name: id, kind: 'crosstab', children, spec: null, version: 1 })
const folder = (id, children = []) => ({ id, name: id, kind: 'folder', children, spec: null, version: 1 })

const ids = (nodes) => nodes.map((n) => n.id)

test('moveNode reorders siblings before and after a target', () => {
  const tree = [table('a'), table('b'), table('c')]
  deepStrictEqual(ids(moveNode(tree, 'c', 'a', 'before')), ['c', 'a', 'b'])
  deepStrictEqual(ids(moveNode(tree, 'a', 'c', 'after')), ['b', 'c', 'a'])
})

test('moveNode moves a node into a folder', () => {
  const tree = [table('a'), folder('f', [table('x')])]
  const moved = moveNode(tree, 'a', 'f', 'inside')
  deepStrictEqual(ids(moved), ['f'])
  deepStrictEqual(ids(findNode(moved, 'f').children), ['x', 'a'])
})

test('moveNode moves a node out of a folder to the top level', () => {
  const tree = [folder('f', [table('x')])]
  const moved = moveNode(tree, 'x', null, 'inside')
  deepStrictEqual(ids(moved), ['f', 'x'])
  deepStrictEqual(ids(findNode(moved, 'f').children), [])
})

test('moveNode refuses to drop a folder into its own subtree', () => {
  const tree = [folder('f', [folder('g', [table('x')])])]
  strictEqual(moveNode(tree, 'f', 'g', 'inside'), tree)
})

test('moveNode is a no-op when dropped onto itself', () => {
  const tree = [table('a'), table('b')]
  strictEqual(moveNode(tree, 'a', 'a', 'before'), tree)
})

test('insertRelative returns null when the target is absent', () => {
  strictEqual(insertRelative([table('a')], 'missing', table('n'), 'after'), null)
})

test('removeNode deletes a node at any depth without mutating the input', () => {
  const tree = [folder('f', [table('x'), table('y')])]
  const next = removeNode(tree, 'x')
  deepStrictEqual(ids(findNode(next, 'f').children), ['y'])
  deepStrictEqual(ids(findNode(tree, 'f').children), ['x', 'y'])
})

test('findParentId reports the containing folder, null at top level, undefined when absent', () => {
  const tree = [table('a'), folder('f', [table('x')])]
  strictEqual(findParentId(tree, 'a', null), null)
  strictEqual(findParentId(tree, 'x', null), 'f')
  strictEqual(findParentId(tree, 'missing', null), undefined)
})

test('duplicateNode assigns fresh ids and renames only the top node', () => {
  const original = folder('f', [table('x')])
  const copy = duplicateNode(original)
  notStrictEqual(copy.id, original.id)
  strictEqual(copy.name, 'Copy of f')
  notStrictEqual(copy.children[0].id, 'x')
  strictEqual(copy.children[0].name, 'x')
})
