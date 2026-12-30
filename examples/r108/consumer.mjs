// Run via npm run r108:accept from a fresh offline installation.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {analyzeDag} from '@kaicreator/de-core/dag'
import {validateSchema} from '@kaicreator/de-core/fields'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteStorage} from '@kaicreator/de-core/kv'
import {config} from '@kaicreator/de-core/config'
import {localization} from '@kaicreator/de-core/localization'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {documentBlocks} from '@kaicreator/de-core/document'
import {importJsonl} from '@kaicreator/de-core/dataset'
import {probeMedia} from '@kaicreator/de-core/media'
import {generate} from '@kaicreator/de-agent/model'
import {local,run as execute} from '@kaicreator/de-executor'
import * as file from '@kaicreator/de-file'
import * as artifact from '@kaicreator/de-artifact'
import {audit} from './audit.mjs'

console.log(await audit(JSON.parse(readFileSync('expected.json','utf8'))))
const root=process.cwd(),executor=local()
const targets=new Map([['local',executor]])
const endpoints=new Map([['disk',file.local(root)]])
const ref=path=>({endpoint:'disk',path})
const put=(path,text)=>file.write(endpoints,{...ref(path),data:Buffer.from(text)})
const read=path=>file.read(endpoints,ref(path))
const schema={type:'object',properties:{title:{type:'string',required:true,minLength:1}}}
const scope=(host,actor='one')=>({host,actor,tenant:'demo',kind:'items',target:'local'})
const allowed=s=>s.actor==='one'
const records=host=>sqliteRecords(db,scope(host),allowed,schema)
function find(store,query){
  const index=sqliteSearch(store,['title'])
  try{index.refresh();return index.find(query)}finally{index.close()}
}
async function publish(id,kind,paths){
  const host={endpoint:'disk',endpoints}
  const header={schema:'domain-artifact/v2',packageId:id,peer:'reader',direction:'outbox',
    handoffId:id,scope:{projectId:'demo',versionId:'v1'},source:{kind,id,version:'1'}}
  const item=await artifact.create(host,{header,files:paths.map(path=>({path,kind}))})
  const reader={...host,lookup:key=>key===item.ref.sha256?JSON.stringify(item.manifest):null}
  const resolved=await artifact.resolve(reader,item.ref)
  assert.equal((await artifact.verify(reader,resolved)).verified,true)
  for(const {path,sha256} of resolved.manifest.files)
    assert.equal(await file.verify(endpoints,{...ref(path),sha256}),true)
  return resolved.manifest.files
}
function tally(){
  const tasks=records('tasks')
  const checked=validateSchema(schema,{title:'复核项目'})
  assert.ok(checked.ok)
  const row=tasks.create('task',checked.value)
  tasks.update(row.id,row.version,{title:'复核项目 A'})
  assert.throws(()=>tasks.update(row.id,row.version,row.value),{code:'STALE'})
  const [hit]=find(tasks,'项目')
  const graph={schema:'graph.v1',ref:{host:'tasks',scope:'demo',graphId:'g',revision:hit.version},
    sourceDigest:hit.version,nodes:[{id:hit.id,label:hit.value.title,ports:[]},{id:'done',label:'完成',ports:[]}],
    edges:[{id:'e',kind:'control',from:{node:hit.id},to:{node:'done'}}]}
  assert.deepEqual(analyzeDag(graph).layers,[['task'],['done']])
  assert.equal(graph.nodes[0].label,'复核项目 A')
  console.log('PASS Tally · STALE')
}
async function learn(){
  const storage=actor=>sqliteStorage(db,scope('learn',actor),allowed)
  const prefs=config(storage('one'),{language:{type:'string',enum:['zh','my']}},{language:'zh'})
  const ui=localization({zh:{go:'练习'},my:{go:'လေ့ကျင့်'}},{locale:()=>prefs.get('language').value})
  assert.equal(ui.lookup('go').text,'练习')
  prefs.set('language','my')
  assert.equal(ui.lookup('go').text,'လေ့ကျင့်')
  const dict=records('dictionary')
  dict.create('word',{title:'学习中文'})
  const [hit]=find(dict,'中文')
  assert.equal(hit.id,'word')
  assert.equal(validateSchema(schema,{title:''}).ok,false)
  storage('one').set('answer',{word:hit.id,correct:hit.value.title==='学习中文'})
  db.close()
  db=new DatabaseSync('items.sqlite')
  assert.deepEqual(storage('one').get('answer').value,{word:'word',correct:true})
  assert.throws(()=>storage('other').get('answer'),{code:'DENIED'})
  console.log('PASS xLearn · offline reopen + denied actor')
}
async function model(){
  await put('samples.jsonl','{"title":"example"}\n')
  const [source]=await publish('samples','dataset',['samples.jsonl'])
  const staged=[],visible=[]
  let rolled=false
  const ingest=src=>importJsonl(read(source.path),{schema,source:src,batchSize:1},{
    stage(batch){staged.push(...batch)},commit(){visible.push(...staged.splice(0))},
    rollback(){rolled=true;staged.length=0}
  })
  await assert.rejects(ingest({...source,sha256:'0'.repeat(64)}),{code:'INTEGRITY'})
  assert.ok(rolled&&!visible.length&&!staged.length)
  await ingest(source)
  const rule={type:'object',properties:{epochs:{type:'integer',min:1,required:true}}}
  const recipe=validateSchema(rule,{epochs:1})
  assert.ok(recipe.ok)
  assert.equal(validateSchema(rule,{epochs:0}).ok,false)
  const draft=finish_reason=>generate({model:'fixture',net:{origin:'http://127.0.0.1',methods:['POST'],
    fetch:async()=>new Response(JSON.stringify({choices:[{finish_reason,message:{role:'assistant',
      content:JSON.stringify({title:'example'})}}]}))}},{prompt:visible[0].value.title,schema})
  await assert.rejects(draft('length'),{code:'TRUNCATED'})
  const candidate=await draft('stop')
  const result=await execute(targets,{target:'local',program:process.execPath,args:['-e',
    'console.log(JSON.stringify({matched:process.argv[1]===process.argv[2]}))',candidate.title,visible[0].value.title]})
  assert.equal(result.status,'completed')
  assert.equal(JSON.parse(result.stdout).matched,true)
  await put('candidate.json',JSON.stringify({candidate,recipe:recipe.value,source}))
  await put('report.json',result.stdout)
  await publish('evaluation','file',['candidate.json','report.json'])
  console.log('PASS xModel-Ext · INTEGRITY + TRUNCATED')
}
async function media(){
  const run=async args=>{
    const receipt=await executor.run({program:'ffmpeg',args:['-nostdin','-v','error','-n',...args]})
    assert.equal(receipt.status,'completed',receipt.stderr||receipt.code)
  }
  await run(['-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','1','in.wav'])
  const rate=async path=>(await probeMedia({executor},join(root,path))).streams[0].sampleRate
  assert.equal(await rate('in.wav'),16000)
  await run(['-i','in.wav','-ar','8000','out.wav'])
  assert.equal(await rate('out.wav'),8000)
  await publish('audio','media',['out.wav'])
  await put('broken.wav','invalid')
  await assert.rejects(rate('broken.wav'),{code:'PROBE_FAILED'})
  console.log('PASS Media · 16000 → 8000 + PROBE_FAILED')
}
async function knowledge(){
  const path='source.txt',text='前言\n\n项目资料'
  await put(path,text)
  const [source]=await publish('source','document',[path])
  const docs=records('docs')
  assert.deepEqual(find(docs,'项目'),[])
  const blocks=await documentBlocks(read(path))
  for(const b of blocks)docs.create(String(b.start),{title:b.text})
  const [hit]=find(docs,'项目')
  assert.equal(hit.id,'3')
  assert.equal(text.split('\n')[Number(hit.id)-1],hit.value.title)
  writeFileSync(path,text.replace('料','源'))
  assert.equal(await file.verify(endpoints,{...ref(path),sha256:source.sha256}),false)
  console.log('PASS Knowledge · line 3 + changed source rejected')
}
let db=new DatabaseSync('items.sqlite')
try{tally();await learn();await model();await media();await knowledge()}
finally{if(db.isOpen)db.close()}
