import { deepStrictEqual, strictEqual } from 'node:assert'
import { test } from 'node:test'
import {
  convertNetToMerge,
  groupSelectedHeaders,
  remapBannerGroups,
  remapSegmentKeys,
  remapSegmentRecord,
  segmentRemoved,
  segmentReset,
} from './crosstabGroups.ts'

const first = { id: 'a', label: 'A / B', members: ['A', 'B'], mode: 'merge' }
const second = { id: 'b', label: 'C / D', members: ['C', 'D'], mode: 'merge' }

test('merge expands groups, removes them, and keeps unrelated groups', () => {
  const other = { id: 'other', label: 'E / F', members: ['E', 'F'], mode: 'merge' }
  deepStrictEqual(groupSelectedHeaders([first, second, other], ['A / B', 'C / D', 'G'], 'merge', 'new'), [
    other,
    { id: 'new', label: 'A / B / C / D / G', members: ['A', 'B', 'C', 'D', 'G'], mode: 'merge' },
  ])
})

test('NET expands members while retaining existing groups', () => {
  const net = { id: 'net', label: 'NET', members: ['X', 'Y'], mode: 'net' }
  deepStrictEqual(groupSelectedHeaders([first, net], ['A / B', 'C'], 'net', 'new'), [
    first, net,
    { id: 'new', label: 'NET 2', members: ['A', 'B', 'C'], mode: 'net' },
  ])
})

test('merge of an overlapping NET absorbs the whole existing merge', () => {
  const net = { id: 'net', label: 'NET', members: ['A', 'C'], mode: 'net' }
  deepStrictEqual(groupSelectedHeaders([first, net], ['NET', 'D'], 'merge', 'new'), [
    { id: 'new', label: 'A / C / D / B', members: ['A', 'C', 'D', 'B'], mode: 'merge' },
  ])
})

test('overlapping selections are deduplicated and single headers are ignored', () => {
  const net = { id: 'net', label: 'NET', members: ['A', 'C'], mode: 'net' }
  deepStrictEqual(groupSelectedHeaders([first, net], ['A / B', 'NET'], 'net', 'new')[2].members, ['A', 'B', 'C'])
  const groups = [first]
  strictEqual(groupSelectedHeaders(groups, ['A / B'], 'merge', 'new'), groups)
})

test('converting a NET to a merge absorbs overlapping merged groups', () => {
  const net = { id: 'net', label: 'NET', members: ['A', 'B', 'C'], mode: 'net' }
  deepStrictEqual(convertNetToMerge([first, net], net), [
    { ...net, label: 'A / B / C', mode: 'merge' },
  ])
})

const SEP = '\u0001'
const key = (seg, rest) => `${seg}${SEP}${rest}`

test('removing a banner segment drops its settings and shifts later ones down', () => {
  const map = segmentRemoved(1)
  deepStrictEqual(
    remapSegmentKeys([key(0, 'A'), key(1, 'B'), key(2, 'C'), key(2, '__var__')], map, SEP),
    [key(0, 'A'), key(1, 'C'), key(1, '__var__')],
  )
  deepStrictEqual(remapSegmentRecord({ [key(1, 'B')]: 'b', [key(2, 'C')]: 'c' }, map, SEP), {
    [key(1, 'C')]: 'c',
  })
  const groups = [
    { id: 'x', seg: 1, label: 'NET', members: ['B'], mode: 'net' },
    { id: 'y', seg: 2, label: 'NET', members: ['C', 'D'], mode: 'net' },
  ]
  deepStrictEqual(remapBannerGroups(groups, map), [{ ...groups[1], seg: 1 }])
})

test('changing a banner segment drops only that segment\'s settings', () => {
  const map = segmentReset(0)
  deepStrictEqual(remapSegmentKeys([key(0, 'A'), key(1, 'B')], map, SEP), [key(1, 'B')])
  // Labels containing the separator keep everything after the segment prefix.
  deepStrictEqual(remapSegmentKeys([key(1, `x${SEP}y`)], segmentRemoved(0), SEP), [
    key(0, `x${SEP}y`),
  ])
})

test('converting a de-duplicated NET label to a merge uses the member label', () => {
  const net2 = { id: 'n2', label: 'NET 2', members: ['C', 'D'], mode: 'net' }
  deepStrictEqual(convertNetToMerge([net2], net2), [
    { ...net2, label: 'C / D', mode: 'merge' },
  ])
})
