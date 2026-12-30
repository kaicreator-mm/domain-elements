import test from 'node:test'
import assert from 'node:assert/strict'
import {contract,discover,inspect,plan,run,connect} from '@kaicreator/domain-elements-cli'
import {defineTask,structuredTask,flowTask} from '@kaicreator/de-core/task'
import {memoryGraphStore} from '@kaicreator/de-core/graph-store'
import {runCursor} from '@kaicreator/de-core/task-dag'
import {messageStore} from '@kaicreator/de-ui/messages'

test('R11.1 C01 use the returned start and snapshot contracts, reject stale steps',()=>{
  const {calls}=contract('core.task.definition').signature.result
  const spec=calls.start
  assert.deepEqual(spec.parameters[0].fields.filter(x=>x.required).map(x=>x.name),['id','contextVersion'])
  const task=defineTask({id:'draft',version:'1',goal:'fill',implementation:structuredTask({
    fields:[{name:'title',type:'string'}]}),checkResult:()=>true})
  const state=task.start(...spec.exampleArgs)
  const event={...task.snapshot(state),kind:'edit',values:{title:'demo'}}
  const next=task.advance(state,event).state
  assert.throws(()=>task.advance(next,event),{code:'STALE'})
  assert.equal(task.confirm(next,task.preview(next)).result.title,'demo')
  assert.throws(()=>task.start({contextVersion:'1'}),{code:'TASK'})
  assert.throws(()=>task.start({id:'i'}),{code:'BINDING'})
})
test('R11.1 C03 cursor is callable and bound to ref, run and sequence',()=>{
  const {exampleArgs,result}=contract('core.task-dag.runCursor').signature
  const consume=runCursor(...exampleArgs)
  const [event]=result.invoke.exampleArgs
  assert.equal(consume(event),'apply')
  assert.equal(consume(event),'duplicate')
  assert.throws(()=>consume({...event,runId:'other'}),{code:'EVENT'})
  assert.equal(consume({...event,sequence:3}),'reload')
  assert.equal(consume({...event,sequence:2}),'reload')
})
test('R11.1 C21 committed messages replay once, require sender and sequence',()=>{
  const {exampleArgs,result}=contract('ui.history').signature
  const store=messageStore(...exampleArgs)
  const [batch]=result.calls.merge.exampleArgs
  assert.deepEqual(store.merge(batch),batch)
  assert.deepEqual(store.merge(batch),[])
  assert.equal(store.cursor(),1)
  for(const name of ['v','senderId','sequence','payload','conversationId','type','id']){
    const bad=structuredClone(batch)
    delete bad[0][name]
    assert.throws(()=>store.merge(bad),{code:'MESSAGE'})
  }
})
test('R11.1 all sync calls expose their actual catalog contracts and replayable examples',()=>{
  const sync=inspect().filter(d=>d.use==='json-sync')
  assert.equal(sync.length,18)
  for(const {id} of sync){
    const {usage}=contract(id)
    assert.equal(usage.kind,'json-sync')
    assert.ok(usage.input&&usage.output)
    assert.deepEqual(run([id],usage.example),usage.expected)
  }
  const header=contract('artifact.manifest').usage.example.header
  header.source.commit='bad'
  assert.notEqual(contract('artifact.manifest').usage.example.header.source.commit,'bad')
  assert.equal(contract('agent.llm.route').usage.example.profiles[0].enabled,true)
})
test('R11.1 lookup includes result methods and event fields without widening execution',()=>{
  for(const [q,id] of [['defineTask.start','core.task.definition'],['runCursor','core.task-dag.runCursor'],
    ['messageStore.merge','ui.history'],['记录','core.record.sqliteRecords'],['检索','core.search.sqliteSearch'],['布局','ui.graph.layeredLayout'],['ffprobe','core.media.probeMedia'],['模型选择','agent.llm.route'],['清单构建','artifact.manifest'],['policy-v1','agent.llm.route']])
    assert.equal(discover(q)[0].id,id)
  assert.ok(discover('senderId').some(d=>d.id==='ui.history'))
  for(const d of inspect()){
    const c=contract(d.id)
    if(d.use!=='json-sync')assert.throws(()=>plan([d.id]),{code:'UNKNOWN_ELEMENT'})
    if(c.signature?.result.calls)assert.deepEqual(Object.keys(c.signature.result.calls).sort(),c.signature.result.methods.toSorted())
    if(!c.signature&&d.use==='host-only')assert.equal(c.usage.kind,'host-binding')
  }
  assert.deepEqual(connect('agent.model.generate','core.task.submit').candidates,[])
})

test('R11.1 every mount documents its returned API, host examples stay inert',()=>{
  const mounts=inspect().filter(d=>d.use==='mount')
  assert.equal(mounts.length,13)
  for(const d of mounts){
    const {result}=contract(d.id).signature
    for(const name of result.methods){
      const spec=result.calls[name]
      assert.ok(Array.isArray(spec.parameters)&&spec.result.type,d.id+'.'+name)
    }
  }
  const progress=contract('ui.progress.mountProgress').signature
  assert.equal(progress.callbacks.subscribe.result.type,'unsubscribe')
  assert.equal(progress.result.calls.update.exampleArgs[1].status,'running')
  assert.equal(contract('core.media.probeMedia').signature.prerequisites.program,'ffprobe')
  assert.throws(()=>plan(['core.media.probeMedia']),{code:'UNKNOWN_ELEMENT'})
})

test('R11.1 consumers can adapt manifest and policy examples to a new input',()=>{
  const policy=contract('agent.llm.route').usage.example
  policy.profiles[0].id='offline'
  assert.equal(run(['agent.llm.route'],policy).id,'offline')
  const manifest=contract('artifact.manifest').usage.example
  manifest.header.packageId='demo-111'
  assert.equal(run(['artifact.manifest'],manifest).manifest.packageId,'demo-111')
  assert.notEqual(contract('artifact.manifest').usage.example.header.packageId,'demo-111')
})

test('R11.1 remediation keeps exact-name ranks and rejects legacy substring false positives',()=>{
  assert.deepEqual(discover('table').map(d=>d.id),[
    'engineering.testing.boundaries','ui.list.page','ui.graph-editor.mountGraphEditor'
  ])
  for(const [query,expected] of [
    ['list',['file.list','ui.list.page']],
    ['read',['file.read','core.graph-store.graphService']],
    ['create',['artifact.create','core.record.sqliteRecords']],
    ['resolve',['artifact.resolve','git.resolve','ui.form.fieldRegistry']],
    ['request',['net.http.request','agent.handoff.package','artifact.exchange','artifact.manifest','storage.rclone','ui.collection.collection']]
  ])assert.deepEqual(discover(query).map(d=>d.id).slice(0,expected.length),expected)
})

test('R11.1 remediation defines nested schemas and all callable result shapes',async()=>{
  for(const id of ['core.record.sqliteRecords','core.dataset.importJsonl']){
    const schema=contract(id).signature.definitions['object-schema']
    assert.equal(schema.variants.length,7)
    assert.ok(schema.variants.some(v=>v.fields.some(f=>f.name==='properties')))
    assert.ok(schema.variants.some(v=>v.fields.some(f=>f.name==='items')))
  }
  const graph=contract('core.dag.analyzeDag').signature.definitions
  assert.deepEqual(graph.port.fields.map(f=>f.name),['id','direction','typeRef','many'])
  assert.deepEqual(graph.endpoint.fields.map(f=>f.name),['node','port'])
  assert.equal(contract('core.task-dag.bindTask').signature.definitions['graph-v1'].type,'graph-v1')
  assert.match(JSON.stringify(graph['graph-v1'].constraints),/control/)
  for(const id of ['core.fields.validateFields','core.fields.validateSchema'])
    assert.equal(contract(id).signature.definitions['field-schema'].type,'field-schema')
  assert.equal(contract('core.localization.localization').signature.definitions['locale-dictionaries'].values.values.type,'string')

  for(const id of ['core.graph-store.memoryGraphStore','core.graph-store.sqliteGraphStore',
    'core.storage.borrowedGraphStore','core.task-dag.selectionIndex','core.task.flow']){
    const invoke=contract(id).signature.result.invoke
    assert.ok(Array.isArray(invoke.parameters)&&invoke.result.type,id)
  }
  const transaction=memoryGraphStore()
  assert.equal(transaction((read,write)=>{write('key','value');return read('key')}),'value')
  const flow=flowTask([{name:'only',run:async input=>input+1}])
  assert.deepEqual(await flow(1),{only:2})
  assert.equal(contract('core.task.flow').signature.result.invoke.mode,'promise')
  for(const code of ['SHAPE','REF','JSON','LIMIT'])
    assert.ok(contract('core.task-dag.selectionIndex').signature.result.invoke.failures.includes(code),code)
  assert.ok(contract('core.graph-store.sqliteGraphStore').signature.result.invoke.failures.includes('sqlite'))
  assert.ok(contract('core.dataset.importJsonl').signature.additionalFailures.includes('VALUE'))
  for(const id of ['core.graph.graphIndex','core.dag.analyzeDag','core.dag.validateDag'])
    for(const code of ['PORT','EDGE'])assert.ok(contract(id).signature.additionalFailures.includes(code),id+'.'+code)

  const model=contract('ui.collection.mountCollection').signature.result.calls.update.parameters[0]
  for(const name of ['columns','page','labels','local','selection','filteredCount','authorizedCount','back'])
    assert.ok(model.fields.some(f=>f.name===name),name)
  for(const [id,type] of [['ui.graph.mountGraph','graph-model'],['ui.task-dag.mountTaskDag','task-graph-model']]){
    const next=contract(id).signature.result.calls.update.parameters[0]
    assert.equal(next.type,type,id)
    assert.ok(next.fields.length>0,id)
  }
  const records=contract('core.record.sqliteRecords').signature.result.calls
  assert.ok(records.get.result.variants.some(v=>v.type==='stored-record'))
  assert.ok(records.list.result.fields.find(f=>f.name==='items').fields.length>0)
})

test('R11.1 remediation exposes conditions, failures and merge/callback semantics',()=>{
  const structured=contract('core.task.structured').signature.result.calls.advance
  const event=structured.parameters.find(p=>p.name==='event')
  for(const name of ['taskId','proposal'])assert.ok(event.fields.some(f=>f.name===name&&!f.required),name)
  assert.match(JSON.stringify(event.constraints),/non-empty|nonEmpty/)
  for(const code of ['EMPTY','PROPOSAL_CHANGED','BINDING'])assert.ok(structured.failures.includes(code),code)
  const follow=contract('core.task.definition').signature.result.calls.follow
  assert.equal(follow.constraints.length,2)
  assert.ok(follow.failures.includes('RELATION'))
  assert.ok(follow.failures.includes('DEFINITION'))
  assert.ok(follow.failures.includes('TASK'))
  assert.ok(contract('core.task.definition').signature.result.calls.advance.failures.includes('DEFINITION'))
  const implementation=structuredTask({fields:[{name:'title',type:'string'}]})
  const started=implementation.start({id:'proposal-check'})
  for(const kind of ['edit','accept'])assert.throws(
    ()=>implementation.advance(started,{revision:0,kind,proposal:'{}'}),{code:'PROPOSAL_CHANGED'})

  const history=contract('ui.history').signature
  assert.match(JSON.stringify(history.constraints),/options.after/)
  assert.equal(history.result.calls.merge.result.semantics,'newly-accepted-only')
  assert.equal(history.result.calls.messages.result.semantics,'full-window')
  for(const code of ['CONFLICT','WINDOW_FULL'])assert.ok(history.result.calls.merge.failures.includes(code),code)
  const list=contract('core.record.sqliteRecords').signature.result.calls.list
  assert.deepEqual(list.parameters[0].fields.find(f=>f.name==='after'),{
    name:'after',required:false,type:'integer',min:0,safe:true
  })
  assert.match(JSON.stringify(contract('core.search.sqliteSearch').signature.result.calls.find.constraints),/isWellFormed/)
  assert.ok(contract('core.task-dag.runCursor').signature.result.invoke.failures.includes('EVENT'))
  const callbacks=contract('ui.progress.mountProgress').signature.callbacks
  assert.equal(callbacks.subscribe.direction,'host-option')
  assert.equal(callbacks.emit.direction,'subscribe-argument')
})
