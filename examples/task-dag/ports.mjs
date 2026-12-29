// Reference adapters. Host parsers and authorization stay on the host side.
import {check,id,canonical,equal,reference} from '../../packages/core/graph.mjs'
import {analyzeDag} from '../../packages/core/dag.mjs'

const scopeOf=x=>[x.projectId,x.versionId,x.phase]
function project(ref,sourceDigest,items){
  const nodes=items.map(({id,label})=>({id,label,ports:[]}))
  const edges=items.flatMap((n,i)=>n.deps.map((from,j)=>({
    id:'edge-'+i+'-'+j,kind:'control',from:{node:from},to:{node:n.id}
  })))
  const graph={schema:'graph.v1',ref,sourceDigest,nodes,edges}
  const analysis=analyzeDag(graph)
  check(analysis.valid,'CYCLE')
  return {graph,...analysis}
}

export function stageProjection(raw,{parseGraph,digest,status,statusRef,statusDigest,reviewed,gaps}){
  const parsed=parseGraph(structuredClone(raw))
  check(parsed.ok&&equal(parsed.value,raw),'GRAPH')
  const g=parsed.value
  const ref={host:'stage',scope:canonical(scopeOf(g)),graphId:'DAG',revision:String(g.revision)}
  const projection=project(ref,digest,g.nodes.map(n=>({id:n.key.taskId,label:n.goal,deps:n.dependsOn.map(d=>d.taskId)})))
  const rows=g.nodes.map(({key})=>{
    const s=statusRef&&equal(ref,statusRef)&&statusDigest===digest?status.get(key.taskId):null
    const grant=reviewed===true&&Array.isArray(gaps)&&!gaps.length&&s?.state==='READY'&&s.ready===true&&
      s.reviewed===true&&Array.isArray(s.gaps)&&!s.gaps.length&&s.observe===false
    return [key.taskId,{ref,nodeId:key.taskId,status:s?.state??'UNKNOWN',reasons:s?.gaps??[],eligible:grant}]
  })
  return {...projection,complete:true,status:new Map(rows),mode:'阶段计划',
    basis:{revision:g.revision,policyRevision:g.policyRevision,upstreamDigests:g.upstreamDigests,
      revisions:g.nodes.map(n=>[n.key.taskId,n.rev])}}
}
export function stagePatch(ref,patch,parsePatch){
  reference(ref)
  const result=parsePatch(structuredClone(patch))
  check(result.ok&&equal(result.value,patch)&&ref.host==='stage'&&ref.graphId==='DAG'&&
    canonical(scopeOf(patch.key))===ref.scope,'PATCH')
  check(['addTask','splitTask','remove','setDependencies','reorder','reviseGoal','reviewInputs'].includes(patch.op),'UNSUPPORTED')
  return {dialect:'stage.patch.v1',base:ref,payload:structuredClone(patch)}
}

// A compiled graph is a navigation target. It cannot be used to reconstruct the template.
export function expandedProjection({source,templateDigest,validation,baseIds}){
  reference(source)
  check(validation.valid===true&&id(templateDigest)&&validation.template_digest===templateDigest&&id(validation.dag_digest),'STALE_BASE')
  const ref={...source,graphId:'expanded',revision:validation.dag_digest}
  const locators=new Map()
  const items=validation.dag.nodes.map(n=>{
    check(id(n.id)&&id(n.base_id)&&baseIds.has(n.base_id)&&Array.isArray(n.depends_on),'MAPPING')
    locators.set(n.id,{projection:'expanded',nodeId:n.id,ref,sourceRef:source,cellId:n.id,baseId:n.base_id})
    return {id:n.id,label:n.kind??n.id,deps:n.depends_on}
  })
  return {...project(ref,validation.dag_digest,items),locators,complete:true,mode:'展开依赖 · 只读'}
}
export function templateEdit(current,request,proposal){
  check(request.projection==='source'&&equal(reference(current.ref),reference(request.ref))&&
    current.epoch===request.epoch&&Number.isSafeInteger(current.epoch)&&
    current.revision===request.revision&&Number.isSafeInteger(current.revision)&&
    id(current.templateDigest)&&current.templateDigest===request.templateDigest,'STALE_BASE')
  return {expected_revision:current.revision,proposal:JSON.parse(canonical(proposal))}
}
