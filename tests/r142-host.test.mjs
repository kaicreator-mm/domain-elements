import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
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
  const actual=capture(()=>host.transitionTask({scope:SCOPE,actor:'contact-1',taskId:task.taskId,entry:'api',
    event:{kind:'cancel',expectedRevision:0},now:T0+2}))
  assert.equal(actual.error?.code,'DENIED',`contact cancellation result: ${JSON.stringify(actual.value)}`)
  assert.deepEqual(snapshot(db,task.taskId),before)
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
