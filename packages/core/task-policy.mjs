// Business lifecycle guard for R14 Task Instances.
// Business phases are deliberately separate from field acceptance, external
// approvals and execution outcomes. The function is pure and never dispatches.
const PHASES=new Set([
  'active','waitingUser','waitingExternal','waitingPrerequisite',
  'failedRecoverable','completed','cancelled'
])
const TERMINAL=new Set(['completed','cancelled'])
const WAITING=new Set(['waitingUser','waitingExternal','waitingPrerequisite'])
const KNOWN_PHASE_TRANSITIONS=new Map([
  ['ask',['active','waitingUser']],
  ['dispatchAcknowledged',['active','waitingExternal']],
  ['blocked',['active','waitingPrerequisite']],
  ['recoverableError',['active','failedRecoverable']],
  ['finish',['active','completed']],
  ['userConfirmed',['waitingUser','active']],
  ['externalReceipt',['waitingExternal','active']],
  ['prerequisitesSatisfied',['waitingPrerequisite','active']],
  ['timeout',['waitingUser','failedRecoverable','waitingExternal','failedRecoverable','waitingPrerequisite','failedRecoverable']],
  ['retry',['failedRecoverable','active']]
])

const ALLOWED_REASONS=Object.freeze({
  ask:'WAITING_USER',dispatchAcknowledged:'WAITING_EXTERNAL',blocked:'WAITING_PREREQUISITE',
  recoverableError:'RECOVERABLE_ERROR',finish:'COMPLETED',userConfirmed:'RESUMED',
  externalReceipt:'RESUMED',prerequisitesSatisfied:'RESUMED',timeout:'TIMED_OUT',
  retry:'RETRY',cancel:'CANCEL',edit:'EDITABLE'
})

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype

function normalizeStates(template){
  const states=new Map([...PHASES].map(phase=>[phase,phase]))
  if(template.states===undefined)return states
  function add(name,phase){
    if(!id(name)||!PHASES.has(phase))fail('SHAPE')
    if(PHASES.has(name)&&name!==phase)fail('SHAPE')
    states.set(name,phase)
  }
  if(Array.isArray(template.states)){
    for(const entry of template.states){
      if(typeof entry==='string')add(entry,entry)
      else if(record(entry)&&typeof entry.name==='string'&&typeof entry.phase==='string')add(entry.name,entry.phase)
      else fail('SHAPE')
    }
  }else if(record(template.states)){
    for(const [name,value] of Object.entries(template.states)){
      if(typeof value==='string')add(name,value)
      else if(record(value)&&typeof value.phase==='string')add(name,value.phase)
      else fail('SHAPE')
    }
  }else fail('SHAPE')
  return states
}

function normalizeTransitions(template){
  if(template.transitions===undefined)return []
  const result=[]
  function add(from,kind,to,extra={}){
    if(!(from==='*'||id(from))||!id(kind)||!id(to))fail('SHAPE')
    result.push({from,kind,to,...extra})
  }
  if(Array.isArray(template.transitions)){
    for(const entry of template.transitions){
      if(!record(entry))fail('SHAPE')
      const kind=entry.kind??entry.on??entry.event
      const to=entry.to??entry.next
      const froms=Array.isArray(entry.from)?entry.from:[entry.from]
      if(!id(kind)||!id(to)||!froms.length||
        (entry.guard!==undefined&&typeof entry.guard!=='string'&&!record(entry.guard)&&typeof entry.guard!=='boolean')||
        (entry.maxAttempts!==undefined&&(!Number.isSafeInteger(entry.maxAttempts)||entry.maxAttempts<1))||
        (entry.timeoutMs!==undefined&&(!Number.isSafeInteger(entry.timeoutMs)||entry.timeoutMs<0)))fail('SHAPE')
      for(const from of froms)add(from,kind,to,{
        ...(entry.guard===undefined?{}:{guard:entry.guard}),
        ...(entry.maxAttempts===undefined?{}:{maxAttempts:entry.maxAttempts}),
        ...(entry.timeoutMs===undefined?{}:{timeoutMs:entry.timeoutMs})
      })
    }
  }else if(record(template.transitions)){
    for(const [from,map] of Object.entries(template.transitions)){
      if(!record(map))fail('SHAPE')
      for(const [kind,target] of Object.entries(map)){
        if(typeof target==='string')add(from,kind,target)
        else if(record(target)&&typeof target.to==='string')add(from,kind,target.to,{
          ...(target.guard===undefined?{}:{guard:target.guard}),
          ...(target.maxAttempts===undefined?{}:{maxAttempts:target.maxAttempts}),
          ...(target.timeoutMs===undefined?{}:{timeoutMs:target.timeoutMs})
        })
        else fail('SHAPE')
      }
    }
  }else fail('SHAPE')
  return result
}

function evidenceSet(evidence,event){
  const set=new Set()
  const add=value=>{if(typeof value==='string'&&value.trim())set.add(value)}
  const addItem=item=>{
    if(typeof item==='string'){add(item);return}
    if(!record(item))return
    if(item.verified===false)return
    if(typeof item.ref==='string')add(item.ref)
    else if(typeof item.id==='string')add(item.id)
    else if(typeof item.kind==='string')add(item.kind)
  }
  if(Array.isArray(evidence))for(const item of evidence)addItem(item)
  else if(record(evidence)){
    for(const key of ['verified','refs','evidence','kinds','items']){
      if(Array.isArray(evidence[key]))for(const item of evidence[key])addItem(item)
    }
    for(const [key,value] of Object.entries(evidence)){
      if(value===true)add(key)
      else if(record(value)&&value.verified===true)add(key)
    }
  }
  if(Array.isArray(event.evidenceRefs))for(const ref of event.evidenceRefs)add(ref)
  return set
}

function completionRequired(template){
  const completion=template.completion
  if(completion===undefined||completion===null)return null
  let list
  if(Array.isArray(completion))list=completion
  else if(record(completion)){
    list=completion.requiredEvidence??completion.evidence??completion.required??completion.refs
  }
  if(!Array.isArray(list))return null
  const required=[]
  for(const item of list){
    if(typeof item==='string'&&item.trim())required.push(item)
    else if(record(item)&&typeof (item.ref??item.id??item.kind)==='string')required.push(item.ref??item.id??item.kind)
    else return null
  }
  return required.length?required:null
}

function normalizeGuard(guard,template){
  if(guard===undefined)return null
  if(typeof guard==='boolean')return guard?{type:'allow'}:{type:'deny'}
  if(typeof guard==='string'){
    if(!record(template.guards)||!Object.hasOwn(template.guards,guard))return {type:'deny'}
    guard=template.guards[guard]
  }
  if(!record(guard))return {type:'deny'}
  if(guard.type==='allow')return guard
  if(guard.type==='requiresEvidence'||guard.type==='prerequisites'||
    guard.type==='boundReceipt'||guard.type==='allPrerequisites'){
    return guard
  }
  return {type:'deny'}
}

function guardAllows(guard,template,verified){
  const normalized=normalizeGuard(guard,template)
  if(!normalized)return true
  if(normalized.type==='allow')return true
  if(normalized.type==='deny')return false
  const refs=normalized.refs??normalized.evidence??normalized.requiredEvidence??normalized.required
  if(!Array.isArray(refs))return false
  return refs.every(ref=>typeof ref==='string'&&verified.has(ref))
}

function retryBudget(template,entry){
  const recovery=record(template.recovery)?template.recovery:null
  const policy=recovery?.retry??recovery?.retryPolicy??template.retry??null
  if(policy===null||policy===undefined)return null
  if(!record(policy))return null
  const maxAttempts=policy.maxAttempts??policy.limit??entry.maxAttempts
  const maxRetries=policy.maxRetries
  if(maxAttempts===undefined&&maxRetries===undefined)return null
  if(maxAttempts!==undefined&&(!Number.isSafeInteger(maxAttempts)||maxAttempts<1))return null
  if(maxRetries!==undefined&&(!Number.isSafeInteger(maxRetries)||maxRetries<0))return null
  return {maxAttempts,maxRetries}
}

export function guardTransition(args){
  if(!record(args))fail('SHAPE')
  const {instance,event,template,evidence,now}=args
  if(!record(instance)||!record(event)||!record(template)||
    !id(instance.taskId)||!Number.isSafeInteger(instance.revision)||instance.revision<0||
    !id(event.taskId)||!id(event.kind)||!Number.isSafeInteger(event.expectedRevision)||
    event.expectedRevision<0||!Number.isSafeInteger(now)||now<0||
    (event.runRef!==undefined&&!id(event.runRef))||
    (event.evidenceRefs!==undefined&&(!Array.isArray(event.evidenceRefs)||
      event.evidenceRefs.some(ref=>typeof ref!=='string'))))fail('SHAPE')
  const expectedRevision=instance.revision
  const reject=(reason,extra={})=>({allowed:false,reason,expectedRevision,...extra})

  const states=normalizeStates(template)
  const currentState=instance.state??instance.phase
  if(!id(currentState)||!states.has(currentState))fail('SHAPE')
  const currentPhase=instance.phase??states.get(currentState)
  if(!PHASES.has(currentPhase)||states.get(currentState)!==currentPhase)fail('SHAPE')
  const transitions=normalizeTransitions(template)
  const editablePhases=template.editablePhases
  if(editablePhases!==undefined&&(!Array.isArray(editablePhases)||
    editablePhases.some(value=>!id(value))))fail('SHAPE')
  if(template.guards!==undefined&&!record(template.guards))fail('SHAPE')
  if(template.cancel!==undefined&&typeof template.cancel!=='boolean'&&!record(template.cancel))fail('SHAPE')

  if(event.taskId!==instance.taskId)return reject('BINDING')
  // Once completed or cancelled, every original-task write is closed before
  // any allowedOps, retry, stale callback or template declaration can run.
  if(TERMINAL.has(currentPhase))return reject('CLOSED')
  if(event.expectedRevision!==instance.revision)return reject('STALE')

  const stateMatches=entry=>entry.from==='*'||entry.from===currentState||entry.from===currentPhase
  const declared=transitions.filter(entry=>entry.kind===event.kind&&stateMatches(entry))
  if(event.kind==='edit'){
    const declaredEdits=declared.filter(entry=>entry.kind==='edit')
    let targetState=currentState
    if(declaredEdits.length){
      const entry=declaredEdits[0]
      if(!states.has(entry.to))fail('SHAPE')
      if(states.get(entry.to)!==currentPhase)return reject('PHASE')
      targetState=entry.to
    }else{
      const allowed=(editablePhases??[]).some(value=>value===currentState||value===currentPhase)
      if(!allowed)return reject('UNDECLARED')
    }
    return {
      allowed:true,reason:ALLOWED_REASONS.edit,
      nextPhase:states.get(targetState),expectedRevision
    }
  }
  if(event.kind==='cancel'&&template.cancel===false)return reject('UNDECLARED')
  if(event.kind==='cancel'&&!declared.length){
    const cancel=template.cancel
    const allowed=cancel===true||(record(cancel)&&cancel.allowed===true&&
      (cancel.phases===undefined||(Array.isArray(cancel.phases)&&
        cancel.phases.some(value=>value===currentState||value===currentPhase))))
    if(!allowed)return reject('UNDECLARED')
    return {allowed:true,reason:ALLOWED_REASONS.cancel,nextPhase:'cancelled',expectedRevision}
  }
  if(!declared.length)return reject('UNDECLARED')
  const entry=declared[0]
  if(!states.has(entry.to))fail('SHAPE')
  const targetState=entry.to
  const targetPhase=states.get(targetState)
  const verified=evidenceSet(evidence,event)
  if(event.kind==='cancel'){
    if(targetPhase!=='cancelled')return reject('PHASE')
    return {allowed:true,reason:ALLOWED_REASONS.cancel,nextPhase:'cancelled',expectedRevision}
  }
  const known=KNOWN_PHASE_TRANSITIONS.get(event.kind)
  if(known){
    const from=known[0]==='timeout'?null:known[0]
    const to=known[0]==='timeout'?null:known[1]
    if(event.kind==='timeout'){
      if(!WAITING.has(currentPhase)||targetPhase!=='failedRecoverable')return reject('PHASE')
    }else if(currentPhase!==from||targetPhase!==to)return reject('PHASE')
  }else if(currentPhase!==targetPhase){
    return reject('PHASE')
  }
  if(event.kind==='finish'){
    const required=completionRequired(template)
    if(!required)return reject('EVIDENCE_REQUIRED')
    if(!required.every(item=>verified.has(item)))return reject('EVIDENCE_MISSING')
  }
  if(event.kind==='timeout'){
    const deadline=Number.isSafeInteger(instance.deadlineAt)?instance.deadlineAt:
      Number.isSafeInteger(instance.waitingUntil)?instance.waitingUntil:
      Number.isSafeInteger(instance.waitingSince)&&Number.isSafeInteger(entry.timeoutMs)?
        instance.waitingSince+entry.timeoutMs:undefined
    if(deadline!==undefined&&now<deadline)return reject('TIMEOUT_NOT_DUE')
  }
  if(event.kind==='retry'){
    const policy=retryBudget(template,entry)
    if(!policy)return reject('RETRY_POLICY')
    const used=Number.isSafeInteger(instance.attempts)?instance.attempts:
      Number.isSafeInteger(instance.attempt)?instance.attempt:
      Number.isSafeInteger(instance.retryCount)?instance.retryCount+1:1
    if(policy.maxAttempts!==undefined&&used>=policy.maxAttempts)return reject('RETRY_LIMIT')
    if(policy.maxRetries!==undefined&&used-1>=policy.maxRetries)return reject('RETRY_LIMIT')
    const previousRun=instance.runRef??instance.lastRunRef
    if(event.runRef!==undefined&&previousRun!==undefined&&event.runRef===previousRun)
      return reject('RUN_REUSED')
  }
  if(!guardAllows(entry.guard,template,verified))return reject('GUARD_DENIED')
  return {
    allowed:true,reason:ALLOWED_REASONS[event.kind]??'TRANSITION',
    nextPhase:targetPhase,expectedRevision
  }
}

export {PHASES,TERMINAL,KNOWN_PHASE_TRANSITIONS}
export function templateStates(template){return normalizeStates(template)}
export function templateTransitions(template){return normalizeTransitions(template)}
