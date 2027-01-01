import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {
  inspect,discover,contract,components,verify,plan,connect
} from '@kaicreator/domain-elements-cli'
import {R14_IDS,R14_ID_SET} from '../tools/r14-ids.mjs'
import {LEGACY_EXPORTS,ERROR_CODES} from '../examples/r14/fixtures.mjs'
import {exportBundle,verifyBundle,npmCli} from '../tools/bundle.mjs'

const FAILURE_MAP={
  'core.router.planRoutes':ERROR_CODES.planRoutes,
  'core.task-policy.guardTransition':ERROR_CODES.guardTransition,
  'core.proposal.reduceProposal':ERROR_CODES.reduceProposal,
  'core.task-memory.planMemory':ERROR_CODES.planMemory,
  'core.task-template.validateTemplate':ERROR_CODES.validateTemplate,
  'data.task-view.assessData':ERROR_CODES.assessData
}
const EXPECTED_DIRECT={
  'core.router.planRoutes':['@kaicreator/de-core/router','planRoutes'],
  'core.task-policy.guardTransition':['@kaicreator/de-core/task-policy','guardTransition'],
  'core.proposal.reduceProposal':['@kaicreator/de-core/proposal','reduceProposal'],
  'core.task-memory.planMemory':['@kaicreator/de-core/task-memory','planMemory'],
  'core.task-template.validateTemplate':['@kaicreator/de-core/task-template','validateTemplate'],
  'data.task-view.assessData':['@kaicreator/de-data/task-view','assessData']
}

test('D11 legacy 104 entries and 18 CLI IDs stay exact; R14 adds six portable factories',()=>{
  const rows=inspect()
  const legacy=rows.filter(row=>!R14_ID_SET.has(row.id))
  assert.equal(rows.length,104+R14_IDS.length)
  assert.equal(legacy.length,104)
  assert.deepEqual(legacy.map(row=>row.id).sort(),[...LEGACY_EXPORTS.ids].sort())
  assert.deepEqual(verify(),LEGACY_EXPORTS.sync)
  assert.equal(verify().length,18)
  assert.deepEqual(components().map(item=>item.id),LEGACY_EXPORTS.components)
  assert.equal(connect('core.router.planRoutes').candidates.length,0)
  assert.equal(rows.flatMap(row=>connect(row.id).candidates).length,18)
  for(const id of R14_IDS){
    const row=rows.find(item=>item.id===id)
    assert.ok(row,id)
    assert.equal(row.use,'factory',id)
    assert.deepEqual(row.runtime,['portable'],id)
    assert.deepEqual(row.effects,[],id)
    assert.equal(row.role,'function',id)
    assert.equal(row.inputs.length,1,id)
    assert.equal(row.outputs.length,1,id)
    assert.throws(()=>plan([id]),{code:'UNKNOWN_ELEMENT'},id)
    const detail=contract(id)
    assert.equal(detail.entry,EXPECTED_DIRECT[id][0])
    assert.equal(detail.symbol,EXPECTED_DIRECT[id][1])
    assert.equal(detail.usage.kind,'import',id)
    assert.equal(detail.usage.requiresHost,undefined,id)
    assert.equal(detail.usage.invocation.cli,false,id)
    assert.equal(detail.usage.invocation.host,false,id)
    assert.deepEqual(detail.usage.invocation.direct,{
      entry:EXPECTED_DIRECT[id][0],symbol:EXPECTED_DIRECT[id][1]
    })
    const signature=detail.signature
    assert.equal(signature.mode,'sync',id)
    assert.equal(signature.revision,1,id)
    for(const code of FAILURE_MAP[id])assert.ok(signature.failures.includes(code),id+':'+code)
    assert.equal(signature.exampleArgs.length,1,id)
    assert.ok(Object.keys(signature.definitions).length>=12,id)
    assert.ok(Object.keys(signature.guidance).length>=3,id)
  }
  // New descriptors are additive in the generated classification.
  const inventory=readFileSync(new URL('../docs/r10/inventory.md',import.meta.url),'utf8')
  assert.ok(inventory.includes('# R10 · 110 项入口'))
  for(const id of R14_IDS)assert.ok(inventory.includes('`'+id+'`'),id)
})

test('D11 discovery, contract and CLI expose R14 statically with replayable examples',async()=>{
  for(const id of R14_IDS){
    const row=inspect().find(item=>item.id===id)
    assert.equal(discover(id)[0].id,id)
    assert.equal(discover(row.symbol)[0].id,id)
    assert.ok(inspect(row.package.split('/').at(-1)).length>=1)
    const script=spawnSync(process.execPath,['packages/cli/de.mjs','contract',id],{encoding:'utf8'})
    assert.equal(script.status,0,script.stderr)
    const envelope=JSON.parse(script.stdout)
    assert.equal(envelope.ok,true)
    assert.deepEqual(envelope.result,contract(id))
  }
  assert.ok(discover('多意图路由').some(item=>item.id==='core.router.planRoutes'))
  assert.ok(discover('task routing').some(item=>item.id==='core.router.planRoutes'))
  assert.ok(discover('task template validation').some(item=>item.id==='core.task-template.validateTemplate'))
  assert.ok(discover('data gap').some(item=>item.id==='data.task-view.assessData'))
  assert.ok(discover('memory budget').some(item=>item.id==='core.task-memory.planMemory'))
  // Example arguments replay against direct package subpath imports.
  const loaded=new Map()
  for(const id of R14_IDS){
    const [entry,symbol]=EXPECTED_DIRECT[id]
    if(!loaded.has(entry))loaded.set(entry,await import(entry))
    const fn=loaded.get(entry)[symbol]
    assert.equal(typeof fn,'function')
    const result=fn(...contract(id).signature.exampleArgs)
    assert.ok(result&&typeof result==='object',id)
    assert.equal(Object.hasOwn(result,'error'),false,id)
  }
  const route=loaded.get('@kaicreator/de-core/router').planRoutes(
    ...contract('core.router.planRoutes').signature.exampleArgs)
  assert.deepEqual(route.rows.map(row=>row.decision),['PASS_THROUGH'])
  const guard=loaded.get('@kaicreator/de-core/task-policy').guardTransition(
    ...contract('core.task-policy.guardTransition').signature.exampleArgs)
  assert.equal(guard.allowed,true)
  assert.equal(guard.nextPhase,'waitingUser')
  const proposal=loaded.get('@kaicreator/de-core/proposal').reduceProposal(
    ...contract('core.proposal.reduceProposal').signature.exampleArgs)
  assert.equal(proposal.next.status,'previewed')
  assert.equal(proposal.createIntent,undefined)
  const memory=loaded.get('@kaicreator/de-core/task-memory').planMemory(
    ...contract('core.task-memory.planMemory').signature.exampleArgs)
  assert.deepEqual(memory.selectedRefs,[])
  assert.deepEqual(memory.turns,[])
  const template=loaded.get('@kaicreator/de-core/task-template').validateTemplate(
    ...contract('core.task-template.validateTemplate').signature.exampleArgs)
  assert.equal(template.valid,true,template.issues)
  const data=loaded.get('@kaicreator/de-data/task-view').assessData(
    ...contract('data.task-view.assessData').signature.exampleArgs)
  assert.equal(data.availability,'ready',data.gaps)
  assert.equal(data.view.taskId,'task-1')
  // CLI verify keeps exactly the 18 sync examples and never admits R14 IDs.
  const cli=spawnSync(process.execPath,['packages/cli/de.mjs','verify'],{encoding:'utf8'})
  assert.deepEqual(JSON.parse(cli.stdout),{ok:true,result:LEGACY_EXPORTS.sync})
  const denied=spawnSync(process.execPath,['packages/cli/de.mjs','run','core.router.planRoutes'],
    {encoding:'utf8',input:'{}'})
  assert.equal(denied.status,2)
  assert.deepEqual(JSON.parse(denied.stdout),{ok:false,error:{code:'UNKNOWN_ELEMENT'}})
  const discoverCli=spawnSync(process.execPath,['packages/cli/de.mjs','discover','planRoutes'],
    {encoding:'utf8'})
  assert.equal(JSON.parse(discoverCli.stdout).result[0].id,'core.router.planRoutes')
})

test('D11 manifests expose static subpaths, de-data stays standalone and docs are current',()=>{
  const core=JSON.parse(readFileSync('packages/core/package.json','utf8'))
  const data=JSON.parse(readFileSync('packages/data/package.json','utf8'))
  assert.equal(core.exports['./router'],'./router.mjs')
  assert.equal(core.exports['./task-policy'],'./task-policy.mjs')
  assert.equal(core.exports['./proposal'],'./proposal.mjs')
  assert.equal(core.exports['./task-memory'],'./task-memory.mjs')
  assert.equal(core.exports['./task-template'],'./task-template.mjs')
  assert.equal(data.exports['./task-view'],'./task-view.mjs')
  assert.equal(Object.hasOwn(data,'dependencies'),false)
  assert.equal(Object.values({...core.exports,...data.exports}).some(value=>value.includes('*')),false)
  const taskView=readFileSync('packages/data/task-view.mjs','utf8')
  assert.ok(!taskView.includes('@kaicreator/'))
  assert.ok(!taskView.includes('fetch('))
  const coreSkill=readFileSync('packages/core/SKILL.md','utf8')
  const dataSkill=readFileSync('packages/data/SKILL.md','utf8')
  for(const id of ['core.router.planRoutes','core.task-policy.guardTransition',
    'core.proposal.reduceProposal','core.task-memory.planMemory',
    'core.task-template.validateTemplate'])assert.ok(coreSkill.includes(id),id)
  assert.ok(dataSkill.includes('data.task-view.assessData'))
  assert.ok(readFileSync('.agents/skills/domain-elements/SKILL.md','utf8').includes('R14 task routing'))
  const catalog=spawnSync(process.execPath,['tools/catalog.mjs','--check'],{encoding:'utf8'})
  assert.equal(catalog.status,0,catalog.stderr)
  const inventory=spawnSync(process.execPath,['tools/r10.mjs','check'],{encoding:'utf8'})
  assert.equal(inventory.status,0,inventory.stderr)
})

test('D11 N12/N13 clean offline bundle install imports all six subpaths and preserves 18 CLI IDs',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-r14-discovery-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'bundle');mkdirSync(out)
  const bundle=exportBundle(out)
  assert.equal(bundle.files.length,13)
  assert.equal(verifyBundle(out).format,2)
  const consumer=join(tmp,'consumer');mkdirSync(consumer)
  writeFileSync(join(consumer,'package.json'),'{"private":true,"type":"module"}')
  const cache=join(tmp,'empty-cache')
  execFileSync(process.execPath,[npmCli(),'install','--offline','--ignore-scripts',
    '--no-audit','--no-fund','--loglevel=error','--cache',cache,
    ...bundle.files.map(file=>join(out,file))],{cwd:consumer,encoding:'utf8'})
  const probe=`
import assert from 'node:assert/strict'
import {contract,verify,inspect,discover,plan} from '@kaicreator/domain-elements-cli'
import {planRoutes} from '@kaicreator/de-core/router'
import {guardTransition} from '@kaicreator/de-core/task-policy'
import {reduceProposal,prefillValues} from '@kaicreator/de-core/proposal'
import {planMemory,planCompression,fitHistory} from '@kaicreator/de-core/task-memory'
import {validateTemplate,templateDigest} from '@kaicreator/de-core/task-template'
import {assessData} from '@kaicreator/de-data/task-view'
const calls=new Map([
  ['core.router.planRoutes',planRoutes],
  ['core.task-policy.guardTransition',guardTransition],
  ['core.proposal.reduceProposal',reduceProposal],
  ['core.task-memory.planMemory',planMemory],
  ['core.task-template.validateTemplate',validateTemplate],
  ['data.task-view.assessData',assessData]
])
for(const [id,fn] of calls){
  const entry=contract(id)
  assert.equal(entry.usage.invocation.cli,false)
  assert.equal(entry.descriptorVersion,1)
  const result=fn(...entry.signature.exampleArgs)
  assert.equal(typeof result,'object')
  assert.throws(()=>plan([id]),{code:'UNKNOWN_ELEMENT'})
}
assert.equal(verify().length,18)
assert.equal(inspect().length,110)
assert.equal(discover('planRoutes')[0].id,'core.router.planRoutes')
assert.equal(typeof prefillValues,'function')
assert.equal(typeof planCompression,'function')
assert.equal(typeof templateDigest,'function')
assert.equal(typeof fitHistory,'function')
assert.equal(planRoutes(...contract('core.router.planRoutes').signature.exampleArgs).kind,'PASS_THROUGH')
assert.equal(guardTransition(...contract('core.task-policy.guardTransition').signature.exampleArgs).allowed,true)
assert.equal(reduceProposal(...contract('core.proposal.reduceProposal').signature.exampleArgs).next.status,'previewed')
assert.deepEqual(planMemory(...contract('core.task-memory.planMemory').signature.exampleArgs).selectedRefs,[])
assert.equal(validateTemplate(...contract('core.task-template.validateTemplate').signature.exampleArgs).valid,true)
assert.equal(assessData(...contract('data.task-view.assessData').signature.exampleArgs).availability,'ready')
console.log(JSON.stringify({ok:true}))
`
  writeFileSync(join(consumer,'probe.mjs'),probe)
  const output=execFileSync(process.execPath,['probe.mjs'],{cwd:consumer,encoding:'utf8'})
  assert.deepEqual(JSON.parse(output.trim()),{ok:true})
  const bin=join(consumer,'node_modules','@kaicreator','domain-elements-cli','de.mjs')
  const verifyRun=JSON.parse(execFileSync(process.execPath,[bin,'verify'],{cwd:consumer,encoding:'utf8'}))
  assert.deepEqual(verifyRun,{ok:true,result:LEGACY_EXPORTS.sync})
  const contractRun=JSON.parse(execFileSync(process.execPath,[bin,'contract','core.router.planRoutes'],
    {cwd:consumer,encoding:'utf8'}))
  assert.equal(contractRun.ok,true)
  assert.equal(contractRun.result.usage.invocation.direct.entry,'@kaicreator/de-core/router')
  const denied=spawnSync(process.execPath,[bin,'run','core.router.planRoutes'],
    {cwd:consumer,encoding:'utf8',input:'{}'})
  assert.equal(denied.status,2)
  assert.deepEqual(JSON.parse(denied.stdout),{ok:false,error:{code:'UNKNOWN_ELEMENT'}})
})
