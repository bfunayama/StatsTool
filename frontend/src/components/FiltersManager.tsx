import { useEffect, useMemo, useRef, useState } from 'react'
import {
  filterCount,
  getDistinct,
  saveFilters,
  type Condition,
  type DatasetMeta,
  type DistinctValue,
  type Filter,
  type Operator,
  type Variable,
} from '../api'
import { pickAnyFilterGroups } from './filterVariables'

interface Props {
  meta: DatasetMeta
  onChanged: (meta: DatasetMeta) => void
}

const NUMERIC_OPS: Operator[] = [
  'eq',
  'ne',
  'lt',
  'le',
  'gt',
  'ge',
  'between',
  'is_missing',
  'not_missing',
]
const CATEGORY_OPS: Operator[] = ['in', 'not_in', 'is_missing', 'not_missing']

const OP_LABEL: Record<Operator, string> = {
  in: 'is any of',
  not_in: 'is not any of',
  eq: 'equals',
  ne: 'does not equal',
  lt: 'less than',
  le: 'less than or equal to',
  gt: 'greater than',
  ge: 'greater than or equal to',
  between: 'between',
  is_missing: 'is missing',
  not_missing: 'is not missing',
}

function newId(): string {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `f${Date.now()}${Math.random().toString(16).slice(2)}`
}

function operatorsFor(type: string): Operator[] {
  return type === 'numeric' ? NUMERIC_OPS : CATEGORY_OPS
}

function logicLabel(f: Filter): string {
  if (f.conditions.length <= 1) return '—'
  const fallback = f.match === 'all' ? 'and' : 'or'
  const connectors = f.conditions
    .slice(1)
    .map((c) => c.connector ?? fallback)
  if (connectors.every((x) => x === 'and')) return 'All (AND)'
  if (connectors.every((x) => x === 'or')) return 'Any (OR)'
  return 'Mixed (AND/OR)'
}

export function FiltersManager({ meta, onChanged }: Props) {
  const [editing, setEditing] = useState<Filter | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function persist(filters: Filter[]) {
    setError(null)
    try {
      onChanged(await saveFilters(meta.id, filters))
      setEditing(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    }
  }

  function saveOne(filter: Filter) {
    const others = meta.filters.filter((f) => f.id !== filter.id)
    persist([...others, filter])
  }

  // Opening or leaving the editor starts with no stale save error.
  function startEdit(filter: Filter | null) {
    setError(null)
    setEditing(filter)
  }

  function remove(id: string) {
    if (confirm('Delete this filter?'))
      persist(meta.filters.filter((f) => f.id !== id))
  }

  if (editing) {
    return (
      <FilterEditor
        meta={meta}
        filter={editing}
        error={error}
        onSave={saveOne}
        onCancel={() => startEdit(null)}
      />
    )
  }

  return (
    <div>
      <div className="toolbar">
        <h3 style={{ margin: 0 }}>Filters</h3>
        <span className="spacer" />
        <button
          className="primary"
          onClick={() =>
            startEdit({
              id: newId(),
              name: 'New filter',
              match: 'all',
              conditions: [],
            })
          }
        >
          New filter
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="muted">
        A filter is a reusable subset of respondents (e.g. a customer segment) you
        can apply to the data and, later, to crosstabs.
      </p>
      {meta.filters.length === 0 ? (
        <p className="muted">No filters yet.</p>
      ) : (
        <table className="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Conditions</th>
              <th>Logic</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {meta.filters.map((f) => (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{f.conditions.length}</td>
                <td>{logicLabel(f)}</td>
                <td>
                  <div className="row-actions">
                    <button onClick={() => startEdit(f)}>Edit</button>
                    <button className="danger" onClick={() => remove(f.id)}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function FilterEditor({
  meta,
  filter,
  error,
  onSave,
  onCancel,
}: {
  meta: DatasetMeta
  filter: Filter
  error: string | null
  onSave: (filter: Filter) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Filter>(filter)
  const [count, setCount] = useState<{ count: number; total: number } | null>(
    null,
  )
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      filterCount(meta.id, draft)
        .then(setCount)
        .catch(() => setCount(null))
    }, 350)
    return () => window.clearTimeout(timer.current)
  }, [draft, meta.id])

  function setConditions(conditions: Condition[]) {
    setDraft((d) => ({ ...d, conditions }))
  }

  function addCondition() {
    const first = meta.variables.find((v) => !v.hidden) ?? meta.variables[0]
    const type = first?.type ?? 'categorical'
    setConditions([
      ...draft.conditions,
      {
        variable: first?.name ?? '',
        operator: type === 'numeric' ? 'ge' : 'in',
        values: [],
        number: null,
        number2: null,
        connector: 'and',
      },
    ])
  }

  return (
    <div>
      <div className="toolbar">
        <input
          className="search"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        <span className="spacer" />
        {count && (
          <span className="muted">
            Selects <strong>{count.count}</strong> of {count.total}
          </span>
        )}
        <button onClick={onCancel}>Cancel</button>
        <button
          className="primary"
          onClick={() => onSave(draft)}
          disabled={draft.name.trim() === ''}
        >
          Save filter
        </button>
      </div>
      {error && <p className="error">{error}</p>}

      {draft.conditions.length > 1 && (
        <p className="muted">
          Choose AND or OR between each condition. AND is applied before OR, so
          “A OR B AND C” means “A OR (B AND C)”.
        </p>
      )}

      {draft.conditions.map((c, i) => (
        <div key={i}>
          {i > 0 && (
            <div className="connector-row">
              <button
                type="button"
                className={
                  (c.connector ?? 'and') === 'and'
                    ? 'connector active'
                    : 'connector'
                }
                onClick={() =>
                  setConditions(
                    draft.conditions.map((x, idx) =>
                      idx === i ? { ...x, connector: 'and' } : x,
                    ),
                  )
                }
              >
                AND
              </button>
              <button
                type="button"
                className={
                  (c.connector ?? 'and') === 'or'
                    ? 'connector active'
                    : 'connector'
                }
                onClick={() =>
                  setConditions(
                    draft.conditions.map((x, idx) =>
                      idx === i ? { ...x, connector: 'or' } : x,
                    ),
                  )
                }
              >
                OR
              </button>
            </div>
          )}
          <ConditionRow
            meta={meta}
            condition={c}
            onChange={(patch) =>
              setConditions(
                draft.conditions.map((x, idx) =>
                  idx === i ? { ...x, ...patch } : x,
                ),
              )
            }
            onRemove={() =>
              setConditions(draft.conditions.filter((_, idx) => idx !== i))
            }
          />
        </div>
      ))}
      <button onClick={addCondition}>+ Add condition</button>
    </div>
  )
}

export function ConditionRow({
  meta,
  condition,
  onChange,
  onRemove,
}: {
  meta: DatasetMeta
  condition: Condition
  onChange: (patch: Partial<Condition>) => void
  onRemove: () => void
}) {
  const variable: Variable | undefined = useMemo(
    () => meta.variables.find((v) => v.name === condition.variable),
    [meta.variables, condition.variable],
  )
  const ops = operatorsFor(variable?.type ?? 'categorical')
  const pickAnyGroups = pickAnyFilterGroups(meta, condition.variable)
  const pickAnyMembers = new Set(pickAnyGroups.flatMap((group) => group.items.map((item) => item.column)))
  const isPickAny = pickAnyMembers.has(condition.variable)
  const needsValues =
    condition.operator === 'in' || condition.operator === 'not_in'

  const [distinct, setDistinct] = useState<DistinctValue[] | null>(null)
  const [valuesState, setValuesState] = useState<'idle' | 'loading' | 'error'>(
    'idle',
  )
  const [reloadKey, setReloadKey] = useState(0)
  const valueAnchor = useRef<string | null>(null)
  useEffect(() => {
    valueAnchor.current = null
    if (!needsValues || !condition.variable) {
      setDistinct(null)
      setValuesState('idle')
      return
    }
    let ignore = false
    setValuesState('loading')
    setDistinct(null)
    getDistinct(meta.id, condition.variable)
      .then((d) => {
        if (ignore) return
        setDistinct(d.values)
        setValuesState('idle')
      })
      .catch(() => {
        if (ignore) return
        setDistinct(null)
        setValuesState('error')
      })
    return () => {
      ignore = true
    }
  }, [meta.id, condition.variable, needsValues, reloadKey])

  function pickVariable(name: string) {
    const v = meta.variables.find((x) => x.name === name)
    const type = v?.type ?? 'categorical'
    onChange({
      variable: name,
      operator: pickAnyMembers.has(name) ? 'not_missing' : type === 'numeric' ? 'ge' : 'in',
      values: [],
      number: null,
      number2: null,
    })
  }

  function toggleValue(value: string, checked: boolean, range: boolean) {
    const anchorIndex = range && distinct
      ? distinct.findIndex((entry) => entry.value === valueAnchor.current)
      : -1
    const selected = new Set(condition.values)
    if (distinct && anchorIndex !== -1) {
      const endIndex = distinct.findIndex((entry) => entry.value === value)
      const start = Math.min(anchorIndex, endIndex)
      const end = Math.max(anchorIndex, endIndex)
      for (const entry of distinct.slice(start, end + 1)) {
        if (checked) selected.add(entry.value)
        else selected.delete(entry.value)
      }
    } else {
      if (checked) selected.add(value)
      else selected.delete(value)
      valueAnchor.current = value
    }
    onChange({ values: Array.from(selected) })
  }

  return (
    <div className="condition">
      <div className="condition-head">
        <select
          aria-label="Condition variable"
          value={condition.variable}
          onChange={(e) => pickVariable(e.target.value)}
        >
          {meta.variables
            .filter((v) => (!v.hidden || v.name === condition.variable) && !pickAnyMembers.has(v.name))
            .map((v) => (
              <option key={v.name} value={v.name}>
                {v.label}
              </option>
            ))}
          {pickAnyGroups.map(({ question, items }) => (
            <optgroup key={question.id} label={`Pick Any: ${question.label}`}>
              {items.map((item) => (
                <option key={item.column} value={item.column}>
                  {question.label} — {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select
          aria-label="Condition operator"
          value={condition.operator}
          onChange={(e) => onChange({ operator: e.target.value as Operator })}
        >
          {ops.map((op) => (
            <option key={op} value={op}>
              {isPickAny && op === 'not_missing'
                ? 'is selected'
                : isPickAny && op === 'is_missing'
                  ? 'is not selected'
                  : OP_LABEL[op]}
            </option>
          ))}
        </select>
        {condition.operator === 'between' ? (
          <>
            <input
              type="number"
              placeholder="min"
              value={condition.number ?? ''}
              onChange={(e) =>
                onChange({
                  number: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <input
              type="number"
              placeholder="max"
              value={condition.number2 ?? ''}
              onChange={(e) =>
                onChange({
                  number2: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
          </>
        ) : condition.operator === 'is_missing' ||
          condition.operator === 'not_missing' ? null : needsValues ? null : (
          <input
            type="number"
            value={condition.number ?? ''}
            onChange={(e) =>
              onChange({
                number: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          />
        )}
        <span className="spacer" />
        <button onClick={onRemove}>✕</button>
      </div>
      {needsValues && (
        <div className="checkbox-list" style={{ maxWidth: '30rem' }}>
          {valuesState === 'loading' ? (
            <p className="muted">Loading values…</p>
          ) : valuesState === 'error' ? (
            <p className="error">
              Couldn't load values for this variable.{' '}
              <button onClick={() => setReloadKey((k) => k + 1)}>Retry</button>
            </p>
          ) : distinct && distinct.length === 0 ? (
            <p className="muted">No values to choose from.</p>
          ) : (
            (distinct ?? []).map((d) => (
              <label
                key={d.value}
                className="checkbox-item"
                title="Shift-click to select or clear a range"
                onClick={(event) => {
                  if (!event.shiftKey || event.target === event.currentTarget.control) return
                  event.preventDefault()
                  event.currentTarget.control?.focus()
                  toggleValue(d.value, !condition.values.includes(d.value), true)
                }}
              >
                <input
                  type="checkbox"
                  checked={condition.values.includes(d.value)}
                  onChange={(event) => toggleValue(
                    d.value,
                    event.currentTarget.checked,
                    event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey,
                  )}
                />
                {d.value} <span className="muted">({d.count})</span>
              </label>
            ))
          )}
        </div>
      )}
    </div>
  )
}
