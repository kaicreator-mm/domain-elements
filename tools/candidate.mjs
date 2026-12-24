// Static candidate inspection only: reads elements.draft.json and never imports
// or executes candidate code. Sample round-tripping uses inert expected-value
// functions solely to reuse the formal metadata/schema validator; function
// verification is a separate, explicit step (R210).
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import catalog from '../packages/cli/catalog.json' with {type:'json'}
import {validateManifest,manifestContracts} from './validate.mjs'

export function reject(code) { throw Object.assign(new Error(code),{code}) }
const incomplete = value => typeof value==='string' ? value.includes('TODO') :
  Array.isArray(value) ? value.some(incomplete) :
  value&&typeof value==='object' ? Object.values(value).some(incomplete) : false

export function inspectCandidate(directory) {
  let entries
  try { entries=JSON.parse(readFileSync(join(directory,'elements.draft.json'),'utf8')) }
  catch { reject('INVALID_CANDIDATE') }
  if (!Array.isArray(entries)||entries.length!==1) reject('INVALID_CANDIDATE')
  const [entry]=entries
  if (catalog.entries.some(parent=>parent.id===entry.id)) reject('ID_EXISTS')
  if (incomplete(entry)) reject('INCOMPLETE_CANDIDATE')
  const origin=entry.origin
  if (!origin||origin.kind!=='derived') reject('NOT_DERIVED')
  const parent=catalog.entries.find(item=>item.id===origin.parentId)
  if (!parent) reject('UNKNOWN_PARENT')
  if (origin.parentVersion!==parent.version) reject('PARENT_VERSION')
  const candidateContracts=manifestContracts(entry)
  const parentContracts={inputContract:parent.inputContract??parent.contract,
    outputContract:parent.outputContract??parent.contract}
  if (candidateContracts.inputContract!==parentContracts.inputContract ||
      candidateContracts.outputContract!==parentContracts.outputContract) reject('INCOMPATIBLE_CONTRACT')
  const staticBindings=new Map(entries.map(item=>[item.id,
    {[item.symbol](){return item.expected}}[item.symbol]]))
  validateManifest(entries,staticBindings,{requireMetadata:true})
  return {id:entry.id,parentId:parent.id,parentVersion:parent.version,status:'candidate'}
}

const [directory] = process.argv.slice(2)
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (!directory) reject('USAGE')
    console.log(JSON.stringify({ok:true,result:inspectCandidate(directory)}))
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code??'INTERNAL'}}))
    process.exitCode=error.code&&error.code!=='INTERNAL'?2:1
  }
}
