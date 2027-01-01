// Offline consumer check. Read only committed blobs from the pinned Tally revision.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chatPage} from '@kaicreator/de-ui'
import {inspect} from '@kaicreator/domain-elements-cli'
import {planView} from '../examples/r124/plan.mjs'
import {R14_ID_SET} from './r14-ids.mjs'

const revision='ce70e8a34c08682703aaae137365db73de92e089'
const repo=process.argv[2]
assert.ok(repo,'npm run r124:accept -- <local-tally-repo>')
const host='apps/tally-host/src/elements/r108/'
const web='apps/tally-web/src/elements/r107/'
const features='apps/tally-web/src/features/v220/'
const ext='docs/versions/v2.2.0/r10/ext/'
const research='packages/tally-research-business/src/index.ts'
const audit='scripts/v220/r10-elements.mjs'
const tests='tests/v220/nodes/R91/host-elements.test.mjs'
const legacy='apps/tally-web/src/elements/r7/'
const webTests=features+'engineering/elements.test.ts'
const paths=[host,web,legacy,webTests,'apps/tally-host/src/elements/r8/',ext,research,audit,tests,
  ...['settings/preferences','engineering/input','shared/overview'].map(x=>features+x+'.ts')]
const git=(...args)=>execFileSync('git',['--no-replace-objects','-C',repo,...args],{encoding:'utf8'})
const sha=s=>createHash('sha256').update(s).digest('hex')
const read=p=>readFileSync(p,'utf8').replaceAll('\r\n','\n')
const blobs=new Map(git('ls-tree','-rz','--name-only',revision,'--',...paths).split('\0')
  .filter(Boolean).map(p=>[p,git('cat-file','blob',revision+':'+p)]))
const delta=[]
function prepare(dir,candidate){
  mkdirSync(dir)
  writeFileSync(join(dir,'package.json'),'{"type":"module","private":true}')
  for(const [file,source] of blobs){
    mkdirSync(dirname(join(dir,file)),{recursive:true})
    writeFileSync(join(dir,file),source)
  }
  assert.equal(read(join(dir,'apps/tally-host/src/elements/r8/file/index.mjs')),read('packages/file/index.mjs'))
  assert.equal(read(join(dir,legacy,'core/dag.mjs')),read('packages/core/dag.mjs'))
  for(const prefix of [host,web]){
    const pin=JSON.parse(blobs.get(prefix+'pin.json'))
    const hashes=pin.hashes??pin.sha256
    assert.equal(Object.keys(hashes).length,prefix===host?9:12)
    for(const [path,expected] of Object.entries(hashes)){
      assert.equal(sha(read(join(dir,prefix,path))),expected,path)
      if(!candidate||!path.endsWith('.mjs'))continue
      const raw=read(join('packages',path))
      const source=prefix===web?raw.replace('@kaicreator/de-core/fields','../core/fields.mjs'):
        raw.replace('@kaicreator/de-exchange/manifest','../exchange/manifest.mjs')
        .replace('@kaicreator/de-file','../../r8/file/index.mjs')
      if(sha(source)!==expected)delta.push(prefix+path)
      writeFileSync(join(dir,prefix,path),source)
    }
  }
}

function plans(preview,layout){
  for(const request of [{},{type:'software.develop'}])
    assert.throws(()=>planView('demo',preview(request)),{code:'PLAN_ONLY'})
  const requests=['data.dataset','model.train','model.finetune','model.compress','model.evaluate',
    'research.review','research.study'].map(type=>({type}))
  requests.push({type:'model.finetune',buildData:true,generate:true,translation:true,tokenizer:true,distill:true,preference:true},
    {type:'research.study',modelTrial:true,translation:true})
  return requests.map(request=>{
    const plan=preview(request)
    const {layers,graph}=planView('demo',plan)
    return ['right','down'].map(direction=>{
      const points=layout(layers,{direction,width:266,height:210,gap:46})
      assert.equal(points.size,plan.nodes.length)
      const axis=direction==='right'?'x':'y'
      for(const {from,to} of graph.edges)assert.ok(points.get(from.node)[axis]<points.get(to.node)[axis])
      return points
    })
  })
}

async function exercise(dir,candidate){
  prepare(dir,candidate)
  const load=p=>import(pathToFileURL(join(dir,p)).href)
  // Historical hash assertions belong exclusively to the original bytes.
  const filter=candidate?['--test-skip-pattern=^R10[.](8 portable Host snapshot|7 snapshot hashes)']:[]
  const log=execFileSync(process.execPath,['--test','--test-reporter=tap',...filter,tests,webTests],
    {cwd:dir,encoding:'utf8',stdio:['ignore','pipe','inherit']})
  process.stderr.write(log)
  assert.equal(Number(log.match(/^# pass (\d+)/m)?.[1]),candidate?4:6)
  const old=await load(legacy+'ui/index.mjs')
  const messages=[{id:'m',role:'user',text:'你好'}]
  assert.deepEqual(chatPage({messages,query:''}),old.chatPage({messages}))
  if(candidate){
    // Negative control in a separate directory. Never overwrite the shared R7 pair.
    mkdirSync(join(dir,'mixed'))
    writeFileSync(join(dir,'mixed/browser.mjs'),blobs.get(legacy+'ui/browser.mjs'))
    writeFileSync(join(dir,'mixed/index.mjs'),read('packages/ui/index.mjs'))
    const mixed=await load('mixed/browser.mjs')
    assert.throws(()=>mixed.mountChat(null,{messages}),{code:'BAD_MESSAGE'})
  }
  const {auditProgress}=await load(audit)
  const envelope=JSON.parse(execFileSync(process.execPath,['packages/cli/de.mjs','contract','ui.progress.mountProgress']))
  const progress=auditProgress(envelope)
  envelope.result.signature.result.methods.pop()
  assert.throws(()=>auditProgress(envelope),assert.AssertionError)

  const {preferenceDraft}=await load(features+'settings/preferences.ts')
  const {preferencePatch,outputManifest,findOutputs}=await load(host+'port.mjs')
  const defaults={language:'zh-CN',background:'system',concurrency:3}
  const draft=preferenceDraft('actor',defaults)
  draft.edit('language','en')
  const {language,background,concurrency}=draft.edit('concurrency',4)
  const patch=preferencePatch('actor',{language,background,agentConcurrency:concurrency})
  assert.deepEqual(patch,{language:'en',background:'system',agentConcurrency:4})
  assert.throws(()=>preferencePatch('actor',{...patch,agentConcurrency:7}))
  assert.deepEqual(draft.discard(),defaults)
  const {overview}=await load(features+'shared/overview.ts')
  assert.equal(overview(true).text('empty'),'No records in this category')
  assert.equal(overview(false).text('empty'),'当前分类下暂无记录')

  const {pairError}=await load(features+'engineering/input.ts')
  const {compare}=await load(research)
  const raw='[[1,3],[4,2],[2,2]]'
  assert.equal(pairError(raw,true),'')
  assert.ok(pairError('[[1,"2"]]',false))
  assert.throws(()=>compare('[[1,"2"]]'),/PAIRS/)
  const report=compare(raw)
  assert.deepEqual(report,{count:3,meanDelta:0,losses:1,ties:1})
  const body='结果 '+JSON.stringify(report)
  const row={id:'r1',project:'p',version:'v',kind:'report',label:'研究报告',sha:sha(body),body}
  const artifact=outputManifest(row)
  assert.equal(artifact.manifest.files[0].sha256,row.sha)
  assert.equal(artifact.manifest.files[0].bytes,Buffer.byteLength(body))
  const {documentBlocks}=await load(web+'core/document.mjs')
  const bytes=Buffer.from(body)
  const blocks=await documentBlocks([bytes.subarray(0,1),bytes.subarray(1)])
  assert.equal(blocks[0].text,body)
  const hits=findOutputs('actor',[row],'报告')
  assert.deepEqual(hits.items.map(x=>x.id),['r1'])
  assert.ok(!Object.hasOwn(hits.items[0],'body'))
  assert.deepEqual(findOutputs('actor',[row],'meanDelta').items,[])
  const {preview}=await load(ext+'preview.mjs')
  const {layeredLayout}=await load(web+'ui/graph.mjs')
  return {progress,patch,artifact,hits,layouts:plans(preview,layeredLayout)}
}

const tmp=mkdtempSync(join(tmpdir(),'de-tally-'))
try{
  const baseline=await exercise(join(tmp,'baseline'),false)
  const candidate=await exercise(join(tmp,'candidate'),true)
  assert.deepEqual(candidate,baseline)
  const rows=JSON.parse(blobs.get(web+'catalog.json'))
  const current=new Map(inspect().filter(d=>!R14_ID_SET.has(d.id)).map(d=>[d.id,d]))
  assert.equal(current.size,104)
  assert.equal(new Set(rows.map(r=>r.id)).size,104)
  for(const [layer,groups] of Object.entries(JSON.parse(read('docs/r10/groups.json')))){
    for(const [family,,description,ids] of groups){
      for(const id of ids)current.set(id,{...current.get(id),layer,family,description})
    }
  }
  assert.equal(rows.length,104)
  const differences={}
  for(const row of rows){
    for(const [key,value] of Object.entries(row)){
      const actual=current.get(row.id)[key]
      if(JSON.stringify(actual)===JSON.stringify(value))continue
      if(key==='inputs'||key==='outputs'){
        assert.deepEqual(value,[])
        assert.ok(actual.length>0)
      }else if(key==='effects'){
        assert.deepEqual(value,['host-callback'])
        assert.deepEqual(actual,[])
      }else assert.deepEqual(actual,value,row.id+' '+key)
      differences[key]??=[]
      differences[key].push(row.id)
    }
  }
  assert.equal(differences.inputs.length,61)
  assert.deepEqual(differences.inputs,differences.outputs)
  assert.deepEqual(differences.effects.sort(),['core.fields.interactionReply','core.fields.validateFields',
    'engineering.evaluation.sampleEvidence','ui.collection.collection'])
  assert.deepEqual(delta.sort(),[host+'core/fields.mjs',web+'core/fields.mjs',web+'core/localization.mjs',
    web+'core/document.mjs',web+'ui/graph.mjs'].sort())
  console.log(JSON.stringify({ok:true,result:{revision,delta,baselineTests:6,candidateTests:4,
    descriptors:rows.length,newContracts:differences.inputs.length,
    correctedEffects:differences.effects,plans:candidate.layouts.length}}))
}finally{
  rmSync(tmp,{recursive:true,force:true})
}
