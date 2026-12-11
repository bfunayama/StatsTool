import type { CrosstabNode } from '../api'
import { useBackdropDismiss } from '../useBackdropDismiss'
import type { SigTestResult } from './crosstabStats'

export function SigTestDialog({
  result,
  onClose,
}: {
  result: SigTestResult
  onClose: () => void
}) {
  const backdrop = useBackdropDismiss()
  return (
    <div className="modal-backdrop" {...backdrop(onClose)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Significance test</h3>
          <button className="expand" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {'error' in result ? (
          <p className="error">{result.error}</p>
        ) : (
          <>
            <p className="muted">
              {result.kind === 'mean'
                ? 'Two-sample test of the two selected column means:'
                : 'Two-proportion test of the two selected cells (column %):'}
            </p>
            <ul className="sig-compare">
              <li>
                {result.labelA}:{' '}
                <strong>
                  {result.kind === 'mean'
                    ? result.valueA.toFixed(2)
                    : `${result.valueA.toFixed(1)}%`}
                </strong>{' '}
                ({result.weighted ? 'effective n' : 'n'} = {Math.round(result.nA)})
              </li>
              <li>
                {result.labelB}:{' '}
                <strong>
                  {result.kind === 'mean'
                    ? result.valueB.toFixed(2)
                    : `${result.valueB.toFixed(1)}%`}
                </strong>{' '}
                ({result.weighted ? 'effective n' : 'n'} = {Math.round(result.nB)})
              </li>
            </ul>
            <p className={result.significant ? 'sig-yes' : 'sig-no'}>
              <strong>{result.significant ? 'Significant' : 'Not significant'}</strong>{' '}
              at the 95% confidence level (z = {result.z.toFixed(2)}, p ={' '}
              {result.p < 0.001 ? '< 0.001' : result.p.toFixed(3)}).
            </p>
          </>
        )}
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

export function DeleteDialog({
  nodes,
  message,
  onCancel,
  onConfirm,
}: {
  nodes: CrosstabNode[]
  message: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const backdrop = useBackdropDismiss()
  return (
    <div className="modal-backdrop" {...backdrop(onCancel)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            {nodes.length === 1
              ? `Delete ${nodes[0].kind === 'folder' ? 'folder' : 'table'}`
              : `Delete ${nodes.length} items`}
          </h3>
          <button className="expand" onClick={onCancel} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="muted">{message}</p>
        <div className="modal-actions">
          <button onClick={onCancel}>Cancel</button>
          <button className="danger" onClick={onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

export function ExportDialog({
  scope,
  onClose,
  onExport,
}: {
  scope: 'all' | 'selected'
  onClose: () => void
  onExport: (layout: 'sheets' | 'single' | 'folders') => void
}) {
  const backdrop = useBackdropDismiss()
  return (
    <div className="modal-backdrop" {...backdrop(onClose)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Export {scope === 'all' ? 'all tables' : 'selected tables'}</h3>
          <button className="expand" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="muted">Choose how to lay out the workbook:</p>
        <div className="ct-export-options">
          <button onClick={() => onExport('single')}>
            <strong>One worksheet</strong>
            <span className="muted">
              All tables on a single tab, separated by blank rows
            </span>
          </button>
          <button onClick={() => onExport('folders')}>
            <strong>One worksheet per folder</strong>
            <span className="muted">
              A tab per folder (and “Top level”), tables stacked on each
            </span>
          </button>
          <button onClick={() => onExport('sheets')}>
            <strong>Multiple worksheets</strong>
            <span className="muted">One table per tab</span>
          </button>
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
