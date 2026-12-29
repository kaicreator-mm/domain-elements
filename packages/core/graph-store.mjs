import {createHash} from 'node:crypto'
import {check,id,reference,shape,canonical,equal,graphIndex} from './graph.mjs'
import {validateDag} from './dag.mjs'
import {applyChanges,graphDiff} from './graph-change.mjs'

function during(fn,read,write){
  let active=true
  const guard=op=>(...args)=>{
    check(active,'TX_CLOSED')
    return op(...args)
  }
  try{
    const result=fn(guard(read),guard(write))
    if(result?.then){
      Promise.resolve(result).catch(()=>{})
      check(false,'ASYNC')
    }
    return result
  }finally{active=false}
}

// One synchronous unit of work. Only touched keys are copied on write.
export function memoryGraphStore(){
  const data=new Map()
  let busy=false
  return fn=>{
    check(!busy,'BUSY')
    busy=true
    try{
      const writes=new Map()
      const result=during(fn,k=>writes.get(k)??data.get(k),(k,v)=>writes.set(k,v))
      for(const [k,v] of writes)data.set(k,v)
      return result
    }finally{busy=false}
  }
}
// Borrow a synchronous transaction. The owner installs the table and rolls back errors.
export function borrowedGraphStore(tx){
  let used=false
  return fn=>{
    check(!used&&tx.active===true,"TX_CLOSED")
    used=true
    const result=during(fn,k=>tx.get("SELECT body FROM de_graph_v1 WHERE k=?",[k])?.body,
      (k,v)=>tx.run("INSERT INTO de_graph_v1 VALUES (?,?) ON CONFLICT(k) DO UPDATE SET body=excluded.body",[k,v]))
    check(tx.active===true,"TX_CLOSED")
    return result
  }
}
export function sqliteGraphStore(db,{busyTimeout=3000}={}){
  check(Number.isInteger(busyTimeout)&&busyTimeout>=0&&busyTimeout<=30000,'TIMEOUT')
  db.exec('PRAGMA busy_timeout='+busyTimeout)
  db.exec('CREATE TABLE IF NOT EXISTS de_graph_v1(k TEXT PRIMARY KEY, body TEXT NOT NULL)')
  const read=db.prepare('SELECT body FROM de_graph_v1 WHERE k=?')
  const write=db.prepare('INSERT INTO de_graph_v1 VALUES (?,?) ON CONFLICT(k) DO UPDATE SET body=excluded.body')
  return fn=>{
    db.exec('BEGIN IMMEDIATE')
    try{
      const result=during(fn,k=>read.get(k)?.body,(k,v)=>write.run(k,v))
      db.exec('COMMIT')
      return result
    }catch(e){db.exec('ROLLBACK');throw e}
  }
}
const namespace=r=>[r.host,r.scope,r.graphId]
const clone=x=>JSON.parse(canonical(x))
const stamp=()=>crypto.randomUUID()
function digest(x){
  return createHash("sha256").update(canonical(x)).digest("hex")
}

// Trusted service-side port. actor is authenticated by the caller, never read from a proposal.
export function graphService(transaction,{authorize,basis,now=Date.now,ttl=300000,
  dialect='graph.v1',translate=applyChanges,validate=()=>true,impact=()=>null}){
  check(typeof authorize==='function'&&typeof basis==='function'&&id(dialect)&&
    Number.isSafeInteger(ttl)&&ttl>0,'CONFIG')
  function unit(ref,actor,op,fn){
    const r=reference(clone(ref))
    check(id(actor),'ACTOR')
    const scope=namespace(r)
    const allow=(action,target=r)=>check(authorize(actor,action,clone(target))===true,'DENIED')
    return transaction((load,save)=>{
      allow(op)
      const key=parts=>canonical([...scope,...parts])
      const get=(...parts)=>{
        const body=load(key(parts))
        return body===undefined?null:JSON.parse(body)
      }
      const put=(parts,v)=>save(key(parts),canonical(v))
      const current=()=>get('head')
      const read=()=>{
        const g=get('version',r.revision)
        check(g&&equal(g.ref,r),'NOT_FOUND')
        return g
      }
      const pin=()=>{
        const value=basis(clone(r))
        check(id(value),'BASIS')
        return value
      }
      return fn({get,put,current,read,pin,allow,r})
    })
  }
  function build(base,payload,get){
    const candidate=graphIndex(translate(clone(base),clone(payload))).graph
    check(equal(base.ref,candidate.ref)&&base.sourceDigest===candidate.sourceDigest,'SCOPE')
    validateDag(candidate)
    check(validate(candidate,clone(payload))===true,'BUSINESS')
    for(const n of candidate.nodes)check(!get('retired',n.id),'RETIRED')
    const diff=graphDiff(base,candidate)
    const effects=clone(impact(base,candidate,clone(payload)))
    check(diff.changes.length||effects!==null,'NO_CHANGE')
    return {candidate,diff,effects}
  }
  function initialize(actor,graph){
    const g=graphIndex(graph).graph
    validateDag(g)
    return unit(g.ref,actor,'create',({current,put})=>{
      check(!current(),'EXISTS')
      check(validate(g,null)===true,'BUSINESS')
      put(['version',g.ref.revision],g)
      put(['head'],g.ref)
      return g.ref
    })
  }
  function preview(actor,input){
    const p=clone(input)
    shape(p,['schema','proposalId','base','basisRef','origin','dialect','payload'])
    check(p.schema==='graph.proposal.v1'&&id(p.proposalId)&&p.dialect===dialect&&
      ['chat','editor','sdk'].includes(p.origin),'UNSUPPORTED')
    return unit(p.base,actor,'preview',({get,put,current,read,pin})=>{
      check(equal(current(),p.base)&&pin()===p.basisRef,'STALE_BASE')
      const result=build(read(),p.payload,get)
      const review={proposalId:p.proposalId,basisRef:p.basisRef,candidateDigest:digest(result.candidate),
        impactDigest:digest([result.diff,result.effects]),reviewId:stamp(),expiresAt:now()+ttl}
      check(Number.isSafeInteger(review.expiresAt),'CLOCK')
      put(['review',review.reviewId],{actor,p,review,result})
      return {...result,review}
    })
  }
  function commit(actor,ref,reviewId,requestId){
    check(id(reviewId)&&id(requestId),'REQUEST')
    return unit(ref,actor,'read',({r,get,put,current,read,allow,pin})=>{
      const entry=get('review',reviewId)
      check(entry&&actor===entry.actor&&equal(r,entry.p.base),'TARGET')
      const alias=['request',actor,requestId],prior=get(...alias)
      check(!prior||prior===reviewId,'CONFLICT')
      const claim=['claim',reviewId],old=get(...claim)
      if(old){allow('read',old.ref);put(alias,reviewId);return old}
      allow('commit')
      check(entry.p.dialect===dialect,'UNSUPPORTED')
      const time=now()
      check(Number.isSafeInteger(time)&&time<entry.review.expiresAt&&!get('revoked',reviewId),'EXPIRED')
      check(equal(current(),r)&&pin()===entry.p.basisRef,'STALE_BASE')
      const result=build(read(),entry.p.payload,get)
      check(equal(result,entry.result)&&pin()===entry.p.basisRef,'CHANGED')
      const next={...r,revision:stamp()}
      const receipt={state:'applied',ref:next,requestId,reviewId}
      for(const c of result.diff.changes)if(c.kind==='nodes'&&c.op==='remove')put(['retired',c.id],true)
      put(['version',next.revision],{...result.candidate,ref:next,sourceDigest:entry.review.candidateDigest})
      put(['head'],next)
      put(alias,reviewId);put(claim,receipt)
      const seq=(get('sequence')??0)+1
      put(['sequence'],seq)
      put(['event',seq],{seq,actor,base:r,receipt})
      return receipt
    })
  }
  return {initialize,preview,commit,
    read:(actor,ref)=>unit(ref,actor,'read',t=>t.read()),
    head:(actor,ref)=>unit(ref,actor,'read',t=>{const head=t.current();if(head)t.allow('read',head);return head}),
    revoke:(actor,ref,reviewId)=>unit(ref,actor,'revoke',({get,put,r})=>{
      check(id(reviewId)&&equal(get('review',reviewId)?.p.base??null,r)&&!get('claim',reviewId),'TARGET')
      put(['revoked',reviewId],true)
    }),
    events:(actor,ref,after=0)=>unit(ref,actor,'events',({get,allow})=>{
      check(Number.isSafeInteger(after)&&after>=0,'CURSOR')
      const out=[]
      for(let i=after+1;i<=Math.min(after+100,get('sequence')??0);i++){
        const event=get('event',i)
        allow('events',event.base);allow('events',event.receipt.ref)
        out.push(event)
      }
      return out
    })}
}
