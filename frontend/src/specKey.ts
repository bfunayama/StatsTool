// Serialises a spec with object keys sorted at every level, so specs compare
// equal regardless of key order. Array order is preserved. Needed because the
// backend returns fields in a different order from the frontend builders.
export function specKey(spec: unknown): string {
  return JSON.stringify(spec, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : value,
  )
}
