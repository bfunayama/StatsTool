import type { BannerColumnGroup, CrosstabColumn, CrosstabGroup } from '../api'
import { CATSEP, TOTAL } from './crosstabOptions'

type Dim = 'row' | 'col'

export interface HeaderMenuState {
  x: number
  y: number
  dim: Dim
  label: string
}

export interface BannerMenuState {
  x: number
  y: number
  kind: 'leaf' | 'parent'
  seg: number
  label: string
  group: string
}

export interface CrosstabHeaderMenuProps {
  menu: HeaderMenuState
  selRows: Set<string>
  selCols: Set<string>
  rowGroupLabels: Set<string>
  colGroupLabels: Set<string>
  rowGroups: CrosstabGroup[]
  columnGroups: CrosstabGroup[]
  rowHidden: Set<string>
  colHidden: Set<string>
  rowValue: string
  colValue: string
  resultColumns?: CrosstabColumn[]
  correlationOn: boolean
  onClose: () => void
  mergeSelected: (dim: Dim) => void
  netSelected: (dim: Dim) => void
  hideSelected: (dim: Dim) => void
  hideItem: (dim: Dim, label: string) => void
  startHeaderEdit: (dim: Dim, label: string) => void
  removeSelected: (dim: Dim) => void
  removeLabels: (dim: Dim, labels: string[]) => void
  unhideMany: (dim: Dim, labels: string[]) => void
  unhideAll: (dim: Dim) => void
  toggleGroupMode: (dim: Dim, label: string) => void
  ungroup: (dim: Dim, label: string) => void
}

export function CrosstabHeaderMenu({
  menu,
  selRows,
  selCols,
  rowGroupLabels,
  colGroupLabels,
  rowGroups,
  columnGroups,
  rowHidden,
  colHidden,
  rowValue,
  colValue,
  resultColumns,
  correlationOn,
  onClose,
  mergeSelected,
  netSelected,
  hideSelected,
  hideItem,
  startHeaderEdit,
  removeSelected,
  removeLabels,
  unhideMany,
  unhideAll,
  toggleGroupMode,
  ungroup,
}: CrosstabHeaderMenuProps) {
  const sel = menu.dim === 'row' ? selRows : selCols
  const multi = sel.size >= 2 && sel.has(menu.label)
  const isGroup = (menu.dim === 'row' ? rowGroupLabels : colGroupLabels).has(
    menu.label,
  )
  const mode = (menu.dim === 'row' ? rowGroups : columnGroups).find(
    (g) => g.label === menu.label,
  )?.mode
  // Total has no sub-base to rebase against: removing it would drop every respondent.
  const isTotalHeader = (label: string) =>
    menu.dim === 'row'
      ? rowValue === 'total' && label === 'Total'
      : label === 'Total' &&
        (colValue === TOTAL ||
          (resultColumns?.find((c) => c.label === 'Total')?.group ?? '').endsWith(
            '__total__',
          ))
  const removeTargets = multi ? [...sel] : [menu.label]
  const removeBlockReason = correlationOn
    ? 'Not available on correlation tables: there is no base to rebase. Use Hide instead.'
    : removeTargets.some(isTotalHeader)
      ? 'Total cannot be removed because that would remove every respondent. Use Hide instead.'
      : null
  const hiddenSet = menu.dim === 'row' ? rowHidden : colHidden
  const hiddenTargets = (multi ? [...sel] : [menu.label]).filter((l) => hiddenSet.has(l))
  const noun = menu.dim === 'row' ? 'rows' : 'columns'

  return (
    <>
      <div className="ct-menu-backdrop" onClick={onClose} />
      <div className="ct-menu" style={{ left: menu.x, top: menu.y }}>
        {multi && (
          <>
            <button
              onClick={() => {
                mergeSelected(menu.dim)
                onClose()
              }}
            >
              Merge {sel.size} {noun}
            </button>
            <button
              onClick={() => {
                netSelected(menu.dim)
                onClose()
              }}
            >
              NET {sel.size} {noun}
            </button>
          </>
        )}
        <button
          onClick={() => {
            if (multi) hideSelected(menu.dim)
            else hideItem(menu.dim, menu.label)
            onClose()
          }}
        >
          {multi ? `Hide ${sel.size} selected` : 'Hide'}
        </button>
        {!multi && (
          <button
            onClick={() => {
              onClose()
              startHeaderEdit(menu.dim, menu.label)
            }}
          >
            Rename
          </button>
        )}
        <button
          disabled={removeBlockReason !== null}
          title={removeBlockReason ?? undefined}
          onClick={() => {
            if (multi) removeSelected(menu.dim)
            else removeLabels(menu.dim, [menu.label])
            onClose()
          }}
        >
          {multi ? `Remove ${sel.size} selected` : 'Remove'}
        </button>
        {hiddenTargets.length > 0 && (
          <button
            onClick={() => {
              unhideMany(menu.dim, hiddenTargets)
              onClose()
            }}
          >
            {multi ? `Unhide ${hiddenTargets.length} selected` : 'Unhide'}
          </button>
        )}
        {hiddenSet.size > 0 && (
          <button
            onClick={() => {
              unhideAll(menu.dim)
              onClose()
            }}
          >
            Unhide all hidden {noun} ({hiddenSet.size})
          </button>
        )}
        {isGroup && !multi && (
          <>
            <button
              onClick={() => {
                toggleGroupMode(menu.dim, menu.label)
                onClose()
              }}
            >
              {mode === 'net' ? 'Show as merge' : 'Show as NET'}
            </button>
            <button
              onClick={() => {
                ungroup(menu.dim, menu.label)
                onClose()
              }}
            >
              Ungroup
            </button>
          </>
        )}
      </div>
    </>
  )
}

export interface CrosstabCellMenuProps {
  x: number
  y: number
  selCells: Set<string>
  correlationOn: boolean
  onClose: () => void
  runCellSigTest: () => void
  createFilterFromSelection: () => void
  copyCells: () => void
}

export function CrosstabCellMenu({
  x,
  y,
  selCells,
  correlationOn,
  onClose,
  runCellSigTest,
  createFilterFromSelection,
  copyCells,
}: CrosstabCellMenuProps) {
  const keys = [...selCells]
  const means = keys.filter((k) => k.startsWith('mean:')).length
  const body = keys.length - means
  const sameKind = means === 0 || body === 0
  const sigEnabled = !correlationOn && keys.length === 2 && sameKind
  const filterEnabled = !correlationOn && body > 0

  return (
    <>
      <div className="ct-menu-backdrop" onClick={onClose} />
      <div className="ct-menu" style={{ left: x, top: y }}>
        <button
          disabled={!sigEnabled}
          title={
            correlationOn
              ? 'Not available on correlation tables.'
              : 'Select exactly two percentages, or two Means.'
          }
          onClick={() => {
            runCellSigTest()
            onClose()
          }}
        >
          Significance test
        </button>
        <button
          disabled={!filterEnabled}
          title={correlationOn ? 'Not available on correlation tables.' : undefined}
          onClick={() => {
            createFilterFromSelection()
            onClose()
          }}
        >
          Create filter from selection
        </button>
        <button
          onClick={() => {
            copyCells()
            onClose()
          }}
        >
          Copy value{selCells.size === 1 ? '' : 's'}
        </button>
      </div>
    </>
  )
}

export interface CrosstabBannerMenuProps {
  menu: BannerMenuState
  selCats: Set<string>
  bannerGroups: BannerColumnGroup[]
  catHidden: Set<string>
  parentHidden: Set<string>
  catRenames: Record<string, string>
  onClose: () => void
  makeBannerGroup: (mode: 'net' | 'merge') => void
  hideCat: (key: string) => void
  hideParent: (group: string) => void
  startAdvEdit: (kind: 'leaf' | 'parent', key: string, current: string) => void
  removeCats: (keys: string[]) => void
  removeCat: (key: string) => void
  removeParent: (group: string) => void
  unhideCats: (keys: string[]) => void
  unhideParent: (group: string) => void
  unhideAllBanner: () => void
  toggleBannerMode: (seg: number, label: string) => void
  ungroupBanner: (seg: number, label: string) => void
}

export function CrosstabBannerMenu({
  menu,
  selCats,
  bannerGroups,
  catHidden,
  parentHidden,
  catRenames,
  onClose,
  makeBannerGroup,
  hideCat,
  hideParent,
  startAdvEdit,
  removeCats,
  removeCat,
  removeParent,
  unhideCats,
  unhideParent,
  unhideAllBanner,
  toggleBannerMode,
  ungroupBanner,
}: CrosstabBannerMenuProps) {
  const grp =
    menu.kind === 'leaf'
      ? bannerGroups.find((g) => g.seg === menu.seg && g.label === menu.label)
      : undefined
  const leafKey = `${menu.seg}${CATSEP}${menu.label}`
  const multi = menu.kind === 'leaf' && selCats.size >= 2 && selCats.has(leafKey)

  return (
    <>
      <div className="ct-menu-backdrop" onClick={onClose} />
      <div className="ct-menu" style={{ left: menu.x, top: menu.y }}>
        {multi && (
          <>
            <button
              onClick={() => {
                makeBannerGroup('merge')
                onClose()
              }}
            >
              Merge {selCats.size} sub-columns
            </button>
            <button
              onClick={() => {
                makeBannerGroup('net')
                onClose()
              }}
            >
              NET {selCats.size} sub-columns
            </button>
          </>
        )}
        <button
          onClick={() => {
            if (menu.kind === 'leaf') hideCat(leafKey)
            else hideParent(menu.group)
            onClose()
          }}
        >
          {menu.kind === 'parent' ? 'Hide group' : 'Hide'}
        </button>
        {!multi && (
          <button
            onClick={() => {
              onClose()
              if (menu.kind === 'leaf') {
                startAdvEdit('leaf', leafKey, catRenames[leafKey] ?? menu.label)
              } else {
                startAdvEdit('parent', menu.group, menu.label)
              }
            }}
          >
            Rename
          </button>
        )}
        <button
          onClick={() => {
            if (multi) removeCats([...selCats])
            else if (menu.kind === 'leaf') removeCat(leafKey)
            else removeParent(menu.group)
            onClose()
          }}
        >
          {multi
            ? `Remove ${selCats.size} selected`
            : menu.kind === 'parent'
              ? 'Remove group'
              : 'Remove'}
        </button>
        {(() => {
          const catTargets = multi ? [...selCats] : menu.kind === 'leaf' ? [leafKey] : []
          const hiddenCats = catTargets.filter((k) => catHidden.has(k))
          const groupHidden = menu.kind === 'parent' && parentHidden.has(menu.group)
          const totalHidden = catHidden.size + parentHidden.size
          return (
            <>
              {hiddenCats.length > 0 && (
                <button
                  onClick={() => {
                    unhideCats(hiddenCats)
                    onClose()
                  }}
                >
                  {multi ? `Unhide ${hiddenCats.length} selected` : 'Unhide'}
                </button>
              )}
              {groupHidden && (
                <button
                  onClick={() => {
                    unhideParent(menu.group)
                    onClose()
                  }}
                >
                  Unhide group
                </button>
              )}
              {totalHidden > 0 && (
                <button
                  onClick={() => {
                    unhideAllBanner()
                    onClose()
                  }}
                >
                  Unhide all hidden banner items ({totalHidden})
                </button>
              )}
            </>
          )
        })()}
        {grp && !multi && (
          <>
            <button
              onClick={() => {
                toggleBannerMode(menu.seg, menu.label)
                onClose()
              }}
            >
              {grp.mode === 'net' ? 'Show as merge' : 'Show as NET'}
            </button>
            <button
              onClick={() => {
                ungroupBanner(menu.seg, menu.label)
                onClose()
              }}
            >
              Ungroup
            </button>
          </>
        )}
      </div>
    </>
  )
}
