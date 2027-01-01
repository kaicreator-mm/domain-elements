import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHost} from '../examples/r14/host.mjs'
import {T0,HOUR,DAY,defRef} from '../examples/r14/fixtures.mjs'

const SCOPE='r141-scope'
const ACTOR='user-1'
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
const schema={type:'object',properties:{
  copies:{type:'integer',required:true,min:1,max:100}
}}
const DEFINITIONS=[{
  definitionId:'print',version:'1.0.0',title:'打印材料',schema,
  inherit:{allowed:['copies']},template
}]

function hostFixture(t,{hooks={},authorizeRead,authorizeOutbound}={}){
  const db=new DatabaseSync(':memory:')
  t.after(()=>{try{db.close()}catch{}})
  const host=createHost({db,definitions:DEFINITIONS,hooks,authorizeRead,authorizeOutbound})
  return {db,host,hooks}
}
function makeTask(host,{
  scope=SCOPE,actor=ACTOR,proposalId='p-'+Math.random().toString(36).slice(2,10),
  values={copies:2},context={channelId:'im-1'},now=T0
}={}){
  const proposal={
    id:proposalId,revision:1,definitionRef:defRef('print'),schemaVersion:'1',
    source:{messageId:'msg-'+proposalId,key:'seg-0'},values,
    fieldSources:Object.fromEntries(Object.keys(values).map(key=>[key,'user'])),
    expiresAt:now+DAY,status:'draft',contextVersion:'ctx-1'
  }
  host.createProposal({scope,actor,proposal})
  const preview=host.applyProposalEvent({scope,actor,proposalId,
    event:{expectedRevision:1,kind:'preview',requestId:'pv-'+proposalId,reviewRef:'r-'+proposalId},now})
  const confirmed=host.confirmProposal({scope,actor,proposalId,
    event:{expectedRevision:preview.next.revision,kind:'confirm',
      requestId:'cf-'+proposalId,reviewRef:'r-'+proposalId},now,context})
  return confirmed
}
function bindContact(host,taskId,{participantId='contact-1',channelId='im-1',visibility='contact'}={}){
  if(!host.getActor(participantId))
    host.registerActor({actorId:participantId,kind:'human',displayName:'联系人 '+participantId})
  host.bindParticipant({taskId,participantId,channelId,visibility})
}
function confirmationInput(taskId,over={}){
  return {
    scope:SCOPE,actor:ACTOR,taskId,recipient:'contact-1',channelId:'im-1',
    body:'请确认打印材料',attachmentDigest:'sha256:abc',taskRevision:0,now:T0,...over
  }
}
function sendInput(taskId,confirmationId,over={}){
  return {
    scope:SCOPE,actor:ACTOR,taskId,recipient:'contact-1',channelId:'im-1',
    body:'请确认打印材料',attachmentDigest:'sha256:abc',taskRevision:0,
    confirmationId,now:T0,...over
  }
}
function pendingCommand(host,taskId,{commandId='cmd-1',confirmOver={},sendOver={}}={}){
  const conf=host.createConfirmation(confirmationInput(taskId,confirmOver))
  const sent=host.requestSend(sendInput(taskId,conf.confirmationId,{commandId,...sendOver}))
  assert.equal(sent.outbox.state,'pending')
  return {conf,sent,commandId}
}
function finishTask(host,taskId,revision=0){
  return host.transitionTask({scope:SCOPE,actor:ACTOR,taskId,entry:'api',
    event:{kind:'finish',expectedRevision:revision,evidenceRefs:['receipt']},now:T0+10})
}

// ---------- F02 P0-01 outbound identity & participant binding ----------

test('R14.1 F02 P0-01 independent repro 1: unbound contact+channel cannot be confirmed or sent',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  // Only user-1 private binding exists.
  assert.deepEqual(host.getParticipants(task.taskId).map(p=>p.participant_id),['user-1'])
  let confirmation=null
  try{
    confirmation=host.createConfirmation(confirmationInput(task.taskId))
  }catch{}
  assert.equal(confirmation,null,'createConfirmation must reject unbound recipient/channel')
  assert.equal(host.listOutbox().length,0)
  // Even if an unbound confirmation id were guessed, requestSend must fail.
  const fakeId=confirmation?.confirmationId??'forged-conf'
  assert.throws(()=>host.requestSend(sendInput(task.taskId,fakeId,{commandId:'cmd-forged'})))
  assert.equal(host.listOutbox().length,0)
})

test('R14.1 F02 participant bound on different channel or private visibility cannot receive outbound',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId,{channelId:'im-2'})
  assert.throws(()=>host.createConfirmation(confirmationInput(task.taskId,{channelId:'im-1'})))
  bindContact(host,task.taskId,{channelId:'im-1',visibility:'private'})
  assert.throws(()=>host.createConfirmation(confirmationInput(task.taskId,{channelId:'im-1'})))
  assert.equal(host.listOutbox().length,0)
})

test('R14.1 F02 P0-01 independent repro 2: cross-actor confirmation reuse is denied without pollution',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  host.registerActor({actorId:'user-2',kind:'human',displayName:'另一用户'})
  const conf=host.createConfirmation(confirmationInput(task.taskId))
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    actor:'user-2',commandId:'cmd-steal'
  })))
  assert.equal(host.listOutbox().length,0)
  // Legitimate owner's confirmation must NOT be invalidated by an unauthorized caller.
  assert.equal(host.getConfirmation(conf.confirmationId).state,'valid')
  // Owner can still send normally.
  const sent=host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-owner'}))
  assert.equal(sent.outbox.state,'pending')
})

test('R14.1 F02 cross-scope, cross-task and post-confirmation binding/permission revocation',t=>{
  const {host}=hostFixture(t)
  const t1=makeTask(host,{proposalId:'p-cross-1'})
  const t2=makeTask(host,{proposalId:'p-cross-2'})
  bindContact(host,t1.taskId)
  bindContact(host,t2.taskId)
  const conf=host.createConfirmation(confirmationInput(t1.taskId))
  // Cross scope.
  assert.throws(()=>host.requestSend(sendInput(t1.taskId,conf.confirmationId,{
    scope:'other-scope',commandId:'cmd-scope'
  })))
  // Cross task.
  assert.throws(()=>host.requestSend(sendInput(t2.taskId,conf.confirmationId,{
    commandId:'cmd-task'
  })))
  assert.equal(host.getConfirmation(conf.confirmationId).state,'valid')
  assert.equal(host.listOutbox().length,0)
  // Post-confirmation binding removal.
  if(typeof host.unbindParticipant==='function')
    host.unbindParticipant({taskId:t1.taskId,participantId:'contact-1',channelId:'im-1'})
  else
    host.bindParticipant({taskId:t1.taskId,participantId:'contact-1',channelId:'im-1',visibility:'private'})
  assert.throws(()=>host.requestSend(sendInput(t1.taskId,conf.confirmationId,{
    commandId:'cmd-unbound'
  })))
  assert.equal(host.listOutbox().length,0)
})

test('R14.1 F02 post-confirmation permission revocation via authorizeOutbound and authorizeRead',t=>{
  let canSend=true
  let canRead=true
  const {host}=hostFixture(t,{
    authorizeOutbound:()=>canSend,
    authorizeRead:()=>canRead
  })
  const task=makeTask(host)
  bindContact(host,task.taskId)
  const conf=host.createConfirmation(confirmationInput(task.taskId))
  canSend=false
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    commandId:'cmd-denied'
  })))
  assert.equal(host.listOutbox().length,0)
  assert.equal(host.getConfirmation(conf.confirmationId).state,'valid')
  canSend=true
  const sent=host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-ok'}))
  assert.equal(sent.outbox.state,'pending')
  // Read permission revoked: replay of historical commandId is denied.
  canRead=false
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    commandId:'cmd-ok'
  })))
  assert.throws(()=>host.getOutbox('cmd-ok',{scope:SCOPE,actor:ACTOR}),{code:'DENIED'})
  assert.throws(()=>host.getConfirmation(conf.confirmationId,{scope:SCOPE,actor:ACTOR}),{code:'DENIED'})
})

test('R14.1 F02 used confirmation duplicates, idempotent replay and unauthorized receipt reads',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  host.registerActor({actorId:'user-2',kind:'human',displayName:'用户二'})
  host.bindParticipant({taskId:task.taskId,participantId:'user-2',channelId:'im-1',visibility:'private'})
  const conf=host.createConfirmation(confirmationInput(task.taskId))
  const first=host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-idem'}))
  assert.equal(first.replay,false)
  // Same actor, same content, same commandId: idempotent replay works.
  const replay=host.requestSend(sendInput(task.taskId,conf.confirmationId,{commandId:'cmd-idem',now:T0+99}))
  assert.equal(replay.replay,true)
  assert.equal(replay.outbox.commandId,first.outbox.commandId)
  assert.equal(host.listOutbox().length,1)
  // Same commandId with changed content -> REQUEST_CONFLICT.
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    commandId:'cmd-idem',body:'changed'
  })),{code:'REQUEST_CONFLICT'})
  // New commandId with used confirmation -> INVALID_CONFIRMATION.
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    commandId:'cmd-new-after-used'
  })),{code:'INVALID_CONFIRMATION'})
  // Another participant on the same task cannot replay by knowing commandId.
  assert.throws(()=>host.requestSend(sendInput(task.taskId,conf.confirmationId,{
    actor:'user-2',commandId:'cmd-idem'
  })),{code:'DENIED'})
  // Sensitive confirmation / outbox reads require matching actor.
  assert.throws(()=>host.getConfirmation(conf.confirmationId,{scope:SCOPE,actor:'user-2'}),{code:'DENIED'})
  assert.throws(()=>host.getOutbox('cmd-idem',{scope:SCOPE,actor:'user-2'}),{code:'DENIED'})
  assert.equal(host.getConfirmation(conf.confirmationId,{scope:SCOPE,actor:ACTOR}).state,'used')
  assert.equal(host.getOutbox('cmd-idem',{scope:SCOPE,actor:ACTOR}).commandId,'cmd-idem')
  assert.equal(host.listOutbox().length,1)
})

test('R14.1 F02 private message input never becomes an outbound message',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  host.handleMessage({scope:SCOPE,actor:ACTOR,origin:'task-chat',
    conversationId:task.conversationId,messageId:'m-private-only',text:'私下问问，不要发',
    currentId:task.taskId,visible:[],definitions:[],rules:[],now:T0})
  assert.equal(host.listOutbox().length,0)
})

// ---------- F03 P1-03 mandatory expectedRevision ----------

test('R14.1 F03 P1-03 independent repro: missing expectedRevision on cancel is rejected unchanged',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  assert.equal(host.getTask(task.taskId).revision,0)
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'cancel'},now:T0+1}))
  const after=host.getTask(task.taskId)
  assert.equal(after.phase,'active')
  assert.equal(after.revision,0)
})

test('R14.1 F03 null, negative, non-safe and future revisions rejected for all external entries',t=>{
  const {host}=hostFixture(t)
  const entries=['message','api','oldCard','quickReply','tool','lateCallback','deepLink']
  for(const entry of entries){
    for(const bad of [undefined,null,-1,1.5,'0',NaN,Number.MAX_SAFE_INTEGER+1,99]){
      const task=makeTask(host,{proposalId:`p-${entry}-${String(bad)}-${Math.random()}`})
      assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry,
        event:{kind:'cancel',expectedRevision:bad},now:T0+1}),undefined,`${entry} ${String(bad)}`)
      const state=host.getTask(task.taskId)
      assert.equal(state.phase,'active')
      assert.equal(state.revision,0)
    }
  }
  for(const kind of ['cancel','finish']){
    const task=makeTask(host,{proposalId:'p-missing-'+kind})
    assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,
      entry:'tool',event:{kind,evidenceRefs:['receipt']},now:T0+1}))
    assert.equal(host.getTask(task.taskId).phase,'active')
  }
})

test('R14.1 F03 revision=0 works, stale/old card/late callback and concurrent CAS are protected',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  // Missing revision from internal entry without internal command contract is rejected too.
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'internal',
    event:{kind:'cancel'},now:T0+1}))
  assert.equal(host.getTask(task.taskId).phase,'active')
  // revision=0 legal edit and ask.
  const ask=host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'ask',expectedRevision:0},now:T0+1})
  assert.equal(ask.nextPhase,'waitingUser')
  assert.equal(ask.revision,1)
  // Stale expectedRevision 0 rejected.
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'oldCard',
    event:{kind:'userConfirmed',expectedRevision:0},now:T0+2}),{code:'STALE'})
  // Late callback with old expectedRevision rejected without changing state.
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'lateCallback',
    event:{kind:'userConfirmed',expectedRevision:0},now:T0+3}))
  assert.equal(host.getTask(task.taskId).phase,'waitingUser')
  assert.equal(host.getTask(task.taskId).revision,1)
})

test('R14.1 F03 two SQLite connections competing on revision=0 yield one winner',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-r141-cas-'))
  const file=join(tmp,'cas.sqlite')
  const dbA=new DatabaseSync(file)
  const hostA=createHost({db:dbA,definitions:DEFINITIONS})
  const task=makeTask(hostA)
  const dbB=new DatabaseSync(file)
  t.after(()=>{
    try{dbA.close()}catch{}
    try{dbB.close()}catch{}
    rmSync(tmp,{recursive:true,force:true})
  })
  dbB.exec('PRAGMA busy_timeout=0')
  const hostB=createHost({db:dbB,definitions:DEFINITIONS})
  const a=hostA.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'ask',expectedRevision:0},now:T0+1})
  assert.equal(a.revision,1)
  let bError=null
  try{
    hostB.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
      event:{kind:'ask',expectedRevision:0},now:T0+2})
  }catch(error){bError=error}
  assert.ok(bError,'second connection stale write must fail')
  assert.ok(['STALE','BUSY','CLOSED'].includes(bError.code),bError.code)
  assert.equal(hostA.getTask(task.taskId).revision,1)
  assert.equal(hostA.getTask(task.taskId).phase,'waitingUser')
  // Retry after rereading revision succeeds from waitingUser -> userConfirmed.
  const bRetry=hostB.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'userConfirmed',expectedRevision:1},now:T0+3})
  assert.equal(bRetry.revision,2)
})

test('R14.1 F03 complete normal lifecycle flow with explicit expectedRevision',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  const s1=host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'ask',expectedRevision:0},now:T0+1})
  assert.equal(s1.nextPhase,'waitingUser')
  const s2=host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'userConfirmed',expectedRevision:1},now:T0+2})
  assert.equal(s2.nextPhase,'active')
  assert.equal(s2.revision,2)
  const s3=host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'finish',expectedRevision:2,evidenceRefs:['receipt']},now:T0+3})
  assert.equal(s3.nextPhase,'completed')
  assert.equal(s3.revision,3)
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:3},now:T0+4}),{code:'CLOSED'})
  assert.equal(host.getTask(task.taskId).phase,'completed')
  assert.equal(host.getTask(task.taskId).revision,3)
})

// ---------- F06 P0-02 terminal & pending command protection ----------

test('R14.1 F06 P0-02 independent repro: pending command cannot start sending after task completed',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  const {commandId}=pendingCommand(host,task.taskId)
  finishTask(host,task.taskId,0)
  assert.equal(host.getTask(task.taskId).phase,'completed')
  assert.throws(()=>host.dispatchOutbound({commandId,result:'sent',receipt:'ext-after-finish',now:T0+20}))
  assert.notEqual(host.getOutbox(commandId).state,'sent')
  assert.notEqual(host.getOutbox(commandId).externalReceipt,'ext-after-finish')
  assert.equal(host.getTask(task.taskId).phase,'completed')
})

test('R14.1 F06 pending command blocked after cancel, revision change, binding or permission revocation',t=>{
  const {host}=hostFixture(t)
  // Cancelled task.
  const c1=makeTask(host,{proposalId:'p-f6-cancel'})
  bindContact(host,c1.taskId)
  const cmd1=pendingCommand(host,c1.taskId,{commandId:'cmd-f6-cancel'}).commandId
  host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:c1.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:0},now:T0+5})
  assert.throws(()=>host.dispatchOutbound({commandId:cmd1,result:'sent',receipt:'x1',now:T0+6}))
  assert.notEqual(host.getOutbox(cmd1).state,'sent')
  // Revision changed.
  const c2=makeTask(host,{proposalId:'p-f6-rev'})
  bindContact(host,c2.taskId)
  const cmd2=pendingCommand(host,c2.taskId,{commandId:'cmd-f6-rev'}).commandId
  host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:c2.taskId,entry:'api',
    event:{kind:'edit',expectedRevision:0},now:T0+5})
  assert.equal(host.getTask(c2.taskId).revision,1)
  assert.throws(()=>host.dispatchOutbound({commandId:cmd2,result:'sent',receipt:'x2',now:T0+6}))
  assert.notEqual(host.getOutbox(cmd2).state,'sent')
  // Binding removed.
  const c3=makeTask(host,{proposalId:'p-f6-bind'})
  bindContact(host,c3.taskId)
  const cmd3=pendingCommand(host,c3.taskId,{commandId:'cmd-f6-bind'}).commandId
  if(typeof host.unbindParticipant==='function')
    host.unbindParticipant({taskId:c3.taskId,participantId:'contact-1',channelId:'im-1'})
  else
    host.bindParticipant({taskId:c3.taskId,participantId:'contact-1',channelId:'im-1',visibility:'private'})
  assert.throws(()=>host.dispatchOutbound({commandId:cmd3,result:'sent',receipt:'x3',now:T0+6}))
  assert.notEqual(host.getOutbox(cmd3).state,'sent')
})

test('R14.1 F06 pending command blocked after permission revocation and two workers cannot double-claim',t=>{
  let allow=true
  const {host}=hostFixture(t,{authorizeOutbound:()=>allow})
  const task=makeTask(host)
  bindContact(host,task.taskId)
  const {commandId}=pendingCommand(host,task.taskId)
  allow=false
  assert.throws(()=>host.dispatchOutbound({commandId,result:'sent',receipt:'x-perm',now:T0+6}))
  assert.notEqual(host.getOutbox(commandId).state,'sent')
  allow=true
  // Two workers on separate connections claim the same pending command once.
  const tmp=mkdtempSync(join(tmpdir(),'de-r141-claim-'))
  const file=join(tmp,'claim.sqlite')
  const dbA=new DatabaseSync(file)
  const hostA=createHost({db:dbA,definitions:DEFINITIONS,authorizeOutbound:()=>true})
  const tA=makeTask(hostA,{proposalId:'p-claim-shared'})
  bindContact(hostA,tA.taskId)
  pendingCommand(hostA,tA.taskId,{commandId:'cmd-two-workers'})
  const dbB=new DatabaseSync(file)
  t.after(()=>{
    try{dbA.close()}catch{}
    try{dbB.close()}catch{}
    rmSync(tmp,{recursive:true,force:true})
  })
  dbB.exec('PRAGMA busy_timeout=0')
  const hostB=createHost({db:dbB,definitions:DEFINITIONS,authorizeOutbound:()=>true})
  assert.equal(typeof hostA.claimOutbound,'function')
  const claimedA=hostA.claimOutbound({commandId:'cmd-two-workers',now:T0+10})
  assert.equal(claimedA.outbox.state,'dispatching')
  assert.equal(claimedA.outbox.attempts,1)
  assert.throws(()=>hostB.claimOutbound({commandId:'cmd-two-workers',now:T0+11}))
  // Also worker B cannot use one-shot dispatch to bypass worker A's claim.
  assert.throws(()=>hostB.dispatchOutbound({commandId:'cmd-two-workers',result:'sent',receipt:'b-send',now:T0+12}))
  assert.equal(hostA.getOutbox('cmd-two-workers').attempts,1)
  assert.equal(hostA.getOutbox('cmd-two-workers').externalReceipt,null)
  assert.ok(claimedA.dispatchToken)
})

test('R14.1 F06 claimed command records real result after task completes without reopening it',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  pendingCommand(host,task.taskId,{commandId:'cmd-inflight'})
  const claim=host.claimOutbound({commandId:'cmd-inflight',now:T0+10})
  assert.equal(claim.outbox.state,'dispatching')
  // Task completes after dispatch started.
  finishTask(host,task.taskId,0)
  assert.equal(host.getTask(task.taskId).phase,'completed')
  // Real external result is recorded without reopening task or starting new action.
  assert.equal(typeof host.recordOutboundResult,'function')
  const recorded=host.recordOutboundResult({
    commandId:'cmd-inflight',dispatchToken:claim.dispatchToken,result:'sent',
    receipt:'ext-real-1',now:T0+20
  })
  assert.equal(recorded.state,'sent')
  assert.equal(recorded.externalReceipt,'ext-real-1')
  assert.equal(host.getTask(task.taskId).phase,'completed')
  assert.equal(host.getTask(task.taskId).revision,1)
  // Duplicate recording cannot dispatch again.
  assert.throws(()=>host.recordOutboundResult({
    commandId:'cmd-inflight',dispatchToken:claim.dispatchToken,result:'sent',
    receipt:'ext-real-2',now:T0+21
  }))
  assert.equal(host.getOutbox('cmd-inflight').externalReceipt,'ext-real-1')
})

test('R14.1 F06 unknown result must reconcile, never blind-resend, even after task completes',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  pendingCommand(host,task.taskId,{commandId:'cmd-unknown-f6'})
  const claim=host.claimOutbound({commandId:'cmd-unknown-f6',now:T0+10})
  const unknown=host.recordOutboundResult({
    commandId:'cmd-unknown-f6',dispatchToken:claim.dispatchToken,result:'unknown',now:T0+11
  })
  assert.equal(unknown.state,'unknown')
  assert.throws(()=>host.dispatchOutbound({commandId:'cmd-unknown-f6',result:'sent',receipt:'blind',now:T0+12}),
    {code:'UNKNOWN_RESULT'})
  assert.throws(()=>host.recordOutboundResult({
    commandId:'cmd-unknown-f6',dispatchToken:claim.dispatchToken,result:'sent',receipt:'blind2',now:T0+13
  }),{code:'UNKNOWN_RESULT'})
  finishTask(host,task.taskId,0)
  const reconciled=host.reconcileOutbound({commandId:'cmd-unknown-f6',found:true,receipt:'ext-found'})
  assert.equal(reconciled.state,'sent')
  assert.equal(reconciled.externalReceipt,'ext-found')
  assert.equal(host.getTask(task.taskId).phase,'completed')
})

test('R14.1 F06 late reply after task completion stays in inbox and full legal loop closes cleanly',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  pendingCommand(host,task.taskId,{commandId:'cmd-loop'})
  // One-shot dispatchOutbound still works for an immediate reference host attempt while task is active.
  const sent=host.dispatchOutbound({commandId:'cmd-loop',result:'sent',receipt:'ext-loop-1',now:T0+10})
  assert.equal(sent.state,'sent')
  assert.equal(sent.attempts,1)
  const reply=host.receiveReply({externalEventId:'ev-loop-1',taskId:task.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-loop-1',attempt:1,
    body:'确认',now:T0+11})
  assert.equal(reply.delivered,true)
  assert.equal(host.getTask(task.taskId).phase,'active')
  finishTask(host,task.taskId,0)
  const countBefore=host.listMessages(task.conversationId).length
  const late=host.receiveReply({externalEventId:'ev-loop-2',taskId:task.taskId,
    participantId:'contact-1',channelId:'im-1',inReplyTo:'ext-loop-1',attempt:1,
    body:'迟到回复',now:T0+12})
  assert.equal(late.delivered,false)
  assert.equal(late.reason,'CLOSED')
  assert.equal(host.getTask(task.taskId).phase,'completed')
  assert.equal(host.listMessages(task.conversationId).length,countBefore)
  assert.ok(host.listInbox().some(row=>row.reason==='CLOSED'))
  assert.ok(HOUR>0)
})

test('R14.1 F03 explicit internal command contract validates run, attempt and input revision',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  // Put task into failedRecoverable so retry is valid; revision becomes 1.
  host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'api',
    event:{kind:'recoverableError',expectedRevision:0},now:T0+1})
  // Add a persisted run matching inputRevision 1, attempt 1.
  host.addRun({runId:'run-internal-1',taskId:task.taskId,attempt:1,inputRevision:1,outcome:'active'})
  // Forged internal contract with wrong attempt is rejected.
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'internal',
    event:{kind:'retry',internalCommand:{commandId:'ic-bad',runRef:'run-internal-1',attempt:2,
      inputRevision:1},runRef:'run-internal-2'},now:T0+2}))
  // Missing internalCommand on entry='internal' is rejected.
  assert.throws(()=>host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'internal',
    event:{kind:'retry',runRef:'run-internal-2'},now:T0+3}))
  assert.equal(host.getTask(task.taskId).phase,'failedRecoverable')
  const ok=host.transitionTask({scope:SCOPE,actor:ACTOR,taskId:task.taskId,entry:'internal',
    event:{kind:'retry',runRef:'run-internal-2',
      internalCommand:{commandId:'ic-1',runRef:'run-internal-1',attempt:1,inputRevision:1}},now:T0+4})
  assert.equal(ok.nextPhase,'active')
  assert.equal(ok.revision,2)
})

test('R14.1 F06 overlapping claim and one-shot dispatch across two connections never send twice',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-r141-overlap-'))
  const file=join(tmp,'overlap.sqlite')
  const dbA=new DatabaseSync(file)
  const hostA=createHost({db:dbA,definitions:DEFINITIONS})
  const task=makeTask(hostA,{proposalId:'p-overlap-1'})
  bindContact(hostA,task.taskId)
  pendingCommand(hostA,task.taskId,{commandId:'cmd-overlap-send'})
  pendingCommand(hostA,task.taskId,{commandId:'cmd-overlap-3',confirmOver:{confirmationId:'c-overlap-3'}})
  const dbB=new DatabaseSync(file)
  dbB.exec('PRAGMA busy_timeout=0')
  const hostB=createHost({db:dbB,definitions:DEFINITIONS})
  const dbLock=new DatabaseSync(file)
  dbLock.exec('PRAGMA busy_timeout=0')
  t.after(()=>{
    for(const db of [dbA,dbB,dbLock]){try{if(db.isOpen)db.close()}catch{}}
    rmSync(tmp,{recursive:true,force:true})
  })
  // Worker B cannot claim while another connection holds BEGIN IMMEDIATE lock.
  let bBusy=null
  dbLock.exec('BEGIN IMMEDIATE')
  try{hostB.claimOutbound({commandId:'cmd-overlap-3',now:T0+11})}
  catch(error){bBusy=error}
  finally{if(dbLock.isTransaction)dbLock.exec('ROLLBACK')}
  assert.ok(bBusy)
  assert.equal(bBusy.code,'BUSY')
  // After lock released, B claims once; A claim fails ALREADY_CLAIMED.
  const bClaim=hostB.claimOutbound({commandId:'cmd-overlap-3',now:T0+12})
  assert.equal(bClaim.claimed,true)
  assert.throws(()=>hostA.claimOutbound({commandId:'cmd-overlap-3',now:T0+13}))
  assert.equal(hostA.getOutbox('cmd-overlap-3').attempts,1)
  // Two workers calling one-shot dispatchOutbound on same pending command: one sent, one rejected.
  const first=hostA.dispatchOutbound({commandId:'cmd-overlap-send',result:'sent',receipt:'ext-once',now:T0+20})
  assert.equal(first.state,'sent')
  let secondError=null
  try{hostB.dispatchOutbound({commandId:'cmd-overlap-send',result:'sent',receipt:'ext-twice',now:T0+21})}
  catch(error){secondError=error}
  assert.ok(secondError)
  assert.equal(hostA.getOutbox('cmd-overlap-send').externalReceipt,'ext-once')
  assert.equal(hostA.getOutbox('cmd-overlap-send').attempts,1)
})

test('R14.1 F07 pure guardTransition rejects missing/invalid expectedRevision and accepts 0',async()=>{
  const {guardTransition}=await import('../packages/core/task-policy.mjs')
  const instance={taskId:'t-pure',revision:0,phase:'active'}
  const tpl={transitions:[{from:'active',kind:'cancel',to:'cancelled'},{from:'active',kind:'ask',to:'waitingUser'}]}
  for(const bad of [undefined,null,-1,0.5,'0',NaN]){
    assert.throws(()=>guardTransition({
      instance,event:{kind:'cancel',taskId:'t-pure',expectedRevision:bad},
      template:tpl,now:T0
    }),{code:'SHAPE'})
  }
  const ok=guardTransition({instance,event:{kind:'ask',taskId:'t-pure',expectedRevision:0},
    template:tpl,now:T0})
  assert.equal(ok.allowed,true)
  assert.equal(ok.nextPhase,'waitingUser')
})

test('R14.1 F07 Host Router Chat, Task Chat and Contact Chat all CLARIFY missing target consistently',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  const policy={zone:'Asia/Yangon',period:'day',cutover:'00:00',policyVersion:'r141'}
  const router=host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r141-router',policy,now:T0})
  const contactConv=host.openRouter({scope:SCOPE,actor:ACTOR,routerId:'r141-contact',policy,now:T0})
  const text='把昨天的机场接送改到十点'
  const visible=[{id:task.taskId,revision:0,phase:'active',allowedOps:['continue','update','read'],
    kind:'plan',title:'电话卡套餐'}]
  const rules=[{
    id:'r141.ride.update',terms:['接送'],requiredTerms:['改'],negativeTerms:[],
    op:'update',target:{mode:'taskKind',kind:'ride'},patchRef:'patch.ride.time'
  }]
  const decisions=[]
  for(const [origin,conversationId] of [
    ['router-chat',router.conversationId],
    ['task-chat',task.conversationId],
    ['contact-task-chat',contactConv.conversationId]
  ]){
    const res=host.handleMessage({scope:SCOPE,actor:ACTOR,origin,conversationId,
      messageId:'m-missing-'+origin,text,currentId:task.taskId,visible,
      definitions:['print'],rules,now:T0})
    decisions.push(res.plan.rows.map(row=>({decision:row.decision,target:row.target??null})))
  }
  for(const item of decisions)assert.deepEqual(item,[{decision:'CLARIFY',target:null}])
  assert.equal(host.getTask(task.taskId).revision,0)
  assert.deepEqual(host.getTask(task.taskId).values,{copies:2})
})

test('R14.1 F06 unknown reconcile found:false marks failed and never sent',t=>{
  const {host}=hostFixture(t)
  const task=makeTask(host)
  bindContact(host,task.taskId)
  pendingCommand(host,task.taskId,{commandId:'cmd-reconcile-false'})
  const claim=host.claimOutbound({commandId:'cmd-reconcile-false',now:T0+10})
  host.recordOutboundResult({commandId:'cmd-reconcile-false',dispatchToken:claim.dispatchToken,
    result:'unknown',now:T0+11})
  assert.throws(()=>host.reconcileOutbound({commandId:'cmd-reconcile-false',found:true,receipt:''}),
    {code:'SHAPE'})
  const reconciled=host.reconcileOutbound({commandId:'cmd-reconcile-false',found:false})
  assert.equal(reconciled.state,'failed')
  assert.equal(reconciled.externalReceipt,null)
  assert.throws(()=>host.dispatchOutbound({commandId:'cmd-reconcile-false',result:'sent',
    receipt:'after-failed',now:T0+12}))
  assert.equal(host.getOutbox('cmd-reconcile-false').state,'failed')
})
