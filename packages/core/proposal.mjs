// Pure Task Proposal state reducer for R14.
// A proposal is a temporary candidate document. Only an explicit confirmed
// preview emits a createIntent; persistent task creation stays in the Host
// transaction. Historical derivation is whitelist-only and never carries
// authorization, tokens, outbound permission, execution rights or pending
// side effects.
import {validateSchema} from './fields.mjs'
import {canonical} from './graph.mjs'

const MAX_SNAPSHOT=262144
const STATUSES=new Set(['draft','deferred','previewed','consumed','cancelled','expired'])
const EVENT_KINDS=new Set(['edit','defer','resume','preview','confirm','cancel'])
const FORBIDDEN_INHERIT=/(^|[._-])(token|secret|password|credential|authorization|authz|permission|permissions|outbound|execute|execution|approval|approved|grant|granted|capabilities?|actions?|pending|pendingaction|pendingsideeffect)([._-]|$)|token|authorization|permission|outbound|credential|secret|password|apikey|grant/i
const FORBIDDEN_EXACT=new Set(['scope','roles','role','approval','approved','execute','execution','pending','capabilities','capability','actions','action','send','sendpermission'])

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const clone=value=>structuralClone(value)
function structuralClone(value){return value===undefined?undefined:JSON.parse(JSON.stringify(value))}
function normalizedKey(key){return key.toLowerCase().replace(/[^a-z0-9]/g,'')}

export function isForbiddenInheritKey(key){
  if(typeof key!=='string'||!key.trim())return true
  const lower=key.toLowerCase()
  const compact=normalizedKey(key)
  return FORBIDDEN_EXACT.has(compact)||FORBIDDEN_INHERIT.test(lower)||FORBIDDEN_INHERIT.test(compact)
}

function schemaFields(policy,proposal){
  const schema=policy.schema??proposal.schema??policy.template?.schema
  if(schema!==undefined){
    if(!record(schema)||schema.type!=='object'||!record(schema.properties))fail('SCHEMA')
    try{validateSchema(schema,{})}catch{fail('SCHEMA')}
    return {schema,properties:schema.properties}
  }
  if(Array.isArray(policy.fields)){
    const properties={}
    const map={string:'string',number:'number',integer:'integer',boolean:'boolean'}
    for(const f of policy.fields){
      if(!record(f)||!id(f.name)||!map[f.type]||Object.hasOwn(properties,f.name))fail('SCHEMA')
      const prop={type:map[f.type]}
      if(f.required===true)prop.required=true
      if(f.nullable===true)prop.nullable=true
      if(f.min!==undefined)prop.min=f.min
      if(f.max!==undefined)prop.max=f.max
      if(f.enum!==undefined)prop.enum=structuredClone(f.enum)
      if(f.minLength!==undefined)prop.minLength=f.minLength
      if(f.maxLength!==undefined)prop.maxLength=f.maxLength
      properties[f.name]=prop
    }
    const schema={type:'object',properties}
    try{validateSchema(schema,{})}catch{fail('SCHEMA')}
    return {schema,properties}
  }
  return {schema:null,properties:null}
}

function fieldIssues(values,properties){
  if(!properties)return []
  const issues=[]
  const keys=Object.keys(properties)
  for(const name of keys){
    const f=properties[name]
    if(!Object.hasOwn(values,name)){
      if(f.required===true)issues.push({path:name,code:'REQUIRED'})
      continue
    }
    const result=validateSchema({type:'object',properties:{[name]:f}},{[name]:values[name]})
    if(!result.ok)issues.push({path:name+(result.error.path.length>1?'.'+result.error.path.slice(1).join('.'):''),code:result.error.code})
  }
  const extras=Object.keys(values).filter(key=>!Object.hasOwn(properties,key)).sort()
  for(const key of extras)issues.push({path:key,code:'UNKNOWN_FIELD'})
  return issues
}

function fieldValid(fieldSchema,value){
  try{
    const result=validateSchema({type:'object',properties:{value:fieldSchema}},{value})
    return result.ok
  }catch{return false}
}

// Prefill order: user-confirmed value > valid permitted inherited value > template default.
// null, false, 0, '' and missing keys retain their distinctions.
export function prefillValues({schema,user={},inherited={},defaults={},policy={}}={}){
  if(schema===undefined&&policy.schema!==undefined)schema=policy.schema
  if(!record(user)||!record(inherited)||!record(defaults)||!record(policy))fail('SHAPE')
  let properties=null
  if(schema!==undefined){
    if(!record(schema)||schema.type!=='object'||!record(schema.properties))fail('SCHEMA')
    try{validateSchema(schema,{})}catch{fail('SCHEMA')}
    properties=schema.properties
  }
  const allowedInherit=policy.inherit?.allowed??policy.inherit?.fields??policy.inherit?.whitelist??[]
  if(!Array.isArray(allowedInherit)||allowedInherit.some(key=>!id(key)))fail('SHAPE')
  const whitelist=new Set(allowedInherit)
  const values={},fieldSources={},issues=[]
  for(const key of Object.keys(user)){
    if(!id(key))fail('SHAPE')
    values[key]=clone(user[key])
    fieldSources[key]='user'
  }
  for(const key of Object.keys(inherited)){
    if(!id(key))fail('SHAPE')
    if(isForbiddenInheritKey(key)){
      issues.push({path:key,code:'INHERIT_FORBIDDEN'})
      continue
    }
    if(!whitelist.has(key))continue
    if(Object.hasOwn(values,key))continue
    if(properties&&(!Object.hasOwn(properties,key)||!fieldValid(properties[key],inherited[key])))continue
    values[key]=clone(inherited[key])
    fieldSources[key]='inherited'
  }
  for(const key of Object.keys(defaults)){
    if(!id(key))fail('SHAPE')
    if(Object.hasOwn(values,key))continue
    if(properties&&(!Object.hasOwn(properties,key)||!fieldValid(properties[key],defaults[key])))continue
    values[key]=clone(defaults[key])
    fieldSources[key]='default'
  }
  return {values,fieldSources,issues}
}

function validateProposalShape(proposal){
  if(!record(proposal)||!id(proposal.id)||!Number.isSafeInteger(proposal.revision)||proposal.revision<0||
    (typeof proposal.definitionRef!=='string'&&
      !(record(proposal.definitionRef)&&id(proposal.definitionRef.definitionId)&&id(proposal.definitionRef.version)))||
    (typeof proposal.definitionRef==='string'&&!id(proposal.definitionRef))||
    !id(proposal.schemaVersion)||!record(proposal.source)||!id(proposal.source.messageId)||!id(proposal.source.key)||
    !record(proposal.values)||!record(proposal.fieldSources)||
    Object.values(proposal.fieldSources).some(value=>!id(value))||
    !Number.isSafeInteger(proposal.expiresAt)||
    !STATUSES.has(proposal.status)||!id(proposal.contextVersion))fail('SHAPE')
  if(proposal.derivedFrom!==undefined){
    if(!record(proposal.derivedFrom)||!id(proposal.derivedFrom.taskId)||
      !Number.isSafeInteger(proposal.derivedFrom.revision)||proposal.derivedFrom.revision<0||
      (proposal.derivedFrom.fields!==undefined&&(!Array.isArray(proposal.derivedFrom.fields)||
        proposal.derivedFrom.fields.some(field=>!id(field))))||
      (proposal.derivedFrom.values!==undefined&&!record(proposal.derivedFrom.values)))fail('SHAPE')
  }
  if(proposal.receipts!==undefined&&(!Array.isArray(proposal.receipts)||proposal.receipts.length>32))fail('SHAPE')
  if(proposal.review!==undefined&&!record(proposal.review))fail('SHAPE')
  if(proposal.confirmation!==undefined&&!record(proposal.confirmation))fail('SHAPE')
  if(snapshotSize(proposal)>MAX_SNAPSHOT)fail('LIMIT')
}

function validateEventShape(event){
  if(!record(event)||!Number.isSafeInteger(event.expectedRevision)||event.expectedRevision<0||
    !id(event.kind)||!id(event.requestId)||
    (event.patch!==undefined&&!record(event.patch))||
    (event.reviewRef!==undefined&&!id(event.reviewRef))||
    (event.fieldSources!==undefined&&!record(event.fieldSources))||
    (event.fieldSources!==undefined&&Object.values(event.fieldSources).some(value=>!id(value))))fail('SHAPE')
  if(event.patch!==undefined){
    for(const key of Object.keys(event.patch))if(!id(key))fail('SHAPE')
  }
  if(snapshotSize(event)>MAX_SNAPSHOT)fail('LIMIT')
}

function snapshotSize(value){
  try{return canonical(value).length}
  catch(error){return fail(error?.code==='LIMIT'?'LIMIT':'SHAPE')}
}

function fingerprint(event){
  return canonical({
    kind:event.kind,expectedRevision:event.expectedRevision,
    patch:event.patch??null,reviewRef:event.reviewRef??null,
    fieldSources:event.fieldSources??null
  })
}

function withReceipt(next,event,fingerprintValue,issues,createIntent){
  const receipts=Array.isArray(next.receipts)?[...next.receipts]:[]
  receipts.push({
    requestId:event.requestId,fingerprint:fingerprintValue,
    issues:clone(issues)??[],
    ...(createIntent?{createIntent:clone(createIntent)}:{})
  })
  next.receipts=receipts.slice(-32)
}

function inheritIssues(proposal,policy){
  if(proposal.derivedFrom===undefined)return []
  const issues=[]
  const allowed=policy.inherit?.allowed??policy.inherit?.fields??policy.inherit?.whitelist??[]
  if(!Array.isArray(allowed)||allowed.some(key=>!id(key)))fail('SHAPE')
  const whitelist=new Set(allowed)
  for(const key of Object.keys(proposal.fieldSources)){
    if(proposal.fieldSources[key]!=='inherited')continue
    if(isForbiddenInheritKey(key)){
      issues.push({path:'fieldSources.'+key,code:'INHERIT_FORBIDDEN'})
      continue
    }
    if(!whitelist.has(key))issues.push({path:'fieldSources.'+key,code:'INHERIT_NOT_ALLOWED'})
  }
  for(const key of Object.keys(proposal.derivedFrom)){
    if(isForbiddenInheritKey(key))issues.push({path:'derivedFrom.'+key,code:'INHERIT_FORBIDDEN'})
  }
  if(record(proposal.derivedFrom.values)){
    for(const key of Object.keys(proposal.derivedFrom.values)){
      if(isForbiddenInheritKey(key))issues.push({path:'derivedFrom.values.'+key,code:'INHERIT_FORBIDDEN'})
    }
  }
  for(const field of proposal.derivedFrom.fields??[]){
    if(isForbiddenInheritKey(field))issues.push({path:'derivedFrom.fields',code:'INHERIT_FORBIDDEN'})
  }
  // Deduplicate while keeping first deterministic occurrence.
  const seen=new Set()
  return issues.filter(issue=>{
    const key=issue.path+'|'+issue.code
    if(seen.has(key))return false
    seen.add(key)
    return true
  })
}

function buildDiff(proposal,values){
  const baseline=record(proposal.derivedFrom?.values)?proposal.derivedFrom.values:
    (record(proposal.baseValues)?proposal.baseValues:{})
  const keys=[...new Set([...Object.keys(baseline),...Object.keys(values)])].sort()
  const diff=[]
  for(const field of keys){
    const had=Object.hasOwn(baseline,field),has=Object.hasOwn(values,field)
    if(had&&has&&canonical(baseline[field])===canonical(values[field]))continue
    if(!had&&!has)continue
    const entry={field,change:!had?'added':!has?'removed':'changed'}
    if(had)entry.before=clone(baseline[field])
    if(has)entry.after=clone(values[field])
    diff.push(entry)
  }
  return diff
}

export function reduceProposal(args){
  if(!record(args))fail('SHAPE')
  const {proposal,event,now,policy}=args
  if(!record(proposal)||!record(event)||!record(policy)||!Number.isSafeInteger(now)||now<0)fail('SHAPE')
  validateProposalShape(proposal)
  validateEventShape(event)
  const {properties}=schemaFields(policy,proposal)
  const fp=fingerprint(event)
  const existing=Array.isArray(proposal.receipts)
    ? proposal.receipts.find(item=>record(item)&&item.requestId===event.requestId):undefined
  if(existing){
    if(existing.fingerprint!==fp)
      return {next:clone(proposal),issues:[{path:'',code:'REQUEST_CONFLICT'}]}
    return {
      next:clone(proposal),issues:clone(existing.issues??[]),
      ...(existing.createIntent?{createIntent:clone(existing.createIntent)}:{})
    }
  }
  const unchanged=code=>({next:clone(proposal),issues:[{path:'',code}]})
  if(proposal.status==='consumed')return unchanged('ALREADY_CONSUMED')
  if(proposal.status==='cancelled')return unchanged('CANCELLED')
  if(proposal.status==='expired')return unchanged('EXPIRED')
  if(now>=proposal.expiresAt){
    const next=clone(proposal)
    next.status='expired'
    next.revision=proposal.revision+1
    delete next.review
    return {next,issues:[{path:'',code:'EXPIRED'}]}
  }
  if(event.expectedRevision!==proposal.revision)return unchanged('STALE')
  const inherited=inheritIssues(proposal,policy)
  if(inherited.length)return {next:clone(proposal),issues:inherited}

  if(event.kind==='edit'){
    if(event.patch===undefined)fail('SHAPE')
    const patchKeys=Object.keys(event.patch)
    if(!patchKeys.length)return unchanged('EMPTY_PATCH')
    const next=clone(proposal)
    const issues=[]
    const allowedSources=event.fieldSources
    const allowedInherit=policy.inherit?.allowed??policy.inherit?.fields??policy.inherit?.whitelist??[]
    if(!Array.isArray(allowedInherit)||allowedInherit.some(key=>!id(key)))fail('SHAPE')
    for(const key of patchKeys){
      if(properties&&!Object.hasOwn(properties,key)){
        issues.push({path:key,code:'UNKNOWN_FIELD'})
        continue
      }
      const requested=allowedSources&&Object.hasOwn(allowedSources,key)?allowedSources[key]:'user'
      if(!id(requested))fail('SHAPE')
      if(requested==='inherited'){
        if(isForbiddenInheritKey(key)){
          issues.push({path:'fieldSources.'+key,code:'INHERIT_FORBIDDEN'})
          continue
        }
        if(!allowedInherit.includes(key)){
          issues.push({path:'fieldSources.'+key,code:'INHERIT_NOT_ALLOWED'})
          continue
        }
      }
      next.values[key]=clone(event.patch[key])
      next.fieldSources[key]=requested
    }
    next.status='draft'
    delete next.review
    next.revision=proposal.revision+1
    const validation=fieldIssues(next.values,properties)
    const allIssues=[...issues,...validation]
    withReceipt(next,event,fp,allIssues)
    return {next,issues:allIssues}
  }
  if(event.kind==='defer'){
    if(proposal.status==='deferred')return {next:clone(proposal),issues:[]}
    const next=clone(proposal)
    next.status='deferred'
    delete next.review
    next.revision=proposal.revision+1
    withReceipt(next,event,fp,[])
    return {next,issues:[]}
  }
  if(event.kind==='resume'){
    if(proposal.status!=='deferred')return unchanged('DEFERRED_REQUIRED')
    const next=clone(proposal)
    next.status='draft'
    next.revision=proposal.revision+1
    withReceipt(next,event,fp,[])
    return {next,issues:[]}
  }
  if(event.kind==='cancel'){
    const next=clone(proposal)
    next.status='cancelled'
    next.revision=proposal.revision+1
    delete next.review
    withReceipt(next,event,fp,[])
    return {next,issues:[]}
  }
  if(event.kind==='preview'){
    if(proposal.status==='deferred')return unchanged('DEFERRED')
    if(proposal.status!=='draft'&&proposal.status!=='previewed')return unchanged('PREVIEW_STATE')
    const next=clone(proposal)
    const validation=fieldIssues(next.values,properties)
    const revision=proposal.revision+1
    const ref=event.reviewRef??`preview:${proposal.id}:${revision}`
    next.status='previewed'
    next.revision=revision
    next.review={
      ref,revision,
      definitionRef:clone(proposal.definitionRef),
      schemaVersion:proposal.schemaVersion,
      values:clone(proposal.values),
      fieldSources:clone(proposal.fieldSources),
      template:{definitionRef:clone(proposal.definitionRef),schemaVersion:proposal.schemaVersion},
      sources:clone(proposal.fieldSources),
      diff:buildDiff(proposal,proposal.values),
      issues:clone(validation)
    }
    withReceipt(next,event,fp,validation)
    return {next,issues:validation}
  }
  if(event.kind==='confirm'){
    if(proposal.status==='deferred')return unchanged('DEFERRED')
    if(proposal.status!=='previewed'||!record(proposal.review))
      return unchanged('PREVIEW_REQUIRED')
    if(event.reviewRef!==undefined&&event.reviewRef!==proposal.review.ref)
      return unchanged('REVIEW_CHANGED')
    if(proposal.review.revision!==proposal.revision||
      canonical(proposal.review.values)!==canonical(proposal.values)||
      canonical(proposal.review.definitionRef)!==canonical(proposal.definitionRef)||
      proposal.review.schemaVersion!==proposal.schemaVersion||
      canonical(proposal.review.fieldSources)!==canonical(proposal.fieldSources))
      return unchanged('REVIEW_CHANGED')
    const validation=fieldIssues(proposal.values,properties)
    if(validation.length){
      return {next:clone(proposal),issues:[{path:'',code:'INVALID_FIELDS'},...validation]}
    }
    const createIntent={
      proposalId:proposal.id,
      proposalRevision:proposal.revision,
      definitionRef:clone(proposal.definitionRef),
      schemaVersion:proposal.schemaVersion,
      template:{definitionRef:clone(proposal.definitionRef),schemaVersion:proposal.schemaVersion},
      values:clone(proposal.values),
      fieldSources:clone(proposal.fieldSources),
      sources:clone(proposal.fieldSources),
      contextVersion:proposal.contextVersion,
      source:clone(proposal.source),
      reviewRef:proposal.review.ref,
      requestId:event.requestId,
      idempotencyKey:`proposal:${proposal.id}:r${proposal.revision}`,
      ...(proposal.derivedFrom===undefined?{}:{derivedFrom:clone(proposal.derivedFrom)})
    }
    const next=clone(proposal)
    next.status='consumed'
    next.revision=proposal.revision+1
    next.confirmation={requestId:event.requestId,intent:clone(createIntent)}
    withReceipt(next,event,fp,[],createIntent)
    return {next,issues:[],createIntent}
  }
  return unchanged('UNKNOWN_EVENT')
}
