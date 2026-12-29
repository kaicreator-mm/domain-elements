import test from 'node:test'
import assert from 'node:assert/strict'
import {structuredTask,taskProcessor,flowTask,submission} from '@kaicreator/de-core/task'
import {messageStore,elementRegistry} from '@kaicreator/de-ui/messages'
const fields=[{name:'rank',type:'integer',enum:[16,32],required:true},
  {name:'note',type:'string',nullable:true},{name:'flag',type:'boolean'},{name:'budget',type:'number'}]
const task=structuredTask({fields,validate:v=>v.budget<0?['budget']:[]})
const initial=task.start({id:'s',context:{model:'M1'},values:{rank:16}})
const request={id:'req',v:1,type:'element.submit',conversationId:'c',replyTo:'a',
  payload:{action:'submit_fields',values:{rank:32},interactionId:'i',token:'t'}}
const binding={allowed:['rank'],actor:'u',taskId:'s',conversationId:'c',messageId:'a',interactionId:'i',token:'t',revision:0}
const chat=taskProcessor(task)
test('independent Form and Chat apply the same typed fields without model requests',()=>{
  const changed=chat.process(initial,request,binding)
  assert.deepEqual(changed,task.advance(initial,{kind:'edit',revision:0,values:{rank:32}}))
  assert.equal(changed.state.values.rank,32)
  assert.equal(initial.values.rank,16)
  assert.throws(()=>chat.process(changed.state,request,binding),/STALE/)
  assert.throws(()=>chat.process(initial,{...request,conversationId:'other'},binding),/BINDING/)
  assert.throws(()=>chat.process(initial,{...request,payload:{...request.payload,action:'complete'}},binding),/ACTION/)
})
test('explicit null, absent fields, zero, false and empty string remain distinct',()=>{
  const edit=values=>task.advance(initial,{kind:'edit',values,revision:0}).state.values
  for(const note of ['',null])assert.deepEqual(edit({note,flag:false,budget:0}),{rank:16,note,flag:false,budget:0})
  for(const bad of [{rank:'32'},{rank:18},{rank:null},{flag:1},{execute:true},{budget:NaN},{budget:-1}])
    assert.throws(()=>edit(bad))
})

test('text routing, stale result rejection and explicit acceptance',()=>{
  const text={v:1,id:'q',conversationId:'c',type:'text',payload:{text:'more capacity'}}
  const {request:pending}=chat.process(initial,text,binding)
  const {candidate}=chat.suggest(initial,pending,{rank:32})
  assert.equal(initial.values.rank,16)
  const {state}=task.advance(initial,candidate)
  assert.throws(()=>chat.suggest(state,pending,{rank:16}),/STALE/)
  const accepted=task.advance(state,{kind:'accept',revision:1})
  assert.deepEqual(accepted.result,{rank:32})
  assert.throws(()=>chat.process(accepted.state,text,binding),/CLOSED/)
  assert.throws(()=>task.advance(task.start({id:'s'}),{kind:'accept',revision:0}),/INCOMPLETE/)
  const fixed=taskProcessor(task,{parse:t=>t==='32'?{rank:32}:null})
  assert.equal(fixed.process(initial,{...text,payload:{text:'32'}},binding).state.values.rank,32)
})
test('Tally shape: field updates cannot request execution or mutate a graph',()=>{
  const fields=[{name:'action',type:'string',enum:['split','edit']}]
  const plan=structuredTask({fields})
  const event=submission({...request,payload:{...request.payload,values:{action:'split'}}},
    {...binding,allowed:['action']})
  const updated=plan.advance(plan.start({id:'s'}),event)
  assert.deepEqual(updated.state.values,{action:'split'})
  assert.equal(updated.request,undefined)
  for(const values of [{rank:32,runTask:true},{patch:[]},{rank:32,commandId:'x'}])
    assert.throws(()=>submission({...request,payload:{...request.payload,values}},binding),/FIELDS/)
})
test('xModel shape: preserve nested proposal with field overlay, revision check, no train',()=>{
  const proposal={rank:16,method:{source:'existing'},params:[0]}
  const t=structuredTask({fields,output:(values,context)=>({...context.proposal,...values})})
  const state=t.start({id:'s',context:{proposal}})
  const changed=taskProcessor(t).process(state,request,binding)
  assert.throws(()=>t.advance(changed.state,{kind:'accept',revision:0}),/STALE/)
  assert.deepEqual(t.advance(changed.state,{kind:'accept',revision:1}).result,{...proposal,rank:32})
  assert.equal(proposal.rank,16)
})
test('trusted graph composition rejects missing refs and cycles before running',async()=>{
  const run=()=>42
  for(const dep of ['a','missing'])assert.throws(()=>flowTask([{name:'a',needs:[dep],run}]),/CYCLE|MISSING/)
  const flow=flowTask([{name:'fits',needs:['estimate'],run:(v,d)=>d.estimate<=v.max},
    {name:'estimate',run:v=>v.rank*2}])
  assert.deepEqual(await flow({rank:16,max:64}),{estimate:32,fits:true})
})
test('gap recovery, replay and atomic batch conflict',()=>{
  const log=messageStore('c')
  const m=i=>({id:'m'+i,v:1,conversationId:'c',sequence:i,type:'text',senderId:'u',payload:{text:'hi'}})
  log.merge([m(2)])
  assert.equal(log.cursor(),0)
  assert.throws(()=>log.merge([m(1),{...m(2),id:'other'}]),/CONFLICT/)
  assert.equal(log.messages().length,1)
  assert.throws(()=>log.merge([{...m(1),conversationId:'d'}]),/MESSAGE/)
  assert.equal(log.merge([m(2),m(1)]).length,1)
  assert.equal(log.cursor(),2)
  assert.deepEqual(log.messages(),[m(1),m(2)])
})
test('registry is instance-local, versioned and rejects duplicate renderers',()=>{
  const registry=elementRegistry().register('extension',1,()=>{})
  assert.equal(elementRegistry().get('extension',1),undefined)
  assert.throws(()=>registry.register('ui.form',1,()=>{}),/RENDERER/)
  assert.equal(registry.get('ui.form',2),undefined)
  for(const key of ['ui.form','ui.dag','ui.list'])assert.equal(typeof registry.get(key,1),'function')
})

import {taskCard,applySubmission} from '@kaicreator/de-core/task'
test('bound card exposes only allowed fields and retry cannot revert newer state',()=>{
  const {binding:b,message}=taskCard(task,initial,{...binding,sequence:1,allow:['rank']})
  assert.deepEqual(message.payload.props.fields.map(f=>f.name),['rank'])
  assert.equal(JSON.stringify(message).includes('M1'),false)
  const first=applySubmission(task,initial,request,b)
  const newer=task.advance(first.state,{kind:'edit',values:{note:'new'},revision:1}).state
  const retry=applySubmission(task,newer,request,b,first.receipt)
  assert.equal(retry.state.values.note,'new')
  assert.ok(retry.replay)
  assert.throws(()=>applySubmission(task,newer,{...request,payload:{...request.payload,values:{rank:16}}},b,first.receipt),/CONFLICT/)
  assert.throws(()=>applySubmission(task,newer,{...request,id:'other'},b),/STALE/)
})

import {components} from '../packages/cli/registry.mjs'
test('component descriptors resolve real exports without extending the run whitelist',async()=>{
  assert.deepEqual(components('not-an-element'),[])
  const all=components()
  assert.equal(all.length,33)
  assert.equal(new Set(all.map(c=>c.id)).size,33)
  for(const c of all)assert.equal(typeof (await import(c.entry))[c.symbol],'function')
})

import {appendForm,editDraft} from '../examples/task-chat/ports.mjs'
test('consumer projections emit append and edit only, not complete/confirm',()=>{
  const state=task.start({id:'s',context:{proposal:{rank:16,params:[1]},revision:3}})
  assert.deepEqual(appendForm(task,state,request,binding),{
    schemaVersion:1,clientMessageId:'req',event:{kind:'form',formPatch:{rank:32}}})
  assert.deepEqual(editDraft(task,state,request,binding),{expected_revision:3,proposal:{rank:32,params:[1]}})
  assert.throws(()=>editDraft(task,initial,request,binding),/DRAFT_BASE/)
})
