// Reference intent segmentation adapter for R14.
// Generic responsibilities: full-text UTF-16 coverage, deterministic clause
// splitting, structured-action fast path and evidence-checked model candidates.
// Domain vocabulary and positive/negative examples are injected by the caller.
const MAX_TEXT=65536
const MAX_PARTS=64
const MAX_RULES=256
const OPS=new Set(['answer','continue','resume','update','new','follow','read','relation','replan','unknown'])
const PHASE_NAMES=new Set(['active','waitingUser','waitingExternal','waitingPrerequisite','failedRecoverable','completed','cancelled'])
const SENTENCE_END=/[。！？!?；;\n]/
const COMMA=/[，,]/
const CONNECTORS=['另外','同时','然后','接着','顺便','并且','而且','以及','再']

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
function clonePart(part){return structuredClone(part)}

function validateRules(rules){
  if(!Array.isArray(rules)||rules.length>MAX_RULES)fail('SHAPE')
  const ids=new Set()
  for(const rule of rules){
    if(!record(rule)||!id(rule.id)||ids.has(rule.id)||!OPS.has(rule.op)||rule.op==='unknown'||
      !Array.isArray(rule.terms)||!rule.terms.length||rule.terms.some(term=>typeof term!=='string'||!term.trim())||
      (rule.requiredTerms!==undefined&&(!Array.isArray(rule.requiredTerms)||
        rule.requiredTerms.some(term=>typeof term!=='string'||!term.trim())))||
      (rule.negativeTerms!==undefined&&(!Array.isArray(rule.negativeTerms)||
        rule.negativeTerms.some(term=>typeof term!=='string'||!term.trim())))||
      (rule.positiveExamples!==undefined&&(!Array.isArray(rule.positiveExamples)||
        rule.positiveExamples.some(text=>typeof text!=='string'||!text.trim())))||
      (rule.negativeExamples!==undefined&&(!Array.isArray(rule.negativeExamples)||
        rule.negativeExamples.some(text=>typeof text!=='string'||!text.trim())))||
      (rule.definitionRef!==undefined&&!id(rule.definitionRef))||
      (rule.patchRef!==undefined&&!id(rule.patchRef))||!record(rule.target)||
      typeof rule.target.mode!=='string'||
      !['current','taskKind','taskId','definition'].includes(rule.target.mode))fail('SHAPE')
    if(rule.target.mode==='taskKind'&&!id(rule.target.kind))fail('SHAPE')
    if(rule.target.mode==='taskId'&&!id(rule.target.taskId))fail('SHAPE')
    if(rule.target.mode==='definition'&&!id(rule.target.definitionRef))fail('SHAPE')
    ids.add(rule.id)
  }
}

// A rule matches when every required term appears, at least one positive term
// appears and no negative term appears. Returns the strongest single rule or
// an ambiguity marker when two rules have equal evidence.
export function matchRules(text,rules){
  const matches=[]
  for(const rule of rules){
    if(rule.negativeTerms?.some(term=>text.includes(term)))continue
    const terms=rule.terms.filter(term=>text.includes(term))
    if(!terms.length)continue
    const required=rule.requiredTerms??[]
    if(!required.every(term=>text.includes(term)))continue
    const score=(rule.requiredTerms?.length??0)*100+terms.length*10+
      terms.reduce((sum,term)=>sum+term.length,0)
    matches.push({rule,score,terms})
  }
  matches.sort((a,b)=>b.score-a.score||a.rule.id.localeCompare(b.rule.id))
  if(!matches.length)return {match:null,rules:[]}
  if(matches.length>1&&matches[0].score===matches[1].score)
    return {match:null,rules:matches.map(item=>item.rule)}
  return {match:matches[0],rules:[matches[0].rule]}
}

function validateExamples(rules){
  for(const rule of rules){
    for(const text of rule.positiveExamples??[]){
      const result=matchRules(text,rules)
      if(result.match?.rule.id!==rule.id){
        // A positive example may match a stronger sibling only when it does
        // not contradict this rule's own vocabulary; require this rule to at
        // least be the selected rule for its own example.
        fail('SHAPE')
      }
    }
    for(const text of rule.negativeExamples??[]){
      if(matchRules(text,rules).rules.some(item=>item.id===rule.id))fail('SHAPE')
    }
  }
}

function taskKindMatches(task,kind){
  if(task.kind===kind)return true
  if(Array.isArray(task.kinds)&&task.kinds.includes(kind))return true
  return false
}

export const TARGET_RESOLUTIONS=new Set([
  'EXPLICIT_CURRENT','EXPLICIT_TARGET','MATCHED_TARGET','NO_MATCH',
  'AMBIGUOUS','UNKNOWN','INCOMPATIBLE','NONE'
])

function resolveTarget(rule,context){
  const {visible,definitions,currentId}=context
  const target=rule.target
  let ids=[],targetResolution='NONE'
  if(target.mode==='current'){
    if(currentId&&visible.some(task=>task.id===currentId)){
      ids=[currentId];targetResolution='EXPLICIT_CURRENT'
    }else{ids=[];targetResolution='NO_MATCH'}
  }else if(target.mode==='taskKind'){
    ids=visible.filter(task=>taskKindMatches(task,target.kind)).map(task=>task.id)
    targetResolution=ids.length===0?'NO_MATCH':ids.length>1?'AMBIGUOUS':'MATCHED_TARGET'
  }else if(target.mode==='taskId'){
    if(visible.some(task=>task.id===target.taskId)){
      ids=[target.taskId];targetResolution='EXPLICIT_TARGET'
    }else{ids=[];targetResolution='NO_MATCH'}
  }else if(target.mode==='definition'){
    ids=[];targetResolution=rule.op==='new'?'NONE':'NO_MATCH'
  }
  ids=[...new Set(ids)].sort()
  const definitionRef=rule.definitionRef??(target.mode==='definition'?target.definitionRef:undefined)
  const definitionAvailable=definitionRef===undefined||definitions.includes(definitionRef)
  return {ids,definitionRef,definitionAvailable,targetResolution}
}

function sentenceSpans(text){
  const spans=[]
  let start=0
  for(let i=0;i<text.length;i++){
    if(SENTENCE_END.test(text[i])){
      while(i+1<text.length&&SENTENCE_END.test(text[i+1]))i++
      spans.push([start,i+1])
      start=i+1
    }
  }
  if(start<text.length)spans.push([start,text.length])
  return spans.filter(([s,e])=>e>s)
}

function commaClauses(text,start,end){
  const clauses=[]
  let cursor=start
  for(let i=start;i<end;i++){
    if(COMMA.test(text[i])){
      while(i+1<end&&COMMA.test(text[i+1]))i++
      clauses.push([cursor,i+1])
      cursor=i+1
    }
  }
  if(cursor<end)clauses.push([cursor,end])
  return clauses.filter(([s,e])=>e>s)
}

function startsWithConnector(text,index){
  const slice=text.slice(index)
  if(CONNECTORS.some(connector=>slice.startsWith(connector)))return true
  const ascii=/^\s*(?:and then|also|then)\b/i.exec(slice)
  return !!ascii
}

function splitSentence(text,[start,end],rules){
  let clauses=commaClauses(text,start,end)
  // Merge comma clauses that do not introduce a new intent.
  const withMatches=clauses.map(span=>({span,match:matchRules(text.slice(span[0],span[1]),rules)}))
  const merged=[]
  for(const current of withMatches){
    const previous=merged.at(-1)
    if(!previous){merged.push({...current});continue}
    const curText=text.slice(current.span[0],current.span[1])
    const leftRules=previous.match.rules.length
    const rightRules=current.match.rules.length
    const connector=startsWithConnector(curText,0)
    const sameRule=leftRules===1&&rightRules===1&&
      previous.match.match.rule.id===current.match.match.rule.id
    const merge=rightRules===0||(!connector&&sameRule)
    if(merge){
      previous.span=[previous.span[0],current.span[1]]
      previous.match=matchRules(text.slice(previous.span[0],previous.span[1]),rules)
    }else merged.push({...current})
  }
  // Split within a merged clause at a connector that introduces another rule.
  const result=[]
  for(const segment of merged){
    const pieces=splitConnector(text,segment.span,rules)
    result.push(...pieces)
  }
  return result
}

function splitConnector(text,[start,end],rules){
  for(let index=start+1;index<end;index++){
    let connector=false
    for(const word of CONNECTORS)if(text.startsWith(word,index)){connector=true;break}
    const ascii=/^(?:and then|also|then)\b/i.exec(text.slice(index,end))
    if(!connector&&!(ascii&&(index===start||/\s/.test(text[index-1]))))continue
    const leftText=text.slice(start,index)
    const rightText=text.slice(index,end)
    const left=matchRules(leftText,rules)
    const right=matchRules(rightText,rules)
    if(right.match&&(left.match?.rule.id!==right.match.rule.id||left.match===null)){
      const leftPieces=splitConnector(text,[start,index],rules)
      const rightPieces=splitConnector(text,[index,end],rules)
      return [...leftPieces,...rightPieces]
    }
  }
  return [[start,end]]
}

function partForRule(text,span,ruleMatch,context){
  const {match,rules}=ruleMatch
  const [start,end]=span
  if(!match){
    return {
      span:[start,end],op:'unknown',ids:[],evidenceRefs:
        rules.length>1?['ambiguous:'+rules.map(item=>item.id).sort().join('+')]:[]
    }
  }
  const rule=match.rule
  const target=resolveTarget(rule,context)
  return {
    span:[start,end],op:rule.op,ids:target.ids,targetResolution:target.targetResolution,
    ...(target.definitionRef===undefined?{}:{definitionRef:target.definitionRef}),
    ...(rule.patchRef===undefined?{}:{patchRef:rule.patchRef}),
    evidenceRefs:[`rule:${rule.id}`,...match.terms.map(term=>`term:${term}`)]
  }
}

function collectTextParts(text,rules,context){
  const spans=[]
  for(const sentence of sentenceSpans(text)){
    spans.push(...splitSentence(text,sentence,rules))
  }
  // Preserve exact full coverage. Punctuation and connectors remain attached
  // to their segment; no text is trimmed or normalized.
  const parts=[]
  let cursor=0
  for(const span of spans){
    if(span[0]>cursor)fail('SEGMENT')
    if(span[0]<cursor)fail('SEGMENT')
    const [start,end]=span
    const match=matchRules(text.slice(start,end),rules)
    parts.push(partForRule(text,span,match,context))
    cursor=end
  }
  if(cursor!==text.length)fail('SEGMENT')
  return parts
}

function validateAction(action,context){
  if(!record(action)||!id(action.actionRef)||!OPS.has(action.op)||action.op==='unknown')fail('ACTION')
  if(!record(context)||!id(context.actor)||!id(context.conversationId)||!id(context.interactionId))fail('ACTION')
  if(action.actor!==context.actor||action.conversationId!==context.conversationId||
    action.interactionId!==context.interactionId)fail('ACTION')
  if(!Number.isSafeInteger(context.now))fail('ACTION')
  if(!Number.isSafeInteger(action.expiresAt)||context.now>=action.expiresAt)fail('ACTION')
  if(action.allowedOps!==undefined){
    if(!Array.isArray(action.allowedOps)||!action.allowedOps.includes(action.op))fail('ACTION')
  }
  const rawIds=action.ids??(action.target===undefined?[]:[action.target])
  if(!Array.isArray(rawIds)||rawIds.length>32||rawIds.some(value=>!id(value))||
    new Set(rawIds).size!==rawIds.length)fail('ACTION')
  const visible=new Map(context.visible.map(task=>[task.id,task]))
  if(rawIds.some(value=>!visible.has(value)))fail('ACTION')
  if(action.expectedRevision!==undefined){
    if(!Number.isSafeInteger(action.expectedRevision)||action.expectedRevision<0||rawIds.length!==1)fail('ACTION')
    if(visible.get(rawIds[0]).revision!==action.expectedRevision)fail('ACTION')
  }
  if(action.definitionRef!==undefined&&!id(action.definitionRef))fail('ACTION')
  if(action.patchRef!==undefined&&!id(action.patchRef))fail('ACTION')
  const wantsCurrent=action.target==='current'||action.targetMode==='current'||
    action.targetResolution==='EXPLICIT_CURRENT'
  if(wantsCurrent){
    const currentId=context.currentId
    const currentVisible=currentId&&visible.has(currentId)
    return {
      actionRef:action.actionRef,op:action.op,ids:currentVisible?[currentId]:[],
      targetResolution:currentVisible?'EXPLICIT_CURRENT':'NO_MATCH',
      ...(action.definitionRef===undefined?{}:{definitionRef:action.definitionRef}),
      ...(action.patchRef===undefined?{}:{patchRef:action.patchRef}),
      evidenceRefs:[`action:${action.actionRef}`]
    }
  }
  return {
    actionRef:action.actionRef,op:action.op,ids:[...rawIds].sort(),
    targetResolution:rawIds.length>0?'EXPLICIT_TARGET':action.op==='new'?'NONE':'NO_MATCH',
    ...(action.definitionRef===undefined?{}:{definitionRef:action.definitionRef}),
    ...(action.patchRef===undefined?{}:{patchRef:action.patchRef}),
    evidenceRefs:[`action:${action.actionRef}`]
  }
}

function unknownPart(span){
  return {span:[span[0],span[1]],op:'unknown',ids:[],evidenceRefs:[]}
}

function actionSignature(part){
  return JSON.stringify([part.op,part.ids,part.definitionRef??null,part.patchRef??null])
}

function sameSemantics(candidate,rulePart){
  return candidate.op===rulePart.op&&
    candidate.targetResolution===rulePart.targetResolution&&
    candidate.definitionRef===rulePart.definitionRef&&
    candidate.patchRef===rulePart.patchRef&&
    candidate.ids.length===rulePart.ids.length&&
    candidate.ids.every((value,index)=>value===rulePart.ids[index])
}

function modelCandidate(input,model,context){
  if(!model)return null
  let proposal=null
  try{
    if(typeof model==='function')proposal=model(structuredClone(input))
    else if(record(model)&&model.available!==false&&typeof model.propose==='function')
      proposal=model.propose(structuredClone(input))
  }catch{return null}
  if(!proposal||typeof proposal.then==='function')return null
  if(proposal.truncated===true)return null
  const raw=Array.isArray(proposal)?proposal:proposal.parts
  if(!Array.isArray(raw)||raw.length>MAX_PARTS||!raw.length)return null
  const entries=[]
  for(const part of raw){
    if(!record(part)||part.actionRef!==undefined)return null
    if(!Array.isArray(part.span)||part.span.length!==2)return null
    const [start,end]=part.span
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>input.text.length||start>=end)return null
    if(cutsSurrogate(input.text,start)||cutsSurrogate(input.text,end))return null
    if(!OPS.has(part.op))return null
    if(part.ids!==undefined&&(!Array.isArray(part.ids)||part.ids.some(value=>!id(value))||
      new Set(part.ids).size!==part.ids.length))return null
    if(part.evidenceRefs!==undefined&&(!Array.isArray(part.evidenceRefs)||
      part.evidenceRefs.some(value=>typeof value!=='string')))return null
    const slice=input.text.slice(start,end)
    const span=[start,end]
    if(part.op==='unknown'){
      entries.push({status:'claimed_unknown',ruleId:undefined,part:unknownPart(span)})
      continue
    }
    const matchingRules=context.rules.filter(rule=>rule.op===part.op)
    const result=matchRules(slice,matchingRules)
    if(!result.match){
      entries.push({status:'conflict',ruleId:undefined,part:unknownPart(span)})
      continue
    }
    const rule=result.match.rule
    const target=resolveTarget(rule,context)
    if(part.definitionRef!==undefined&&part.definitionRef!==target.definitionRef){
      entries.push({status:'conflict',ruleId:rule.id,part:unknownPart(span)})
      continue
    }
    // Model IDs never create a binding by themselves: only adapter resolved
    // target.ids are emitted, and only when claimed IDs are a subset of that
    // adapter-matched set.
    const claimed=part.ids??[]
    const claimedValid=claimed.every(value=>
      context.visible.some(task=>task.id===value)&&target.ids.includes(value))
    if(!claimedValid){
      entries.push({status:'conflict',ruleId:rule.id,part:unknownPart(span)})
      continue
    }
    entries.push({
      status:'verified',ruleId:rule.id,
      part:{
        span,op:part.op,ids:target.ids,
        ...(target.targetResolution===undefined?{}:{targetResolution:target.targetResolution}),
        ...(target.definitionRef===undefined?{}:{definitionRef:target.definitionRef}),
        ...(rule.patchRef===undefined?{}:{patchRef:rule.patchRef}),
        evidenceRefs:[`rule:${rule.id}`,'model:verified']
      }
    })
  }
  const parts=entries.map(entry=>entry.part)
  // Candidate must itself be complete, ordered and exact.
  try{assertCoverage(input.text,parts.map((part,index)=>({...part,key:`m:${index}`})))}catch{return null}
  return {parts,entries}
}

// Review a verified model candidate against the independent rule baseline by
// UTF-16 interval. Same-interval conflicts isolate only that interval; a
// candidate that crosses rule boundaries, merges independent intents or drops
// known evidence is rejected as a whole, falling back to rule segmentation.
// A refinement is accepted only when every sub-interval has its own verified
// rule evidence, a refinement of a known rule interval still contains a verified
// candidate equivalent to that rule's semantics, and no action is duplicated.
function reviewCandidate(candidate,ruleParts){
  const {entries}=candidate
  const result=[]
  let index=0
  for(let ruleIndex=0;ruleIndex<ruleParts.length;ruleIndex++){
    const rulePart=ruleParts[ruleIndex]
    const [ruleStart,ruleEnd]=rulePart.span
    const group=[]
    let cursor=ruleStart
    while(index<entries.length&&entries[index].part.span[0]<ruleEnd){
      const entry=entries[index]
      const [start,end]=entry.part.span
      if(start!==cursor||end>ruleEnd)return null
      group.push(entry)
      cursor=end
      index++
    }
    if(!group.length||cursor!==ruleEnd)return null
    if(group.length===1){
      const reviewed=reviewSingleInterval(rulePart,group[0])
      if(!reviewed)return null
      result.push(reviewed)
      continue
    }
    if(rulePart.op!=='unknown'&&
      !group.some(entry=>entry.status==='verified'&&sameSemantics(entry.part,rulePart)))return null
    const otherSignatures=new Set()
    for(let other=0;other<ruleParts.length;other++){
      if(other!==ruleIndex&&ruleParts[other].op!=='unknown')
        otherSignatures.add(actionSignature(ruleParts[other]))
    }
    const ruleIds=new Set(),signatures=new Set()
    for(const entry of group){
      if(entry.status!=='verified')return null
      if(ruleIds.has(entry.ruleId))return null
      ruleIds.add(entry.ruleId)
      const signature=actionSignature(entry.part)
      if(signatures.has(signature)||otherSignatures.has(signature))return null
      signatures.add(signature)
      result.push(entry.part)
    }
  }
  if(index!==entries.length)return null
  return result
}

function reviewSingleInterval(rulePart,entry){
  if(rulePart.op==='unknown'){
    if(entry.status==='verified')return unknownPart(rulePart.span)
    return clonePart(rulePart)
  }
  if(entry.status==='claimed_unknown')return null
  if(entry.status==='conflict')return unknownPart(rulePart.span)
  if(!sameSemantics(entry.part,rulePart))return unknownPart(rulePart.span)
  return entry.part
}

function validatePartsShape(parts){
  if(!Array.isArray(parts)||parts.length>MAX_PARTS)fail('LIMIT')
  const keys=new Set(),actions=new Set()
  for(const part of parts){
    if(!record(part)||!id(part.key)||keys.has(part.key)||!OPS.has(part.op)||
      !Array.isArray(part.ids)||part.ids.some(value=>!id(value))||new Set(part.ids).size!==part.ids.length||
      (part.evidenceRefs!==undefined&&(!Array.isArray(part.evidenceRefs)||
        part.evidenceRefs.some(value=>typeof value!=='string')))||
      (part.definitionRef!==undefined&&!id(part.definitionRef))||
      (part.patchRef!==undefined&&!id(part.patchRef))||
      (part.targetResolution!==undefined&&!TARGET_RESOLUTIONS.has(part.targetResolution))||
      (part.actionRef!==undefined&&(part.span!==undefined||part.op==='unknown'||!id(part.actionRef))))fail('SEGMENT')
    keys.add(part.key)
    if(part.actionRef!==undefined){
      if(actions.has(part.actionRef))fail('SEGMENT')
      actions.add(part.actionRef)
    }else{
      if(!Array.isArray(part.span)||part.span.length!==2||
        !Number.isSafeInteger(part.span[0])||!Number.isSafeInteger(part.span[1])||
        part.span[0]>=part.span[1])fail('SEGMENT')
    }
  }
  return keys
}

// Validate structural coverage of text parts. Explicit action parts do not
// occupy text spans. Gaps, overlaps, out-of-order spans, duplicate keys,
// duplicate actionRefs and split surrogate pairs throw SEGMENT.
export function assertCoverage(text,parts){
  if(typeof text!=='string'||text.length>MAX_TEXT)fail('LIMIT')
  const keys=validatePartsShape(parts)
  let cursor=0,textParts=0
  for(const part of parts){
    if(part.actionRef!==undefined)continue
    textParts++
    const [start,end]=part.span
    if(start!==cursor)fail('SEGMENT')
    if(end>text.length||cutsSurrogate(text,start)||cutsSurrogate(text,end))fail('SEGMENT')
    cursor=end
  }
  if(cursor!==text.length)fail('SEGMENT')
  if(text.length>0&&!textParts)fail('SEGMENT')
  return keys
}

// The Host may fill only omitted spans with unknown parts before calling the
// Router. Structural overlaps, disorder, duplicate keys or bad actions still
// throw SEGMENT rather than being silently repaired.
export function fillUnknown(text,parts,messageId){
  if(typeof text!=='string'||text.length>MAX_TEXT)fail('LIMIT')
  if(!id(messageId))fail('SHAPE')
  validatePartsShape(parts)
  let cursor=0
  const used=new Set(parts.map(part=>part.key))
  const output=[]
  for(const part of parts){
    if(part.actionRef!==undefined){output.push(clonePart(part));continue}
    const [start,end]=part.span
    if(end>text.length||start<cursor||cutsSurrogate(text,start)||cutsSurrogate(text,end))fail('SEGMENT')
    if(start>cursor){
      let key=`${messageId}:gap:${cursor}-${start}`
      if(used.has(key))fail('SEGMENT')
      used.add(key)
      output.push({key,span:[cursor,start],op:'unknown',ids:[],evidenceRefs:[]})
    }
    output.push(clonePart(part))
    cursor=end
  }
  if(cursor<text.length){
    let key=`${messageId}:gap:${cursor}-${text.length}`
    if(used.has(key))fail('SEGMENT')
    used.add(key)
    output.push({key,span:[cursor,text.length],op:'unknown',ids:[],evidenceRefs:[]})
  }
  return output
}

function numberKeys(parts,messageId,actionCount){
  let segment=0,action=0
  return parts.map(part=>{
    if(part.actionRef!==undefined){
      const key=`${messageId}:act:${action++}:${part.actionRef}`
      return {key,...clonePart(part)}
    }
    const [start,end]=part.span
    const key=`${messageId}:seg:${segment++}:${start}-${end}`
    return {key,...clonePart(part)}
  }).map(part=>{
    // Keep deterministic order and verify uniqueness during coverage check.
    return part
  })
}

export function segmentMessage(input){
  if(!record(input)||input.v!==1||!id(input.messageId)||
    typeof input.text!=='string'||
    (input.origin!==undefined&&!id(input.origin))||
    (input.currentId!==undefined&&!id(input.currentId))||
    !Array.isArray(input.visible)||input.visible.length>500||
    !Array.isArray(input.definitions)||input.definitions.length>500||
    input.definitions.some(value=>!id(value))||
    !Array.isArray(input.rules))fail('SHAPE')
  if(input.text.length>MAX_TEXT)fail('LIMIT')
  validateRules(input.rules)
  validateExamples(input.rules)
  const visible=[]
  for(const task of input.visible){
    if(!record(task)||!id(task.id)||!Number.isSafeInteger(task.revision)||task.revision<0||
      !PHASE_NAMES.has(task.phase)||
      !Array.isArray(task.allowedOps)||task.allowedOps.some(op=>!id(op)))fail('SHAPE')
    visible.push(structuredClone(task))
  }
  const definitions=[...new Set(input.definitions)]
  const context={messageId:input.messageId,visible,definitions,currentId:input.currentId,rules:input.rules}
  const actionsInput=input.actions??[]
  if(!Array.isArray(actionsInput)||actionsInput.length>MAX_PARTS)fail('SHAPE')
  const actionContext={...(record(input.context)?input.context:{}),visible,definitions,rules:input.rules,currentId:input.currentId}
  const actionParts=actionsInput.map(action=>validateAction(action,actionContext))
  if(new Set(actionParts.map(part=>part.actionRef)).size!==actionParts.length)fail('ACTION')

  const ruleParts=input.text.length>0?collectTextParts(input.text,input.rules,context):[]
  const candidate=modelCandidate({
    v:1,messageId:input.messageId,text:input.text,visible,definitions
  },input.model,context)
  let textParts=ruleParts
  if(candidate&&input.text.length>0){
    const reviewed=reviewCandidate(candidate,ruleParts)
    if(reviewed)textParts=reviewed
  }

  const parts=numberKeys([...actionParts,...textParts],input.messageId)
  if(!parts.length)fail('SEGMENT')
  assertCoverage(input.text,parts)
  return parts
}
