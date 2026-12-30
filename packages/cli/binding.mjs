import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {assertContract,CONTRACTS} from './contracts.mjs'
import {decodeWire} from './wire.mjs'

function check(ok,code='INVALID'){
  if(!ok)throw Object.assign(new Error(code),{code})
}
const label=x=>typeof x==='string'&&/^[A-Za-z0-9@_.+-]{1,160}$/.test(x)
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const effects=new Set(['dom','storage','process','network','model','host-callback'])
const validEffects=a=>Array.isArray(a)&&a.every(x=>effects.has(x))&&new Set(a).size===a.length
function unique(map,key,value){
  check(!map.has(key),'DUPLICATE')
  map.set(key,value)
}
function fields(x,list){
  check(x&&Object.getPrototypeOf(x)===Object.prototype&&same(Object.keys(x).sort(),list.split(' ').sort()),'FIELDS')
}
function freeze(x){
  if(x&&typeof x==='object'){
    for(const v of Object.values(x))freeze(v)
    Object.freeze(x)
  }
  return x
}
export function capabilityKey(c){
  const parts=[c.owner,c.id,c.contractVersion,c.profile]
  check(parts.every(label),'IDENTITY')
  return parts.join('/')
}

// Pin the exact JSON representation. Reject lossy JSON conversions.
export function recordDigest(record){
  const data=JSON.stringify(record)
  check(same(JSON.parse(data),record),'JSON')
  return createHash('sha256').update(data).digest('hex')
}
function index(records){
  check(Array.isArray(records)&&records.length<=4096,'LIMIT')
  const names=new Map(),contracts=new Map()
  for(const c of records){
    fields(c,'owner id contractVersion profile role use aliases inputs outputs implementations')
    const key=capabilityKey(c)
    unique(names,key,c)
    check(label(c.role)&&['local','fixture','discovery'].includes(c.use))
    check(Array.isArray(c.inputs)&&Array.isArray(c.outputs)&&Array.isArray(c.implementations)&&Array.isArray(c.aliases))
    for(const a of c.aliases)unique(names,capabilityKey({...c,id:a}),c)
    for(const p of [...c.inputs,...c.outputs]){
      fields(p,'namespace id revision schemaDigest cardinality completeness')
      check(label(p.namespace)&&label(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>0&&sha(p.schemaDigest)
        &&['one','many'].includes(p.cardinality)&&['full','bounded'].includes(p.completeness),'PORT')
      const ref=JSON.stringify([p.namespace,p.id,p.revision])
      check(!contracts.has(ref)||contracts.get(ref)===p.schemaDigest,'CONTRACT_DRIFT')
      contracts.set(ref,p.schemaDigest)
    }
    const variants=new Map()
    for(const v of c.implementations){
      fields(v,'id version language runtime package symbol effects requires sdk')
      check([v.id,v.version,v.language,v.runtime,v.symbol,v.sdk].every(label)&&typeof v.package==='string'&&
        /^(@[\w.-]+\/)?[\w-][\w.-]*$/.test(v.package)&&validEffects(v.effects)&&Array.isArray(v.requires),'IMPLEMENTATION')
      unique(variants,JSON.stringify([v.id,v.version]),v)
      const edges=new Map()
      for(const e of v.requires){
        fields(e,'name target optional port')
        check(label(e.name)&&typeof e.optional==='boolean'&&typeof e.target==='string'&&
          (e.port===null||Number.isSafeInteger(e.port)&&e.port>=0),'EDGE')
        unique(edges,e.name,e)
      }
    }
  }
  return names
}
export function verifyCatalog(records){index(records);return true}

function validators(c,entry){
  if(c.profile==='integer-query@1'){
    return (input,result,after)=>{
      const value=decodeWire(c.profile,JSON.stringify(input))
      check(same(value,input),'INPUT')
      if(!after)return
      const {source,predicate,limits:{maxVisited,maxReturned}}=value
      const items=[]
      let visited=0
      while(visited<source.length&&visited<maxVisited&&items.length<maxReturned){
        const item=source[visited++]
        if(predicate==='all'||item%2===0)items.push(item)
      }
      const complete=visited===source.length
      const expected={items,visited,complete,truncated:!complete}
      if(!complete)expected.truncationReason=items.length===maxReturned?'RESULT_LIMIT':'VISIT_LIMIT'
      check(same(expected,result),'OUTPUT')
    }
  }
  if(c.profile==='r7'){
    for(const ports of [c.inputs,c.outputs]){
      check(ports.length===1&&Object.hasOwn(CONTRACTS,ports[0].id)&&
        ports[0].schemaDigest===recordDigest(CONTRACTS[ports[0].id]),'PORT')
    }
    return (value,result,after)=>after?assertContract(c.outputs[0].id,result,'output'):assertContract(c.inputs[0].id,value)
  }
  const {validateInput,validateOutput}=entry
  check(typeof validateInput==='function'&&typeof validateOutput==='function','VALIDATOR')
  return (value,result,after)=>check((after?validateOutput(structuredClone(result),structuredClone(value)):
    validateInput(structuredClone(value)))===true,'CONTRACT')
}

// Only installer-supplied functions are callable. No imports, subprocesses or network lookup.
export function resolveLocal(records,request,installation){
  const names=index(structuredClone(records))
  const authorize=installation.authorize
  const {root,language,runtime,enabled=[],budget,scope}=structuredClone(request)
  const {locks,environment,suite,mode,permitted}=structuredClone(installation.policy)
  check(['acceptance','host'].includes(mode)&&label(language)&&label(runtime)&&label(environment)&&sha(suite),'CONFIG')
  fields(scope,'host tenant actor target authEpoch resourceVersion')
  check(Object.values(scope).every(label)&&Number.isSafeInteger(budget)&&budget>0&&budget<=128,'CONFIG')
  const pins=new Map(),options=new Set(),used=new Set(),active=new Set(),done=new Map()
  check(Array.isArray(locks)&&Array.isArray(enabled),'CONFIG')
  for(const pin of locks)unique(pins,pin.key,pin)
  check(same(enabled,permitted),'OPTION')
  const topology=recordDigest({locks,enabled})
  for(const edge of enabled){
    check(typeof edge==='string'&&!options.has(edge),'OPTION')
    options.add(edge)
  }
  function visit(target){
    const c=names.get(target)
    check(c&&c.use!=='discovery','NO_BINDING')
    const key=capabilityKey(c)
    if(done.has(key))return key
    check(!active.has(key),'CYCLE')
    check(active.size+done.size<budget,'BUDGET')
    active.add(key)
    const candidates=c.implementations.filter(x=>x.language===language&&x.runtime===runtime)
    const pin=pins.get(key)
    check(candidates.length,'NO_BINDING')
    check(pin,candidates.length>1?'AMBIGUOUS':'UNVERIFIED')
    const impl=candidates.find(v=>v.id===pin.id&&v.version===pin.version)
    check(impl&&pin.record===recordDigest(c)&&validEffects(pin.allow)&&sha(pin.artifact),'UNVERIFIED')
    const entry=installation.table.get(key)
    const proof={key,id:pin.id,version:pin.version,record:pin.record,artifact:pin.artifact,
      language,runtime,environment,suite,topology,sdk:impl.sdk}
    check(entry&&same(entry.proof,proof)&&typeof entry.create==='function'&&
      (entry.level==='host-accepted'||mode==='acceptance'&&entry.level==='artifact-verified'),'UNVERIFIED')
    const dependencies=[]
    for(const e of impl.requires){
      const choice=key+'/'+e.name
      if(e.optional&&!options.has(choice))continue
      if(e.optional)used.add(choice)
      const child=visit(e.target)
      if(e.port!==null){
        const output=names.get(child).outputs
        check(output.length===1&&same(output[0],c.inputs[e.port]),'PORT')
      }
      dependencies.push([e.name,child])
    }
    const full=[...new Set([...impl.effects,...dependencies.flatMap(([,k])=>done.get(k).full)])]
    check(full.every(e=>pin.allow.includes(e)),'EFFECT')
    done.set(key,{key,full,create:entry.create,dependencies,validate:validators(c,entry)})
    active.delete(key)
    return key
  }
  const selected=visit(root)
  check(used.size===options.size,'OPTION')
  const context=freeze({scope,environment,mode,suite,topology,language,runtime,root:selected,enabled,order:[...done.keys()],
    effects:done.get(selected).full,pins:[...done.keys()].map(k=>pins.get(k))})
  return {context,async invoke(input){
    const owned=new Map(),payload=structuredClone(input)
    let live=true
    const pending=new Set()
    const guard=()=>check(authorize(context)===true,'DENIED')
    guard()
    done.get(selected).validate(payload)
    function handle(child){
      return Object.freeze({run(value){
        const run=async()=>{
          check(live,'DISPOSED')
          const copy=structuredClone(value)
          const {validate}=done.get(child)
          guard()
          validate(copy)
          guard()
          const answer=structuredClone(await owned.get(child).run(structuredClone(copy)))
          check(live,'DISPOSED')
          guard()
          validate(copy,answer,true)
          guard()
          return answer
        }
        const task=run()
        pending.add(task)
        const remove=()=>pending.delete(task)
        task.then(remove,remove)
        return task
      }})
    }
    try{
      for(const [k,item] of done){
        guard()
        const deps=new Map(item.dependencies.map(([name,child])=>[name,handle(child)]))
        const resource=await item.create(deps,context)
        check(resource&&typeof resource.dispose==='function','RESOURCE')
        owned.set(k,resource)
      }
      guard()
      const result=structuredClone(await owned.get(selected).run(structuredClone(payload)))
      guard()
      done.get(selected).validate(payload,result,true)
      guard()
      return result
    }finally{
      live=false
      await Promise.allSettled(pending)
      const errors=[]
      for(const resource of [...owned.values()].reverse()){
        try{await resource.dispose()}catch(e){errors.push(e)}
      }
      guard()
      if(errors.length)throw new AggregateError(errors,'DISPOSE')
    }
  }}
}
