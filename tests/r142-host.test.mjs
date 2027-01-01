import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHost} from '../examples/r14/host.mjs'
import {T0,DAY,defRef} from '../examples/r14/fixtures.mjs'

const SCOPE='r142-scope'
const OWNER='user-1'
const template={
  transitions:[
    {from:'active',kind:'ask',to:'waitingUser'},
    {from:'waitingUser',kind:'userConfirmed',to:'active'},
    {from:'waitingExternal',kind:'externalReceipt',to:'active'},
    {from:'active',kind:'dispatchAcknowledged',to:'waitingExternal'},
    {from:'active',kind:'edit',to:'active'},
    {from:'active',kind:'finish',to:'completed'},
    {from:'active',kind:'recoverableError',to:'failedRecoverable'},
    {from:'failedRecoverable',kind:'retry',to:'active'},
    {from:'*',kind:'cancel',to:'cancelled'}
  ],
  editablePhases:['active'],
  completion:{requiredEvidence:['receipt']},
  recovery:{retry:{maxAttempts:3}}
}
const DEFINITIONS=[{
  definitionId:'print',version:'1.0.0',title:'打印材料',
  schema:{type:'object',properties:{copies:{type:'integer',required:true,min:1,max:100}}},
  inherit:{allowed:['copies']},template
}]

function hostFixture(t,options={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>{try{db.close()}catch{}})
  const host=createHost({db,definitions:DEFINITIONS,...options})
  return {db,host}
}
function makeTask(host,{scope=SCOPE,actor=OWNER,proposalId='p-'+Math.random().toString(36).slice(2,10),now=T0}={}){
  const proposal={
    id:proposalId,revision:1,definitionRef:defRef('print'),schemaVersion:'1',
    source:{messageId:'msg-'+proposalId,key:'seg-0'},values:{copies:2},
    fieldSources:{copies:'user'},expiresAt:now+DAY,status:'draft',contextVersion:'ctx-1'
  }
  host.createProposal({scope,actor,proposal})
  const preview=host.applyProposalEvent({scope,actor,proposalId,
    event:{expectedRevision:1,kind:'preview',requestId:'pv-'+proposalId,reviewRef:'r-'+proposalId},now})
  return host.confirmProposal({scope,actor,proposalId,
    event:{expectedRevision:preview.next.revision,kind:'confirm',
      requestId:'cf-'+proposalId,reviewRef:'r-'+proposalId},now,context:{channelId:'im-1'}})
}
function bindContact(host,taskId,{participantId='contact-1',channelId='im-1',visibility='contact'}={}){
  if(!host.getActor(participantId))
    host.registerActor({actorId:participantId,kind:'human',displayName:'联系人 '+participantId})
  host.bindParticipant({taskId,participantId,channelId,visibility})
}
function confirmationInput(taskId,over={}){
  return {scope:SCOPE,actor:OWNER,taskId,recipient:'contact-1',channelId:'im-1',
    body:'请确认打印材料',attachmentDigest:'sha256:abc',taskRevision:0,now:T0,...over}
}
function sendInput(taskId,confirmationId,over={}){
  return {scope:SCOPE,actor:OWNER,taskId,recipient:'contact-1',channelId:'im-1',
    body:'请确认打印材料',attachmentDigest:'sha256:abc',taskRevision:0,
    confirmationId,now:T0,...over}
}
function snapshot(db,taskId){
  return {
    task:db.prepare('SELECT phase,revision FROM r14_task WHERE task_id=?').get(taskId),
    runs:db.prepare('SELECT count(*) AS n FROM r14_run WHERE task_id=?').get(taskId).n,
    confirmations:db.prepare('SELECT count(*) AS n FROM r14_confirmation WHERE task_id=?').get(taskId).n,
    outbox:db.prepare('SELECT count(*) AS n FROM r14_outbox WHERE task_id=?').get(taskId).n
  }
}

function capture(run){
  try{return {value:run(),error:null}}
  catch(error){return {value:null,error}}
}

// A01: positive controls run before each independent business counterexample.
test('RED142 H01 contact with a valid revision cannot cancel an owner task',t=>{
  const {db,host}=hostFixture(t)
  const control=makeTask(host,{proposalId:'p-h01-owner'})
  const ownerResult=host.transitionTask({scope:SCOPE,actor:OWNER,taskId:control.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:0},now:T0+1})
  assert.equal(ownerResult.nextPhase,'cancelled')

  const task=makeTask(host,{proposalId:'p-h01-contact'})
  bindContact(host,task.taskId)
  const before=snapshot(db,task.taskId)
  for(const [index,kind] of ['cancel','edit','finish'].entries()){
    const actual=capture(()=>host.transitionTask({scope:SCOPE,actor:'contact-1',taskId:task.taskId,entry:'api',
      event:{kind,expectedRevision:0,...(kind==='finish'?{evidenceRefs:['receipt']}: {})},now:T0+2+index}))
    assert.equal(actual.error?.code,'DENIED',`contact ${kind} result: ${JSON.stringify(actual.value)}`)
    assert.deepEqual(snapshot(db,task.taskId),before)
  }
})

test('RED142 H02 one contact cannot approve outbound to another contact',t=>{
  const {db,host}=hostFixture(t)
  const control=makeTask(host,{proposalId:'p-h02-owner'})
  bindContact(host,control.taskId)
  const ownerConfirmation=host.createConfirmation(confirmationInput(control.taskId))
  const ownerSend=host.requestSend(sendInput(control.taskId,ownerConfirmation.confirmationId,{commandId:'cmd-h02-owner'}))
  assert.equal(ownerSend.outbox.state,'pending')

  const task=makeTask(host,{proposalId:'p-h02-contact'})
  bindContact(host,task.taskId,{participantId:'contact-1'})
  bindContact(host,task.taskId,{participantId:'contact-2'})
  const before=snapshot(db,task.taskId)
  const actual=capture(()=>host.createConfirmation(confirmationInput(task.taskId,{
    actor:'contact-1',recipient:'contact-2',confirmationId:'conf-h02-contact'
  })))
  assert.equal(actual.error?.code,'DENIED',`contact confirmation result: ${JSON.stringify(actual.value)}`)
  assert.deepEqual(snapshot(db,task.taskId),before)
  assert.throws(()=>host.requestSend(sendInput(task.taskId,'conf-h02-contact',{
    actor:'contact-1',recipient:'contact-2',commandId:'cmd-h02-contact'
  })))
  assert.deepEqual(snapshot(db,task.taskId),before)
})

test('R14.2 H03 owner writes succeed while binding visibility and read access grant no write authority',t=>{
  const {db,host}=hostFixture(t,{authorizeRead:()=>true})
  const control=makeTask(host,{proposalId:'p-h03-owner'})
  assert.equal(host.transitionTask({scope:SCOPE,actor:OWNER,taskId:control.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:0},now:T0+1}).revision,1)

  const task=makeTask(host,{proposalId:'p-h03-bound'})
  bindContact(host,task.taskId)
  for(const visibility of ['private','contact','shared']){
    host.bindParticipant({taskId:task.taskId,participantId:'contact-1',channelId:'im-1',visibility})
    const before=snapshot(db,task.taskId)
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:'contact-1',taskId:task.taskId,entry:'api',
      event:{kind:'cancel',expectedRevision:0},now:T0+2}),{code:'DENIED'})
    assert.deepEqual(snapshot(db,task.taskId),before)
  }
  const messagesBefore=host.listMessages(task.conversationId).length
  assert.throws(()=>host.handleMessage({scope:SCOPE,actor:'contact-1',origin:'task-chat',
    conversationId:task.conversationId,messageId:'m-h03-contact',text:'取消任务',currentId:task.taskId,
    visible:[],definitions:[],rules:[],now:T0+3}),{code:'DENIED'})
  assert.equal(host.listMessages(task.conversationId).length,messagesBefore)
  const final=snapshot(db,task.taskId)
  assert.deepEqual({...final.task},{phase:'active',revision:0})
  assert.deepEqual([final.runs,final.confirmations,final.outbox],[0,0,0])

  for(const [index,authorizeTaskAction] of [()=>undefined,()=>{throw new Error('policy failure')}].entries()){
    const fixture=hostFixture(t,{authorizeTaskAction})
    const invalid=makeTask(fixture.host,{proposalId:`p-h03-policy-${index}`})
    const beforePolicy=snapshot(fixture.db,invalid.taskId)
    assert.throws(()=>fixture.host.transitionTask({scope:SCOPE,actor:OWNER,taskId:invalid.taskId,entry:'api',
      event:{kind:'cancel',expectedRevision:0},now:T0+4}),{code:'DENIED'})
    assert.deepEqual(snapshot(fixture.db,invalid.taskId),beforePolicy)
  }
})

test('R14.2 H04 collaborator authority is action, task and scope specific',t=>{
  let allowedTaskId
  const {db,host}=hostFixture(t,{authorizeTaskAction:({scope,actor,task,action})=>
    actor===OWNER||scope===SCOPE&&actor==='collab-1'&&task.taskId===allowedTaskId&&action==='edit'})
  const task=makeTask(host,{proposalId:'p-h04-edit'})
  const other=makeTask(host,{proposalId:'p-h04-other'})
  allowedTaskId=task.taskId
  bindContact(host,task.taskId,{participantId:'collab-1',visibility:'shared'})
  bindContact(host,other.taskId,{participantId:'collab-1',visibility:'shared'})
  bindContact(host,task.taskId)
  assert.equal(host.transitionTask({scope:SCOPE,actor:'collab-1',taskId:task.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:0},now:T0+1}).revision,1)
  const before=snapshot(db,task.taskId)
  for(const kind of ['cancel','finish']){
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:'collab-1',taskId:task.taskId,entry:'api',
      event:{kind,expectedRevision:1},now:T0+2}),{code:'DENIED'})
  }
  assert.throws(()=>host.createConfirmation(confirmationInput(task.taskId,{
    actor:'collab-1',taskRevision:1,confirmationId:'conf-h04'})),{code:'DENIED'})
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:'collab-1',taskId:other.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:0},now:T0+3}),{code:'DENIED'})
  assert.throws(()=>host.transitionTask({scope:'other-scope',actor:'collab-1',taskId:task.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:1},now:T0+4}),{code:'DENIED'})
  assert.deepEqual(snapshot(db,task.taskId),before)
  assert.equal(db.prepare('SELECT phase,revision FROM r14_task WHERE task_id=?').get(other.taskId).revision,0)
  assert.equal(host.getConfirmation('conf-h04'),null)
})

test('R14.2 H05 revocation blocks submit, claim and one-shot dispatch without side effects',t=>{
  let allow=true
  const {host}=hostFixture(t,{authorizeTaskAction:({actor})=>actor===OWNER&&allow})
  const task=makeTask(host,{proposalId:'p-h05'})
  bindContact(host,task.taskId)
  const conf=host.createConfirmation(confirmationInput(task.taskId,{confirmationId:'conf-h05'}))
  allow=false
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-h05'})),
    {code:'DENIED'})
  assert.equal(host.getConfirmation(conf.confirmationId).state,'valid')
  assert.equal(host.listOutbox().length,0)

  allow=true
  const sent=host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-h05'}))
  assert.equal(sent.outbox.state,'pending')
  allow=false
  assert.throws(()=>host.claimOutbound({commandId:'cmd-h05',now:T0+1}),{code:'DENIED'})
  assert.equal(host.getOutbox('cmd-h05').state,'pending')
  assert.equal(host.getOutbox('cmd-h05').attempts,0)
  assert.throws(()=>host.dispatchOutbound({commandId:'cmd-h05',result:'sent',receipt:'ext-h05',now:T0+2}),
    {code:'DENIED'})
  assert.equal(host.getOutbox('cmd-h05').state,'pending')
  assert.equal(host.getOutbox('cmd-h05').attempts,0)

  allow=true
  assert.equal(host.claimOutbound({commandId:'cmd-h05',now:T0+3}).claimed,true)
})

test('R14.2 H06 bound replies and claimed outcomes survive revocation without reopening tasks',t=>{
  let allow=true
  const {host}=hostFixture(t,{authorizeTaskAction:({actor})=>actor===OWNER&&allow})
  const task=makeTask(host,{proposalId:'p-h06'})
  bindContact(host,task.taskId)
  const conf=host.createConfirmation(confirmationInput(task.taskId))
  host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-h06'}))
  const claim=host.claimOutbound({commandId:'cmd-h06',now:T0+1})
  allow=false
  const sent=host.recordOutboundResult({commandId:'cmd-h06',dispatchToken:claim.dispatchToken,
    result:'sent',receipt:'ext-h06',now:T0+2})
  assert.equal(sent.state,'sent')
  const replyInput={externalEventId:'ev-h06',taskId:task.taskId,participantId:'contact-1',channelId:'im-1',
    inReplyTo:'ext-h06',attempt:1,body:'已收到',now:T0+3}
  assert.equal(host.receiveReply(replyInput).delivered,true)
  const messageCount=host.listMessages(task.conversationId).length
  assert.equal(host.receiveReply(replyInput).duplicate,true)
  assert.equal(host.listMessages(task.conversationId).length,messageCount)

  allow=true
  host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'finish',expectedRevision:0,evidenceRefs:['receipt']},evidence:{receipt:'ext-h06'},now:T0+4})
  allow=false
  const late=host.receiveReply({...replyInput,externalEventId:'ev-h06-late',body:'迟到回复',now:T0+5})
  assert.equal(late.reason,'CLOSED')
  assert.equal(host.getTask(task.taskId).phase,'completed')
  assert.equal(host.getTask(task.taskId).revision,1)
  assert.equal(host.listMessages(task.conversationId).length,messageCount)
})

test('RED142 I01 external API cannot select the trusted internal command path',t=>{
  const {db,host}=hostFixture(t)
  const control=makeTask(host,{proposalId:'p-i01-owner'})
  assert.equal(host.transitionTask({scope:SCOPE,actor:OWNER,taskId:control.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:0},now:T0+1}).nextPhase,'cancelled')

  const task=makeTask(host,{proposalId:'p-i01-forged'})
  host.addRun({runId:'r1',taskId:task.taskId,attempt:1,inputRevision:0,outcome:'active'})
  const before=snapshot(db,task.taskId)
  const actual=capture(()=>host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'cancel',internalCommand:{commandId:'c1',runRef:'r1',attempt:1,inputRevision:0}},now:T0+2}))
  assert.equal(actual.error?.code,'DENIED',`forged internal API result: ${JSON.stringify(actual.value)}`)
  assert.deepEqual(snapshot(db,task.taskId),before)
})

test('R14.2 I02 forged internal labels and mixed external/internal payloads are denied',t=>{
  const {db,host}=hostFixture(t)
  const task=makeTask(host,{proposalId:'p-i02'})
  host.addRun({runId:'r-i02',taskId:task.taskId,attempt:1,inputRevision:0,outcome:'active'})
  const before=snapshot(db,task.taskId)
  const command={commandId:'c-i02',runRef:'r-i02',attempt:1,inputRevision:0}
  for(const input of [
    {entry:'internal',event:{kind:'cancel',expectedRevision:0}},
    {entry:'api',event:{kind:'cancel',expectedRevision:0,internalCommand:command}}
  ]){
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,now:T0+1,...input}),
      {code:'DENIED'})
    assert.deepEqual(snapshot(db,task.taskId),before)
  }
  assert.equal(host.count('r14_run'),1)
})

test('R14.2 I03 every external entry requires revision and accepts zero exactly once',t=>{
  const {db,host}=hostFixture(t)
  const task=makeTask(host,{proposalId:'p-i03'})
  const before=snapshot(db,task.taskId)
  for(const entry of ['api','oldCard','quickReply','callback','deepLink']){
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry,
      event:{kind:'edit'},now:T0+1}),{code:'REVISION_REQUIRED'})
    assert.deepEqual(snapshot(db,task.taskId),before)
  }
  assert.equal(host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:0},now:T0+2}).revision,1)
  for(const expectedRevision of [0,2]){
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
      event:{kind:'edit',expectedRevision},now:T0+3}),{code:'STALE'})
  }
  assert.equal(host.getTask(task.taskId).revision,1)
  assert.equal(host.count('r14_run'),0)
})

test('R14.2 I04 trusted retry validates Run association and never transfers twice',t=>{
  const {db,host}=hostFixture(t)
  const task=makeTask(host,{proposalId:'p-i04'})
  const other=makeTask(host,{proposalId:'p-i04-other'})
  host.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'recoverableError',expectedRevision:0},now:T0+1})
  host.addRun({runId:'r-i04',taskId:task.taskId,attempt:1,inputRevision:1,outcome:'active'})
  const base={scope:SCOPE,actor:OWNER,now:T0+2}
  const event={kind:'retry',runRef:'r-i04-next',
    internalCommand:{commandId:'c-i04',runRef:'r-i04',attempt:1,inputRevision:1}}
  const invalid=[
    {taskId:other.taskId,event},
    {taskId:task.taskId,event:{...event,internalCommand:{...event.internalCommand,runRef:'missing'}}},
    {taskId:task.taskId,event:{...event,internalCommand:{...event.internalCommand,attempt:2}}},
    {taskId:task.taskId,event:{...event,internalCommand:{...event.internalCommand,inputRevision:0}}}
  ]
  for(const input of invalid){
    assert.throws(()=>host.transitionInternalTask({...base,...input}),{code:'INTERNAL_COMMAND'})
    assert.equal(host.getTask(task.taskId).phase,'failedRecoverable')
    assert.equal(host.getTask(task.taskId).revision,1)
    assert.equal(host.count('r14_run'),1)
  }
  const ok=host.transitionInternalTask({...base,taskId:task.taskId,event})
  assert.equal(ok.nextPhase,'active')
  assert.equal(ok.revision,2)
  assert.equal(host.count('r14_run'),2)
  const before=snapshot(db,task.taskId)
  assert.throws(()=>host.transitionInternalTask({...base,taskId:task.taskId,event,now:T0+3}),
    {code:'INTERNAL_COMMAND'})
  assert.deepEqual(snapshot(db,task.taskId),before)
})

test('R14.2 I05 internal/external version competition has one winner and terminal stays closed',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-r142-i05-'))
  const file=join(tmp,'competition.sqlite')
  const dbA=new DatabaseSync(file)
  const dbB=new DatabaseSync(file)
  const dbLock=new DatabaseSync(file)
  dbB.exec('PRAGMA busy_timeout=0')
  dbLock.exec('PRAGMA busy_timeout=0')
  const hostA=createHost({db:dbA,definitions:DEFINITIONS})
  const hostB=createHost({db:dbB,definitions:DEFINITIONS})
  t.after(()=>{
    for(const db of [dbA,dbB,dbLock]){try{if(db.isOpen)db.close()}catch{}}
    rmSync(tmp,{recursive:true,force:true})
  })
  const task=makeTask(hostA,{proposalId:'p-i05'})
  hostA.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'recoverableError',expectedRevision:0},now:T0+1})
  hostA.addRun({runId:'r-i05-base',taskId:task.taskId,attempt:1,inputRevision:1,outcome:'active'})
  const external={scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'retry',expectedRevision:1,runRef:'r-i05-external'},now:T0+2}
  dbLock.exec('BEGIN IMMEDIATE')
  assert.throws(()=>hostB.transitionTask(external),{code:'BUSY'})
  dbLock.exec('ROLLBACK')
  assert.equal(hostB.transitionTask(external).revision,2)
  const trusted={scope:SCOPE,actor:OWNER,taskId:task.taskId,
    event:{kind:'retry',runRef:'r-i05-internal',internalCommand:{
      commandId:'c-i05',runRef:'r-i05-base',attempt:1,inputRevision:1}},now:T0+3}
  assert.throws(()=>hostA.transitionInternalTask(trusted),{code:'INTERNAL_COMMAND'})
  assert.equal(hostA.getTask(task.taskId).phase,'active')
  assert.equal(hostA.getTask(task.taskId).revision,2)
  assert.equal(hostA.count('r14_run'),2)

  hostB.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'finish',expectedRevision:2,evidenceRefs:['receipt']},now:T0+4})
  hostA.addRun({runId:'r-i05-terminal',taskId:task.taskId,attempt:1,inputRevision:3,outcome:'completed'})
  const runsBefore=hostA.count('r14_run')
  assert.throws(()=>hostA.transitionTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:3},now:T0+5}),{code:'CLOSED'})
  assert.throws(()=>hostA.transitionInternalTask({scope:SCOPE,actor:OWNER,taskId:task.taskId,
    event:{kind:'retry',runRef:'r-i05-late',internalCommand:{commandId:'c-i05-terminal',
      runRef:'r-i05-terminal',attempt:1,inputRevision:3}},now:T0+6}),{code:'CLOSED'})
  assert.equal(hostA.getTask(task.taskId).phase,'completed')
  assert.equal(hostA.getTask(task.taskId).revision,3)
  assert.equal(hostA.count('r14_run'),runsBefore)
})
