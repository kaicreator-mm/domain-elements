import {graphIndex,check,shape,id,reference,equal,canonical,immutable,record} from './graph.mjs'
import {validateDag} from './dag.mjs'

const variants=new Map([
  ['source',[]],['expanded',['sourceRef','baseId','cellId']],
  ['run',['runId','attemptId']],['diff',['reviewId','side']]
])
export function decodeSelection(value){
  const x=JSON.parse(canonical(value)),keys=variants.get(x?.projection)
  check(keys,'PROJECTION')
  shape(x,['ref','nodeId','projection',...keys],['portId'])
  reference(x.ref)
  check(id(x.nodeId)&&(!Object.hasOwn(x,'portId')||id(x.portId)),'SELECTION')
  for(const k of keys)check(k==='sourceRef'?reference(x[k]):id(x[k]),'SELECTION')
  if(x.projection==='diff')check(['before','after'].includes(x.side),'SIDE')
  if(x.projection==='expanded')check(x.ref.host===x.sourceRef.host&&x.ref.scope===x.sourceRef.scope,'SCOPE')
  return immutable(x)
}
// The server supplies the permitted locators. A well-shaped ID alone is not authority.
export function selectionIndex(graph,locators){
  const {nodes,graph:g}=graphIndex(graph)
  const allowed=new Set()
  for(const raw of locators??g.nodes.map(n=>({ref:g.ref,nodeId:n.id,projection:'source'}))){
    const x=decodeSelection(raw),n=nodes.get(x.nodeId)
    check(n&&equal(x.ref,g.ref)&&(!x.portId||n.ports.some(p=>p.id===x.portId)),'TARGET')
    allowed.add(canonical(x))
  }
  return value=>{
    const x=decodeSelection(value)
    check(allowed.has(canonical(x)),'TARGET')
    return x
  }
}
export function bindTask(graph,binding,taskState,registered){
  const {nodes,graph:g}=graphIndex(graph)
  const b=JSON.parse(canonical(binding))
  shape(b,['ref','nodeId','externalTaskRef','contextVersion'],['definition','instanceId','conversationId','round','checkpoint'])
  check(equal(b.ref,g.ref)&&nodes.has(b.nodeId)&&id(b.externalTaskRef)&&id(b.contextVersion),'BINDING')
  for(const k of ['conversationId','checkpoint','instanceId'])if(k in b)check(id(b[k]),'BINDING')
  if('round' in b)check(b.conversationId&&Number.isSafeInteger(b.round)&&b.round>=0,'ROUND')
  if('definition' in b){
    shape(b.definition,['id','version'])
    check(id(b.definition.id)&&id(b.definition.version),'DEFINITION')
  }
  if(b.instanceId||taskState||b.conversationId){
    check(registered&&equal(registered,b),'REGISTRATION')
    check(taskState&&b.instanceId===taskState.id&&b.definition?.id===taskState.definitionId&&
      b.definition.version===taskState.version&&b.contextVersion===taskState.contextVersion&&
      b.nodeId===taskState.nodeId,'INSTANCE')
  }
  return immutable(b)
}

// Inputs and outputs are authoritative host records for this exact graph revision.
export function projectTasks(graph,overlay){
  const {graph:g}=graphIndex(graph),{layers}=validateDag(g)
  const o=JSON.parse(canonical(overlay))
  check(equal(g.ref,o.ref)&&g.sourceDigest===o.sourceDigest&&Array.isArray(o.rows),'STALE_BASE')
  const rows=new Map(o.rows.map(r=>[r.nodeId,r]))
  const incoming=new Map(g.nodes.map(n=>[n.id,[]]))
  check(rows.size===o.rows.length&&[...rows.keys()].every(k=>incoming.has(k)),'TARGET')
  for(const edge of g.edges)if(edge.kind!=='reference')incoming.get(edge.to.node).push(edge)
  const results=new Map()
  for(const nodeId of layers.flat()){
    const row=rows.get(nodeId)??{},deps=incoming.get(nodeId)
    const actions=Array.isArray(row.actions)?row.actions:[]
    let validity=['current','stale'].includes(row.validity)?row.validity:'unknown'
    const expected=new Set(deps.filter(e=>e.kind==='data').map(e=>JSON.stringify([e.to.port,e.id])))
    if('inputs' in row){
      check(record(row.inputs),'INPUTS')
      for(const [port,byEdge] of Object.entries(row.inputs)){
        check(record(byEdge),'INPUTS')
        for(const edge of Object.keys(byEdge))if(!expected.has(JSON.stringify([port,edge])))validity='stale'
      }
    }
    for(const e of deps){
      if(e.kind!=='data')continue
      const output=rows.get(e.from.node)?.outputs?.[e.from.port],input=row.inputs?.[e.to.port]?.[e.id]
      const upstream=results.get(e.from.node).validity
      if(upstream==='stale')validity='stale'
      if(validity==='stale')continue
      if(!record(output)||!record(input)||!id(output.version)||!id(output.artifact)||
        !id(input.bindingVersion)||!id(input.version)||!id(input.artifact)||!id(row.bindingVersion))validity='unknown'
      else if(input.node!==e.from.node||input.port!==e.from.port||input.bindingVersion!==row.bindingVersion||
        input.version!==output.version||input.artifact!==output.artifact)validity='stale'
      else if(upstream!=='current')validity='unknown'
    }
    const gate=['satisfied','waiting','blocked'].includes(row.gate)?row.gate:'unknown'
    const current=o.online===true&&o.complete===true&&o.current===true&&o.mode==='monitor'&&row.observe===false
    const reasons=Array.isArray(row.reasons)?row.reasons.filter(id):[]
    const allowed=current?actions.filter(a=>{
      if(!id(o.runId)||!id(row.attemptId))return false
      if(a==='pause'||a==='cancel')return row.status==='running'||row.status==='waiting'
      return a==='run'&&row.status==='ready'&&gate==='satisfied'&&validity==='current'&&Array.isArray(row.reasons)&&
        !row.reasons.length&&row.authorized===true
    }):[]
    results.set(nodeId,{ref:g.ref,nodeId,runId:o.runId??null,attemptId:row.attemptId??null,gate,validity,status:row.status??'unknown',reasons,actions:allowed})
  }
  return g.nodes.map(n=>results.get(n.id))
}

// A gap invalidates the projection until the host reloads a complete snapshot.
export function runCursor(ref,runId,sequence=0){
  reference(ref);check(id(runId)&&Number.isSafeInteger(sequence)&&sequence>=0,'CURSOR')
  const key=canonical(ref)
  let gap=false
  return event=>{
    check(event!=null&&canonical(event.ref)===key&&event.runId===runId&&Number.isSafeInteger(event.sequence)&&event.sequence>0,'EVENT')
    if(gap)return 'reload'
    if(event.sequence<=sequence)return 'duplicate'
    if(event.sequence!==sequence+1){gap=true;return 'reload'}
    sequence++
    return 'apply'
  }
}
