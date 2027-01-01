import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {inspect,plan,contract,discover,connect} from '@kaicreator/domain-elements-cli'
import {validateFields,interactionReply} from '@kaicreator/de-core/fields'
import {memoryStorage} from '@kaicreator/de-core/kv'
import {config} from '@kaicreator/de-core/config'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {DatabaseSync} from 'node:sqlite'
import {validateDag} from '@kaicreator/de-core/dag'
import {layeredLayout} from '@kaicreator/de-ui/graph'
import {distinctBatches} from '@kaicreator/de-data/batch'
import {complete} from '../tools/signatures.mjs'
import {R14_IDS,R14_ID_SET} from '../tools/r14-ids.mjs'

const rows=inspect()
const typed=rows.filter(d=>contract(d.id).signature)
const text={type:'string',required:true,minLength:1}
function verifyFields(fields){
  assert.equal(new Set(fields.map(f=>f.name)).size,fields.length)
  for(const {name,type,required,fields:children} of fields){
    validateFields({type:'object',properties:{name:text,type:text,required:{type:'boolean',required:true}}},{name,type,required})
    if(children)verifyFields(children)
  }
}
test('R11 all ports resolve and callable kinds match the public exports',async()=>{
  assert.equal(typed.length,61+R14_IDS.length)
  assert.equal(typed.filter(d=>!R14_ID_SET.has(d.id)).length,61)
  assert.equal(typed.filter(d=>R14_ID_SET.has(d.id)).length,R14_IDS.length)
  assert.ok(rows.every(d=>d.inputs.length&&d.outputs.length))
  assert.equal(new Set(typed.map(d=>d.inputs[0].id)).size,61+R14_IDS.length)
  for(const d of typed){
    const {entry,signature:s}=contract(d.id)
    assert.equal(s.revision,1)
    assert.deepEqual(d.inputs,[{id:d.id+'.args',revision:1}])
    assert.deepEqual(d.outputs,[{id:s.result.type,revision:1}])
    assert.ok(s.failures.length&&s.summary&&s.result.type)
    verifyFields(s.parameters)
    verifyFields(s.result.fields??[])
    for(const variant of s.result.variants??[])verifyFields(variant.fields)
    const f=(await import(entry))[d.symbol]
    const mode={Function:'sync',AsyncFunction:'promise',AsyncGeneratorFunction:'async-iterable'}
    assert.equal(s.mode,mode[f.constructor.name],d.id)
    assert.ok(f.length<=s.parameters.length,d.id)
    // JavaScript arity stops at defaults. Batch options default to {}, but kind is mandatory.
    if(d.id!=='data.batch.distinctBatches')assert.ok(s.parameters.slice(f.length).every(p=>!p.required),d.id)
    assert.throws(()=>plan([d.id]),{code:'UNKNOWN_ELEMENT'})
  }
})
test('R11 generation rejects incomplete, mixed or unknown sets',()=>{
  const empty=()=>typed.map(d=>({...d,inputs:[],outputs:[]}))
  assert.throws(()=>complete(empty().slice(1)),/COVERAGE/)
  const mixed=empty()
  mixed[0].outputs=typed[0].outputs
  assert.throws(()=>complete(mixed),/CONTRACT/)
  const unknown=empty()
  unknown[0].id='not-registered'
  assert.throws(()=>complete(unknown),/CONTRACT/)
})
test('R11 discovery returns isolated results and fails closed',()=>{
  assert.equal(discover().length,104+R14_IDS.length)
  assert.ok(discover('键值存储').some(d=>d.id==='core.kv.memoryStorage'))
  assert.ok(discover('record-store').some(d=>d.id==='core.search.sqliteSearch'))
  assert.equal(contract('file.read').signature,null)
  const id='core.fields.validateSchema'
  contract(id).signature.parameters[0].name='tampered'
  assert.equal(contract(id).signature.parameters[0].name,'schema')
  assert.throws(()=>contract('__proto__'),{code:'UNKNOWN_ELEMENT'})
  assert.throws(()=>discover('x'.repeat(257)),{code:'INVALID_QUERY'})
  assert.throws(()=>connect(id,'constructor'),{code:'UNKNOWN_ELEMENT'})
  assert.deepEqual(connect('agent.model.generate','core.task.submit').candidates,[])
  assert.deepEqual(connect('ui.form.mountFields','ui.collection.mountCollection').candidates,[])
})
test('R11 routes check revision, required arguments, projection, runtime and effects',()=>{
  const links=rows.flatMap(d=>connect(d.id).candidates)
  assert.equal(links.length,18)
  assert.equal(new Set(links.map(l=>l.from+'>'+l.to)).size,18)
  const [form]=connect('ui.form.fieldRegistry').candidates
  assert.deepEqual(form.runtime,['browser'])
  assert.deepEqual(form.remaining,['host','options.fields','options.validate','options.change'])
  assert.equal(form.path,'options.registry')
  assert.equal(form.position,1)
  assert.ok(form.effects.includes('dom'))
  const [file]=connect('file.read','core.document.documentBlocks').candidates
  assert.deepEqual(file.runtime,['node'])
  assert.ok(file.effects.includes('storage'))
  const [layout]=connect('core.dag.validateDag','ui.graph.layeredLayout').candidates
  const graph={schema:'graph.v1',sourceDigest:'v1',ref:{host:'h',scope:'s',graphId:'g',revision:'1'},
    nodes:[{id:'a',label:'A',ports:[]}],edges:[]}
  assert.ok(layeredLayout(validateDag(graph)[layout.project]).has('a'))
})
test('R11 host binds KV → Config and Record → Search without metadata execution',()=>{
  const scope={host:'demo',actor:'a',target:'demo',kind:'item',tenant:'demo'}
  const allow=()=>true
  const [pref]=connect('core.kv.memoryStorage','core.config.config').candidates
  assert.deepEqual(pref.remaining,['properties','defaults'])
  const prefs=config(memoryStorage(new Map(),scope,allow),{dark:{type:'boolean'}},{dark:false})
  prefs.set('dark',true)
  assert.equal(prefs.get('dark').value,true)
  const db=new DatabaseSync(':memory:')
  try{
    const records=sqliteRecords(db,scope,allow,{type:'object',properties:{title:text}})
    records.create('one',{title:'合同复核'})
    const [link]=connect('core.record.sqliteRecords','core.search.sqliteSearch').candidates
    assert.deepEqual(link.remaining,['fields'])
    const search=sqliteSearch(records,['title'])
    try{
      search.refresh()
      assert.equal(search.find('合同')[0].id,'one')
    }finally{search.close()}
  }finally{db.close()}
})
test('R11 async iteration has a distinct terminal event',async()=>{
  const result=await Array.fromAsync(distinctBatches([['a','a']],{kind:'text'}))
  assert.deepEqual(result,[{complete:false,items:['a']},{complete:true,rows:2,distinct:1}])
  await assert.rejects(Array.fromAsync(distinctBatches([])),/CONFIG/)
})
test('R11 CLI emits one JSON envelope and never broadens run',()=>{
  for(const [command,...args] of [['discover','本地化'],['contract','core.search.sqliteSearch'],
    ['connect','file.read'],['run','core.search.sqliteSearch'],['contract','absent']]){
    const res=spawnSync(process.execPath,['packages/cli/de.mjs',command,...args],{encoding:'utf8',input:''})
    const result=JSON.parse(res.stdout)
    const ok=command!=='run'&&!args.includes('absent')
    assert.equal(result.ok,ok)
    assert.equal(res.status,ok?0:2)
    if(!ok)assert.equal(result.error.code,'UNKNOWN_ELEMENT')
  }
})

test('R11 zero-argument factories agree with declared methods and are not missing inputs',async()=>{
  const empty=typed.map(d=>contract(d.id)).filter(d=>!d.signature.parameters.length)
  assert.equal(empty.length,6)
  for(const {entry,symbol,signature:s} of empty){
    const instance=(await import(entry))[symbol]()
    if(s.result.type==='graph-transaction')assert.equal(typeof instance,'function')
    else for(const method of s.result.methods)assert.equal(typeof instance[method],'function',method)
    instance.destroy?.()
  }
})

test('R11 nested discovery, conditional parser and distinct API result shapes',()=>{
  assert.ok(discover('maxBlocks').some(d=>d.id==='core.document.documentBlocks'))
  const {parameters}=contract('core.document.documentBlocks').signature
  assert.equal(parameters[1].required,false)
  assert.deepEqual(parameters[1].fields.find(f=>f.name==='parser').requiredWhen,{format:'markdown'})
  assert.notEqual(contract('ui.editor.mountDraftEditor').outputs[0].id,contract('ui.lifecycle.controlledMount').outputs[0].id)
  const {signature:batch}=contract('data.batch.distinctBatches')
  assert.equal(batch.parameters[1].fields.find(f=>f.name==='kind').required,true)
  assert.deepEqual(batch.result.variants.map(v=>v.fields[0].type),['false','true'])
})

test('R11 interaction reply declares action payload constraints',()=>{
  const {parameters}=contract('core.fields.interactionReply').signature
  const response=parameters[1]
  assert.deepEqual(response.fields.find(f=>f.name==='text').requiredWhen,{action:'text'})
  assert.deepEqual(response.fields.find(f=>f.name==='values').requiredWhen,{action:'submit'})
  assert.deepEqual(response.constraints,[
    {when:{action:'revise'},exactlyOneOf:['text','values']},
    {when:{action:'text'},forbidden:['values']},
    {when:{action:'submit'},forbidden:['text']},
    {when:{action:['no-fit','reject','cancel']},forbidden:['text','values']},
    {when:{action:'revise',present:'values'},nonEmpty:['values']},
    {when:{action:['text','revise'],present:'text'},nonBlank:['text']}
  ])
  const value=contract('agent.candidate.mapOutcome').signature.parameters[0].fields.find(f=>f.name==='value')
  assert.deepEqual(value.requiredWhen,{status:'COMPLETE'})
})

test('R11 interaction reply accepts an omitted field list as an empty schema',()=>{
  const identity={decisionKey:'d',intentId:'q',revision:1}
  const response={...identity,action:'submit',values:{}}
  assert.deepEqual(interactionReply({...identity,actions:['submit']},response),response)
  const replies=[
    {...identity,action:'text',text:'x'},
    {...identity,action:'revise',text:'x'},
    {...identity,action:'revise',values:{title:'x'}},
    response,
    {...identity,action:'no-fit'},
    {...identity,action:'reject'},
    {...identity,action:'cancel'}
  ]
  for(const reply of replies)assert.throws(()=>interactionReply({...identity,actions:[reply.action],fields:null},reply),{code:'FIELDS'})
  assert.throws(()=>interactionReply({...identity,actions:['text'],fields:{}},replies[0]),{code:'FIELDS'})
  assert.throws(()=>interactionReply({...identity,actions:['text']},{...identity,action:'text'}),{code:'SHAPE'})
  assert.throws(()=>interactionReply({...identity,actions:['text']},{...identity,action:'text',text:' \n\t'}),{code:'TEXT'})
})

test('R11 pure entries do not request host callback authority',()=>{
  for(const id of ['core.fields.validateFields','core.fields.interactionReply',
    'ui.collection.collection','engineering.evaluation.sampleEvidence'])
    assert.deepEqual(contract(id).effects,[],id)
})
