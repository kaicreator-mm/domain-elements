// Pure manifest validation plus the contract registry. No fs access, no writes:
// callers pass in-memory data and receive rejection via coded errors.
// CONTRACTS is the single source for derived catalog input/output schemas;
// packages/cli/registry.mjs keeps a name-keyed runtime copy because the
// published CLI cannot import repo tools.
import {isDeepStrictEqual} from 'node:util'

const PAIR = {type:'object',properties:{source:{type:'string'},target:{type:'string'}},
  required:['source','target'],additionalProperties:false}
export const CONTRACTS = {
  'text-lines-v1': {
    input:{type:'array',items:{type:'string'},maxItems:50000},
    output:{type:'array',items:{type:'string'},maxItems:50000}
  },
  'parallel-pairs-v1': {
    input:{type:'array',items:PAIR,maxItems:50000},
    output:{type:'array',items:PAIR,maxItems:50000}
  }
}

// Minimal interpreter for exactly the schema constructs CONTRACTS declares.
function matches(schema,value) {
  if (schema.type === 'string') return typeof value === 'string'
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const keys = Object.keys(value)
    if (schema.additionalProperties === false && keys.some(k => !(k in schema.properties))) return false
    return (schema.required ?? []).every(k => matches(schema.properties[k],value[k]))
  }
  if (schema.type === 'array')
    return Array.isArray(value) && (schema.maxItems === undefined || value.length <= schema.maxItems) &&
      (!schema.items || Array.from(value).every(v => matches(schema.items,v)))
  return false
}

const FIELDS = new Set(['id','symbol','contract','summary','terms','avoid','example','expected'])
const ID_PATTERN = /^data\.[a-z]+\.[a-z]+$/

function fail(code, detail) {
  throw Object.assign(new Error(detail ? `${code}: ${detail}` : code), {code})
}

export function validateManifest(items, bindings) {
  if (!Array.isArray(items)) fail('INVALID_MANIFEST', 'expected an array of entries')
  if (!(bindings instanceof Map)) fail('INVALID_MANIFEST', 'expected a bindings map')
  const ids = new Set()
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail('INVALID_MANIFEST', 'entry must be an object')
    for (const key of Object.keys(item))
      if (!FIELDS.has(key)) fail('UNKNOWN_FIELD', `${item.id ?? 'entry'}:${key}`)
    if (typeof item.id !== 'string' || !ID_PATTERN.test(item.id)) fail('INVALID_ID', String(item.id))
    if (ids.has(item.id)) fail('DUPLICATE_ID', item.id)
    ids.add(item.id)
    if (typeof item.contract !== 'string' || !CONTRACTS[item.contract]) fail('UNKNOWN_CONTRACT', String(item.contract))
    const labels = [item.symbol, item.summary, item.avoid, ...(Array.isArray(item.terms) ? item.terms : [])]
    for (const label of labels)
      if (typeof label !== 'string' || !label.trim()) fail('EMPTY_LABEL', `${item.id}:${label === undefined ? 'missing' : JSON.stringify(label).slice(0, 20)}`)
    if (!Array.isArray(item.terms) || !item.terms.length) fail('EMPTY_LABEL', `${item.id}:terms`)
    const fn = bindings.get(item.id)
    if (typeof fn !== 'function' || fn.name !== item.symbol) fail('WRONG_EXPORT', item.id)
    if (!matches(CONTRACTS[item.contract].input, item.example)) fail('SAMPLE_MISMATCH', `${item.id}:example`)
    if (!matches(CONTRACTS[item.contract].output, item.expected)) fail('SAMPLE_MISMATCH', `${item.id}:expected`)
    let output
    try { output = fn(item.example) } catch { fail('SAMPLE_MISMATCH', `${item.id}:roundtrip`) }
    if (!isDeepStrictEqual(output, item.expected)) fail('SAMPLE_MISMATCH', item.id)
  }
  for (const id of bindings.keys())
    if (!ids.has(id)) fail('WRONG_EXPORT', `${id}:unbound`)
  return items
}
