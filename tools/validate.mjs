// Pure manifest validation. Contract schemas and their limited interpreter live
// in the installable CLI package so build and runtime cannot drift apart.
import {isDeepStrictEqual} from 'node:util'
import {CONTRACTS,matchesSchema} from '../packages/cli/contracts.mjs'
export {CONTRACTS}

const FIELDS = new Set(['id','symbol','contract','inputContract','outputContract','capabilities','origin',
  'summary','terms','avoid','example','expected'])
// Two-segment IDs (storage.rclone, artifact.manifest) and three-segment IDs remain
// constrained to lowercase dot-separated tokens; bindings/examples closure unchanged.
const ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){1,2}$/

function fail(code, detail) {
  throw Object.assign(new Error(detail ? `${code}: ${detail}` : code), {code})
}

export function manifestContracts(item) {
  for (const key of ['contract','inputContract','outputContract'])
    if (Object.hasOwn(item,key) && (typeof item[key] !== 'string' || !CONTRACTS[item[key]]))
      fail('UNKNOWN_CONTRACT', String(item[key]))
  const inputContract = item.inputContract ?? item.contract
  const outputContract = item.outputContract ?? item.contract
  if (!inputContract || !outputContract) fail('UNKNOWN_CONTRACT', String(item.id))
  if (item.contract && ((item.inputContract && item.inputContract !== item.contract) ||
      (item.outputContract && item.outputContract !== item.contract)))
    fail('CONTRACT_CONFLICT', item.id)
  return {inputContract,outputContract}
}

export function validateManifest(items, bindings,{requireMetadata = false} = {}) {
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
    const {inputContract,outputContract} = manifestContracts(item)
    const labels = [item.symbol, item.summary, item.avoid, ...(Array.isArray(item.terms) ? item.terms : [])]
    for (const label of labels)
      if (typeof label !== 'string' || !label.trim()) fail('EMPTY_LABEL', `${item.id}:${label === undefined ? 'missing' : JSON.stringify(label).slice(0, 20)}`)
    if (!Array.isArray(item.terms) || !item.terms.length) fail('EMPTY_LABEL', `${item.id}:terms`)
    if (requireMetadata) {
      if (!Array.isArray(item.capabilities) || !item.capabilities.length ||
          item.capabilities.some(value=>typeof value!=='string'||!value.trim())) fail('INVALID_CAPABILITIES',item.id)
      const origin = item.origin
      if (!origin || typeof origin!=='object' || Array.isArray(origin) ||
          typeof origin.kind!=='string' || !origin.kind.trim() ||
          typeof origin.sourceRef!=='string' || !origin.sourceRef.trim()) fail('INVALID_ORIGIN',item.id)
      if (origin.kind==='derived' && ['parentId','parentVersion','change','evidenceRef']
          .some(key=>typeof origin[key]!=='string'||!origin[key].trim())) fail('INVALID_ORIGIN',item.id)
    }
    const fn = bindings.get(item.id)
    if (typeof fn !== 'function' || fn.name !== item.symbol) fail('WRONG_EXPORT', item.id)
    if (!matchesSchema(CONTRACTS[inputContract].input, item.example)) fail('SAMPLE_MISMATCH', `${item.id}:example`)
    if (!matchesSchema(CONTRACTS[outputContract].output, item.expected)) fail('SAMPLE_MISMATCH', `${item.id}:expected`)
    let output
    try { output = fn(item.example) } catch { fail('SAMPLE_MISMATCH', `${item.id}:roundtrip`) }
    if (!isDeepStrictEqual(output, item.expected)) fail('SAMPLE_MISMATCH', item.id)
  }
  for (const id of bindings.keys())
    if (!ids.has(id)) fail('WRONG_EXPORT', `${id}:unbound`)
  return items
}
