import {multilingual} from "./multilingual.mjs"
import {buildIndex} from './components.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {bindings} from '../packages/cli/bindings.mjs'
import cli from '../packages/cli/package.json' with {type:'json'}
import {validateManifest,CONTRACTS,manifestContracts} from './validate.mjs'
import {PACKAGE_SOURCES} from './packages.mjs'
import {pathToFileURL} from 'node:url'

import * as mounts from '../packages/ui/browser.mjs'
const renderers={chatPage:'mountChat',listPage:'mountList',dagPage:'mountDag'}

export function buildCatalog(sources,allBindings) {
  const ids = new Set()
  const entries = []
  for (const {source,pkg,elements} of [...sources].sort((a,b)=>a.source.package.localeCompare(b.source.package))) {
    if (pkg.name !== source.package) throw Object.assign(new Error('PACKAGE_NAME'),{code:'PACKAGE_NAME'})
    // Explicit namespace list supports multi-domain packages without cross-matching
    // sibling namespaces (e.g. agent.handoff.package vs the R3 agent package).
    const allowedDomains = source.domains ?? (Array.isArray(source.domain) ? source.domain : [source.domain])
    if (elements.some(item=>!allowedDomains.includes(item.id.split('.')[0])))
      throw Object.assign(new Error('PACKAGE_DOMAIN'),{code:'PACKAGE_DOMAIN'})
    // Bindings are matched by exact manifest IDs, while validateManifest enforces each
    // binding symbol, examples and unbound-binding closure and the final check below
    // enforces that every binding in allBindings is covered exactly once.
    const elementIds = new Set(elements.map(item=>item.id))
    const packageBindings = new Map([...allBindings].filter(([id])=>elementIds.has(id)))
    validateManifest(elements,packageBindings,{requireMetadata:true})
    const symbols = elements.map(item=>item.symbol).sort()
    if (JSON.stringify(symbols)!==JSON.stringify([...source.exports].sort()))
      throw Object.assign(new Error('WRONG_EXPORT'),{code:'WRONG_EXPORT'})
    for (const item of elements) {
      if (ids.has(item.id)) throw Object.assign(new Error('DUPLICATE_ID'),{code:'DUPLICATE_ID'})
      ids.add(item.id)
      if (!allowedDomains.includes(item.id.split('.')[0]))
        throw Object.assign(new Error('PACKAGE_DOMAIN'),{code:'PACKAGE_DOMAIN'})
      const {inputContract,outputContract} = manifestContracts(item)
      const symbol=renderers[item.symbol]
      if(source.domain==='ui')assert.equal(typeof mounts[symbol],'function')
      entries.push({...item,...(source.domain==='ui'?{browser:{entry:pkg.name+'/browser',symbol}}:{}),package:pkg.name,version:pkg.version,inputContract,outputContract,
        input:CONTRACTS[inputContract].input,output:CONTRACTS[outputContract].output,
        runtime:'node>=24',effects:[],maturity:'experimental',skill:pkg.name+'/SKILL.md'})
    }
  }
  if (ids.size!==allBindings.size || [...allBindings.keys()].some(id=>!ids.has(id)))
    throw Object.assign(new Error('WRONG_EXPORT'),{code:'WRONG_EXPORT'})
  entries.sort((a,b)=>a.id.localeCompare(b.id))
  return {schema:2,entries}
}

const loadSources = sources => sources.map(source => {
  const base = new URL(`../packages/${source.directory}/`,import.meta.url)
  return {source,
    pkg:JSON.parse(readFileSync(new URL('package.json',base),'utf8')),
    elements:JSON.parse(readFileSync(new URL(source.manifest,base),'utf8'))}
})

export function renderCatalog(sources = loadSources(PACKAGE_SOURCES),allBindings = bindings) {
  return JSON.stringify(buildCatalog(sources,allBindings),null,2)+'\n'
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for (const source of PACKAGE_SOURCES)
    assert.equal(cli.dependencies[source.package],loadSources([source])[0].pkg.version)
  const bytes = renderCatalog()
  const derived=buildIndex(JSON.parse(bytes).entries,cli.dependencies)
  const kernel=readFileSync(new URL("../packages/core/draft.mjs",import.meta.url),"utf8")
  for(const [file,content] of [["cli/index.v2.json",JSON.stringify(multilingual(derived))+"\n"],["cli/index.json",JSON.stringify(derived)+"\n"],["ui/draft-kernel.mjs",kernel]]){
    const target=new URL("../packages/"+file,import.meta.url)
    if(process.argv.includes("--check"))assert.equal(readFileSync(target,"utf8"),content,"stale "+file)
    else writeFileSync(target,content)
  }
  const path = new URL('../packages/cli/catalog.json',import.meta.url)
  if (process.argv.includes('--check')) assert.equal(readFileSync(path,'utf8'),bytes,'stale catalog: npm run catalog')
  else writeFileSync(path,bytes)
}
