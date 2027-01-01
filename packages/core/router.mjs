// Unified logical Task Router for R14.
// Pure, synchronous and side-effect free: no model, tool, persistence or
// authorization inference. All parts are validated and attributed before any
// domain processor may receive its allocated fragment.
const MAX_TEXT=65536
const MAX_BYTES=262144
const MAX_PARTS=64
const MAX_VISIBLE=500
const MAX_DEFINITIONS=500
const OPS=new Set(['answer','continue','resume','update','new','follow','read','relation','replan','unknown'])
const PHASES=new Set(['active','waitingUser','waitingExternal','waitingPrerequisite','failedRecoverable','completed','cancelled'])
const TERMINAL=new Set(['completed','cancelled'])
const TERMINAL_WRITE_OPS=new Set(['continue','resume','update','relation','replan'])
const TARGET_RESOLUTIONS=new Set([
  'EXPLICIT_CURRENT','EXPLICIT_TARGET','MATCHED_TARGET','NO_MATCH',
  'AMBIGUOUS','UNKNOWN','INCOMPATIBLE','NONE'
])

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
function isHigh(code){return code>=0xd800&&code<=0xdbff}
function isLow(code){return code>=0xdc00&&code<=0xdfff}
function cutsSurrogate(text,index){
  if(index<=0||index>=text.length)return false
  return isHigh(text.charCodeAt(index-1))&&isLow(text.charCodeAt(index))
}
function row(key,decision,reason,extra={}){
  const result={key,decision,reason}
  if(extra.target!==undefined)result.target=extra.target
  if(extra.expectedRevision!==undefined)result.expectedRevision=extra.expectedRevision
  if(extra.definitionRef!==undefined)result.definitionRef=extra.definitionRef
  if(extra.patchRef!==undefined)result.patchRef=extra.patchRef
  return result
}

function validateInput(input){
  if(!record(input))fail('SHAPE')
  if(input.v!==1||!id(input.messageId)||!id(input.origin)||typeof input.text!=='string'||
    (input.currentId!==undefined&&!id(input.currentId))||
    !Array.isArray(input.visible)||
    !Array.isArray(input.definitions)||
    input.definitions.some(value=>!id(value))||
    !Array.isArray(input.parts)||!input.parts.length)fail('SHAPE')
  const encoded=new TextEncoder().encode(input.text).length
  if(input.text.length>MAX_TEXT||encoded>MAX_BYTES||input.parts.length>MAX_PARTS||
    input.visible.length>MAX_VISIBLE||input.definitions.length>MAX_DEFINITIONS)fail('LIMIT')
  const definitionSet=new Set()
  for(const value of input.definitions){
    if(definitionSet.has(value))fail('SHAPE')
    definitionSet.add(value)
  }
  const visible=new Map()
  for(const task of input.visible){
    if(!record(task)||!id(task.id)||visible.has(task.id)||
      !Number.isSafeInteger(task.revision)||task.revision<0||
      !PHASES.has(task.phase)||!Array.isArray(task.allowedOps)||
      task.allowedOps.some(op=>!id(op)))fail('SHAPE')
    visible.set(task.id,{
      id:task.id,revision:task.revision,phase:task.phase,
      allowedOps:[...task.allowedOps]
    })
  }
  for(const part of input.parts)validatePartShape(part,input.text)
  return {visible,definitionSet}
}

function validatePartShape(part,text){
  if(!record(part)||!id(part.key)||!OPS.has(part.op)||
    !Array.isArray(part.ids)||part.ids.some(value=>!id(value))||
    new Set(part.ids).size!==part.ids.length||
    !Array.isArray(part.evidenceRefs)||part.evidenceRefs.some(value=>typeof value!=='string')||
    (part.definitionRef!==undefined&&!id(part.definitionRef))||
    (part.patchRef!==undefined&&!id(part.patchRef))||
    (part.targetResolution!==undefined&&!TARGET_RESOLUTIONS.has(part.targetResolution)))fail('SHAPE')
  if(part.actionRef!==undefined){
    if(!id(part.actionRef)||part.span!==undefined||part.op==='unknown')fail('SEGMENT')
  }else{
    if(!Array.isArray(part.span)||part.span.length!==2||
      !Number.isSafeInteger(part.span[0])||!Number.isSafeInteger(part.span[1])||
      part.span[0]<0||part.span[1]>text.length||part.span[0]>=part.span[1])fail('SEGMENT')
    if(cutsSurrogate(text,part.span[0])||cutsSurrogate(text,part.span[1]))fail('SEGMENT')
  }
}

function validateCoverage(text,parts){
  const keys=new Set(),actions=new Set()
  let cursor=0,textParts=0
  for(const part of parts){
    if(keys.has(part.key))fail('SEGMENT')
    keys.add(part.key)
    if(part.actionRef!==undefined){
      if(actions.has(part.actionRef))fail('SEGMENT')
      actions.add(part.actionRef)
      continue
    }
    textParts++
    if(part.span[0]!==cursor)fail('SEGMENT')
    cursor=part.span[1]
  }
  if(cursor!==text.length)fail('SEGMENT')
  if(text.length>0&&!textParts)fail('SEGMENT')
}

// Target resolution semantics (optional targetResolution on Part):
// EXPLICIT_CURRENT: domain/structured evidence explicitly targets currentId.
// EXPLICIT_TARGET / MATCHED_TARGET: part.ids is a resolved target set.
// NO_MATCH / INCOMPATIBLE / UNKNOWN: explicit reference without a usable target.
// AMBIGUOUS: more than one candidate (or explicit ambiguity).
// NONE: operation needs no target (new/answer). Legacy parts omitting the
// field are treated conservatively: only continue or actionRef bindings
// fall back to a compatible current task; mutating ops never do.
function targetFor(part,visible,currentId){
  const resolution=part.targetResolution
  if(resolution==='NO_MATCH'||resolution==='INCOMPATIBLE'||resolution==='UNKNOWN')
    return {reason:'target_unmatched'}
  if(part.ids.length>0){
    if(part.ids.length>1||resolution==='AMBIGUOUS')return {reason:'ambiguous_target'}
    const task=visible.get(part.ids[0])
    if(!task)return {reason:'hidden_target'}
    return {task}
  }
  if(resolution==='AMBIGUOUS')return {reason:'ambiguous_target'}
  if(resolution==='EXPLICIT_CURRENT'||
    (!resolution&&(part.actionRef!==undefined||part.op==='continue'))){
    if(currentId!==undefined&&visible.has(currentId)){
      const task=visible.get(currentId)
      if(task.allowedOps.includes(part.op)||
        (TERMINAL.has(task.phase)&&TERMINAL_WRITE_OPS.has(part.op)))return {task}
    }
    return {reason:'no_target'}
  }
  // Legacy read-only terminal context: allowed only as READ_ONLY downstream,
  // never produces UPDATE_EXISTING/RELATION/REPLAN on an inferred target.
  if(!resolution&&currentId!==undefined&&visible.has(currentId)){
    const task=visible.get(currentId)
    if(TERMINAL.has(task.phase)&&task.allowedOps.includes('read'))return {task}
  }
  return {reason:'no_target'}
}

function routePart(part,{visible,definitions},currentId){
  const op=part.op
  const key=part.key
  if(op==='unknown')return row(key,'CLARIFY','unknown_segment')
  // Any invisible ID in a matching set is an authorization/evidence problem.
  // Return CLARIFY without echoing the ID or target.
  if(part.ids.some(value=>!visible.has(value)))return row(key,'CLARIFY','hidden_target')
  if(op==='answer'){
    if(part.ids.length||part.definitionRef!==undefined||part.patchRef!==undefined)
      return row(key,'CLARIFY','answer_with_target')
    return row(key,'DIRECT_ANSWER','general_answer')
  }
  if(op==='new'){
    if(part.ids.length)return row(key,'CLARIFY','new_with_target')
    if(part.definitionRef===undefined||!definitions.has(part.definitionRef))
      return row(key,'CLARIFY','definition_unavailable')
    return row(key,'NEW_TASK','new_task',{definitionRef:part.definitionRef})
  }
  // All remaining operations need one unique visible target.
  if(part.ids.length===0&&part.definitionRef!==undefined)
    return row(key,'CLARIFY','target_required')
  const targetResult=targetFor(part,visible,currentId)
  if(!targetResult.task)return row(key,'CLARIFY',targetResult.reason)
  const target=targetResult.task
  const terminal=TERMINAL.has(target.phase)
  if(terminal&&TERMINAL_WRITE_OPS.has(op))
    return row(key,'READ_ONLY','terminated_task',{target:target.id,expectedRevision:target.revision})
  if(!target.allowedOps.includes(op))
    return row(key,'CLARIFY','not_allowed')
  if(op==='read')
    return row(key,'READ_ONLY','read_only',{target:target.id,expectedRevision:target.revision})
  if(op==='follow'){
    if(part.definitionRef!==undefined&&!definitions.has(part.definitionRef))
      return row(key,'CLARIFY','definition_unavailable')
    return row(key,'FOLLOW_CARD','follow_card',{
      target:target.id,expectedRevision:target.revision,
      ...(part.definitionRef===undefined?{}:{definitionRef:part.definitionRef}),
      ...(part.patchRef===undefined?{}:{patchRef:part.patchRef})
    })
  }
  if(op==='continue'){
    if(target.id===currentId)
      return row(key,'PASS_THROUGH','current_continue',{target:target.id,expectedRevision:target.revision})
    return row(key,'EXISTING_TASK','existing_task',{target:target.id,expectedRevision:target.revision})
  }
  if(op==='resume')
    return row(key,'EXISTING_TASK','explicit_resume',{target:target.id,expectedRevision:target.revision})
  if(op==='update')
    return row(key,'UPDATE_EXISTING','update_preview',{
      target:target.id,expectedRevision:target.revision,
      ...(part.patchRef===undefined?{}:{patchRef:part.patchRef})
    })
  if(op==='relation')
    return row(key,'UPDATE_RELATION','relation_preview',{
      target:target.id,expectedRevision:target.revision,
      ...(part.patchRef===undefined?{}:{patchRef:part.patchRef})
    })
  if(op==='replan')
    return row(key,'REPLAN_DAG','replan_preview',{
      target:target.id,expectedRevision:target.revision,
      ...(part.patchRef===undefined?{}:{patchRef:part.patchRef})
    })
  return row(key,'CLARIFY','unsupported_operation')
}

export function planRoutes(input){
  const {visible,definitionSet}=validateInput(input)
  validateCoverage(input.text,input.parts)
  const rows=input.parts.map(part=>routePart(part,{
    visible,definitions:definitionSet
  },input.currentId))
  const kind=rows.length===1?rows[0].decision:'MULTI_TASK'
  return {v:1,messageId:input.messageId,kind,rows}
}
