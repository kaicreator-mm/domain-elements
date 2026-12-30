import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,appendFileSync,copyFileSync,cpSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {scaffold} from '../tools/scaffold.mjs'
import {inspectCandidate} from '../tools/candidate.mjs'
import {exportBundle,verifyBundle,npmCli} from '../tools/bundle.mjs'

const ROOT=process.cwd(),FLAGS=['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const cli=(cwd,args,input='')=>{const result=spawnSync(process.execPath,[join(cwd,'packages/cli/de.mjs'),...args],{cwd,input,encoding:'utf8'})
  return {status:result.status,body:JSON.parse(result.stdout),stderr:result.stderr}}
const install=(cwd,files)=>execFileSync(process.execPath,[npmCli(),'install',...files,...FLAGS],{cwd,encoding:'utf8'})
const ids=result=>result.body.result.map(entry=>entry.id)

test('additional derived element is registered only in an isolated copy and reused by a new consumer',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-accumulation-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const productionBefore=readFileSync(join(ROOT,'packages/cli/catalog.json'),'utf8')
  assert.equal(cli(ROOT,['search','data.text.trimmed']).body.result.length,0)

  // Generate and reject incomplete/incorrect candidates before any isolated registration.
  const draft=join(tmp,'draft');mkdirSync(draft)
  scaffold('data.text.trimmed',draft,{from:'data.text.nonempty'})
  const manifest=JSON.parse(readFileSync(join(draft,'elements.draft.json'),'utf8'))
  assert.throws(()=>inspectCandidate(draft),error=>error.code==='INCOMPLETE_CANDIDATE')
  Object.assign(manifest[0],{summary:'Trim only after removing blank lines / 先去空再修剪',
    terms:['trimmed','trim nonblank','去空修剪'],example:[' keep ','','  ','keep',' x '],expected:['keep','keep','x']})
  Object.assign(manifest[0].origin,{change:'Filters blank lines before trimming while retaining order and duplicates',
    evidenceRef:'local:accumulation-synthetic-vector'})
  writeFileSync(join(draft,'elements.draft.json'),JSON.stringify(manifest,null,2))
  manifest[0].origin.parentVersion='0.0.0';writeFileSync(join(draft,'elements.draft.json'),JSON.stringify(manifest))
  assert.throws(()=>inspectCandidate(draft),error=>error.code==='PARENT_VERSION')
  manifest[0].origin.parentVersion='0.1.0-alpha.12';manifest[0].expected='wrong-shape'
  writeFileSync(join(draft,'elements.draft.json'),JSON.stringify(manifest))
  assert.throws(()=>inspectCandidate(draft),error=>error.code==='SAMPLE_MISMATCH')
  manifest[0].expected=['keep','keep','x'];writeFileSync(join(draft,'elements.draft.json'),JSON.stringify(manifest))
  assert.equal(inspectCandidate(draft).status,'candidate')

  const copy=join(tmp,'repo-copy')
  cpSync(ROOT,copy,{recursive:true,filter:source=>!/(^|[\\/])(\.git|node_modules|\.local)([\\/]|$)/.test(source)})
  appendFileSync(join(copy,'packages/data/index.mjs'),`\nexport function trimmed(lines) {\n  return validate(lines).filter(line=>line.trim().length>0).map(line=>line.trim())\n}\n`)
  const copiedElements=JSON.parse(readFileSync(join(copy,'packages/data/elements.json'),'utf8'))
  copiedElements.push(manifest[0]);writeFileSync(join(copy,'packages/data/elements.json'),JSON.stringify(copiedElements,null,2)+'\n')
  let bindings=readFileSync(join(copy,'packages/cli/bindings.mjs'),'utf8')
  bindings=bindings.replace('deduplicatePairs}','deduplicatePairs, trimmed}')
    .replace("['data.pairs.dedup', deduplicatePairs]","['data.pairs.dedup', deduplicatePairs],\n  ['data.text.trimmed', trimmed]")
  writeFileSync(join(copy,'packages/cli/bindings.mjs'),bindings)
  const packageSourcesPath=join(copy,'tools/packages.mjs')
  writeFileSync(packageSourcesPath,readFileSync(packageSourcesPath,'utf8').replace("'deduplicatePairs']","'deduplicatePairs','trimmed']"))
  for(const file of ['package.json','packages/data/package.json','packages/engineering/package.json','packages/cli/package.json']){
    const path=join(copy,file),pkg=JSON.parse(readFileSync(path,'utf8'));pkg.version='0.1.0-alpha.5'
    if(pkg.dependencies){pkg.dependencies['@kaicreator/de-data']='0.1.0-alpha.5';pkg.dependencies['@kaicreator/de-engineering']='0.1.0-alpha.5'}
    writeFileSync(path,JSON.stringify(pkg,null,2)+'\n')
  }
  execFileSync(process.execPath,[npmCli(),'install',...FLAGS],{cwd:copy,encoding:'utf8'})
  execFileSync(process.execPath,[npmCli(),'run','catalog'],{cwd:copy,encoding:'utf8'})
  const copiedVerify=cli(copy,['verify'])
  assert.equal(copiedVerify.status,0,copiedVerify.stderr)
  assert.deepEqual(copiedVerify.body.result,[
  'agent.context.window','agent.handoff.package','agent.llm.fields','agent.llm.route',
  'artifact.exchange','artifact.manifest','core.draft.sync','core.json.canonical',
  'data.pairs.dedup','data.text.dedup','data.text.nonempty','data.text.normalize',
  'data.text.trimmed','engineering.testing.boundaries','engineering.testing.counterexamples','storage.rclone',
  'ui.chat.page','ui.dag.page','ui.list.page'])

  const oldSuite=join(tmp,'old-suite'),newSuite=join(tmp,'new-suite');mkdirSync(oldSuite);mkdirSync(newSuite)
  const oldBundle=exportBundle(oldSuite)
  const newBundle=JSON.parse(execFileSync(process.execPath,[join(copy,'tools/bundle.mjs'),'export',newSuite],{encoding:'utf8'})).result
  verifyBundle(oldSuite);verifyBundle(newSuite)
  const summaries={old:{version:oldBundle.version,digests:oldBundle.files.map(file=>digest(join(oldSuite,file)))},
    new:{version:newBundle.version,digests:newBundle.files.map(file=>digest(join(newSuite,file)))}}
  t.diagnostic(JSON.stringify(summaries))

  const consumer=join(tmp,'new-consumer');mkdirSync(consumer)
  writeFileSync(join(consumer,'package.json'),'{"private":true,"type":"module"}')
  const newFiles=newBundle.files.map(file=>join(newSuite,file))
  install(consumer,newFiles)
  const bin=join(consumer,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  const de=(args,input='')=>{const result=spawnSync(process.execPath,[bin,...args],{cwd:consumer,input,encoding:'utf8'})
    return {status:result.status,body:JSON.parse(result.stdout),stderr:result.stderr}}
  const discovered=de(['search','trimmed'])
  assert.equal(discovered.status,0);assert.deepEqual(ids(discovered),['data.text.trimmed'])
  const input=['  first ','','second','first']
  assert.deepEqual(de(['run','data.text.trimmed'],JSON.stringify(input)).body,{ok:true,result:['first','second','first']})
  assert.deepEqual(de(['run','data.text.nonempty'],JSON.stringify(input)).body,{ok:true,result:['  first ','second','first']})
  assert.equal(de(['verify']).body.result.length,19)
  assert.deepEqual(de(['feedback','record'],JSON.stringify({id:'data.text.trimmed',version:'0.1.0-alpha.5',result:'ok',ms:1})).status,0)
  assert.deepEqual(de(['feedback','record'],JSON.stringify({id:'data.text.nonempty',version:'0.1.0-alpha.5',result:'ok',ms:1})).status,0)

  // The old suite has no derived id; restoring it removes the derived element.
  rmSync(join(consumer,'node_modules'),{recursive:true,force:true})
  install(consumer,oldBundle.files.map(file=>join(oldSuite,file)))
  assert.deepEqual(de(['search','trimmed']).body.result,[])
  assert.equal(de(['verify']).body.result.length,18)
  assert.deepEqual(de(['run','data.text.nonempty'],JSON.stringify(input)).body,{ok:true,result:['  first ','second','first']})
  assert.deepEqual(de(['feedback','record'],JSON.stringify({id:'data.text.nonempty',version:'0.1.0-alpha.2',result:'ok',ms:1})).status,0)
  const restoredStats=de(['feedback','stats'])
  assert.equal(restoredStats.status,0,restoredStats.stdout)
  assert.equal(restoredStats.body.result.byElement['data.text.trimmed']['0.1.0-alpha.5'].ok,1)
  assert.equal(restoredStats.body.result.byElement['data.text.nonempty']['0.1.0-alpha.5'].ok,1)
  assert.equal(restoredStats.body.result.byElement['data.text.nonempty']['0.1.0-alpha.2'].ok,1)
  const beforeRejectedWrite=readFileSync(join(consumer,'.local','feedback.jsonl'),'utf8')
  const rejected=de(['feedback','record'],JSON.stringify({id:'data.text.trimmed',version:'0.1.0-alpha.5',result:'ok',ms:1}))
  assert.equal(rejected.status,2);assert.equal(rejected.body.error.code,'UNKNOWN_ELEMENT')
  assert.equal(readFileSync(join(consumer,'.local','feedback.jsonl'),'utf8'),beforeRejectedWrite)
  assert.equal(readFileSync(join(ROOT,'packages/cli/catalog.json'),'utf8'),productionBefore)
  assert.equal(cli(ROOT,['verify']).body.result.length,18)
})
