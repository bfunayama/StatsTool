import type { CrosstabNode, SavedCrosstabSpec } from '../api'

// Immutable operations on the saved-crosstab node tree.

export function findNode(nodes: CrosstabNode[], id: string): CrosstabNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const inChild = findNode(node.children, id)
    if (inChild) return inChild
  }
  return null
}

// Id of the folder that contains `childId` (null = top level; undefined = absent).
export function findParentId(
  nodes: CrosstabNode[],
  childId: string,
  parent: string | null,
): string | null | undefined {
  for (const node of nodes) {
    if (node.id === childId) return parent
    const found = findParentId(node.children, childId, node.id)
    if (found !== undefined) return found
  }
  return undefined
}

export function updateNode(
  nodes: CrosstabNode[],
  id: string,
  patch: Partial<CrosstabNode>,
): CrosstabNode[] {
  return nodes.map((node) =>
    node.id === id
      ? { ...node, ...patch }
      : { ...node, children: updateNode(node.children, id, patch) },
  )
}

export function removeNode(nodes: CrosstabNode[], id: string): CrosstabNode[] {
  return nodes
    .filter((node) => node.id !== id)
    .map((node) => ({ ...node, children: removeNode(node.children, id) }))
}

export function insertNode(
  nodes: CrosstabNode[],
  parentId: string | null,
  node: CrosstabNode,
): CrosstabNode[] {
  if (parentId === null) return [...nodes, node]
  return nodes.map((n) =>
    n.id === parentId
      ? { ...n, children: [...n.children, node] }
      : { ...n, children: insertNode(n.children, parentId, node) },
  )
}

// Deep copy of a node (and its descendants) with fresh ids and a cloned spec.
export function duplicateNode(node: CrosstabNode, rename = true): CrosstabNode {
  return {
    ...node,
    id: crypto.randomUUID(),
    name: rename ? `Copy of ${node.name}` : node.name,
    spec: node.spec ? structuredClone(node.spec) : null,
    children: node.children.map((c) => duplicateNode(c, false)),
  }
}

// Starting spec for "+ Table" when there is nothing to copy yet.
export function defaultTableSpec(): SavedCrosstabSpec {
  return {
    row: { kind: 'total', ref: '' },
    column: null,
    banner: [],
    filter_id: null,
    weight: null,
    display: {
      cell_stats: ['col_pct'],
      summary_rows: ['total_count'],
      summary_cols: [],
      significance: [],
    },
    row_groups: [],
    column_groups: [],
    row_renames: {},
    column_renames: {},
    row_hidden: [],
    column_hidden: [],
    row_removed: [],
    column_removed: [],
    banner_cat_removed: [],
    banner_parent_removed: [],
    row_order: [],
    column_order: [],
    correlation: false,
    corr_with: null,
  }
}

export type DropPosition = 'before' | 'after' | 'inside'

// Insert `node` immediately before/after the sibling identified by targetId,
// searching recursively. Returns a new tree, or null if target wasn't found.
export function insertRelative(
  nodes: CrosstabNode[],
  targetId: string,
  node: CrosstabNode,
  position: 'before' | 'after',
): CrosstabNode[] | null {
  const idx = nodes.findIndex((n) => n.id === targetId)
  if (idx >= 0) {
    const at = position === 'before' ? idx : idx + 1
    return [...nodes.slice(0, at), node, ...nodes.slice(at)]
  }
  let changed = false
  const mapped = nodes.map((n) => {
    const res = insertRelative(n.children, targetId, node, position)
    if (res) {
      changed = true
      return { ...n, children: res }
    }
    return n
  })
  return changed ? mapped : null
}

// Move a node within the tree relative to a target (reorder or into a folder).
// A folder can never be dropped into itself or one of its descendants.
export function moveNode(
  tree: CrosstabNode[],
  dragId: string,
  targetId: string | null,
  position: DropPosition,
): CrosstabNode[] {
  if (dragId === targetId) return tree
  const node = findNode(tree, dragId)
  if (!node) return tree
  // Reject dropping onto own subtree.
  if (targetId && findNode([node], targetId)) return tree
  const removed = removeNode(tree, dragId)
  if (position === 'inside') return insertNode(removed, targetId, node)
  if (targetId === null) return [...removed, node]
  return insertRelative(removed, targetId, node, position) ?? tree
}
