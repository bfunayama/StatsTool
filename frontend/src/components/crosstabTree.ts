import type { CategorySettings, CrosstabNode, CrosstabRowSpec } from '../api'

// Pure helpers for the Tables tree: highlight selection, bulk scope, and the
// "(mixed)" summaries shown when selected tables disagree.

export interface TreeSelection {
  ids: string[]
  anchor: string | null
}

export interface TreeItem {
  id: string
  isFolder: boolean
  // False when the item sits inside a collapsed folder.
  visible: boolean
}

export const NO_SELECTION: TreeSelection = { ids: [], anchor: null }

// Every node in display order, marking items hidden by a collapsed ancestor.
export function flattenTree(
  nodes: CrosstabNode[],
  collapsed: Set<string>,
  hidden = false,
): TreeItem[] {
  return nodes.flatMap((node) => {
    const isFolder = node.kind === 'folder'
    const childHidden = hidden || (isFolder && collapsed.has(node.id))
    return [
      { id: node.id, isFolder, visible: !hidden },
      ...flattenTree(node.children, collapsed, childHidden),
    ]
  })
}

// Plain click replaces the selection. Cmd/Ctrl toggles an item. Shift selects
// the visible run from the anchor. Folders and tables never mix: a click of the
// other kind starts a fresh selection.
export function applyTreeClick(
  items: TreeItem[],
  sel: TreeSelection,
  id: string,
  mods: { toggle: boolean; range: boolean },
): TreeSelection {
  const clicked = items.find((i) => i.id === id)
  if (!clicked) return { ids: [id], anchor: id }
  const kindOf = new Map(items.map((i) => [i.id, i.isFolder]))
  const sameKind = sel.ids.every((i) => kindOf.get(i) === clicked.isFolder)

  if (mods.range && sel.anchor && kindOf.get(sel.anchor) === clicked.isFolder) {
    const visible = items.filter((i) => i.visible)
    const a = visible.findIndex((i) => i.id === sel.anchor)
    const b = visible.findIndex((i) => i.id === id)
    if (a >= 0 && b >= 0) {
      const [lo, hi] = a < b ? [a, b] : [b, a]
      const ids = visible
        .slice(lo, hi + 1)
        .filter((i) => i.isFolder === clicked.isFolder)
        .map((i) => i.id)
      return { ids, anchor: sel.anchor }
    }
  }

  if (mods.toggle) {
    const base = sameKind ? sel.ids : []
    return base.includes(id)
      ? { ids: base.filter((x) => x !== id), anchor: id }
      : { ids: [...base, id], anchor: id }
  }

  return { ids: [id], anchor: id }
}

// Selected nodes that are not inside another selected node. Deleting these
// removes everything they contain exactly once.
export function topLevelSelection(
  nodes: CrosstabNode[],
  ids: string[],
): CrosstabNode[] {
  const want = new Set(ids)
  const out: CrosstabNode[] = []
  const walk = (list: CrosstabNode[], ancestorSelected: boolean) => {
    for (const node of list) {
      const selected = want.has(node.id)
      if (selected && !ancestorSelected) out.push(node)
      walk(node.children, ancestorSelected || selected)
    }
  }
  walk(nodes, false)
  return out
}

// Analyses (tables, drivers, segmentations) a selection covers, in tree order.
// A selected analysis counts itself; a selected folder counts its direct
// children only.
export function selectionAnalyses(
  nodes: CrosstabNode[],
  ids: string[],
): CrosstabNode[] {
  const want = new Set(ids)
  const out: CrosstabNode[] = []
  const walk = (list: CrosstabNode[], parentSelectedFolder: boolean) => {
    for (const node of list) {
      const isFolder = node.kind === 'folder'
      if (!isFolder && (want.has(node.id) || parentSelectedFolder)) out.push(node)
      walk(node.children, isFolder && want.has(node.id))
    }
  }
  walk(nodes, false)
  return out
}

// Number of analyses (non-folder nodes) inside a node, including itself.
export function countAnalyses(node: CrosstabNode): number {
  const own = node.kind === 'folder' ? 0 : 1
  return own + node.children.reduce((sum, c) => sum + countAnalyses(c), 0)
}

export function sharedValue<T>(values: T[]): { value: T | undefined; mixed: boolean } {
  if (values.length === 0) return { value: undefined, mixed: false }
  const first = values[0]
  return values.every((v) => v === first)
    ? { value: first, mixed: false }
    : { value: undefined, mixed: true }
}

export type StatState = 'all' | 'none' | 'some'

export function statState(count: number, total: number): StatState {
  if (total === 0 || count === 0) return 'none'
  return count === total ? 'all' : 'some'
}

// Column identity for comparing tables. Mirrors how the builder reads a spec:
// a single Pick-Any segment is "q:<id>", other banners compare by content.
export function columnKeyOf(
  spec: {
    column: string | null
    banner?: { variables: string[]; question?: string | null }[]
  },
  total: string,
): string {
  const banner = spec.banner ?? []
  if (!spec.column && banner.length === 1 && banner[0].question && banner[0].variables.length === 0)
    return `q:${banner[0].question}`
  if (banner.length > 0) return `banner:${JSON.stringify(banner)}`
  return spec.column ?? total
}

// Category settings are shared by every table that uses the same variable (or
// Pick-Any question) on a row or column: "v:<name>" or "q:<id>". Advanced banners
// and totals have no shared key.
export function categoryKeyForRow(row: CrosstabRowSpec): string | null {
  if (row.kind === 'variable') return `v:${row.ref}`
  if (row.kind === 'question') return `q:${row.ref}`
  return null
}

export function categoryKeyForColumn(spec: {
  column: string | null
  banner?: { variables?: string[]; question?: string | null }[]
}): string | null {
  const banner = spec.banner ?? []
  if (banner.length === 0) return spec.column ? `v:${spec.column}` : null
  if (
    !spec.column &&
    banner.length === 1 &&
    banner[0].question &&
    (banner[0].variables?.length ?? 0) === 0
  )
    return `q:${banner[0].question}`
  return null
}

// The column picker's value ("total", a variable name, or "q:<id>") as a key.
export function categoryKeyForColumnValue(value: string, total: string): string | null {
  if (value === total) return null
  if (value.startsWith('q:')) return value
  return `v:${value}`
}

// Canonical form for comparing two category settings. Key order and hidden
// order do not matter; group and display order do.
export function categoryJson(s: CategorySettings): string {
  return JSON.stringify({
    groups: s.groups,
    renames: Object.keys(s.renames)
      .sort()
      .map((k) => [k, s.renames[k]]),
    hidden: [...s.hidden].sort(),
    order: s.order,
  })
}

export const EMPTY_CATEGORY: CategorySettings = {
  groups: [],
  renames: {},
  hidden: [],
  order: [],
}

export function categorySettingsFor(
  defaults: Record<string, CategorySettings>,
  key: string | null,
): CategorySettings {
  if (key === null) return EMPTY_CATEGORY
  return defaults[key] ?? EMPTY_CATEGORY
}

// Writes shared settings into every crosstab whose row or column uses `key`.
export function applyCategorySettings(
  nodes: CrosstabNode[],
  key: string,
  s: CategorySettings,
): CrosstabNode[] {
  return nodes.map((node) => {
    const children = applyCategorySettings(node.children, key, s)
    const spec = node.spec
    if (!spec) return { ...node, children }
    let next = spec
    if (categoryKeyForRow(spec.row) === key)
      next = {
        ...next,
        row_groups: s.groups,
        row_renames: s.renames,
        row_hidden: s.hidden,
        row_order: s.order,
      }
    if (categoryKeyForColumn(spec) === key)
      next = {
        ...next,
        column_groups: s.groups,
        column_renames: s.renames,
        column_hidden: s.hidden,
        column_order: s.order,
      }
    return next === spec ? { ...node, children } : { ...node, children, spec: next }
  })
}

export function applyCategoryEdits(
  nodes: CrosstabNode[],
  edits: Record<string, CategorySettings>,
): CrosstabNode[] {
  return Object.entries(edits).reduce(
    (acc, [key, s]) => applyCategorySettings(acc, key, s),
    nodes,
  )
}
