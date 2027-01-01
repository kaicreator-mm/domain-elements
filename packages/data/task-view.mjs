// Task-driven Data assessment for R14.
// Converts declared Task Data Requirements into a projected Task Data View,
// gaps and candidate follow-up proposals. It never collects, fetches, calls a
// network or external service, and never executes a proposal. Raw Data and
// Domain Data remain immutable facts supplied by the Host; multiple tasks can
// project the same underlying fact without copying it.
// Local bounded schema/value validator keeps this package standalone.
function checkSchemaStructure(schema,depth=0){
  if(!record(schema)||depth>12)fail('SCHEMA')
  const allowed={object:['properties'],array:['items','itemKey','maxItems','minItems','unique'],
    number:['min','max','enum'],integer:['min','max','enum'],boolean:['enum'],
    reference:['enum'],string:['enum','minLength','maxLength']}
  if(!allowed[schema.type])fail('SCHEMA')
  for(const key of Object.keys(schema))if(!['type','nullable','required',...allowed[schema.type]].includes(key))
    fail('SCHEMA')
  for(const key of ['nullable','required','unique'])if(key in schema&&typeof schema[key]!=='boolean')fail('SCHEMA')
  for(const key of ['min','max'])if(key in schema&&!Number.isFinite(schema[key]))fail('SCHEMA')
  for(const key of ['minLength','maxLength','maxItems','minItems'])if(key in schema&&
    (!Number.isSafeInteger(schema[key])||schema[key]<0))fail('SCHEMA')
  if('enum' in schema)check(Array.isArray(schema.enum)&&schema.enum.length>0&&
    schema.enum.length<=256&&new Set(schema.enum).size===schema.enum.length,'SCHEMA')
  if(schema.type==='object'){
    if(!record(schema.properties)||Object.keys(schema.properties).length>128)fail('SCHEMA')
    for(const child of Object.values(schema.properties))checkSchemaStructure(child,depth+1)
  }
  if(schema.type==='array'){
    checkSchemaStructure(schema.items,depth+1)
    if('itemKey' in schema&&(!id(schema.itemKey)||schema.items.type!=='object'||
      !Object.hasOwn(schema.items.properties??{},schema.itemKey)))fail('SCHEMA')
  }
}
function schemaValid(schema){try{checkSchemaStructure(schema);return true}catch{return false}}
function valueFits(schema,value,depth=0,budget={left:10000}){
  if(depth>12||--budget.left<0)return false
  if(value===null)return schema.nullable===true
  if(schema.type==='object'){
    if(!record(value))return false
    for(const key of Object.keys(value))
      if(!Object.hasOwn(schema.properties,key))return false
    for(const [key,child] of Object.entries(schema.properties)){
      if(!Object.hasOwn(value,key)){if(child.required===true)return false;continue}
      if(!valueFits(child,value[key],depth+1,budget))return false
    }
    return true
  }
  if(schema.type==='array'){
    if(!Array.isArray(value)||value.length<(schema.minItems??0)||
      value.length>Math.min(1024,schema.maxItems??1024))return false
    if(schema.unique&&new Set(value.map(stableStringify)).size!==value.length)return false
    const seen=new Set()
    for(const item of value){
      if(schema.itemKey){
        if(!record(item)||!id(item[schema.itemKey])||seen.has(item[schema.itemKey]))return false
        seen.add(item[schema.itemKey])
      }
      if(!valueFits(schema.items,item,depth+1,budget))return false
    }
    return true
  }
  const typeOk=schema.type==='integer'?Number.isSafeInteger(value):typeof value===schema.type
  if(!typeOk)return false
  if(typeof value==='string'&&(value.length<(schema.minLength??0)||
    value.length>Math.min(schema.maxLength??65536,65536)))return false
  if(typeof value==='number'&&(!Number.isFinite(value)||value<(schema.min??-Infinity)||
    value>(schema.max??Infinity)))return false
  if(schema.enum&&!schema.enum.includes(value))return false
  return true
}
function validateValue(schema,value){
  if(!schemaValid(schema))return false
  return valueFits(schema,value)
}

const MAX_REQUIREMENTS=256
const MAX_FACTS=10000
const MAX_CONTRACTS=256
const MAX_INVALID_REFS=2048
const MAX_DEPTH=8
const GAP_PRIORITY=['invalid','disputed','unverified','stale']

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const versionish=value=>(typeof value==='string'&&value.trim().length>0&&value.length<=256)||
  (Number.isSafeInteger(value)&&value>=0)
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value))

function stableStringify(value){
  if(Array.isArray(value))return '['+value.map(stableStringify).join(',')+']'
  if(record(value))return '{'+Object.keys(value).sort().map(key=>
    JSON.stringify(key)+':'+stableStringify(value[key])).join(',')+'}'
  return JSON.stringify(value)
}
const same=(a,b)=>stableStringify(a)===stableStringify(b)
const versionKey=value=>String(value)

function parseSourceRef(ref){
  if(typeof ref==='string'){
    const at=ref.lastIndexOf('@')
    if(at>0&&at<ref.length-1)return {id:ref.slice(0,at),version:ref.slice(at+1),raw:ref}
    return {id:ref,version:undefined,raw:ref}
  }
  if(record(ref)){
    const value=ref.id??ref.refId??ref.ref
    if(typeof value!=='string'||!id(value))return null
    if(ref.version===undefined)return {id:value,version:undefined,raw:ref}
    if(!versionish(ref.version))return null
    return {id:value,version:ref.version,raw:ref}
  }
  return null
}

function parseInvalidRef(ref){
  if(typeof ref==='string'){
    const parsed=parseSourceRef(ref)
    return parsed&&{id:parsed.id,version:parsed.version}
  }
  if(record(ref)){
    const value=ref.id??ref.refId??ref.ref
    if(typeof value!=='string'||!id(value))return null
    if(ref.version!==undefined&&!versionish(ref.version))return null
    return {id:value,version:ref.version}
  }
  return null
}

function refRevoked(ref,invalidRefs){
  for(const entry of invalidRefs){
    if(entry.id!==ref.id)continue
    if(entry.version===undefined||ref.version===undefined||versionKey(entry.version)===versionKey(ref.version))return true
  }
  return false
}

function refIdRevoked(idValue,version,invalidRefs){
  return refRevoked({id:idValue,version},invalidRefs)
}

function parseContractRef(value){
  if(typeof value==='string'){
    const at=value.lastIndexOf('@')
    if(at>0&&at<value.length-1)return {id:value.slice(0,at),version:value.slice(at+1)}
    return {id:value,version:undefined}
  }
  if(record(value)){
    const contractId=value.id??value.contractId
    const version=value.version??value.contractVersion
    if(!id(contractId)||(version!==undefined&&!versionish(version)))return null
    return {id:contractId,version}
  }
  return null
}

function normalizeScope(scope){
  if(scope===undefined)return {value:undefined,raw:undefined,record:null}
  if(typeof scope==='string'){
    if(!id(scope))fail('SHAPE')
    return {value:scope,raw:scope,record:null}
  }
  if(!record(scope))fail('SHAPE')
  const value=scope.scope??scope.id??null
  if(value!==null&&!id(value))fail('SHAPE')
  return {value,raw:scope,record:scope}
}

function normalizeContract(raw,index){
  if(!record(raw)||!id(raw.id)||!versionish(raw.version)||!record(raw.schema))fail('SHAPE')
  if(!schemaValid(raw.schema))fail('SHAPE')
  const units=raw.units===undefined?{}:raw.units
  if(!record(units)||Object.values(units).some(value=>typeof value!=='string'||!value.trim()))fail('SHAPE')
  const allowedSources=raw.allowedSources===undefined?['*']:raw.allowedSources
  if(!Array.isArray(allowedSources)||allowedSources.some(entry=>{
    if(typeof entry==='string')return !entry.trim()
    return !record(entry)||!id(entry.id??entry.refId??entry.ref)||
      (entry.version!==undefined&&!versionish(entry.version))
  }))fail('SHAPE')
  const scope=raw.scope
  if(scope!==undefined&&typeof scope!=='string'&&!record(scope))fail('SHAPE')
  const verificationRule=raw.verificationRule===undefined?null:raw.verificationRule
  if(verificationRule!==null&&typeof verificationRule!=='string'&&!record(verificationRule))fail('SHAPE')
  return {
    id:raw.id,version:raw.version,schema:clone(raw.schema),units:clone(units),
    scope:scope===undefined?undefined:(typeof scope==='string'?scope:clone(scope)),
    allowedSources:clone(allowedSources),verificationRule:clone(verificationRule),index
  }
}

function contractVisible(contract,scopeInfo){
  if(contract.scope===undefined)return true
  const wanted=scopeInfo.value
  if(wanted===null||wanted===undefined)return true
  const allowedScopes=scopeInfo.record?.allowedScopes
  if(typeof contract.scope==='string')return contract.scope===wanted||
    (Array.isArray(allowedScopes)&&allowedScopes.includes(contract.scope))
  return contract.scope.scope===wanted||contract.scope.id===wanted
}

function factVisible(fact,scopeInfo){
  if(fact.scope===undefined)return true
  const wanted=scopeInfo.value
  if(wanted===null||wanted===undefined)return true
  const allowedScopes=scopeInfo.record?.allowedScopes
  if(typeof fact.scope==='string')return fact.scope===wanted||
    (Array.isArray(allowedScopes)&&allowedScopes.includes(fact.scope))
  return fact.scope.scope===wanted||fact.scope.id===wanted
}

function normalizeRequirement(raw){
  if(!record(raw)||!id(raw.id))fail('SHAPE')
  const contractRef=parseContractRef(raw.contractRef)
  if(!contractRef)fail('SHAPE')
  const selectors=raw.selectors===undefined?{}:raw.selectors
  if(!record(selectors))fail('SHAPE')
  const fields=raw.fields===undefined?[]:raw.fields
  if(!Array.isArray(fields)||fields.length>128)fail('SHAPE')
  const normalizedFields=[]
  const seenFields=new Set()
  for(const field of fields){
    let name,unit
    if(typeof field==='string')name=field
    else if(record(field)){name=field.name??field.field;unit=field.unit}
    else fail('SHAPE')
    if(!id(name)||seenFields.has(name))fail('SHAPE')
    if(unit!==undefined&&typeof unit!=='string'||unit==='')fail('SHAPE')
    seenFields.add(name)
    normalizedFields.push(unit===undefined?name:{name,unit})
  }
  const maxAgeMs=raw.maxAgeMs
  if(maxAgeMs!==undefined&&maxAgeMs!==null&&(!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0))fail('SHAPE')
  if(raw.required!==undefined&&typeof raw.required!=='boolean')fail('SHAPE')
  const version=raw.version??1
  if(!versionish(version))fail('SHAPE')
  const onGap=raw.onGap
  if(onGap!==undefined&&typeof onGap!=='string'&&!record(onGap))fail('SHAPE')
  const verificationPolicy=raw.verificationPolicy
  if(verificationPolicy!==undefined&&typeof verificationPolicy!=='string'&&
    typeof verificationPolicy!=='boolean'&&!record(verificationPolicy))fail('SHAPE')
  const units=raw.units
  if(units!==undefined&&(!record(units)||
    Object.values(units).some(value=>typeof value!=='string'||!value.trim())))fail('SHAPE')
  return {
    id:raw.id,contractRef,selectors:clone(selectors),
    fields:normalizedFields,required:raw.required!==false,
    maxAgeMs:maxAgeMs??undefined,verificationPolicy:clone(verificationPolicy),
    onGap:clone(onGap),version,units:units===undefined?undefined:clone(units)
  }
}

function normalizeFact(raw,index){
  if(!record(raw)||!id(raw.id)||!versionish(raw.version)||!Array.isArray(raw.sourceRefs))fail('SHAPE')
  const sourceRefs=[]
  for(const ref of raw.sourceRefs){
    const parsed=parseSourceRef(ref)
    if(!parsed)fail('SHAPE')
    sourceRefs.push({...parsed,raw:clone(ref)})
  }
  const value=raw.value
  try{stableStringify(value)}catch{fail('SHAPE')}
  if(raw.supersedes!==undefined&&typeof raw.supersedes!=='string'&&!record(raw.supersedes))fail('SHAPE')
  if(raw.selectors!==undefined&&!record(raw.selectors))fail('SHAPE')
  if(raw.keys!==undefined&&!record(raw.keys))fail('SHAPE')
  const contractRef=raw.contractRef??raw.contract??raw.contractId
  let parsedContract=null
  if(contractRef!==undefined){
    parsedContract=parseContractRef(contractRef)
    if(!parsedContract)fail('SHAPE')
  }
  return {
    id:raw.id,version:raw.version,value:clone(value),
    observedAt:raw.observedAt===undefined?null:clone(raw.observedAt),
    verifiedAt:raw.verifiedAt===undefined?null:clone(raw.verifiedAt),
    validUntil:raw.validUntil===undefined?null:clone(raw.validUntil),
    sourceRefs,verification:clone(raw.verification),approved:raw.approved===true,
    scope:raw.scope,contractRef:parsedContract,supersedes:raw.supersedes===undefined?null:clone(raw.supersedes),
    selectors:raw.selectors===undefined?null:clone(raw.selectors),
    keys:raw.keys===undefined?null:clone(raw.keys),index
  }
}

function normalizeInvalidRefs(raw){
  if(raw===undefined)return []
  if(!Array.isArray(raw))fail('SHAPE')
  if(raw.length>MAX_INVALID_REFS)fail('LIMIT')
  const normalized=[]
  for(const ref of raw){
    const parsed=parseInvalidRef(ref)
    if(!parsed)fail('SHAPE')
    normalized.push(parsed)
  }
  return normalized
}

function sourceAllowed(ref,allowedSources){
  for(const entry of allowedSources){
    if(typeof entry==='string'){
      if(entry==='*')return true
      if(entry.endsWith('*')&&ref.id.startsWith(entry.slice(0,-1)))return true
      if(ref.id===entry)return true
    }else if(record(entry)){
      const targetId=entry.id??entry.refId??entry.ref
      if(ref.id!==targetId)continue
      if(entry.version===undefined||ref.version===undefined||versionKey(entry.version)===versionKey(ref.version))return true
    }
  }
  return false
}

function factMatchesContract(fact,contract){
  if(fact.contractRef){
    if(fact.contractRef.id!==contract.id)return false
    if(fact.contractRef.version!==undefined&&versionKey(fact.contractRef.version)!==versionKey(contract.version))return false
    return true
  }
  // Facts may omit contractRef when they are shared by a single contract shape.
  return validateValue(contract.schema,fact.value)
}

function selectorValue(fact,key){
  if(record(fact.value)&&Object.hasOwn(fact.value,key))return {found:true,value:fact.value[key]}
  if(record(fact.selectors)&&Object.hasOwn(fact.selectors,key))return {found:true,value:fact.selectors[key]}
  if(record(fact.keys)&&Object.hasOwn(fact.keys,key))return {found:true,value:fact.keys[key]}
  return {found:false}
}

function matchesSelectors(fact,selectors){
  for(const [key,expected] of Object.entries(selectors)){
    const actual=selectorValue(fact,key)
    if(!actual.found)return false
    if(Array.isArray(expected)){
      if(!expected.some(candidate=>same(candidate,actual.value)))return false
    }else if(!same(expected,actual.value))return false
  }
  return true
}

function verificationRequirement(requirement,contract){
  const policy=requirement.verificationPolicy
  let required=true,methods=null,ruleRef=null,requireVerifiedAt=false
  if(policy===false||policy==='none'||policy==='optional')required=false
  else if(typeof policy==='string'){
    required=true
    if(policy!=='required'&&policy!=='verified'&&policy!=='domain')ruleRef=policy
  }else if(record(policy)){
    required=policy.required!==false
    methods=policy.methods??policy.allowedMethods??null
    ruleRef=policy.ruleRef??policy.rule??null
    requireVerifiedAt=policy.requireVerifiedAt===true||policy.requireTime===true||
      policy.timeRequired===true
  }
  if(methods!==null){
    if(!Array.isArray(methods)||methods.some(method=>!id(method)))fail('SHAPE')
  }
  if(ruleRef!==null&&(typeof ruleRef!=='string'||!ruleRef.trim()))fail('SHAPE')
  const contractRule=contract.verificationRule
  const contractRuleRef=typeof contractRule==='string'?contractRule:
    record(contractRule)?(contractRule.id??contractRule.ref??contractRule.rule??null):null
  const expectedRule=ruleRef??contractRuleRef??null
  if(expectedRule!==null&&(typeof expectedRule!=='string'||!expectedRule.trim()))fail('SHAPE')
  const contractRequireTime=record(contractRule)&&(
    contractRule.requireVerifiedAt===true||contractRule.requireTime===true||
    contractRule.requiresVerifiedAt===true)
  return {
    required,methods,expectedRule,
    requireVerifiedAt:requireVerifiedAt||contractRequireTime
  }
}

// Verification time is independent from observation/freshness time. Any
// provided timestamp must be a non-negative safe integer in [observedAt, now];
// rules that require time evidence reject missing verifiedAt. Facts observed
// later than the claimed verification cannot be verified retroactively.
function verificationTimeState(fact,policy,now){
  const status=record(fact.verification)?fact.verification:null
  const candidates=[]
  if(fact.verifiedAt!==null&&fact.verifiedAt!==undefined)candidates.push(fact.verifiedAt)
  if(status&&status.verifiedAt!==null&&status.verifiedAt!==undefined)
    candidates.push(status.verifiedAt)
  const observedAt=Number.isSafeInteger(fact.observedAt)&&fact.observedAt>=0?fact.observedAt:null
  for(const value of candidates){
    if(!Number.isSafeInteger(value)||value<0||value>now)return {invalid:true}
    if(observedAt!==null&&value<observedAt)return {invalid:true}
  }
  if(status){
    const refVersion=status.factVersion??status.version
    if(refVersion!==undefined&&refVersion!==null&&
      versionKey(refVersion)!==versionKey(fact.version))return {invalid:true}
  }
  const effective=fact.verifiedAt??status?.verifiedAt??null
  if(policy.requireVerifiedAt&&effective===null)return {missing:true}
  return {invalid:false,missing:false}
}

function verificationState(fact,requirement,contract,now){
  const status=fact.verification
  let verified=false,explicit=null,method=null,ruleRef=null,approved=fact.approved
  if(typeof status==='string'){
    if(['disputed'].includes(status))explicit='disputed'
    else if(['rejected','invalid','failed'].includes(status))explicit='invalid'
    else if(['verified','approved'].includes(status))verified=true
    else if(['unverified','pending','rejected_unverified'].includes(status))verified=false
  }else if(record(status)){
    if(status.status==='disputed')explicit='disputed'
    else if(['rejected','invalid','failed'].includes(status.status))explicit='invalid'
    else if(status.verified===true||status.status==='verified'||status.status==='approved')verified=true
    else if(status.status==='unverified'||status.status==='pending'||status.verified===false)verified=false
    method=status.method??null
    ruleRef=status.ruleRef??status.rule??null
    if(status.approved===true||status.status==='approved')approved=true
  }else if(status===undefined){
    if(Number.isSafeInteger(fact.verifiedAt))verified=true
  }else if(status===true)verified=true
  else if(status===false)verified=false
  if(explicit)return {explicit,approved}
  const policy=verificationRequirement(requirement,contract)
  const time=verificationTimeState(fact,policy,now)
  if(time.invalid)return {unverified:true,detail:'VERIFICATION_TIME',approved}
  if(!policy.required)return {ready:true,approved,method,ruleRef,verified}
  if(!verified)return {unverified:true,detail:'VERIFICATION',approved}
  if(time.missing)return {unverified:true,detail:'VERIFICATION_TIME_REQUIRED',approved}
  if(policy.methods&&!policy.methods.includes(method))
    return {unverified:true,detail:'VERIFICATION_METHOD',approved}
  // An expected verification rule always requires matching ruleRef evidence;
  // matching method or approved=true alone cannot substitute for ruleRef.
  if(policy.expectedRule!==null){
    if(ruleRef===null||ruleRef===undefined||!same(ruleRef,policy.expectedRule))
      return {unverified:true,detail:'VERIFICATION_RULE_REF',approved}
  }
  return {ready:true,approved,method,ruleRef,verified}
}

function freshness(fact,requirement,now){
  if(!Number.isSafeInteger(fact.observedAt)||fact.observedAt<0||fact.observedAt>now)
    return false
  if(fact.validUntil!==null&&(!Number.isSafeInteger(fact.validUntil)||now>=fact.validUntil))
    return false
  if(requirement.maxAgeMs!==undefined&&now-fact.observedAt>=requirement.maxAgeMs)return false
  return true
}

function fieldNames(requirement,contract){
  if(requirement.fields.length)return requirement.fields.map(field=>
    typeof field==='string'?{name:field,unit:undefined}:field)
  const properties=contract.schema.properties??{}
  return Object.keys(properties).sort().map(name=>({name,unit:undefined}))
}

function projectFact(fact,fields){
  if(!record(fact.value))return null
  const projected={}
  for(const {name} of fields){
    if(!Object.hasOwn(fact.value,name))return null
    projected[name]=clone(fact.value[name])
  }
  return projected
}

function normalizeSourceRefs(refs){
  const unique=new Map()
  for(const ref of refs){
    const key=stableStringify({id:ref.id,version:ref.version??null})
    if(!unique.has(key))unique.set(key,clone(ref.raw))
  }
  return [...unique.values()].sort((a,b)=>stableStringify(a).localeCompare(stableStringify(b)))
}

function sourceVersions(refs){
  const entries=[...new Set(refs.map(ref=>stableStringify({id:ref.id,version:ref.version??null})))]
  return entries.sort().map(key=>JSON.parse(key))
}

function evaluateCandidate(fact,requirement,contract,invalidRefs,now){
  if(!fact.sourceRefs.length)return {status:'invalid',detail:'MISSING_SOURCE'}
  for(const ref of fact.sourceRefs){
    if(refRevoked(ref,invalidRefs))return {status:'invalid',detail:'SOURCE_REVOKED'}
    if(!sourceAllowed(ref,contract.allowedSources))return {status:'invalid',detail:'SOURCE_NOT_ALLOWED'}
  }
  if(refIdRevoked(fact.id,fact.version,invalidRefs))
    return {status:'invalid',detail:'FACT_REVOKED'}
  if(!validateValue(contract.schema,fact.value))
    return {status:'invalid',detail:'SCHEMA'}
  const verification=verificationState(fact,requirement,contract,now)
  if(verification.explicit==='invalid')return {status:'invalid',detail:'VERIFICATION'}
  if(verification.explicit==='disputed')return {status:'disputed',detail:'VERIFICATION'}
  if(!freshness(fact,requirement,now))return {status:'stale',detail:'FRESHNESS'}
  if(verification.unverified)
    return {status:'unverified',detail:verification.detail??'VERIFICATION'}
  return {status:'ready',approved:verification.approved}
}

function normalizeSupersedesTarget(fact,candidates){
  if(!fact.supersedes)return null
  const target=fact.supersedes
  const idValue=typeof target==='string'?target:target.id??target.factId
  const version=record(target)?target.version:undefined
  for(const candidate of candidates){
    if(candidate.id!==idValue)continue
    if(version!==undefined&&versionKey(candidate.version)!==versionKey(version))continue
    return candidate
  }
  return null
}

function compareVersion(a,b){
  if(typeof a==='number'&&typeof b==='number')return a-b
  const as=String(a),bs=String(b)
  if(/^\d+$/.test(as)&&/^\d+$/.test(bs))return Number(as)-Number(bs)
  return as.localeCompare(bs)
}
function newerFact(a,b){
  const ao=Number.isSafeInteger(a.fact.observedAt)?a.fact.observedAt:-Infinity
  const bo=Number.isSafeInteger(b.fact.observedAt)?b.fact.observedAt:-Infinity
  if(ao!==bo)return bo-ao
  const version=compareVersion(b.fact.version,a.fact.version)
  if(version)return version
  return a.fact.id.localeCompare(b.fact.id)
}

function parseGapPolicy(requirement){
  const onGap=requirement.onGap
  if(onGap===undefined||onGap===null)return {action:'wait',templateRef:null,dependsOn:[]}
  if(typeof onGap==='string')return {action:onGap,templateRef:null,dependsOn:[]}
  const action=onGap.action??onGap.kind??onGap.type??'wait'
  if(typeof action!=='string'||!action.trim())fail('SHAPE')
  const templateRef=onGap.templateRef??onGap.definitionRef??null
  if(templateRef!==null&&!id(templateRef))fail('SHAPE')
  const dependsOn=onGap.dependsOn??[]
  const list=Array.isArray(dependsOn)?dependsOn:[dependsOn]
  if(list.some(value=>typeof value!=='string'||!value.trim()))fail('SHAPE')
  return {action,templateRef,dependsOn:[...list]}
}

function requirementContractId(requirement){return requirement.contractRef.id}

function gapDependencyBad(requirementId,edges){
  const visiting=new Set(),visited=new Map()
  function visit(node,depth){
    if(visiting.has(node))return true
    if(depth>MAX_DEPTH)return true
    if(visited.has(node))return visited.get(node)
    visiting.add(node)
    let bad=false
    for(const next of edges.get(node)??[]){
      if(visit(next,depth+1)){bad=true;break}
    }
    visiting.delete(node)
    visited.set(node,bad)
    return bad
  }
  return visit(requirementId,0)
}

function gapDedupeKey(scopeInfo,contract,requirement,selectors,reason){
  let scopeValue=scopeInfo.raw??null
  if(scopeInfo.record){
    const {existingProposals,existingWork,...rest}=scopeInfo.record
    void existingProposals;void existingWork
    scopeValue=rest
  }
  return stableStringify({scope:scopeValue,contract:[contract.id,contract.version],
    selectors,reason})
}

export function assessData(args){
  if(!record(args))fail('SHAPE')
  const {requirements,contracts,facts,invalidRefs,now,scope}=args
  if(!Number.isSafeInteger(now)||now<0||!Array.isArray(requirements)||!Array.isArray(facts))fail('SHAPE')
  if(requirements.length>MAX_REQUIREMENTS||facts.length>MAX_FACTS)fail('LIMIT')
  if(contracts!==undefined&&!Array.isArray(contracts)&&!record(contracts))fail('SHAPE')
  const scopeInfo=normalizeScope(scope)
  const contractList=[]
  if(Array.isArray(contracts)){
    if(contracts.length>MAX_CONTRACTS)fail('LIMIT')
    for(const raw of contracts)contractList.push(normalizeContract(raw,contractList.length))
  }else if(record(contracts)){
    if(Object.keys(contracts).length>MAX_CONTRACTS)fail('LIMIT')
    for(const [key,raw] of Object.entries(contracts)){
      if(contractList.length>=MAX_CONTRACTS)fail('LIMIT')
      if(!record(raw)||raw.id!==key)fail('SHAPE')
      contractList.push(normalizeContract(raw,contractList.length))
    }
  }
  const visibleContracts=contractList.filter(contract=>contractVisible(contract,scopeInfo))
  const factList=facts.map(normalizeFact).filter(fact=>factVisible(fact,scopeInfo))
  const factMap=new Map()
  for(const fact of factList){
    const key=stableStringify([fact.id,fact.version])
    if(factMap.has(key))fail('SHAPE')
    factMap.set(key,fact)
  }
  const normalizedInvalid=normalizeInvalidRefs(invalidRefs)
  const normalizedRequirements=requirements.map(normalizeRequirement)
  if(new Set(normalizedRequirements.map(req=>req.id)).size!==normalizedRequirements.length)fail('SHAPE')

  const requirementResults=[]
  for(const requirement of normalizedRequirements){
    const requestedFields=requirement.fields
    const contractCandidates=visibleContracts.filter(contract=>contract.id===requirement.contractRef.id)
    let contract=null
    if(requirement.contractRef.version!==undefined){
      contract=contractCandidates.find(item=>versionKey(item.version)===versionKey(requirement.contractRef.version))??null
    }else if(contractCandidates.length===1){
      contract=contractCandidates[0]
    }else if(contractCandidates.length>1){
      contract=contractCandidates.toSorted((a,b)=>compareVersion(b.version,a.version))[0]??null
    }
    if(!contract){
      requirementResults.push({requirement,gap:{reason:'missing',sourceRefs:[],detail:'CONTRACT'}})
      continue
    }
    const fields=fieldNames(requirement,contract)
    // Requested fields must exist in the published contract schema.
    const properties=contract.schema.properties??{}
    const missingSchemaField=fields.some(field=>!Object.hasOwn(properties,field.name))
    if(missingSchemaField){
      requirementResults.push({requirement,contract,gap:{reason:'invalid',sourceRefs:[],detail:'FIELD_CONTRACT'}})
      continue
    }
    const unitsMismatch=requirement.units!==undefined&&Object.entries(requirement.units).some(
      ([field,unit])=>!Object.hasOwn(contract.units,field)||contract.units[field]!==unit)
    if(unitsMismatch){
      requirementResults.push({requirement,contract,gap:{reason:'invalid',sourceRefs:[],detail:'UNITS'}})
      continue
    }
    if(fields.some(field=>field.unit!==undefined&&contract.units[field.name]!==field.unit)){
      requirementResults.push({requirement,contract,gap:{reason:'invalid',sourceRefs:[],detail:'UNITS'}})
      continue
    }
    const candidates=factList.filter(fact=>
      factMatchesContract(fact,contract)&&matchesSelectors(fact,requirement.selectors))
    if(!candidates.length){
      requirementResults.push({requirement,contract,gap:{reason:'missing',sourceRefs:[],detail:'NO_FACT'}})
      continue
    }
    const evaluated=candidates.map(fact=>{
      const evaluation=evaluateCandidate(fact,requirement,contract,normalizedInvalid,now)
      const projected=evaluation.status==='ready'||evaluation.status==='unverified'||evaluation.status==='stale'
        ?projectFact(fact,fields):null
      if(evaluation.status==='ready'&&!projected)
        return {fact,evaluation:{status:'invalid',detail:'FIELD_MISSING'},projected:null}
      if(projected)
        evaluation.projected=projected
      return {fact,evaluation,projected}
    })
    // A ready approved fact or an explicit ready supersedes edge isolates older
    // history from the recommendation; otherwise differing ready values dispute.
    const superseded=new Set()
    for(const item of evaluated){
      if(item.evaluation.status!=='ready')continue
      const target=normalizeSupersedesTarget(item.fact,evaluated.map(entry=>entry.fact))
      if(target&&target!==item.fact)superseded.add(stableStringify([target.id,target.version]))
    }
    const active=evaluated.filter(item=>!superseded.has(stableStringify([item.fact.id,item.fact.version])))
    const ready=active.filter(item=>item.evaluation.status==='ready')
    const explicitDisputed=active.some(item=>item.evaluation.status==='disputed')
    const approved=ready.filter(item=>item.evaluation.approved)
    let selected=null,gapReason=null
    if(approved.length){
      const approvalValues=new Map()
      for(const item of approved){
        const key=stableStringify(item.projected)
        if(!approvalValues.has(key))approvalValues.set(key,[])
        approvalValues.get(key).push(item)
      }
      if(approvalValues.size===1){
        const group=[...approvalValues.values()][0]
        selected=group.toSorted(newerFact)[0]
      }else gapReason='disputed'
    }else if(ready.length){
      const values=new Map()
      for(const item of ready){
        const key=stableStringify(item.projected)
        if(!values.has(key))values.set(key,[])
        values.get(key).push(item)
      }
      if(values.size===1&&!explicitDisputed){
        selected=[...values.values()][0].toSorted(newerFact)[0]
      }else gapReason='disputed'
    }else{
      gapReason=GAP_PRIORITY.find(reason=>active.some(item=>item.evaluation.status===reason))??'missing'
    }
    if(selected){
      const sourceRefs=normalizeSourceRefs(selected.fact.sourceRefs)
      requirementResults.push({
        requirement,contract,fields,
        selected:{
          requirementId:requirement.id,requirementVersion:requirement.version,
          contractRef:{id:contract.id,version:contract.version},
          fields:selected.projected,
          factRef:{id:selected.fact.id,version:selected.fact.version},
          sourceRefs,
          sourceVersions:sourceVersions(selected.fact.sourceRefs),
          observedAt:selected.fact.observedAt,verifiedAt:selected.fact.verifiedAt,
          validUntil:selected.fact.validUntil,
          units:clone(contract.units)
        }
      })
      continue
    }
    const relevant=active.filter(item=>item.evaluation.status!==undefined)
    const gapSourceRefs=normalizeSourceRefs(relevant.flatMap(item=>item.fact.sourceRefs))
    requirementResults.push({
      requirement,contract,gap:{
        reason:gapReason??'missing',
        sourceRefs:gapSourceRefs,
        detail:gapReason==='disputed'?'CONFLICT':(gapReason??'missing').toUpperCase()
      }
    })
  }

  // Resolve gap policies, dependency cycles and deduplication before emitting proposals.
  const gapPolicies=new Map()
  for(const result of requirementResults){
    if(!result.gap)continue
    gapPolicies.set(result.requirement.id,parseGapPolicy(result.requirement))
  }
  const edges=new Map()
  for(const requirement of normalizedRequirements){
    const policy=gapPolicies.get(requirement.id)
    if(!policy)continue
    const targets=new Set()
    for(const dependency of policy.dependsOn){
      if(dependency===requirement.id||
        (policy.templateRef&&dependency===policy.templateRef)||
        dependency===requirementContractId(requirement))targets.add(requirement.id)
      for(const other of normalizedRequirements){
        if(other.id===requirement.id)continue
        const otherPolicy=gapPolicies.get(other.id)
        if(other.id===dependency||
          (otherPolicy?.templateRef&&otherPolicy.templateRef===dependency)||
          requirementContractId(other)===dependency)targets.add(other.id)
      }
    }
    edges.set(requirement.id,targets)
  }
  const scopeRecord=scopeInfo.record
  const existingKeys=new Set()
  for(const source of [scopeRecord?.existingProposals,scopeRecord?.existingWork]){
    if(source===undefined)continue
    if(!Array.isArray(source))fail('SHAPE')
    for(const entry of source){
      if(typeof entry==='string')existingKeys.add(entry)
      else if(record(entry)&&typeof entry.dedupeKey==='string')existingKeys.add(entry.dedupeKey)
      else fail('SHAPE')
    }
  }
  const gaps=[]
  const proposalMap=new Map()
  for(const result of requirementResults){
    const {requirement,contract}=result
    if(!result.gap){
      continue
    }
    const policy=gapPolicies.get(requirement.id)
    let next=policy.action
    let action=policy.action
    const blocked=requirement.required
    let reason=result.gap.reason
    if(!contract){
      // A missing contract is a configuration gap requiring manual resolution.
      gaps.push({
        requirementId:requirement.id,reason,
        sourceRefs:result.gap.sourceRefs,blocking:blocked,next:'manual'
      })
      continue
    }
    const key=gapDedupeKey(scopeInfo,contract,requirement,requirement.selectors,reason)
    if(gapDependencyBad(requirement.id,edges)){
      next='manual'
      action='manual'
    }else if(existingKeys.has(key)){
      next='existing'
    }else if(['collect','verify','refresh','propose'].includes(policy.action)){
      if(!policy.templateRef){
        next='manual'
      }else if(!existingKeys.has(key)){
        next=policy.action
        if(!proposalMap.has(key)){
          proposalMap.set(key,{
            dedupeKey:key,
            requirementIds:[requirement.id],
            action:policy.action,
            templateRef:policy.templateRef,
            contractRef:{id:contract.id,version:contract.version},
            selectors:clone(requirement.selectors),
            reason,
            blocking:blocked,
            requiresConfirmation:true,
            execution:'proposal_only'
          })
        }else{
          const proposal=proposalMap.get(key)
          if(!proposal.requirementIds.includes(requirement.id))proposal.requirementIds.push(requirement.id)
          if(blocked)proposal.blocking=true
        }
      }
    }else if(['wait','none','ignore'].includes(policy.action)){
      next='wait'
    }else{
      next='manual'
    }
    gaps.push({
      requirementId:requirement.id,reason,
      sourceRefs:result.gap.sourceRefs,blocking:blocked,next
    })
  }
  const blocking=gaps.some(gap=>gap.blocking)
  const availability=gaps.length?(blocking?'blocked':'partial'):'ready'
  const viewRequirements=requirementResults.filter(result=>result.selected)
    .map(result=>clone(result.selected))
  const allSources=viewRequirements.flatMap(item=>item.sourceVersions??[])
  const uniqueSources=[...new Set(allSources.map(value=>stableStringify(value)))]
    .sort().map(key=>JSON.parse(key))
  const view={
    taskId:scopeRecord?.taskId??null,
    revision:scopeRecord?.revision??null,
    requirements:viewRequirements,
    sourceVersions:uniqueSources
  }
  const proposals=[...proposalMap.values()].sort((a,b)=>a.dedupeKey.localeCompare(b.dedupeKey))
  return {availability,view,gaps,proposals}
}
