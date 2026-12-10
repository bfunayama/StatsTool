import { useEffect, useMemo, useState } from 'react'
import {
  createValueMap,
  getSourceValues,
  type DatasetMeta,
  type DistinctValue,
  type Variable,
} from '../api'
import { useBackdropDismiss } from '../useBackdropDismiss'

interface Props {
  datasetId: string
  variable: Variable
  onClose: () => void
  onCreated: (meta: DatasetMeta) => void
}

// Relabel a variable's values into a new categorical variable, or re-save an
// existing relabelling in place. Values sharing a label are merged; a blank
// label leaves the value unassigned (treated as missing).
export function ValueMapDialog({ datasetId, variable, onClose, onCreated }: Props) {
  const backdrop = useBackdropDismiss()
  const isEdit = variable.recode?.kind === 'value_map'
  const [prior] = useState(() =>
    variable.recode?.kind === 'value_map' ? variable.recode.assignments : null,
  )
  const sourceName = (isEdit ? variable.source_name : null) ?? variable.name

  const [values, setValues] = useState<DistinctValue[] | null>(null)
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [newLabel, setNewLabel] = useState(variable.label)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    getSourceValues(datasetId, sourceName)
      .then((res) => {
        if (cancelled) return
        setValues(res.values)
        // Edits start from the saved labels; new maps start with each value as its own label.
        setLabels(
          Object.fromEntries(
            res.values.map((v) => [v.value, prior ? (prior[v.value] ?? '') : v.value]),
          ),
        )
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [datasetId, sourceName, prior])

  const categories = useMemo(() => {
    const byLabel = new Map<string, string[]>()
    for (const v of values ?? []) {
      const label = (labels[v.value] ?? '').trim()
      if (!label) continue
      byLabel.set(label, [...(byLabel.get(label) ?? []), v.value])
    }
    return [...byLabel.entries()].map(([label, vals]) => ({ label, values: vals }))
  }, [values, labels])

  const missingN = (values ?? [])
    .filter((v) => !(labels[v.value] ?? '').trim())
    .reduce((sum, v) => sum + v.count, 0)

  async function save() {
    if (categories.length === 0) {
      setError('Label at least one value.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const meta = await createValueMap(datasetId, {
        source_variable: sourceName,
        new_label: newLabel.trim() || variable.label,
        categories,
        replace: isEdit ? variable.name : null,
      })
      onCreated(meta)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" {...backdrop(onClose)}>
      <div className="modal values-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{isEdit ? 'Edit values' : 'New variable from values'}</h3>
        </div>
        <p className="muted">
          Source: <strong>{sourceName}</strong>. Give values the same label to merge
          them. Leave a label blank to treat that value as missing.
        </p>
        <label className="field" style={{ marginBottom: '0.75rem' }}>
          Variable label
          <input
            className="cell-input"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
        </label>

        {values === null && !error && <p className="muted">Loading values…</p>}
        {values && (
          <table className="values-table">
            <thead>
              <tr>
                <th>Source value</th>
                <th>n</th>
                <th>Label</th>
              </tr>
            </thead>
            <tbody>
              {values.map((v) => (
                <tr key={v.value}>
                  <td>{v.value}</td>
                  <td className="muted">{v.count}</td>
                  <td>
                    <input
                      className="cell-input"
                      value={labels[v.value] ?? ''}
                      placeholder="(missing)"
                      onChange={(e) =>
                        setLabels((prev) => ({ ...prev, [v.value]: e.target.value }))
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {values && (
          <p className="muted">
            {categories.length} {categories.length === 1 ? 'category' : 'categories'} ·{' '}
            {missingN} responses set to missing
          </p>
        )}

        {error && <p className="error">{error}</p>}

        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={busy || values === null || categories.length === 0}
            onClick={save}
          >
            {busy ? 'Saving…' : 'Save values'}
          </button>
        </div>
      </div>
    </div>
  )
}
