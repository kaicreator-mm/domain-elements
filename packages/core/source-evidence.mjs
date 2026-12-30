// Dependency-free for offline bundles. Host owns parsing, record identity and policy.
export class SourceEvidenceElement {
  lines(raw) {
    if (typeof raw !== 'string') throw new TypeError('INVALID_SOURCE')
    const rows = []
    for (const [i, value] of raw.split(/\r?\n/).entries()) {
      const quote = value.trim()
      if (quote) rows.push({line: i + 1, quote})
    }
    return rows
  }

  index(rows) {
    const byLine = new Map()
    for (const {line, quote} of rows) {
      if (!Number.isSafeInteger(line) || line < 1 || byLine.has(line) ||
          typeof quote !== 'string' || !quote.trim()) throw new TypeError('INVALID_SOURCE')
      byLine.set(line, quote)
    }
    return (line, text) => typeof text === 'string' && text.trim().length > 0 &&
      byLine.get(line)?.includes(text) === true
  }
}
