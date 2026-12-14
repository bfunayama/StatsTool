import type { BannerColumnGroup, CrosstabGroup } from '../api'

/** New index for a banner segment's settings, or null to drop them. */
export type SegmentMap = (seg: number) => number | null

/** Segment ``si`` was removed: later segments shift down one. */
export function segmentRemoved(si: number): SegmentMap {
  return (seg) => (seg === si ? null : seg > si ? seg - 1 : seg)
}

/** Segment ``si`` changed variables: its category settings no longer apply. */
export function segmentReset(si: number): SegmentMap {
  return (seg) => (seg === si ? null : seg)
}

// Banner leaf and parent keys are `${seg}${sep}${rest}`.
function remapKey(key: string, map: SegmentMap, sep: string): string | null {
  const at = key.indexOf(sep)
  const seg = at < 0 ? NaN : Number(key.slice(0, at))
  if (!Number.isInteger(seg)) return key
  const next = map(seg)
  return next === null ? null : `${next}${key.slice(at)}`
}

export function remapSegmentKeys(keys: Iterable<string>, map: SegmentMap, sep: string): string[] {
  const out: string[] = []
  for (const key of keys) {
    const next = remapKey(key, map, sep)
    if (next !== null) out.push(next)
  }
  return out
}

export function remapSegmentRecord(
  record: Record<string, string>,
  map: SegmentMap,
  sep: string,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(record)) {
    const next = remapKey(key, map, sep)
    if (next !== null) out[next] = value
  }
  return out
}

export function remapBannerGroups(
  groups: BannerColumnGroup[],
  map: SegmentMap,
): BannerColumnGroup[] {
  return groups.flatMap((group) => {
    const seg = map(group.seg)
    return seg === null ? [] : [{ ...group, seg }]
  })
}

function absorbOverlappingMerges(
  groups: CrosstabGroup[],
  members: Set<string>,
  absorbed: Set<string>,
) {
  let changed = true
  while (changed) {
    changed = false
    for (const group of groups) {
      if (group.mode !== 'merge' || absorbed.has(group.id)) continue
      if (!group.members.some((member) => members.has(member))) continue
      absorbed.add(group.id)
      for (const member of group.members) members.add(member)
      changed = true
    }
  }
}

export function groupSelectedHeaders(
  groups: CrosstabGroup[],
  headers: string[],
  mode: 'net' | 'merge',
  id: string,
): CrosstabGroup[] {
  const selected = [...new Set(headers)]
  if (selected.length < 2) return groups

  const selectedGroups = groups.filter((group) => selected.includes(group.label))
  const members = new Set(
    selected.flatMap((header) => {
      const group = selectedGroups.find((item) => item.label === header)
      return group ? group.members : [header]
    }),
  )

  // A merge must not overlap another merge: the backend assigns each member
  // to its first merge. Absorb overlapping merges in their entirety.
  const absorbed = new Set(selectedGroups.map((group) => group.id))
  if (mode === 'merge') absorbOverlappingMerges(groups, members, absorbed)

  const remaining = mode === 'merge'
    ? groups.filter((group) => !absorbed.has(group.id))
    : groups
  const orderedMembers = [...members]
  const base = mode === 'net' ? 'NET' : orderedMembers.join(' / ')
  const labels = new Set(remaining.map((group) => group.label))
  let label = base
  let suffix = 2
  while (labels.has(label)) label = `${base} ${suffix++}`
  return [...remaining, { id, label, members: orderedMembers, mode }]
}

export function convertNetToMerge(
  groups: CrosstabGroup[],
  group: CrosstabGroup,
): CrosstabGroup[] {
  const members = new Set(group.members)
  const absorbed = new Set([group.id])
  absorbOverlappingMerges(groups, members, absorbed)
  const orderedMembers = [...members]
  const remaining = groups.filter((item) => !absorbed.has(item.id))
  const base = orderedMembers.join(' / ')
  const labels = new Set(remaining.map((item) => item.label))
  // "NET" or a de-duplicated "NET 2" is an automatic label, so it follows the members.
  const autoNet = /^NET( \d+)?$/.test(group.label)
  let label = autoNet ? base : group.label
  let suffix = 2
  if (autoNet) {
    while (labels.has(label)) label = `${base} ${suffix++}`
  }
  return [...remaining, { ...group, label, members: orderedMembers, mode: 'merge' }]
}
