// Long-term Router memory planning for R14.
// Pure, bounded, deterministic and model-free. Host supplies only authorized
// candidates and their dependency closure; this module never writes storage,
// never treats summaries as authoritative task state and never promotes an
// inference or candidate into a fact.
const MAX_RECORDS=10000
const MAX_REFS=2048
const MAX_LIVE=10000
const MAX_QUERY_TEXT=1024
const LAYERS=new Set(['working','episodic','daily','task','semantic','user','experience','index','cache'])
const KINDS=new Set(['fact','explicitPreference','inference','candidate'])
const STATUSES=new Set(['pending','active','disputed','invalid','deleted'])
const PRIORITY_REASONS=Object.freeze([
  'DELETED','INVALID','DISPUTED','PENDING','REVOKED','OUT_OF_SCOPE',
  'STALE_TASK_STATE','INVALID_TIME','EXPIRED','MISSING_SOURCE','SOURCE_REVOKED',
  'MISSING_PARENT','VERSION_MISMATCH','CYCLE','MERGED_SOURCE_INVALID',
  'SUPERSEDES_CYCLE','SUPERSEDED','CONFLICT','SHADOWED_BY_PREFERENCE','SOURCE_INVALID'
])

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const versionish=value=>(typeof value==='string'&&value.trim().length>0&&value.length<=256)||
  (Number.isSafeInteger(value)&&value>=0)
const versionKey=value=>String(value)
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value))

function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
  if(record(value))return '{'+Object.keys(value).sort().map(key=>
    JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}'
  return JSON.stringify(value)
}

// Preserve the existing agent.context.window contract while moving the single
// implementation into core so memory planning can reuse it without a package
// dependency cycle. @kaicreator/de-agent re-exports this exact function.
export function fitHistory({turns,budget,reserved}){
  if(!Array.isArray(turns)||turns.length>2048||![budget,reserved].every(n=>Number.isSafeInteger(n)&&n>=0)||
    turns.some(t=>!t||typeof t.user!=='string'||typeof t.assistant!=='string'||!Number.isSafeInteger(t.cost)||t.cost<=0))
    throw Object.assign(new Error('BAD_BUDGET'),{code:'BAD_BUDGET'})
  if(reserved>budget)throw Object.assign(new Error('CONTEXT_INSUFFICIENT'),{code:'CONTEXT_INSUFFICIENT'})
  let start=turns.length,used=reserved
  while(start>0&&turns[start-1].cost<=budget-used)used+=turns[--start].cost
  return {turns:turns.slice(start).map(({user,assistant,cost})=>({user,assistant,cost})),used,dropped:start}
}

function parseRef(value){
  if(typeof value==='string'){
    const at=value.lastIndexOf('@')
    if(at>0&&at<value.length-1)
      return {id:value.slice(0,at),version:value.slice(at+1),raw:value}
    return {id:value,version:undefined,raw:value}
  }
  if(record(value)){
    const refId=value.id??value.refId??value.ref??value.recordId??
      value.conversationId??value.artifactRef
    if(!id(refId))return null
    const version=value.version===undefined?undefined:value.version
    if(version!==undefined&&!versionish(version))return null
    return {id:refId,version,raw:value}
  }
  return null
}
function parseRevoked(value){
  const parsed=parseRef(value)
  return parsed
}
function revokedMatch(entry,ref){
  if(entry.id!==ref.id)return false
  if(entry.version===undefined||ref.version===undefined)return true
  return versionKey(entry.version)===versionKey(ref.version)
}
function isRevoked(ref,revoked){
  return revoked.some(entry=>revokedMatch(entry,ref))
}
function sourcePresent(ref,sources){
  for(const source of sources){
    if(source.id!==ref.id)continue
    if(source.version===undefined||ref.version===undefined||
      versionKey(source.version)===versionKey(ref.version))return true
  }
  return false
}
function parseQuery(raw){
  if(raw===undefined||raw===null)return {text:'',refs:[],readableScopes:[],sources:null,explicitRefs:new Set(),layers:null}
  if(typeof raw==='string'){
    if(raw.length>MAX_QUERY_TEXT)fail('LIMIT')
    return {text:raw,refs:[],readableScopes:[],sources:null,explicitRefs:new Set(),layers:null}
  }
  if(!record(raw))fail('SHAPE')
  const text=raw.text??''
  if(typeof text!=='string')fail('SHAPE')
  if(text.length>MAX_QUERY_TEXT)fail('LIMIT')
  const refs=raw.refs??[]
  if(!Array.isArray(refs)||refs.some(value=>!id(value)))fail('SHAPE')
  if(refs.length>MAX_REFS)fail('LIMIT')
  const readableScopes=raw.readableScopes??[]
  if(!Array.isArray(readableScopes)||readableScopes.some(value=>!id(value)))fail('SHAPE')
  if(readableScopes.length>MAX_REFS)fail('LIMIT')
  for(const key of ['scope','taskId'])if(raw[key]!==undefined&&!id(raw[key]))fail('SHAPE')
  if(raw.layers!==undefined&&(!Array.isArray(raw.layers)||raw.layers.length===0||
    raw.layers.length>32||raw.layers.some(value=>!id(value))))fail('SHAPE')
  let sources=null
  if(raw.sources!==undefined){
    if(!Array.isArray(raw.sources))fail('SHAPE')
    if(raw.sources.length>MAX_REFS)fail('LIMIT')
    sources=raw.sources.map(value=>{
      const parsed=parseRef(value)
      if(!parsed)fail('SHAPE')
      return parsed
    })
  }
  let layers=raw.layers===undefined?null:new Set(raw.layers)
  return {text,refs,readableScopes,sources,scope:raw.scope,taskId:raw.taskId,layers,
    explicitRefs:new Set(refs)}
}
function normalizeRecord(raw,index){
  if(!record(raw)||!id(raw.id)||!versionish(raw.version)||!id(raw.scope)||
    !id(raw.layer)||!id(raw.key)||!KINDS.has(raw.kind)||!STATUSES.has(raw.status))fail('SHAPE')
  if(raw.subject===undefined||raw.subject===null){
    fail('SHAPE')
  }
  if(typeof raw.subject!=='string'&&!record(raw.subject)&&!Array.isArray(raw.subject))fail('SHAPE')
  if(typeof raw.subject==='string'&&!id(raw.subject))fail('SHAPE')
  if(raw.valueRef===undefined||raw.valueRef===null)fail('SHAPE')
  if(typeof raw.valueRef==='string'&&!id(raw.valueRef))fail('SHAPE')
  if(raw.confidence!==undefined&&(typeof raw.confidence!=='number'||
    !Number.isFinite(raw.confidence)||raw.confidence<0||raw.confidence>1))fail('SHAPE')
  if(raw.cost!==undefined&&(!Number.isSafeInteger(raw.cost)||raw.cost<0))fail('SHAPE')
  if(!Array.isArray(raw.sourceRefs))fail('SHAPE')
  if(raw.sourceRefs.length>256)fail('LIMIT')
  const sourceRefs=[]
  for(const value of raw.sourceRefs){
    const parsed=parseRef(value)
    if(!parsed)fail('SHAPE')
    sourceRefs.push(parsed)
  }
  const parentRefsRaw=raw.parentRefs??[]
  if(!Array.isArray(parentRefsRaw))fail('SHAPE')
  if(parentRefsRaw.length>256)fail('LIMIT')
  const parentRefs=[]
  for(const value of parentRefsRaw){
    const parsed=parseRef(value)
    if(!parsed)fail('SHAPE')
    parentRefs.push(parsed)
  }
  let supersedes=null
  if(raw.supersedes!==undefined){
    supersedes=parseRef(raw.supersedes)
    if(!supersedes)fail('SHAPE')
  }
  if(raw.readableScopes!==undefined&&(!Array.isArray(raw.readableScopes)||
    raw.readableScopes.some(value=>!id(value))))fail('SHAPE')
  for(const key of ['taskId','phase','taskPhase','claim']){
    if(raw[key]!==undefined&&!id(raw[key]))fail('SHAPE')
  }
  if(raw.taskRevision!==undefined&&!Number.isSafeInteger(raw.taskRevision))fail('SHAPE')
  if(raw.observedAt!==undefined&&raw.observedAt!==null&&
    typeof raw.observedAt!=='number'&&typeof raw.observedAt!=='string')fail('SHAPE')
  if(raw.validUntil!==undefined&&raw.validUntil!==null&&
    typeof raw.validUntil!=='number'&&typeof raw.validUntil!=='string')fail('SHAPE')
  const value=Object.hasOwn(raw,'value')?raw.value:raw.valueRef
  try{canonical(value)}catch{fail('SHAPE')}
  if(raw.text!==undefined&&typeof raw.text!=='string')fail('SHAPE')
  if(raw.summary!==undefined&&typeof raw.summary!=='string')fail('SHAPE')
  const subjectKey=typeof raw.subject==='string'?raw.subject:canonical(raw.subject)
  return {
    raw,id:raw.id,version:raw.version,scope:raw.scope,layer:raw.layer,subject:raw.subject,
    subjectKey,key:raw.key,kind:raw.kind,valueRef:raw.valueRef,
    valueKey:canonical(value),sourceRefs,parentRefs,
    observedAt:raw.observedAt??null,validUntil:raw.validUntil??null,
    confidence:raw.confidence??null,status:raw.status,cost:raw.cost??0,
    supersedes,readableScopes:raw.readableScopes??null,
    taskId:raw.taskId??null,taskRevision:raw.taskRevision??null,
    phase:raw.phase??raw.taskPhase??raw.claim??null,
    text:raw.text??raw.summary??'',index
  }
}
function normalizeLive(raw){
  if(raw===undefined)return new Map()
  if(!Array.isArray(raw))fail('SHAPE')
  if(raw.length>MAX_LIVE)fail('LIMIT')
  const map=new Map()
  for(const task of raw){
    if(!record(task))fail('SHAPE')
    const taskId=task.taskId??task.id
    if(!id(taskId)||!Number.isSafeInteger(task.revision)||task.revision<0||!id(task.phase))
      fail('SHAPE')
    if(map.has(taskId))fail('SHAPE')
    map.set(taskId,{taskId,revision:task.revision,phase:task.phase})
  }
  return map
}
function normalizeRevoked(raw){
  if(raw===undefined)return []
  if(!Array.isArray(raw))fail('SHAPE')
  if(raw.length>MAX_REFS)fail('LIMIT')
  return raw.map(value=>{
    const parsed=parseRevoked(value)
    if(!parsed)fail('SHAPE')
    return parsed
  })
}
function searchStrings(recordValue){
  return [
    recordValue.key,recordValue.subjectKey,
    typeof recordValue.valueRef==='string'?recordValue.valueRef:'',
    recordValue.text??'',recordValue.id
  ].map(value=>String(value).toLowerCase())
}
function relevance(recordValue,queryText){
  const text=queryText.trim().toLowerCase()
  if(!text)return 0
  const haystack=searchStrings(recordValue)
  let score=0
  if(haystack.some(value=>value.includes(text)))score+=100
  const tokens=text.match(/[a-z0-9_]+|[\p{Script=Han}]+/gu)??[]
  for(const token of tokens){
    if(haystack.some(value=>value.includes(token)))score+=token.length*5
    else if(token.length>2&&/^\p{Script=Han}+$/u.test(token)){
      for(let i=0;i<token.length-1;i++){
        const bigram=token.slice(i,i+2)
        if(haystack.some(value=>value.includes(bigram)))score+=2
      }
    }
  }
  return score
}
function tierOf(recordValue,query,liveTasks){
  if(query.explicitRefs.has(recordValue.id))return 0
  // Candidate and inference memories are hints only and never outrank solid
  // working/task/preference/event/experience records unless explicitly referenced.
  if(recordValue.kind==='candidate'||recordValue.kind==='inference')return 10
  const taskRef=recordValue.taskId??(recordValue.layer==='task'?recordValue.subjectKey:null)
  if(taskRef&&(recordValue.layer==='task'||recordValue.taskId)&&
    (query.taskId!==undefined&&taskRef===query.taskId||liveTasks.has(taskRef)||
      query.taskId===undefined&&recordValue.layer==='task'))return 1
  if(recordValue.layer==='working')return 1
  if(recordValue.kind==='explicitPreference'||['semantic','user'].includes(recordValue.layer))return 2
  if(['episodic','daily'].includes(recordValue.layer))return 3
  if(recordValue.layer==='experience')return 4
  return 3
}
function compareVersion(a,b){
  if(typeof a==='number'&&typeof b==='number')return a-b
  const as=String(a),bs=String(b)
  if(/^\d+$/.test(as)&&/^\d+$/.test(bs))return Number(as)-Number(bs)
  return as.localeCompare(bs)
}
function chooseRepresentative(members){
  return [...members].sort((a,b)=>{
    const ao=Number.isSafeInteger(a.observedAt)?a.observedAt:-Infinity
    const bo=Number.isSafeInteger(b.observedAt)?b.observedAt:-Infinity
    if(ao!==bo)return bo-ao
    const version=compareVersion(b.version,a.version)
    if(version)return version
    return a.id.localeCompare(b.id)
  })[0]
}

// Deterministic incremental watermark plan for L0→L1→L2 compression. The Host
// persists summary/source edges first and advances its stored watermark only
// after a successful write; rerunning after a partial failure repeats the same
// pending range without duplicating summaries.
export function planCompression({entries,watermark=0,policyVersion='1',maxEntries=100}={}){
  if(!Array.isArray(entries)||entries.length>MAX_RECORDS)throw Object.assign(new TypeError('SHAPE'),{code:'SHAPE'})
  if(!Number.isSafeInteger(watermark)||watermark<0||
    !Number.isSafeInteger(maxEntries)||maxEntries<1||maxEntries>1000||!id(policyVersion))
    throw Object.assign(new TypeError('SHAPE'),{code:'SHAPE'})
  const seen=new Set()
  const normalized=[]
  for(const entry of entries){
    if(!record(entry)||!Number.isSafeInteger(entry.sequence)||entry.sequence<1||
      seen.has(entry.sequence))throw Object.assign(new TypeError('SHAPE'),{code:'SHAPE'})
    seen.add(entry.sequence)
    normalized.push(clone(entry))
  }
  normalized.sort((a,b)=>a.sequence-b.sequence)
  const skipped=normalized.filter(entry=>entry.sequence<=watermark).length
  const pending=normalized.filter(entry=>entry.sequence>watermark).slice(0,maxEntries)
  const nextWatermark=pending.length?pending.at(-1).sequence:watermark
  return {
    policyVersion,watermark,pending,skipped,nextWatermark,
    range:pending.length?{start:pending[0].sequence,end:pending.at(-1).sequence}:null
  }
}

export function planMemory(args){
  if(!record(args))fail('SHAPE')
  const {records,revokedRefs,query,liveTasks,now,budget,reserved,turns}=args
  if(!Array.isArray(records)||!Number.isSafeInteger(now)||now<0||
    !Array.isArray(turns))fail('SHAPE')
  if(records.length>MAX_RECORDS||turns.length>2048)fail('LIMIT')
  if(!Number.isSafeInteger(budget)||budget<0||!Number.isSafeInteger(reserved)||reserved<0)
    fail('BAD_BUDGET')
  if(reserved>budget)fail('CONTEXT_INSUFFICIENT')
  const parsedQuery=parseQuery(query)
  const live=normalizeLive(liveTasks)
  const revoked=normalizeRevoked(revokedRefs)
  const normalizedRecords=records.map((raw,index)=>normalizeRecord(raw,index))
  const byId=new Map()
  for(const item of normalizedRecords){
    if(byId.has(item.id))fail('SHAPE')
    byId.set(item.id,item)
  }
  const invalid=new Map()
  const reverse=new Map()
  const forward=new Map()
  for(const item of normalizedRecords){
    forward.set(item.id,new Set())
    reverse.set(item.id,new Set())
  }
  for(const item of normalizedRecords){
    for(const ref of [...item.parentRefs,...item.sourceRefs]){
      if(byId.has(ref.id)&&ref.id!==item.id){
        forward.get(item.id).add(ref.id)
        reverse.get(ref.id).add(item.id)
      }else if(byId.has(ref.id))forward.get(item.id).add(ref.id)
    }
  }
  function propagateInvalid(){
    const queue=[...invalid.keys()]
    const seen=new Set(queue)
    while(queue.length){
      const sourceId=queue.shift()
      for(const dependent of reverse.get(sourceId)??[]){
        if(!invalid.has(dependent)){
          invalid.set(dependent,'SOURCE_INVALID')
          if(!seen.has(dependent)){seen.add(dependent);queue.push(dependent)}
        }
      }
    }
  }
  // Base validity checks before dependency propagation and consolidation.
  for(const item of normalizedRecords){
    let reason=null
    if(item.status==='deleted')reason='DELETED'
    else if(item.status==='invalid')reason='INVALID'
    else if(item.status==='disputed')reason='DISPUTED'
    else if(item.status==='pending')reason='PENDING'
    if(!reason){
      if(!Number.isSafeInteger(item.observedAt)||item.observedAt<0||item.observedAt>now)
        reason='INVALID_TIME'
      else if(item.validUntil!==null&&(!Number.isSafeInteger(item.validUntil)||item.validUntil<0))
        reason='INVALID_TIME'
      else if(item.validUntil!==null&&now>=item.validUntil)reason='EXPIRED'
    }
    if(!reason&&parsedQuery.scope&&item.scope!==parsedQuery.scope){
      const allowed=parsedQuery.readableScopes.includes(item.scope)&&
        (item.readableScopes===null||item.readableScopes.includes(parsedQuery.scope))&&
        parsedQuery.explicitRefs.has(item.id)
      if(!allowed)reason='OUT_OF_SCOPE'
    }
    if(!reason&&isRevoked({id:item.id,version:item.version},revoked))reason='REVOKED'
    if(!reason&&item.sourceRefs.length===0&&item.parentRefs.length===0)reason='MISSING_SOURCE'
    if(!reason){
      for(const ref of item.parentRefs){
        if(!byId.has(ref.id)){reason='MISSING_PARENT';break}
        const target=byId.get(ref.id)
        if(ref.version!==undefined&&versionKey(ref.version)!==versionKey(target.version)){
          reason='VERSION_MISMATCH';break
        }
      }
    }
    if(!reason){
      for(const ref of item.sourceRefs){
        if(byId.has(ref.id)){
          const target=byId.get(ref.id)
          if(ref.version!==undefined&&versionKey(ref.version)!==versionKey(target.version)){
            reason='VERSION_MISMATCH';break
          }
          continue
        }
        if(isRevoked(ref,revoked)){reason='SOURCE_REVOKED';break}
        if(parsedQuery.sources!==null&&!sourcePresent(ref,parsedQuery.sources)){
          reason='MISSING_SOURCE';break
        }
      }
    }
    if(!reason&&(item.taskId||item.layer==='task')){
      const taskRef=item.taskId??item.subjectKey
      const liveTask=live.get(taskRef)
      if(liveTask){
        if(item.taskRevision!==null&&!sameVersion(item.taskRevision,liveTask.revision))
          reason='STALE_TASK_STATE'
        else if(item.phase!==null&&item.phase!==liveTask.phase)
          reason='STALE_TASK_STATE'
        else if(item.phase===null&&['completed','cancelled'].includes(liveTask.phase)&&
          ['waitingUser','waitingExternal','waitingPrerequisite'].includes(item.raw.claimedPhase))
          reason='STALE_TASK_STATE'
      }
    }
    if(reason)invalid.set(item.id,reason)
  }
  propagateInvalid()
  // Cycle detection in the record dependency graph (iterative DFS colouring).
  const color=new Map()
  const cycleMembers=new Set()
  for(const item of normalizedRecords){
    if(color.has(item.id))continue
    color.set(item.id,1)
    const path=[item.id],pathIndex=new Map([[item.id,0]])
    const stack=[{id:item.id,next:[...forward.get(item.id)??[]],position:0}]
    while(stack.length){
      const frame=stack.at(-1)
      if(frame.position>=frame.next.length){
        color.set(frame.id,2)
        stack.pop()
        path.pop()
        pathIndex.delete(frame.id)
        continue
      }
      const next=frame.next[frame.position++]
      if(next===frame.id){cycleMembers.add(frame.id);continue}
      const state=color.get(next)
      if(state===1){
        const start=pathIndex.get(next)
        if(start!==undefined)for(let index=start;index<path.length;index++)cycleMembers.add(path[index])
        continue
      }
      if(state===undefined){
        color.set(next,1)
        pathIndex.set(next,path.length)
        path.push(next)
        stack.push({id:next,next:[...forward.get(next)??[]],position:0})
      }
    }
  }
  for(const item of normalizedRecords){
    if(cycleMembers.has(item.id)&&!invalid.has(item.id))invalid.set(item.id,'CYCLE')
  }
  propagateInvalid()
  // Explicit corrections: supersedes cycles invalidate; valid new records
  // supersede old versions and propagate through reverse edges (old summaries
  // become unreadable as well).
  const supersedeEdges=new Map()
  for(const item of normalizedRecords){
    if(!item.supersedes)continue
    const target=byId.get(item.supersedes.id)
    if(!target)continue
    if(item.supersedes.version!==undefined&&
      versionKey(item.supersedes.version)!==versionKey(target.version))continue
    if(!supersedeEdges.has(item.id))supersedeEdges.set(item.id,[])
    supersedeEdges.get(item.id).push(target.id)
  }
  const supersedeCycles=new Set()
  {
    const visiting=new Set(),visited=new Set()
    const visit=node=>{
      if(visiting.has(node)){supersedeCycles.add(node);return true}
      if(visited.has(node))return false
      visiting.add(node)
      let cycle=false
      for(const next of supersedeEdges.get(node)??[])if(visit(next))cycle=true
      visiting.delete(node);visited.add(node)
      if(cycle)supersedeCycles.add(node)
      return cycle
    }
    for(const node of supersedeEdges.keys())visit(node)
  }
  for(const item of normalizedRecords){
    if(supersedeCycles.has(item.id)&&!invalid.has(item.id))invalid.set(item.id,'SUPERSEDES_CYCLE')
  }
  propagateInvalid()
  for(const [sourceId,targets] of supersedeEdges){
    if(invalid.has(sourceId))continue
    for(const targetId of targets){
      if(sourceId===targetId)continue
      const target=byId.get(targetId)
      if(target&&!invalid.has(targetId))invalid.set(targetId,'SUPERSEDED')
    }
  }
  propagateInvalid()
  // Conflict isolation: same scope+subject+key+kind with different values.
  const factGroups=new Map()
  for(const item of normalizedRecords){
    if(invalid.has(item.id))continue
    const key=canonical([item.scope,item.subjectKey,item.key,item.kind])
    if(!factGroups.has(key))factGroups.set(key,[])
    factGroups.get(key).push(item)
  }
  let conflictChanged=false
  for(const members of factGroups.values()){
    const values=new Set(members.map(item=>item.valueKey))
    if(values.size>1){
      for(const item of members)if(!invalid.has(item.id)){invalid.set(item.id,'CONFLICT');conflictChanged=true}
    }
  }
  if(conflictChanged)propagateInvalid()
  // Inferences never override an explicit preference for the same subject/key.
  let shadowChanged=false
  const preferenceKeys=new Set()
  for(const item of normalizedRecords){
    if(invalid.has(item.id))continue
    if(item.kind==='explicitPreference')
      preferenceKeys.add(canonical([item.scope,item.subjectKey,item.key]))
  }
  for(const item of normalizedRecords){
    if(invalid.has(item.id))continue
    if(item.kind==='inference'&&
      preferenceKeys.has(canonical([item.scope,item.subjectKey,item.key]))){
      invalid.set(item.id,'SHADOWED_BY_PREFERENCE');shadowChanged=true
    }
  }
  if(shadowChanged)propagateInvalid()
  // Consolidate duplicate verified facts by canonical value. An invalid member
  // of a merged fact isolates the group fail-closed; Host may rebuild from the
  // remaining valid sources and publish a new record.
  const mergeGroups=new Map()
  for(const item of normalizedRecords){
    const key=canonical([item.scope,item.subjectKey,item.key,item.kind,item.valueKey])
    if(!mergeGroups.has(key))mergeGroups.set(key,[])
    mergeGroups.get(key).push(item)
  }
  const mergedIsolation=new Set()
  for(const members of mergeGroups.values()){
    if(members.length<2)continue
    if(members.some(item=>invalid.has(item.id))){
      for(const item of members){
        if(!invalid.has(item.id))mergedIsolation.add(item.id)
      }
    }
  }
  if(mergedIsolation.size){
    for(const idValue of mergedIsolation)invalid.set(idValue,'MERGED_SOURCE_INVALID')
    propagateInvalid()
  }
  const mergedDuplicates=new Map()
  for(const members of mergeGroups.values()){
    if(members.length<2)continue
    const validMembers=members.filter(item=>!invalid.has(item.id))
    if(validMembers.length<2)continue
    const representative=chooseRepresentative(validMembers)
    for(const item of validMembers){
      if(item.id!==representative.id)mergedDuplicates.set(item.id,representative.id)
    }
  }
  // Layer filters affect selection only; source closure remains verified.
  const layerFiltered=new Set()
  if(parsedQuery.layers){
    for(const item of normalizedRecords){
      if(!invalid.has(item.id)&&!parsedQuery.layers.has(item.layer))layerFiltered.add(item.id)
    }
  }
  const eligible=[]
  for(const item of normalizedRecords){
    if(invalid.has(item.id)||layerFiltered.has(item.id))continue
    if(mergedDuplicates.has(item.id))continue
    eligible.push(item)
  }
  eligible.sort((a,b)=>{
    const tier=tierOf(a,parsedQuery,live)-tierOf(b,parsedQuery,live)
    if(tier)return tier
    const rel=relevance(b,parsedQuery.text)-relevance(a,parsedQuery.text)
    if(rel)return rel
    const ao=Number.isSafeInteger(a.observedAt)?a.observedAt:-Infinity
    const bo=Number.isSafeInteger(b.observedAt)?b.observedAt:-Infinity
    if(ao!==bo)return bo-ao
    return a.id.localeCompare(b.id)
  })
  let remaining=budget-reserved
  let selectedCost=0
  const selected=[]
  const budgetOmitted=[]
  for(const item of eligible){
    if(item.cost<=remaining){
      remaining-=item.cost
      selectedCost+=item.cost
      selected.push(item)
    }else budgetOmitted.push(item)
  }
  const fit=fitHistory({turns,budget,reserved:reserved+selectedCost})
  const selectedRefs=selected.map(item=>item.id)
  const invalidRefs=[...invalid.keys()].sort()
  const reasons=[]
  for(const item of selected){
    const mergedRepresentative=mergedDuplicates.size>0&&
      [...mergedDuplicates.values()].includes(item.id)
    const hint=item.kind==='inference'?'SELECTED_HINT_INFERENCE':
      item.kind==='candidate'?'SELECTED_HINT_CANDIDATE':null
    const code=hint??(mergedRepresentative?'SELECTED_MERGED':'SELECTED')
    reasons.push({id:item.id,code})
  }
  for(const idValue of invalidRefs)reasons.push({id:idValue,code:invalid.get(idValue)})
  for(const [idValue,representative] of mergedDuplicates)
    reasons.push({id:idValue,code:'MERGED',mergedInto:representative})
  for(const item of layerFiltered)reasons.push({id:item.id,code:'LAYER_FILTER'})
  for(const item of budgetOmitted)reasons.push({id:item.id,code:'BUDGET'})
  reasons.sort((a,b)=>a.id.localeCompare(b.id)||a.code.localeCompare(b.code))
  const omitted=mergedDuplicates.size+layerFiltered.size+budgetOmitted.length
  return {
    selectedRefs,invalidRefs,turns:fit.turns,used:fit.used,omitted,reasons
  }
}

function sameVersion(a,b){
  return versionKey(a)===versionKey(b)
}
