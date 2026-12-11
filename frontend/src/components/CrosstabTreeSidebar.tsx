import type { DragEvent, MouseEvent, ReactNode } from 'react'
import type { CrosstabNode } from '../api'
import type { DropPosition } from './crosstabTreeOps'

export interface CrosstabTreeSidebarProps {
  width: number
  tree: CrosstabNode[]
  treeError: string | null
  selectedId: string | null
  pickedIds: Set<string>
  activeFolderId: string | null
  setActiveFolderId: (id: string | null) => void
  collapsed: Set<string>
  toggleCollapse: (id: string) => void
  editingId: string | null
  setEditingId: (id: string | null) => void
  editingName: string
  setEditingName: (name: string) => void
  commitRename: () => void
  startRename: (node: CrosstabNode) => void
  deleteNode: (node: CrosstabNode) => void
  onNodeClick: (e: MouseEvent, node: CrosstabNode) => void
  dragNodeId: string | null
  dropInfo: { targetId: string | null; position: DropPosition } | null
  onNodeDragStart: (e: DragEvent, node: CrosstabNode) => void
  onNodeDragOver: (e: DragEvent, node: CrosstabNode) => void
  onNodeDrop: (e: DragEvent, node: CrosstabNode) => void
  onNodeDragEnd: () => void
  onRootDragOver: (e: DragEvent) => void
  onRootDrop: (e: DragEvent) => void
  newCrosstab: () => void
  newDriver: () => void
  newSegmentation: () => void
  newFolder: () => void
  exporting: boolean
  canExportAll: boolean
  selectedExportCount: number
  selectedCount: number
  exportAll: () => void
  exportSelected: () => void
  copySelected: () => void
  deleteSelected: () => void
}

export function CrosstabTreeSidebar({
  width,
  tree,
  treeError,
  selectedId,
  pickedIds,
  activeFolderId,
  setActiveFolderId,
  collapsed,
  toggleCollapse,
  editingId,
  setEditingId,
  editingName,
  setEditingName,
  commitRename,
  startRename,
  deleteNode,
  onNodeClick,
  dragNodeId,
  dropInfo,
  onNodeDragStart,
  onNodeDragOver,
  onNodeDrop,
  onNodeDragEnd,
  onRootDragOver,
  onRootDrop,
  newCrosstab,
  newDriver,
  newSegmentation,
  newFolder,
  exporting,
  canExportAll,
  selectedExportCount,
  selectedCount,
  exportAll,
  exportSelected,
  copySelected,
  deleteSelected,
}: CrosstabTreeSidebarProps) {
  function renderNodes(nodes: CrosstabNode[], depth: number): ReactNode[] {
    return nodes.flatMap((node) => {
      const isFolder = node.kind === 'folder'
      const isCollapsed = collapsed.has(node.id)
      const drop = dropInfo && dropInfo.targetId === node.id ? dropInfo.position : null
      const classes = [
        'ct-node',
        node.id === selectedId ? 'selected' : '',
        pickedIds.has(node.id) ? 'picked' : '',
        isFolder && node.id === activeFolderId ? 'active-folder' : '',
        node.id === dragNodeId ? 'dragging' : '',
        drop === 'before' ? 'drop-before' : '',
        drop === 'after' ? 'drop-after' : '',
        drop === 'inside' ? 'drop-inside' : '',
      ]
        .filter(Boolean)
        .join(' ')
      const row = (
        <div
          key={node.id}
          className={classes}
          style={{ paddingLeft: `${depth * 1.1 + 0.25}rem` }}
          draggable={editingId !== node.id}
          onDragStart={(e) => onNodeDragStart(e, node)}
          onDragOver={(e) => onNodeDragOver(e, node)}
          onDrop={(e) => onNodeDrop(e, node)}
          onDragEnd={onNodeDragEnd}
        >
          {isFolder ? (
            <button
              className="ct-twisty"
              onClick={() => toggleCollapse(node.id)}
              aria-label="Toggle folder"
            >
              {isCollapsed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="ct-twisty-spacer" aria-hidden="true" />
          )}
          {editingId === node.id ? (
            <input
              className="ct-node-input"
              autoFocus
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename()
                if (e.key === 'Escape') setEditingId(null)
              }}
            />
          ) : (
            <button
              className={isFolder ? 'ct-node-name ct-folder' : 'ct-node-name'}
              onClick={(e) => onNodeClick(e, node)}
              onDoubleClick={() => startRename(node)}
              title={
                isFolder
                  ? 'Click to select; Shift/Cmd-click to select more. Double-click to rename'
                  : 'Click to open; Shift/Cmd-click to select more. Double-click to rename'
              }
            >
              {node.kind === 'driver' && <span className="ct-node-tag">Driver</span>}
              {node.kind === 'segmentation' && (
                <span className="ct-node-tag">Segment</span>
              )}
              {node.name}
            </button>
          )}
          <button
            className="ct-node-del"
            onClick={() => deleteNode(node)}
            title="Delete"
          >
            ✕
          </button>
        </div>
      )
      if (isFolder && !isCollapsed) {
        return [row, ...renderNodes(node.children, depth + 1)]
      }
      return [row]
    })
  }

  return (
    <aside className="ct-tree" style={{ width }}>
      <div className="ct-tree-head">
        <strong>Tables</strong>
        <span className="spacer" />
        <button
          onClick={newCrosstab}
          title="Start a new blank crosstab with default selections"
        >
          + Table
        </button>
        <button
          onClick={newDriver}
          title="Add a driver (relative importance) analysis"
        >
          + Driver
        </button>
        <button
          onClick={newSegmentation}
          title="Add a latent class segmentation"
        >
          + Segmentation
        </button>
        <button onClick={newFolder} title="New folder">
          + Folder
        </button>
      </div>
      <div className="ct-tree-export">
        <button
          onClick={exportAll}
          disabled={exporting || !canExportAll}
          title="Export every saved table to one Excel workbook"
        >
          Export all
        </button>
        <button
          onClick={exportSelected}
          disabled={exporting || selectedExportCount === 0}
          title="Export the selected tables to one Excel workbook"
        >
          Export selected{selectedExportCount > 0 ? ` (${selectedExportCount})` : ''}
        </button>
        <button
          onClick={copySelected}
          disabled={selectedCount === 0}
          title="Duplicate the selected tables or folders beside themselves"
        >
          Duplicate selected{selectedCount > 0 ? ` (${selectedCount})` : ''}
        </button>
        <button
          className="danger"
          onClick={deleteSelected}
          disabled={selectedCount === 0}
          title="Delete the selected tables or folders (asks for confirmation)"
        >
          Delete selected{selectedCount > 0 ? ` (${selectedCount})` : ''}
        </button>
        {exporting && <span className="muted">Exporting…</span>}
      </div>
      {treeError && <p className="error">{treeError}</p>}
      <div className="ct-tree-body">
        {tree.length === 0 && (
          <p className="muted ct-tree-empty">
            No saved tables yet. Build one, name it, then “Save as table”.
          </p>
        )}
        {renderNodes(tree, 0)}
        <button
          className={`ct-root-target${activeFolderId === null ? ' active-folder' : ''}${
            dropInfo && dropInfo.targetId === null ? ' drop-inside' : ''
          }`}
          onClick={() => setActiveFolderId(null)}
          onDragOver={onRootDragOver}
          onDrop={onRootDrop}
          title="New items go to the top level"
        >
          Top level
        </button>
      </div>
    </aside>
  )
}
