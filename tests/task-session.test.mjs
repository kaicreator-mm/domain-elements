import test from 'node:test'
import assert from 'node:assert/strict'
import {structuredTask,taskCard,taskProcessor} from '@kaicreator/de-core/task'
import {editDraft} from '../examples/task-chat/ports.mjs'

const task=structuredTask({fields:[{name:'rank',type:'integer'},{name:'budget',type:'number'}]})
const start=id=>task.start({id,context:{revision:3,proposal:{budget:100,extra:[1]}},values:{rank:16,budget:100}})
const bind=s=>taskCard(task,s,{actor:'a',conversationId:'c',messageId:'m',interactionId:'i',
  token:'t',sequence:1,allow:['rank']}).binding
const msg={v:1,id:'r',conversationId:'c',type:'element.submit',replyTo:'m',
  payload:{token:'t',interactionId:'i',action:'submit_fields',values:{rank:32}}}
test('A2 preserve prior edits across text and partial form',()=>{
  const {state}=task.advance(start('x'),{kind:'edit',values:{budget:80},revision:0})
  assert.deepEqual(editDraft(task,state,msg,bind(state)),{expected_revision:3,proposal:{budget:80,extra:[1],rank:32}})
})
test('A3 interpretation cannot widen field scope or migrate to a different instance',()=>{
  const s=start('x'),p=taskProcessor(task)
  const {request}=p.process(s,{...msg,type:'text',payload:{text:'help'}},bind(s))
  assert.throws(()=>p.suggest(s,request,{budget:30}),/FIELDS/)
  const {candidate}=p.suggest(s,request,{rank:32})
  assert.throws(()=>task.advance(start('y'),candidate),/BINDING/)
})

import {defineTask} from '@kaicreator/de-core/task'
import {memoryHistory,sqliteHistory} from '@kaicreator/de-core/history'
import {DatabaseSync} from 'node:sqlite'
const d=defineTask({id:'plan',version:'v1',goal:'define a plan',implementation:task,checkResult:v=>v.rank>0})
test('DAG and chat use identical definitions, confirmation binds what was shown',()=>{
  const a=d.start({id:'a',nodeId:'n',contextVersion:'v',values:{rank:16}})
  const b=d.start({id:'b',contextVersion:'v',values:{rank:16}})
  const old=d.snapshot(a)
  const revised=d.advance(a,{...old,kind:'edit',values:{rank:32}}).state
  assert.throws(()=>d.advance(revised,{...old,kind:'accept'}),/STALE/)
  assert.throws(()=>d.advance(b,{...old,kind:'accept'}),/STALE/)
  const end=d.advance(revised,{...d.snapshot(revised),kind:'accept'})
  assert.equal(end.result.rank,32)
  assert.throws(()=>d.advance(end.state,{...d.snapshot(end.state),kind:'edit',values:{rank:16}}),/CLOSED/)
  const next=d.follow(end.state,{id:'c',nodeId:'n',contextVersion:'v2'})
  assert.equal(next.relation.kind,'revises')
  assert.equal(next.nodeId,'n')
  assert.deepEqual(next.values,{})
})
test('100 admitted inputs per instance, allow final acceptance or continuation',()=>{
  let s=d.start({id:'a',contextVersion:'v',values:{rank:16}})
  for(let i=0;i<100;i++)s=d.advance(s,{...d.snapshot(s),kind:'message'}).state
  assert.throws(()=>d.advance(s,{...d.snapshot(s),kind:'message'}),/BUDGET/)
  assert.equal(d.follow(s,{id:'b',contextVersion:'v'}).used,0)
  assert.equal(d.advance(s,{...d.snapshot(s),kind:'accept'}).result.rank,16)
})
for(const name of ['memory','sqlite'])test(name+' history: scoped replay, pagination and conflicts',()=>{
  const db=name==='sqlite'?new DatabaseSync(':memory:'):null
  try{
    const h=db?sqliteHistory(db):memoryHistory()
    const m={v:1,conversationId:'a',id:'r',type:'text',senderId:'u',payload:{text:'a'}}
    assert.equal(h.append(m).sequence,1)
    assert.equal(h.append(m).replay,true)
    assert.throws(()=>h.append({...m,payload:{text:'b'}}),/CONFLICT/)
    assert.equal(h.append({...m,conversationId:'b'}).sequence,1)
    assert.equal(h.append({...m,id:'x'}).sequence,2)
    assert.deepEqual(h.list('a',{after:1}),[{...m,id:'x',sequence:2}])
    if(db){
      db.exec('BEGIN')
      h.append({...m,id:'rollback'})
      db.exec('ROLLBACK')
      assert.equal(sqliteHistory(db).list('a').length,2)
    }
  }finally{db?.close()}
})

import {applySubmission} from '@kaicreator/de-core/task'
import {messageStore} from '@kaicreator/de-ui/messages'
test('same instance accepts Chat then a native field edit, replay never counts twice',()=>{
  const s=d.start({id:'t',nodeId:'a',contextVersion:'1'})
  const {binding}=taskCard(d,s,{actor:'a',conversationId:'c',messageId:'m',interactionId:'i',
    token:'t',sequence:1,allow:['rank']})
  const first=applySubmission(d,s,msg,binding)
  assert.equal(first.state.used,1)
  assert.equal(applySubmission(d,first.state,msg,binding,first.receipt).state.used,1)
  const next=d.advance(first.state,{...d.snapshot(first.state),kind:'edit',values:{budget:80}})
  assert.deepEqual(next.state.values,{rank:32,budget:80})
  assert.throws(()=>applySubmission(d,{...s,contextVersion:'2'},msg,binding),/STALE/)
})
test('A7 historical window retains authoritative sequence numbers',()=>{
  const buf=messageStore('c',{after:4999})
  const row=i=>({id:String(i),sequence:i,conversationId:'c',v:1,type:'text',payload:{text:'a'},senderId:'u'})
  buf.merge([row(5001)])
  assert.equal(buf.cursor(),4999)
  buf.merge([row(5000),row(5002)])
  assert.equal(buf.cursor(),5002)
})
