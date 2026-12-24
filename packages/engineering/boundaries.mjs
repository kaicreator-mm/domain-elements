// General boundary-pair selection over evaluated decisions-v1 records.
// Adapted from BoundaryCaseElement.generate at the exact sourceRef in elements.json;
// rule strings, projections and host behavior are intentionally out of scope.
import {canonicalRow,validateRow} from './counterexamples.mjs'

const fail = (code,message = code) => { throw Object.assign(new TypeError(message),{code}) }
const sameKeys = (a,b) => JSON.stringify(a)===JSON.stringify(b)

function validateDecisions(decisions) {
  if (!Array.isArray(decisions) || decisions.length>4096) fail('EXPECTED_DECISIONS_ARRAY')
  let columns
  for (const item of Array.from(decisions)) {
    if (!item || typeof item!=='object' || Array.isArray(item) || Object.keys(item).length!==2 ||
        typeof item.accept!=='boolean') fail('EXPECTED_DECISIONS_ARRAY')
    try { validateRow(item.row) } catch { fail('EXPECTED_DECISIONS_ARRAY') }
    const keys = Object.keys(item.row).sort()
    if (columns && !sameKeys(columns,keys)) fail('INCONSISTENT_DECISION_COLUMNS','EXPECTED_DECISIONS_ARRAY')
    columns ??= keys
  }
  return decisions
}

export function selectBoundaries(decisions) {
  validateDecisions(decisions)
  const unique = [], rows = new Map()
  for (const item of decisions) {
    const key = canonicalRow(item.row)
    if (rows.has(key)) {
      if (rows.get(key)!==item.accept) fail('CONTRADICTORY_DECISION')
      continue
    }
    rows.set(key,item.accept)
    unique.push(item)
  }
  if (!unique.length) return []
  const columns = Object.keys(unique[0].row).sort()
  const output = []
  for (const field of columns) {
    const groups = new Map()
    let pair
    // One global right-to-left scan per field: the earliest completing row wins,
    // regardless of which remainder group becomes eligible first.
    for (const right of unique) {
      const rest = Object.fromEntries(Object.keys(right.row).filter(key=>key!==field).map(key=>[key,right.row[key]]))
      const key = JSON.stringify(Object.keys(rest).sort().map(name=>[name,rest[name]]))
      const earlier = groups.get(key) ?? {true:[],false:[]}
      groups.set(key,earlier)
      const left = earlier[!right.accept].find(candidate=>!Object.is(candidate.row[field],right.row[field]))
      if (left) { pair = {field,left,right}; break }
      const sameSide = earlier[right.accept]
      if (!sameSide.some(candidate=>Object.is(candidate.row[field],right.row[field])) && sameSide.length<2)
        sameSide.push(right)
    }
    if (pair) output.push(pair)
  }
  return output
}
