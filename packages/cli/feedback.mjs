// Installed, local-only experience log. The default path is the consumer's cwd;
// records are written only by an explicit record call and never leave the machine.
import {appendFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import catalog from './catalog.json' with {type:'json'}

export const DEFAULT_FILE = resolve('.local','feedback.jsonl')
const FIELDS = new Set(['id','version','result','ms','code'])
const RESULTS = new Set(['ok','reject','unconfirmed'])
const KNOWN_IDS = new Set(catalog.entries.map(e => e.id))
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/
const ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2}$/
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/

export function reject(code) { throw Object.assign(new Error(code),{code}) }

export function normalizeEntry(entry,{requireActive = true} = {}) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) reject('INVALID_ENTRY')
  for (const key of Object.keys(entry)) if (!FIELDS.has(key)) reject('UNKNOWN_FIELD')
  if (typeof entry.id !== 'string' || !ID.test(entry.id) || (requireActive && !KNOWN_IDS.has(entry.id)))
    reject('UNKNOWN_ELEMENT')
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

const emptyCounts = () => ({ok:0,reject:0,unconfirmed:0,total:0})
const sorted = object => Object.fromEntries(Object.keys(object).sort().map(key => [key,object[key]]))

export function stats({file = DEFAULT_FILE} = {}) {
  const byVersion = {}, byElement = {}, rejectCodes = {}
  if (existsSync(file)) {
    for (const line of readFileSync(file,'utf8').split('\n')) {
      if (!line.trim()) continue
      let entry
      try { entry = JSON.parse(line) } catch { reject('MALFORMED_RECORD') }
      normalizeEntry(entry,{requireActive:false})
      const version = byVersion[entry.version] ??= emptyCounts()
      const element = byElement[entry.id] ??= {}
      const elementVersion = element[entry.version] ??= emptyCounts()
      for (const bucket of [version,elementVersion]) { bucket[entry.result]++; bucket.total++ }
      if (entry.result==='reject') {
        const codes = rejectCodes[entry.id] ??= {}
        const versionCodes = codes[entry.version] ??= {}
        versionCodes[entry.code]=(versionCodes[entry.code]??0)+1
      }
    }
  }
  const suggestions=[]
  for (const id of Object.keys(byElement).sort()) {
    for (const version of Object.keys(byElement[id]).sort()) {
      const counts=byElement[id][version]
      const confirmed=counts.ok+counts.reject
      const codes=Object.fromEntries(Object.entries(rejectCodes[id]?.[version]??{}).sort(([a],[b])=>a.localeCompare(b)))
      const action=confirmed<3 ? 'insufficient' : Object.values(codes).some(count=>count>=2) ? 'review' : 'observe'
      suggestions.push({id,version,action,confirmed,unconfirmed:counts.unconfirmed,rejectCodes:codes})
    }
  }
  return {byVersion:sorted(byVersion),byElement:Object.fromEntries(Object.keys(byElement).sort()
    .map(id => [id,sorted(byElement[id])])),suggestions}
}
