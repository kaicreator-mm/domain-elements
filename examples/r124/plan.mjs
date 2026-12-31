import {createHash} from 'node:crypto'
import {graphIndex, check, canonical, immutable} from '@kaicreator/de-core/graph'
import {validateDag} from '@kaicreator/de-core/dag'

// Tally's preview digest uses insertion order. Validate JSON without reordering it.
export function planView(project, preview){
  canonical(preview)
  check(preview?.standing==='PLAN_ONLY','PLAN_ONLY')
  const {digest,...body}=preview
  check(createHash('sha256').update(JSON.stringify(body)).digest('hex')===digest,'DIGEST')
  check(Array.isArray(body.nodes)&&Array.isArray(body.external)&&
    body.external.every(x=>typeof x==='string'),'PLAN')
  const edges=[]
  const nodes=body.nodes.map(node=>{
    check(Array.isArray(node?.parents),'PARENTS')
    for(const parent of node.parents){
      edges.push({id:'dep-'+edges.length,kind:'control',from:{node:parent},to:{node:node.id}})
    }
    return {id:node.id,label:node.goal,ports:[]}
  })
  const ref={host:'tally',scope:project,graphId:body.type,revision:digest}
  const index=graphIndex({schema:'graph.v1',ref,sourceDigest:digest,nodes,edges})
  const {layers}=validateDag(index.graph)
  check(index.walk([body.exit],'up').length===nodes.length,'DISCONNECTED')
  return immutable({standing:body.standing,exit:body.exit,external:[...body.external],graph:index.graph,layers})
}
