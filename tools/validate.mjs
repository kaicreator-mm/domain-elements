// Pure manifest validation. No fs access, no writes: callers pass in-memory data
// and receive rejection via coded errors. Used by tools/catalog.mjs before deriving.
import {isDeepStrictEqual} from 'node:util'
import {validate} from '../packages/data/index.mjs'

const FIELDS = new Set(['id','symbol','summary','terms','avoid','example','expected'])
const ID_PATTERN = /^data\.text\.[a-z]+$/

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
    const labels = [item.symbol, item.summary, item.avoid, ...(Array.isArray(item.terms) ? item.terms : [])]
    for (const label of labels)
      if (typeof label !== 'string' || !label.trim()) fail('EMPTY_LABEL', `${item.id}:${label === undefined ? 'missing' : JSON.stringify(label).slice(0, 20)}`)
    if (!Array.isArray(item.terms) || !item.terms.length) fail('EMPTY_LABEL', `${item.id}:terms`)
    const fn = bindings.get(item.id)
    if (typeof fn !== 'function' || fn.name !== item.symbol) fail('WRONG_EXPORT', item.id)
    let output
    try { output = fn(validate(item.example)) } catch { fail('SAMPLE_MISMATCH', `${item.id}:example`) }
    let expected
    try { expected = validate(item.expected) } catch { fail('SAMPLE_MISMATCH', `${item.id}:expected`) }
    if (!isDeepStrictEqual(output, expected)) fail('SAMPLE_MISMATCH', item.id)
  }
  for (const id of bindings.keys())
    if (!ids.has(id)) fail('WRONG_EXPORT', `${id}:unbound`)
  return items
}
