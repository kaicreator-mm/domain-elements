import test from 'node:test'
import assert from 'node:assert/strict'
import {guardTransition} from '../packages/core/task-policy.mjs'
import {T0,MINUTE} from '../examples/r14/fixtures.mjs'

const template={
  states:{
    draft:'active',waitingUser:'waitingUser',waitingExternal:'waitingExternal',
    waitingPrerequisite:'waitingPrerequisite',failedRecoverable:'failedRecoverable',
    done:'completed',cancelled:'cancelled'
  },
  initial:'draft',
  transitions:[
    {from:'draft',kind:'ask',to:'waitingUser'},
    {from:'draft',kind:'dispatchAcknowledged',to:'waitingExternal'},
    {from:'draft',kind:'blocked',to:'waitingPrerequisite'},
    {from:'draft',kind:'recoverableError',to:'failedRecoverable'},
    {from:'draft',kind:'finish',to:'done'},
    {from:'waitingUser',kind:'userConfirmed',to:'draft'},
    {from:'waitingExternal',kind:'externalReceipt',to:'draft',guard:'receipt'},
    {from:'waitingPrerequisite',kind:'prerequisitesSatisfied',to:'draft',guard:'prerequisites'},
    {from:'waitingUser',kind:'timeout',to:'failedRecoverable'},
    {from:'waitingExternal',kind:'timeout',to:'failedRecoverable',timeoutMs:MINUTE},
    {from:'waitingPrerequisite',kind:'timeout',to:'failedRecoverable'},
    {from:'failedRecoverable',kind:'retry',to:'draft'},
    {from:'*',kind:'cancel',to:'cancelled'}
  ],
  editablePhases:['draft'],
  guards:{
    receipt:{type:'requiresEvidence',refs:['ext_receipt']},
    prerequisites:{type:'prerequisites',refs:['prereq_a','prereq_b']}
  },
  completion:{requiredEvidence:['printed_receipt']},
  recovery:{retry:{maxAttempts:3}}
}

const instance=(state='draft',extra={})=>({
  taskId:'task-1',revision:4,phase:template.states[state],state,...extra
})
const event=(kind,extra={})=>({kind,taskId:'task-1',expectedRevision:4,...extra})

test('D04 active transitions, custom substate mapping and state purity',()=>{
  const cases=[
    ['ask','waitingUser','WAITING_USER'],
    ['dispatchAcknowledged','waitingExternal','WAITING_EXTERNAL'],
    ['blocked','waitingPrerequisite','WAITING_PREREQUISITE'],
    ['recoverableError','failedRecoverable','RECOVERABLE_ERROR']
  ]
  for(const [kind,phase,reason] of cases){
    const input={instance:structuredClone(instance()),event:event(kind),template,now:T0}
    const frozen=structuredClone(input)
    const result=guardTransition(input)
    assert.equal(result.allowed,true,kind)
    assert.equal(result.reason,reason)
    assert.equal(result.nextPhase,phase)
    assert.equal(result.expectedRevision,4)
    assert.deepEqual(input,frozen)
    assert.deepEqual(guardTransition(input),result)
  }
})

test('D04 finish requires declared completion evidence and cannot fake success',()=>{
  const base={instance:instance(),event:event('finish'),template,now:T0}
  assert.deepEqual(guardTransition(base),{
    allowed:false,reason:'EVIDENCE_MISSING',expectedRevision:4
  })
  for(const evidence of [
    ['printed_receipt'],
    {verified:['printed_receipt']},
    {refs:[{ref:'printed_receipt',verified:true}]},
    [{id:'printed_receipt'}]
  ]){
    const result=guardTransition({...base,evidence})
    assert.equal(result.allowed,true)
    assert.equal(result.nextPhase,'completed')
    assert.equal(result.reason,'COMPLETED')
  }
  const refEvent=guardTransition({...base,event:event('finish',{evidenceRefs:['printed_receipt']})})
  assert.equal(refEvent.allowed,true)
  assert.equal(guardTransition({...base,evidence:['other']}).allowed,false)
  assert.equal(guardTransition({...base,evidence:['other']}).reason,'EVIDENCE_MISSING')
  const noPolicy=guardTransition({...base,template:{...template,completion:undefined},evidence:['printed_receipt']})
  assert.equal(noPolicy.allowed,false)
  assert.equal(noPolicy.reason,'EVIDENCE_REQUIRED')
  const emptyPolicy=guardTransition({...base,template:{...template,completion:{requiredEvidence:[]}},evidence:['printed_receipt']})
  assert.equal(emptyPolicy.reason,'EVIDENCE_REQUIRED')
  // Waiting states cannot jump straight to completed even with evidence.
  const badTemplate={...template,transitions:[
    ...template.transitions,{from:'waitingUser',kind:'finish',to:'done'}
  ]}
  const waitingFinish=guardTransition({
    instance:instance('waitingUser'),event:event('finish',{evidenceRefs:['printed_receipt']}),
    template:badTemplate,now:T0
  })
  assert.equal(waitingFinish.allowed,false)
  assert.equal(waitingFinish.reason,'PHASE')
})

test('D04 waiting states have bound exits, guards and timeout boundaries',()=>{
  const confirmed=guardTransition({
    instance:instance('waitingUser'),event:event('userConfirmed'),template,now:T0
  })
  assert.equal(confirmed.allowed,true)
  assert.equal(confirmed.nextPhase,'active')
  const receiptTemplate=structuredClone(template)
  receiptTemplate.transitions=receiptTemplate.transitions.map(entry=>
    entry.from==='waitingExternal'&&entry.kind==='externalReceipt'
      ? {...entry,guard:'receipt'}:entry)
  const missingReceipt=guardTransition({
    instance:instance('waitingExternal'),event:event('externalReceipt'),template,now:T0
  })
  assert.equal(missingReceipt.allowed,false)
  assert.equal(missingReceipt.reason,'GUARD_DENIED')
  const withReceipt=guardTransition({
    instance:instance('waitingExternal'),
    event:event('externalReceipt',{evidenceRefs:['ext_receipt']}),template,now:T0
  })
  assert.equal(withReceipt.allowed,true)
  assert.equal(withReceipt.nextPhase,'active')
  const missingPrereq=guardTransition({
    instance:instance('waitingPrerequisite'),event:event('prerequisitesSatisfied'),template,now:T0
  })
  assert.equal(missingPrereq.allowed,false)
  const withPrereq=guardTransition({
    instance:instance('waitingPrerequisite'),
    event:event('prerequisitesSatisfied',{evidenceRefs:['prereq_a','prereq_b']}),template,now:T0
  })
  assert.equal(withPrereq.allowed,true)
  assert.equal(withPrereq.nextPhase,'active')
  for(const state of ['waitingUser','waitingExternal','waitingPrerequisite']){
    const timedOut=guardTransition({
      instance:instance(state),event:event('timeout'),template,now:T0
    })
    assert.equal(timedOut.allowed,true,state)
    assert.equal(timedOut.nextPhase,'failedRecoverable')
    assert.equal(timedOut.reason,'TIMED_OUT')
  }
  const deadline=instance('waitingUser',{deadlineAt:T0+5000})
  const early=guardTransition({instance:deadline,event:event('timeout'),template,now:T0+4999})
  assert.equal(early.allowed,false)
  assert.equal(early.reason,'TIMEOUT_NOT_DUE')
  const due=guardTransition({instance:deadline,event:event('timeout'),template,now:T0+5000})
  assert.equal(due.allowed,true)
  const derivedDeadline=instance('waitingExternal',{waitingSince:T0})
  const derivedEarly=guardTransition({instance:derivedDeadline,event:event('timeout'),template,now:T0+MINUTE-1})
  assert.equal(derivedEarly.allowed,false)
  const derivedDue=guardTransition({instance:derivedDeadline,event:event('timeout'),template,now:T0+MINUTE})
  assert.equal(derivedDue.allowed,true)
  const late=guardTransition({
    instance:instance('waitingExternal'),event:event('timeout'),template,now:T0+MINUTE*5
  })
  assert.equal(late.allowed,true)
  // An external receipt arriving at the wrong waiting phase is not declared.
  const wrongPhase=guardTransition({
    instance:instance('waitingUser'),event:event('externalReceipt',{evidenceRefs:['ext_receipt']}),
    template,now:T0
  })
  assert.equal(wrongPhase.allowed,false)
  assert.equal(wrongPhase.reason,'UNDECLARED')
})

test('D04 recoverable retry checks policy, budget and a fresh run identity',()=>{
  const base=instance('failedRecoverable',{attempts:1,runRef:'run-1'})
  const ok=guardTransition({
    instance:base,event:event('retry',{runRef:'run-2'}),template,now:T0
  })
  assert.equal(ok.allowed,true)
  assert.equal(ok.nextPhase,'active')
  assert.equal(ok.reason,'RETRY')
  const reused=guardTransition({
    instance:base,event:event('retry',{runRef:'run-1'}),template,now:T0
  })
  assert.equal(reused.allowed,false)
  assert.equal(reused.reason,'RUN_REUSED')
  const limit=guardTransition({
    instance:{...base,attempts:3},event:event('retry',{runRef:'run-3'}),template,now:T0
  })
  assert.equal(limit.allowed,false)
  assert.equal(limit.reason,'RETRY_LIMIT')
  const over=guardTransition({
    instance:{...base,attempts:4},event:event('retry',{runRef:'run-4'}),template,now:T0
  })
  assert.equal(over.reason,'RETRY_LIMIT')
  for(const recovery of [undefined,{}, {retry:{}}, {retry:{maxAttempts:0}}, {retry:{maxAttempts:Infinity}}]){
    const result=guardTransition({
      instance:base,event:event('retry',{runRef:'run-2'}),
      template:{...template,recovery},now:T0
    })
    assert.equal(result.allowed,false,JSON.stringify(recovery))
    assert.equal(result.reason,'RETRY_POLICY')
  }
  const maxRetries=guardTransition({
    instance:{...instance('failedRecoverable',{retryCount:0,runRef:'run-1'})},event:event('retry',{runRef:'run-2'}),
    template:{...template,recovery:{retry:{maxRetries:1}}},now:T0
  })
  assert.equal(maxRetries.allowed,true)
  const exhausted=guardTransition({
    instance:{...instance('failedRecoverable',{retryCount:1,runRef:'run-1'})},event:event('retry',{runRef:'run-2'}),
    template:{...template,recovery:{retry:{maxRetries:1}}},now:T0
  })
  assert.equal(exhausted.allowed,false)
  assert.equal(exhausted.reason,'RETRY_LIMIT')
  const fromActive=guardTransition({
    instance:instance(),event:event('retry',{runRef:'run-2'}),template,now:T0
  })
  assert.equal(fromActive.allowed,false)
})

test('D04 N06 cancelled/completed tasks close every original write entry point',()=>{
  const entryEvents=['edit','finish','cancel','ask','userConfirmed','externalReceipt',
    'retry','timeout','message','api','deepLink','oldCard','tool','lateCallback']
  for(const state of ['done','cancelled']){
    const base=instance(state,{attempts:1,runRef:'run-1'})
    for(const kind of entryEvents){
      const result=guardTransition({
        instance:base,event:event(kind,{evidenceRefs:['printed_receipt','ext_receipt'],
          runRef:'run-2'}),template,now:T0
      })
      assert.deepEqual(result,{allowed:false,reason:'CLOSED',expectedRevision:4},state+' '+kind)
    }
    // Even a stale revision or late event cannot reopen a terminal task.
    const stale=guardTransition({
      instance:base,event:{kind:'edit',taskId:'task-1',expectedRevision:3},
      template,now:T0
    })
    assert.equal(stale.reason,'CLOSED')
    // The instance remains byte-identical; deriving in a new task is outside.
  }
  // Cancel is allowed from every nonterminal phase only when declared.
  for(const state of ['draft','waitingUser','waitingExternal','waitingPrerequisite','failedRecoverable']){
    const result=guardTransition({
      instance:instance(state),event:event('cancel'),template,now:T0
    })
    assert.equal(result.allowed,true,state)
    assert.equal(result.nextPhase,'cancelled')
    assert.equal(result.reason,'CANCEL')
  }
  const cancelFlag=guardTransition({
    instance:instance(),event:event('cancel'),
    template:{...template,transitions:template.transitions.filter(entry=>entry.kind!=='cancel'),cancel:true},
    now:T0
  })
  assert.equal(cancelFlag.allowed,true)
  const cancelFalse=guardTransition({
    instance:instance(),event:event('cancel'),template:{...template,cancel:false},now:T0
  })
  assert.equal(cancelFalse.allowed,false)
  assert.equal(cancelFalse.reason,'UNDECLARED')
  const cancelPhases=guardTransition({
    instance:instance(),event:event('cancel'),
    template:{...template,transitions:template.transitions.filter(entry=>entry.kind!=='cancel'),
      cancel:{allowed:true,phases:['active']}},
    now:T0
  })
  assert.equal(cancelPhases.allowed,true)
  const cancelWrongPhase=guardTransition({
    instance:instance('waitingUser'),event:event('cancel'),
    template:{...template,transitions:template.transitions.filter(entry=>entry.kind!=='cancel'),
      cancel:{allowed:true,phases:['active']}},
    now:T0
  })
  assert.equal(cancelWrongPhase.allowed,false)
})

test('D04 edit only in declared editable phases and undeclared transitions deny',()=>{
  const active=guardTransition({
    instance:instance(),event:event('edit'),template,now:T0
  })
  assert.equal(active.allowed,true)
  assert.equal(active.reason,'EDITABLE')
  assert.equal(active.nextPhase,'active')
  const waiting=guardTransition({
    instance:instance('waitingUser'),event:event('edit'),template,now:T0
  })
  assert.equal(waiting.allowed,false)
  assert.equal(waiting.reason,'UNDECLARED')
  const declared=guardTransition({
    instance:instance('waitingUser'),event:event('edit'),
    template:{...template,editablePhases:['draft','waitingUser']},now:T0
  })
  assert.equal(declared.allowed,true)
  const empty=guardTransition({
    instance:instance(),event:event('ask'),template:{states:template.states,transitions:[]},now:T0
  })
  assert.equal(empty.allowed,false)
  assert.equal(empty.reason,'UNDECLARED')
  const editShift=guardTransition({
    instance:instance(),event:event('edit'),
    template:{...template,transitions:[...template.transitions,{from:'draft',kind:'edit',to:'waitingUser'}]},
    now:T0
  })
  assert.equal(editShift.allowed,false)
  assert.equal(editShift.reason,'PHASE')
  const unknownGuard=guardTransition({
    instance:instance('waitingExternal'),event:event('externalReceipt',{evidenceRefs:['ext_receipt']}),
    template:{...template,guards:{}},now:T0
  })
  assert.equal(unknownGuard.allowed,false)
  assert.equal(unknownGuard.reason,'GUARD_DENIED')
})

test('D04 N09/N18 stale, binding, event vocabulary and malformed template inputs',()=>{
  const base={instance:instance(),event:event('ask'),template,now:T0}
  assert.equal(guardTransition({...base,event:{...base.event,expectedRevision:3}}).reason,'STALE')
  assert.equal(guardTransition({...base,event:{...base.event,taskId:'other'}}).reason,'BINDING')
  assert.equal(guardTransition({...base,event:event('madeUpEvent')}).reason,'UNDECLARED')
  // Field acceptance or an approved external action is not business completion.
  const acceptedFields=guardTransition({
    instance:{...instance(),accepted:true,approved:true,runSucceeded:true},
    event:event('finish'),template,now:T0
  })
  assert.equal(acceptedFields.allowed,false)
  assert.equal(acceptedFields.reason,'EVIDENCE_MISSING')
  // Custom substates must map to a valid phase and stay consistent.
  const custom={...template,states:{draft:'active',reviewing:'waitingUser',done:'completed'}}
  const ask=guardTransition({
    instance:{taskId:'task-1',revision:4,phase:'active',state:'draft'},
    event:event('ask'),template:custom,now:T0
  })
  assert.equal(ask.nextPhase,'waitingUser')
  assert.throws(()=>guardTransition({
    instance:{taskId:'task-1',revision:4,phase:'completed',state:'draft'},
    event:event('ask'),template:custom,now:T0
  }),{code:'SHAPE'})
  assert.throws(()=>guardTransition({
    instance:{taskId:'task-1',revision:4,phase:'active',state:'missing'},
    event:event('ask'),template:custom,now:T0
  }),{code:'SHAPE'})
  for(const bad of [
    null,
    {...base,now:undefined},
    {...base,event:{...base.event,kind:''}},
    {...base,event:{...base.event,evidenceRefs:'x'}},
    {...base,template:{...template,transitions:[{from:'draft',kind:'ask'}]}},
    {...base,template:{...template,transitions:[{from:'draft',kind:'ask',to:'draft',guard:42}]}},
    {...base,template:{...template,states:{draft:'bogus'}}}
  ])assert.throws(()=>guardTransition(bad),{code:'SHAPE'})
  const input=structuredClone(base)
  const result=guardTransition(input)
  assert.deepEqual(input,base)
  assert.deepEqual(guardTransition(input),result)
})
