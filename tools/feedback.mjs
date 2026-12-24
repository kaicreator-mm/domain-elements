// Local experience log. Writes only on the explicit `record` command, only to
// .local/feedback.jsonl (gitignored). Fields are bounded: element id, package
// version, result enum, duration and an optional error code. Free text, raw
// inputs and uploads are impossible by construction. Default state: no write.
import {appendFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import catalog from '../packages/cli/catalog.json' with {type:'json'}

export const DEFAULT_FILE = fileURLToPath(new URL('../.local/feedback.jsonl',import.meta.url))
const FIELDS = new Set(['id','version','result','ms','code'])
const RESULTS = new Set(['ok','reject','unconfirmed'])
const KNOWN_IDS = new Set(catalog.entries.map(e => e.id))
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/

export function reject(code) { throw Object.assign(new Error(code),{code}) }

export function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) reject('INVALID_ENTRY')
  for (const key of Object.keys(entry))
    if (!FIELDS.has(key)) reject('UNKNOWN_FIELD')
  if (typeof entry.id !== 'string' || !KNOWN_IDS.has(entry.id)) reject('UNKNOWN_ELEMENT')
  if (typeof entry.version !== 'string' || !VERSION.test(entry.version)) reject('INVALID_VERSION')
  if (!RESULTS.has(entry.result)) reject('INVALID_RESULT')
  if (!Number.isSafeInteger(entry.ms) || entry.ms < 0) reject('INVALID_MS')
  if (entry.code !== undefined) {
    if (typeof entry.code !== 'string' || !CODE.test(entry.code)) reject('INVALID_CODE')
  } else if (entry.result === 'reject') reject('CODE_REQUIRED')
  return entry
}

export function record(entry,{file = DEFAULT_FILE} = {}) {
  const clean = normalizeEntry(entry)
  mkdirSync(dirname(file),{recursive:true})
  appendFileSync(file,JSON.stringify(clean)+'\n')
  return clean
}

export function stats({file = DEFAULT_FILE} = {}) {
  if (!existsSync(file)) return {byVersion:{}}
  const buckets = {}
  for (const line of readFileSync(file,'utf8').split('\n')) {
    if (!line.trim()) continue
    let entry
    try { entry = JSON.parse(line) } catch { reject('MALFORMED_RECORD') }
    normalizeEntry(entry)
    const bucket = buckets[entry.version] ??= {ok:0,reject:0,unconfirmed:0,total:0}
    bucket[entry.result]++
    bucket.total++
  }
  return {byVersion:Object.fromEntries(Object.keys(buckets).sort().map(v => [v,buckets[v]]))}
}

const [cmd,payload,file] = process.argv.slice(2)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (cmd === 'record') {
      let entry
      try { entry = JSON.parse(payload) } catch { reject('INVALID_JSON') }
      console.log(JSON.stringify({ok:true,result:record(entry,{file})}))
    } else if (cmd === 'stats') {
      console.log(JSON.stringify({ok:true,result:stats({file: payload ?? file})}))
    } else reject('USAGE')
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code ?? 'INTERNAL'}}))
    process.exitCode = error.code && error.code !== 'INTERNAL' ? 2 : 1
  }
}
