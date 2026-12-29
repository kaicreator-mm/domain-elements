import test from 'node:test'
import assert from 'node:assert/strict'
import {defineTask,structuredTask,taskProcessor,taskCard,applySubmission} from '@kaicreator/de-core/task'
import {editDraft} from '../examples/task-chat/ports.mjs'
const fields=[{name:'amount',type:'integer',required:true},{name:'comment',type:'string'}]
const task=defineTask({id:'plan',version:'1',goal:'plan',implementation:structuredTask({fields}),
  checkResult:v=>Number.isSafeInteger(v.amount),maxMessages:2})
const s=task.start({id:'work',contextVersion:'ctx',nodeId:'A',values:{amount:2},context:{revision:1,proposal:{amount:2}}})
const opts={actor:'a',conversationId:'c',messageId:'m',interactionId:'i',token:'t',sequence:1,allow:['amount']}
const {binding}=taskCard(task,s,opts)
const msg={id:'r',v:1,type:'element.submit',conversationId:'c',replyTo:'m',
  payload:{action:'submit_fields',interactionId:'i',token:'t',values:{amount:4}}}
const text={...msg,type:'text',payload:{text:'suggest'}}
test('A1 same revision, different branch cannot reuse a confirmation',()=>{
  const shown=task.snapshot(s)
  for(const next of [{...s,nodeId:'B'},{...s,values:{amount:3}}])
    assert.throws(()=>task.advance(next,{...shown,kind:'accept'}),/STALE/)
})
test('A2 rebasing a card on a different proposal must be explicit',()=>{
  const moved={...s,context:{revision:2,proposal:{amount:3}}}
  assert.throws(()=>editDraft(task,moved,msg,binding),/STALE/)
})
test('A3 stale text may not even request an interpretation',()=>{
  assert.throws(()=>taskProcessor(task).process({...s,contextVersion:'moved'},text,binding),/STALE/)
})
test('A6 admission checks budget before dispatch',()=>{
  const full={...s,used:2}
  assert.throws(()=>taskProcessor(task).process(full,text,taskCard(task,full,opts).binding),/BUDGET/)
})
test('A5 equivalent snapshots survive key sorting when receipts are reloaded',()=>{
  const first=applySubmission(task,s,msg,binding)
  const sorted=Object.fromEntries(Object.entries(binding.snapshot).reverse())
  assert.equal(applySubmission(task,first.state,msg,{...binding,snapshot:sorted},first.receipt).replay,true)
})
test('A2 preserve prefilled values even before the first local edit',()=>{
  const initial={...s,values:{...s.values,comment:'latest'},context:{revision:1,proposal:{comment:'old'}}}
  const b=taskCard(task,initial,opts).binding
  assert.deepEqual(editDraft(task,initial,msg,b).proposal,{amount:4,comment:'latest'})
})
test('A3 candidate checked against current scope, request and submitted values',()=>{
  const p=taskProcessor(task)
  const {request}=p.process(s,text,binding)
  const {candidate}=p.suggest(s,request,{amount:4})
  assert.equal(p.adopt(s,request,candidate,binding).state.used,1)
  assert.throws(()=>p.adopt(s,request,candidate,{...binding,allowed:[]}),/BINDING/)
  assert.throws(()=>p.adopt(s,request,{...candidate,requestId:'other'},binding),/PROPOSAL_CHANGED/)
  assert.throws(()=>task.advance(s,{...candidate,values:{comment:'changed'}}),/PROPOSAL_CHANGED/)
})
test('A1 confirm compares displayed output too',()=>{
  const review=task.preview(s)
  assert.deepEqual(task.confirm(s,review).result,{amount:2})
  assert.throws(()=>task.confirm(s,{...review,result:{amount:5}}),/RESULT_CHANGED/)
})

import {submissionPort} from '../examples/task-chat/transaction.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('A5 two SQLite handles: busy, rollback, duplicate request and revocation',t=>{
  const dir=mkdtempSync(join(tmpdir(),'de-submit-'))
  const a=new DatabaseSync(join(dir,'test.db')),b=new DatabaseSync(join(dir,'test.db'))
  t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true})})
  let authorized=true
  function resolve(){
    if(!authorized)throw Error('REVOKED')
    return binding
  }
  const submit=submissionPort(a,task,resolve),second=submissionPort(b,task,resolve)
  a.prepare('INSERT INTO draft VALUES(?,?)').run(s.id,JSON.stringify(s))
  a.exec('BEGIN IMMEDIATE')
  assert.throws(()=>second('a',s.id,msg),/locked/)
  a.exec("ROLLBACK; CREATE TRIGGER stop BEFORE INSERT ON applied BEGIN SELECT RAISE(ABORT,'stop'); END")
  assert.throws(()=>submit('a',s.id,msg),/stop/)
  assert.equal(JSON.parse(b.prepare('SELECT json FROM draft').get().json).revision,0)
  a.exec('DROP TRIGGER stop')
  assert.deepEqual(second('a',s.id,msg),{revision:1,replay:false})
  assert.deepEqual(submit('a',s.id,msg),{revision:1,replay:true})
  assert.throws(()=>submit('a',s.id,{...msg,id:'other'}),/STALE/)
  authorized=false
  assert.throws(()=>second('a',s.id,msg),/REVOKED/)
  assert.equal(a.prepare('SELECT count(*) n FROM applied').get().n,1)
})
