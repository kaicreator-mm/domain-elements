// observations-v1 core validation is intentionally local to this dependency-free
// package. The CLI independently enforces the same public contract at its boundary.
const PROTOTYPE_KEYS = new Set(['__proto__','prototype','constructor'])
const validScalar = value => typeof value==='string' || typeof value==='boolean' || Number.isSafeInteger(value)
const plainObject = value => value && typeof value==='object' && !Array.isArray(value) &&
  (Object.getPrototypeOf(value)===Object.prototype || Object.getPrototypeOf(value)===null)

export function canonicalRow(row) {
  return JSON.stringify(Object.fromEntries(Object.keys(row).sort().map(key=>[key,row[key]])))
}

export function validateRow(row) {
  if (!plainObject(row)) throw new TypeError('EXPECTED_OBSERVATIONS_ARRAY')
  const keys = Object.keys(row)
  if (!keys.length || keys.length>16 || keys.some(key=>!key || PROTOTYPE_KEYS.has(key) || !validScalar(row[key])))
    throw new TypeError('EXPECTED_OBSERVATIONS_ARRAY')
  return row
}

export function validateObservations(observations) {
  if (!Array.isArray(observations) || observations.length>4096) throw new TypeError('EXPECTED_OBSERVATIONS_ARRAY')
  for (const item of Array.from(observations)) {
    if (!plainObject(item) || Object.keys(item).length!==3 ||
        typeof item.expected!=='boolean' ||
        !(typeof item.observed==='boolean' || item.observed==='NON_BOOLEAN'))
      throw new TypeError('EXPECTED_OBSERVATIONS_ARRAY')
    validateRow(item.row)
  }
  return observations
}

// Adapted from CounterexampleElement.select in kaicreator-mm/tally at the exact
// sourceRef recorded in elements.json. Rule compilation, prompts, scores and host
// operations stay outside this package. Selection uses only evaluated observations.
export function selectCounterexamples(observations) {
  validateObservations(observations)
  const selected = [], categories = new Set(), rows = new Set()
  for (const item of observations) {
    if (item.observed===item.expected) continue
    const category = JSON.stringify([item.expected,item.observed])
    if (categories.has(category)) continue
    categories.add(category)
    selected.push(item)
    rows.add(canonicalRow(item.row))
    if (selected.length===3) return selected
  }
  for (const item of observations) {
    if (item.observed===item.expected) continue
    const row = canonicalRow(item.row)
    if (rows.has(row)) continue
    rows.add(row)
    selected.push(item)
    if (selected.length===3) break
  }
  return selected
}
