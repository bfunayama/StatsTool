export const Z_CRIT_95 = 1.959963985 // two-tailed critical value at 95% confidence

// Standard normal CDF (Abramowitz & Stegun 26.2.17); good to ~1e-7.
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2)
  let p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  if (z > 0) p = 1 - p
  return p
}

// Pooled two-proportion z statistic, or null when it cannot be computed.
export function twoPropZ(
  p1: number,
  n1: number,
  p2: number,
  n2: number,
): number | null {
  if (n1 <= 0 || n2 <= 0) return null
  const pooled = (p1 * n1 + p2 * n2) / (n1 + n2)
  const variance = pooled * (1 - pooled) * (1 / n1 + 1 / n2)
  if (variance <= 0) return null
  return (p1 - p2) / Math.sqrt(variance)
}

// Result of a manual cell-vs-cell significance test (or an error message).
export type SigTestResult =
  | { error: string }
  | {
      kind: 'proportion' | 'mean'
      labelA: string
      labelB: string
      valueA: number
      valueB: number
      nA: number
      nB: number
      // True when nA/nB are effective bases (weighted table).
      weighted: boolean
      z: number
      p: number
      significant: boolean
    }

export function fmtPct(value: number | null): string {
  return value === null ? '' : `${value.toFixed(1)}%`
}

export function fmtNumber(value: number | null): string {
  if (value === null) return ''
  return Number.isInteger(value) ? `${value}` : value.toFixed(2)
}

export function fmtCount(value: number | null): string {
  return value === null ? '' : `${Math.round(value)}`
}

/** Spreadsheet-style column id: A … Z, AA, AB, … */
export function columnLetter(index: number): string {
  let label = ''
  let x = index
  for (;;) {
    label = String.fromCharCode(65 + (x % 26)) + label
    x = Math.floor(x / 26) - 1
    if (x < 0) return label
  }
}

/**
 * Re-letter the visible columns A, B, C… in display order, keyed by the
 * server's letter, so hidden columns leave no gaps or dangling references.
 */
export function visibleLetterMap(letters: (string | null | undefined)[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const letter of letters) if (letter && !map.has(letter)) map.set(letter, columnLetter(map.size))
  return map
}

/** A cell's "higher than" letters in visible lettering; hidden columns drop out. */
export function remapSigLetters(beaten: string[], map: Map<string, string>): string[] {
  return beaten
    .flatMap((letter) => {
      const next = map.get(letter)
      return next ? [next] : []
    })
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
}
