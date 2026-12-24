// Only accept homogeneous text arrays. Never coerce records or mutate input.
export function validate(lines) {
  if (!Array.isArray(lines) || lines.length > 50000 ||
      Array.from(lines).some(line => typeof line !== 'string')) {
    throw new TypeError('EXPECTED_TEXT_ARRAY')
  }
  return lines
}
export function normalize(lines) {
  return validate(lines).map(line => line.normalize('NFC').trim())
}
export function deduplicate(lines) {
  return [...new Set(validate(lines))]
}
export function nonempty(lines) {
  return validate(lines).filter(line => line.trim().length > 0)
}

// parallel-pairs-v1: only {source,target} string records. The pair is the unit:
// never split a parallel corpus into independent text lines. Comparison is exact
// and structured, so in-string separators cannot collide. Never mutate input.
export function validatePairs(pairs) {
  if (!Array.isArray(pairs) || pairs.length > 50000 ||
      Array.from(pairs).some(p => !p || typeof p !== 'object' || Array.isArray(p) ||
        Object.keys(p).length !== 2 || typeof p.source !== 'string' || typeof p.target !== 'string')) {
    throw new TypeError('EXPECTED_PAIRS_ARRAY')
  }
  return pairs
}
export function deduplicatePairs(pairs) {
  const seen = new Set()
  return validatePairs(pairs).filter(p => {
    const key = JSON.stringify([p.source,p.target])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
