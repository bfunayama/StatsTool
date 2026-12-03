export const DEFAULT_COLUMN_WIDTHS = [4, 30, 28, 12, 26]
export const COLUMN_MIN_WIDTHS = [40, 100, 100, 90, 150]
export const COLUMN_WIDTHS_KEY = 'statstool.variableColumnWidths'

export function readColumnWidths(value: string | null): number[] {
  if (value) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (
        Array.isArray(parsed) &&
        parsed.length === DEFAULT_COLUMN_WIDTHS.length &&
        parsed.every((width) => typeof width === 'number' && Number.isFinite(width) && width > 0) &&
        Math.abs(parsed.reduce((sum, width) => sum + width, 0) - 100) < 0.01
      ) return parsed
    } catch {
      // Ignore an invalid saved layout and use the default widths.
    }
  }
  return [...DEFAULT_COLUMN_WIDTHS]
}

export function resizeColumns(
  widths: number[],
  index: number,
  deltaPixels: number,
  tableWidth: number,
): number[] {
  if (index < 0 || index >= widths.length - 1 || tableWidth <= 0) return widths
  const pair = widths[index] + widths[index + 1]
  const minLeft = Math.min(pair / 2, COLUMN_MIN_WIDTHS[index] / tableWidth * 100)
  const minRight = Math.min(pair / 2, COLUMN_MIN_WIDTHS[index + 1] / tableWidth * 100)
  const left = Math.max(minLeft, Math.min(pair - minRight, widths[index] + deltaPixels / tableWidth * 100))
  const next = [...widths]
  next[index] = left
  next[index + 1] = pair - left
  return next
}
