import test from 'node:test'
import assert from 'node:assert/strict'
import {reduceProposal,prefillValues,isForbiddenInheritKey} from '../packages/core/proposal.mjs'
import {T0,HOUR,defRef} from '../examples/r14/fixtures.mjs'

const schema={type:'object',properties:{
  copies:{type:'integer',required:true,min:1,max:100},
  paper:{type:'string',required:true,enum:['a4','letter']},
  color:{type:'boolean'},
  margin:{type:'number',min:0,max:25,nullable:true},
  note:{type:'string',maxLength:100}
}}
const policy={schema,inherit:{allowed:['copies','paper','margin']}}
const base=()=>({
  id:'proposal-print-1',revision:1,definitionRef:defRef('print'),schemaVersion:'1',
  source:{messageId:'m-a',key:'m-a:seg:2'},
  values:{copies:2,paper:'a4',color:false},
  fieldSources:{copies:'user',paper:'default',color:'default'},
  expiresAt:T0+HOUR,status:'draft',contextVersion:'ctx-1'
})
const event=(kind,extra={})=>({expectedRevision:1,kind,requestId:'req-'+kind,...extra})
const reduce=(proposal,ev,extra={})=>reduceProposal({
  proposal,event:ev,now:T0,policy,...extra
})

function previewed(){
  const first=reduceProposal({proposal:base(),event:event('preview',{reviewRef:'review-1'}),now:T0,policy})
  assert.equal(first.next.status,'previewed')
  return first.next
}

test('D05 prefill priority preserves null, false, 0, empty and missing distinctions',()=>{
  const values=prefillValues({
    schema,
    user:{copies:2,margin:null,color:false},
    inherited:{copies:99,paper:'letter',margin:5,token:'secret',unknown:'x'},
    defaults:{copies:1,paper:'a4',margin:0,note:'',color:true},
    policy:{inherit:{allowed:['copies','paper','margin','note','token','unknown']}}
  })
  assert.deepEqual(values.values,{
    copies:2,margin:null,color:false,paper:'letter',note:''
  })
  assert.deepEqual(values.fieldSources,{
    copies:'user',margin:'user',color:'user',paper:'inherited',note:'default'
  })
  assert.deepEqual(values.issues,[{path:'token',code:'INHERIT_FORBIDDEN'}])
  assert.equal(Object.hasOwn(values.values,'token'),false)
  assert.equal(Object.hasOwn(values.values,'unknown'),false)
  assert.equal(values.values.note,'')
  assert.equal(values.values.margin,null)
  assert.equal(values.values.color,false)
  const invalid=prefillValues({
    schema,
    user:{},
    inherited:{copies:'three',margin:100},
    defaults:{copies:0,paper:'bogus'},
    policy:{inherit:{allowed:['copies','margin','paper']}}
  })
  assert.deepEqual(invalid.values,{})
  assert.deepEqual(invalid.fieldSources,{})
  assert.equal(isForbiddenInheritKey('authorization'),true)
  assert.equal(isForbiddenInheritKey('outboundPermission'),true)
  assert.equal(isForbiddenInheritKey('execute'),true)
  assert.equal(isForbiddenInheritKey('token'),true)
  assert.equal(isForbiddenInheritKey('pendingAction'),true)
  assert.equal(isForbiddenInheritKey('copies'),false)
})

test('D05 draft edit merges allowed fields, preserves untouched values and reports missing/errors',()=>{
  const start={...base(),values:{copies:2,paper:'a4'},fieldSources:{copies:'user',paper:'default'}}
  const result=reduce(start,event('edit',{patch:{copies:3,color:false,missingField:1}}))
  assert.equal(result.next.status,'draft')
  assert.equal(result.next.revision,2)
  assert.deepEqual(result.next.values,{copies:3,paper:'a4',color:false})
  assert.equal(result.next.fieldSources.copies,'user')
  assert.equal(result.next.fieldSources.paper,'default')
  assert.equal(result.next.fieldSources.color,'user')
  assert.deepEqual(result.issues.find(issue=>issue.code==='UNKNOWN_FIELD'),{path:'missingField',code:'UNKNOWN_FIELD'})
  assert.equal(result.createIntent,undefined)
  // Missing required field on edit is reported but keeps draft state.
  const missing=reduce(start,event('edit',{patch:{paper:null}}))
  assert.equal(missing.next.status,'draft')
  assert.ok(missing.issues.some(issue=>issue.code==='REQUIRED'||issue.code==='VALUE'))
  assert.equal(missing.createIntent,undefined)
  // Invalid value type is surfaced by the dynamic schema without throwing.
  const invalid=reduce(start,event('edit',{patch:{color:'yes'}}))
  assert.ok(invalid.issues.some(issue=>issue.path==='color'))
  assert.equal(invalid.createIntent,undefined)
  // Empty patch is rejected without changing revision.
  const empty=reduce(start,event('edit',{patch:{}}))
  assert.equal(empty.issues[0].code,'EMPTY_PATCH')
  assert.equal(empty.next.revision,1)
})

test('D05 defer, resume, edit from deferred, cancel and expiry transitions',()=>{
  const start=base()
  const deferred=reduce(start,event('defer'))
  assert.equal(deferred.next.status,'deferred')
  assert.equal(deferred.next.revision,2)
  const again=reduce(deferred.next,{...event('defer'),expectedRevision:2,requestId:'req-defer-2'})
  assert.equal(again.next.status,'deferred')
  assert.equal(again.next.revision,2)
  const previewDeferred=reduce(deferred.next,{...event('preview'),expectedRevision:2})
  assert.equal(previewDeferred.issues[0].code,'DEFERRED')
  assert.equal(previewDeferred.next.status,'deferred')
  const resumed=reduce(deferred.next,{...event('resume'),expectedRevision:2})
  assert.equal(resumed.next.status,'draft')
  assert.equal(resumed.next.revision,3)
  const resumeDraft=reduce(resumed.next,{...event('resume'),expectedRevision:3,requestId:'req-resume-2'})
  assert.equal(resumeDraft.issues[0].code,'DEFERRED_REQUIRED')
  const editDeferred=reduce(deferred.next,{
    expectedRevision:2,kind:'edit',requestId:'req-de',patch:{copies:4}
  })
  assert.equal(editDeferred.next.status,'draft')
  assert.equal(editDeferred.next.values.copies,4)
  assert.equal(editDeferred.next.fieldSources.copies,'user')
  const cancelled=reduce(start,event('cancel'))
  assert.equal(cancelled.next.status,'cancelled')
  assert.equal(cancelled.next.revision,2)
  const afterCancel=reduce(cancelled.next,{...event('edit',{patch:{copies:5}}),expectedRevision:2})
  assert.equal(afterCancel.issues[0].code,'CANCELLED')
  assert.equal(afterCancel.next.revision,2)
  // Expiry is inclusive at now >= expiresAt (left-closed, right-open interval).
  const beforeExpiry=reduceProposal({proposal:start,event:event('preview'),now:T0+HOUR-1,policy})
  assert.equal(beforeExpiry.next.status,'previewed')
  const atExpiry=reduceProposal({proposal:start,event:event('preview'),now:T0+HOUR,policy})
  assert.equal(atExpiry.next.status,'expired')
  assert.equal(atExpiry.issues[0].code,'EXPIRED')
  assert.equal(atExpiry.createIntent,undefined)
  assert.equal(Object.hasOwn(atExpiry.next,'review'),false)
  const afterExpiry=reduceProposal({proposal:atExpiry.next,event:event('cancel'),now:T0+HOUR,policy})
  assert.equal(afterExpiry.issues[0].code,'EXPIRED')
})

test('D05 preview, confirm and idempotent createIntent without allocating a taskId',()=>{
  const start=base()
  const draftConfirm=reduce(start,event('confirm'))
  assert.equal(draftConfirm.issues[0].code,'PREVIEW_REQUIRED')
  assert.equal(draftConfirm.createIntent,undefined)
  const preview=reduce(start,event('preview',{reviewRef:'review-1'}))
  assert.equal(preview.next.status,'previewed')
  assert.equal(preview.next.revision,2)
  assert.deepEqual(preview.next.review.values,start.values)
  assert.deepEqual(preview.next.review.fieldSources,start.fieldSources)
  assert.deepEqual(preview.next.review.template,{definitionRef:defRef('print'),schemaVersion:'1'})
  assert.ok(preview.next.review.sources)
  assert.deepEqual(preview.next.review.diff.map(entry=>entry.field),['color','copies','paper'])
  assert.deepEqual(preview.next.review.diff.find(entry=>entry.field==='copies').after,2)
  // Editing after preview revokes the old review.
  const edited=reduce(preview.next,{
    expectedRevision:2,kind:'edit',requestId:'req-edit',patch:{copies:5}
  })
  assert.equal(edited.next.status,'draft')
  assert.equal(Object.hasOwn(edited.next,'review'),false)
  const staleConfirm=reduce(edited.next,{...event('confirm',{reviewRef:'review-1'}),expectedRevision:3})
  assert.equal(staleConfirm.issues[0].code,'PREVIEW_REQUIRED')
  // Fresh preview and confirm emits one createIntent and consumes the proposal.
  const ready=previewed()
  const confirmEvent={expectedRevision:ready.revision,kind:'confirm',requestId:'req-confirm',reviewRef:'review-1'}
  const confirmed=reduce(ready,confirmEvent)
  assert.equal(confirmed.next.status,'consumed')
  assert.equal(confirmed.next.revision,ready.revision+1)
  assert.deepEqual(confirmed.issues,[])
  assert.equal(confirmed.createIntent.proposalId,base().id)
  assert.equal(confirmed.createIntent.proposalRevision,ready.revision)
  assert.deepEqual(confirmed.createIntent.values,ready.values)
  assert.deepEqual(confirmed.createIntent.fieldSources,ready.fieldSources)
  assert.deepEqual(confirmed.createIntent.template,{definitionRef:defRef('print'),schemaVersion:'1'})
  assert.equal(confirmed.createIntent.reviewRef,'review-1')
  assert.equal(confirmed.createIntent.requestId,'req-confirm')
  assert.equal(Object.hasOwn(confirmed.createIntent,'taskId'),false)
  assert.equal(confirmed.createIntent.idempotencyKey,'proposal:proposal-print-1:r2')
  assert.deepEqual(confirmed.next.confirmation.intent,confirmed.createIntent)
  // Replaying the same request id returns the exact same intent, no new revision.
  const replay=reduce(confirmed.next,confirmEvent)
  assert.deepEqual(replay.issues,[])
  assert.deepEqual(replay.createIntent,confirmed.createIntent)
  assert.deepEqual(replay.next,confirmed.next)
  // Same request id with different content conflicts; a new request is closed.
  const conflict=reduce(confirmed.next,{...confirmEvent,reviewRef:'other'})
  assert.equal(conflict.issues[0].code,'REQUEST_CONFLICT')
  const again=reduce(confirmed.next,{...confirmEvent,requestId:'req-confirm-2'})
  assert.equal(again.issues[0].code,'ALREADY_CONSUMED')
  assert.equal(again.createIntent,undefined)
  const cancelled=reduce(confirmed.next,{...confirmEvent,requestId:'req-cancel',kind:'cancel'})
  assert.equal(cancelled.issues[0].code,'ALREADY_CONSUMED')
})

test('D05 confirm rejects changed review and invalid dynamic fields without createIntent',()=>{
  const ready=previewed()
  const tampered=structuredClone(ready)
  tampered.values.copies=7
  const changed=reduce(tampered,{expectedRevision:tampered.revision,kind:'confirm',requestId:'req-t'})
  assert.equal(changed.issues[0].code,'REVIEW_CHANGED')
  assert.equal(changed.createIntent,undefined)
  const wrongRef=reduce(ready,{
    expectedRevision:ready.revision,kind:'confirm',requestId:'req-r',reviewRef:'wrong'
  })
  assert.equal(wrongRef.issues[0].code,'REVIEW_CHANGED')
  const wrongTemplate=structuredClone(ready)
  wrongTemplate.schemaVersion='2'
  const templateChanged=reduce(wrongTemplate,{
    expectedRevision:wrongTemplate.revision,kind:'confirm',requestId:'req-s'
  })
  assert.equal(templateChanged.issues[0].code,'REVIEW_CHANGED')
  const missing=structuredClone(base())
  missing.values={copies:2}
  missing.fieldSources={copies:'user'}
  const previewMissing=reduce(missing,event('preview'))
  assert.ok(previewMissing.issues.some(issue=>issue.code==='REQUIRED'&&issue.path==='paper'))
  const confirmMissing=reduce(previewMissing.next,{
    expectedRevision:previewMissing.next.revision,kind:'confirm',requestId:'req-missing'
  })
  assert.ok(confirmMissing.issues.some(issue=>issue.code==='INVALID_FIELDS'))
  assert.ok(confirmMissing.issues.some(issue=>issue.code==='REQUIRED'))
  assert.equal(confirmMissing.createIntent,undefined)
  assert.equal(confirmMissing.next.status,'previewed')
  const badValue=structuredClone(base())
  badValue.values={copies:2,paper:'a4',margin:99}
  badValue.fieldSources={copies:'user',paper:'default',margin:'user'}
  const previewBad=reduce(badValue,event('preview'))
  assert.ok(previewBad.issues.some(issue=>issue.path==='margin'))
  const confirmBad=reduce(previewBad.next,{
    expectedRevision:previewBad.next.revision,kind:'confirm',requestId:'req-bad'
  })
  assert.equal(confirmBad.createIntent,undefined)
  assert.ok(confirmBad.issues.some(issue=>issue.code==='INVALID_FIELDS'))
})

test('D05 preview preserves null/false/0/empty/missing values through confirm',()=>{
  const proposal={
    ...base(),
    values:{copies:0,paper:'a4',color:false,margin:null,note:''},
    fieldSources:{copies:'user',paper:'default',color:'user',margin:'user',note:'user'}
  }
  // copies=0 violates min:1, so fix only that; the falsy others remain exact.
  proposal.values.copies=2
  const first=reduce(proposal,event('preview',{reviewRef:'r-falsy'}))
  assert.equal(first.issues.length,0)
  assert.deepEqual(first.next.review.values,{
    copies:2,paper:'a4',color:false,margin:null,note:''
  })
  for(const key of ['color','margin','note'])assert.equal(Object.hasOwn(first.next.review.values,key),true)
  assert.equal(Object.hasOwn(first.next.review.values,'missing'),false)
  const confirmed=reduce(first.next,{
    expectedRevision:first.next.revision,kind:'confirm',requestId:'req-falsy'
  })
  assert.deepEqual(confirmed.createIntent.values,{
    copies:2,paper:'a4',color:false,margin:null,note:''
  })
  assert.equal(confirmed.createIntent.values.color,false)
  assert.equal(confirmed.createIntent.values.margin,null)
  assert.equal(confirmed.createIntent.values.note,'')
})

test('D05 historical derivation inherits only whitelisted fields and blocks permission leakage',()=>{
  const derived={
    ...base(),
    id:'proposal-derived-1',revision:0,
    values:{copies:2,paper:'letter'},
    fieldSources:{copies:'inherited',paper:'inherited'},
    derivedFrom:{taskId:'task-print-prev',revision:4,fields:['copies','paper'],
      values:{copies:2,paper:'letter',authorization:'old-grant'}}
  }
  const blocked=reduceProposal({
    proposal:derived,event:event('preview',{expectedRevision:0}),
    now:T0,policy:{schema,inherit:{allowed:['copies']}}
  })
  assert.ok(blocked.issues.some(issue=>issue.code==='INHERIT_NOT_ALLOWED'&&issue.path==='fieldSources.paper'))
  assert.ok(blocked.issues.some(issue=>issue.code==='INHERIT_FORBIDDEN'&&issue.path==='derivedFrom.values.authorization'))
  assert.equal(blocked.next.revision,0)
  const allowedPolicy={schema,inherit:{allowed:['copies']}}
  const whitelisted={
    ...base(),
    id:'proposal-derived-2',revision:0,
    values:{copies:2,paper:'a4'},
    fieldSources:{copies:'inherited',paper:'default'},
    derivedFrom:{taskId:'task-print-prev',revision:4,fields:['copies']}
  }
  const preview=reduceProposal({
    proposal:whitelisted,event:event('preview',{expectedRevision:0,reviewRef:'r-derived'}),
    now:T0,policy:allowedPolicy
  })
  assert.deepEqual(preview.issues,[])
  assert.equal(preview.next.status,'previewed')
  assert.equal(preview.next.review.fieldSources.copies,'inherited')
  const confirm=reduceProposal({
    proposal:preview.next,
    event:{expectedRevision:preview.next.revision,kind:'confirm',requestId:'req-derived',reviewRef:'r-derived'},
    now:T0,policy:allowedPolicy
  })
  assert.deepEqual(confirm.createIntent.derivedFrom,whitelisted.derivedFrom)
  assert.equal(Object.hasOwn(confirm.createIntent.values,'authorization'),false)
  // An edit cannot smuggle a non-whitelisted inherited source.
  const smuggled=reduceProposal({
    proposal:{...base(),revision:0},
    event:{expectedRevision:0,kind:'edit',requestId:'req-smuggle',
      patch:{paper:'letter'},fieldSources:{paper:'inherited'}},
    now:T0,policy:allowedPolicy
  })
  assert.ok(smuggled.issues.some(issue=>issue.code==='INHERIT_NOT_ALLOWED'))
  assert.equal(Object.hasOwn(smuggled.next.values,'paper'),true)
  assert.equal(smuggled.next.values.paper,'a4')
  assert.equal(smuggled.next.fieldSources.paper,'default')
})

test('D05 stale revisions, request conflicts, shape/schema errors and immutability',()=>{
  const start=base()
  const stale=reduce(start,{expectedRevision:0,kind:'edit',requestId:'req-stale',patch:{copies:2}})
  assert.equal(stale.issues[0].code,'STALE')
  assert.equal(stale.next.revision,1)
  const input=base()
  const frozen=structuredClone(input)
  const previewedResult=reduce(input,event('preview',{reviewRef:'review-1'}))
  assert.deepEqual(input,frozen)
  const confirmed=reduce(previewedResult.next,{
    expectedRevision:previewedResult.next.revision,kind:'confirm',requestId:'req-c',reviewRef:'review-1'
  })
  confirmed.createIntent.values.copies=99
  assert.equal(confirmed.next.confirmation.intent.values.copies,2)
  const edit=reduce(input,event('edit',{patch:{copies:3}}))
  const replay=reduce(edit.next,event('edit',{patch:{copies:3}}))
  assert.equal(replay.next.revision,edit.next.revision)
  assert.deepEqual(replay.issues,edit.issues)
  const conflict=reduce(edit.next,event('edit',{patch:{copies:4}}))
  assert.equal(conflict.issues[0].code,'REQUEST_CONFLICT')
  assert.throws(()=>reduceProposal(null),{code:'SHAPE'})
  assert.throws(()=>reduce(input,{...event('edit',{patch:{copies:2}}),expectedRevision:-1}),{code:'SHAPE'})
  assert.throws(()=>reduce(input,{...event('edit',{patch:{copies:2}}),requestId:''}),{code:'SHAPE'})
  assert.throws(()=>reduce(input,{...event('edit',{patch:{copies:2}}),kind:''}),{code:'SHAPE'})
  assert.throws(()=>reduce(input,event('edit',{patch:[]})),{code:'SHAPE'})
  assert.throws(()=>reduce(input,event('edit',{patch:{copies:2}}),{policy:{schema:{type:'bogus'}}}),{code:'SCHEMA'})
  assert.throws(()=>reduce(input,event('edit',{patch:{copies:2}}),{policy:{schema:{type:'object'}}}),{code:'SCHEMA'})
  assert.throws(()=>reduce({...input,status:'bogus'},event('preview')),{code:'SHAPE'})
  assert.throws(()=>reduce({...input,values:{copies:2,note:'x'.repeat(300000)}},event('preview')),{code:'LIMIT'})
  const unknownEvent=reduce(input,{expectedRevision:1,kind:'unknownKind',requestId:'req-u'})
  assert.equal(unknownEvent.issues[0].code,'UNKNOWN_EVENT')
  assert.equal(unknownEvent.next.revision,1)
})

test('D05 composes existing draft/card/task contracts without equating field accept with business completion',async()=>{
  const {defineTask,structuredTask,taskCard,applySubmission} = await import('../packages/core/task.mjs')
  const {draftController} = await import('../packages/core/draft.mjs')
  const {draftJournal} = await import('../packages/core/draft.mjs')
  const task=defineTask({
    id:'print-copy',version:'1',goal:'打印份数',
    implementation:structuredTask({
      fields:[{name:'copies',type:'integer',required:true,min:1,max:100}],
      output:values=>({...values})
    }),
    checkResult:value=>value.copies>0
  })
  const state=task.start({id:'task-scalar-1',contextVersion:'ctx-1',values:{copies:1}})
  const {binding,message}=taskCard(task,state,{
    actor:'user-1',conversationId:'conv-1',messageId:'card-1',interactionId:'i-1',
    token:'local',sequence:1,allow:['copies']
  })
  assert.equal(binding.revision,0)
  const submissionMessage={
    v:1,id:'submit-1',type:'element.submit',conversationId:'conv-1',replyTo:'card-1',
    payload:{interactionId:'i-1',token:'local',action:'submit_fields',values:{copies:3}}
  }
  const applied=applySubmission(task,state,submissionMessage,binding)
  assert.equal(applied.replay,false)
  assert.equal(applied.state.status,'draft')
  assert.equal(applied.state.values.copies,3)
  assert.equal(applied.state.revision,1)
  const preview=task.preview(applied.state)
  assert.deepEqual(preview.result,{copies:3})
  const accepted=task.confirm(applied.state,preview)
  assert.equal(accepted.state.status,'accepted')
  assert.deepEqual(accepted.result,{copies:3})
  // A later follow instance derives a new identity; it does not reopen this one.
  const followed=task.follow(accepted.state,{id:'task-scalar-2',contextVersion:'ctx-2',values:{copies:1}})
  assert.equal(followed.id,'task-scalar-2')
  assert.equal(followed.relation.kind,'revises')
  assert.equal(followed.relation.from,'task-scalar-1')
  const replay=applySubmission(task,applied.state,submissionMessage,binding,applied.receipt)
  assert.equal(replay.replay,true)
  assert.deepEqual(replay.receipt,applied.receipt)
  // Scalar editor draft and journal stay temporary and independent of proposals.
  const journal=draftJournal(10).slot('user-1',{ref:'task-scalar-1'},'conv-1')
  journal.edit('暂存草稿')
  assert.equal(journal.read().value,'暂存草稿')
  assert.equal(journal.undo().value,null)
  const identity={host:'local',tenant:'demo',actor:'user-1',kind:'print',target:'task-scalar-1',
    authEpoch:'1',baseRef:'b',schemaRef:'s',contextRef:'c'}
  const controller=draftController(identity,'{"copies":1}')
  const edited=controller.edit('{"copies":4}')
  assert.equal(edited.validated.copies,4)
  assert.deepEqual(controller.begin('req-1',identity,edited.epoch),{copies:4})
  assert.equal(controller.settle('req-1',identity,'applied'),true)
  controller.destroy()
  // Structured task acceptance still leaves business lifecycle to guardTransition;
  // proposal confirm emits createIntent, not a task instance.
  const ready=previewed()
  const confirmed=reduce(ready,{
    expectedRevision:ready.revision,kind:'confirm',requestId:'req-compose',reviewRef:'review-1'
  })
  assert.equal(confirmed.next.status,'consumed')
  assert.equal(Object.hasOwn(confirmed.createIntent,'taskId'),false)
})
