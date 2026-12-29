import {graphIndex,check,shape,id,equal,canonical} from './graph.mjs'
import {validateDag} from './dag.mjs'

// Complete, strict operations for the standalone dialect. Never merge arbitrary paths.
export function applyChanges(base,ops){
  const {nodes,edges,graph}=graphIndex(base)
  canonical(ops)
  check(Array.isArray(ops)&&ops.length&&ops.length<=1000,'OPS')
  const removed=new Set()
  for(const op of ops){
    check(typeof op?.op==='string','UNSUPPORTED')
    const match=/^(add|replace|remove)(Node|Edge)$/.exec(op?.op)
    check(match,'UNSUPPORTED')
    const [,verb,type]=match,map=type==='Node'?nodes:edges
    shape(op,verb==='remove'?['op','id']:['op','value'])
    const key=verb==='remove'?op.id:op.value?.id
    check(id(key)&&!removed.has(type+key)&&(verb==='add'?!map.has(key):map.has(key)),'OP_TARGET')
    if(verb==='remove'){removed.add(type+key);map.delete(key)}
    else map.set(key,op.value)
  }
  const candidate={...graph,nodes:[...nodes.values()],edges:[...edges.values()]}
  validateDag(candidate)
  return graphIndex(candidate).graph
}
export function graphDiff(before,after){
  const a=graphIndex(before),b=graphIndex(after)
  check(['host','scope','graphId'].every(k=>a.graph.ref[k]===b.graph.ref[k]),'SCOPE')
  const changes=[],direct=new Set(),links=new Map()
  for(const index of [a,b]){
    for(const key of index.nodes.keys())if(!links.has(key))links.set(key,[])
    for(const e of index.edges.values())if(e.kind!=='reference')links.get(e.from.node).push(e)
  }
  for(const kind of ['nodes','edges']){
    for(const key of new Set([...a[kind].keys(),...b[kind].keys()])){
      const old=a[kind].get(key)??null,next=b[kind].get(key)??null
      if(equal(old,next))continue
      changes.push({kind,id:key,op:!old?'add':!next?'remove':'replace',before:old,after:next})
      if(kind==='nodes')direct.add(key)
      else for(const e of [old,next])if(e&&e.kind!=='reference')direct.add(e.to.node)
    }
  }
  const oldOrder=[...a.nodes.keys()].filter(k=>b.nodes.has(k))
  const newOrder=[...b.nodes.keys()].filter(k=>a.nodes.has(k))
  if(!equal(oldOrder,newOrder)){
    changes.push({kind:'order',op:'reorder',before:oldOrder,after:newOrder})
    newOrder.forEach((k,i)=>{if(oldOrder[i]!==k)direct.add(k)})
  }
  const pending=new Set(direct),data=new Set(),gates=new Set()
  for(const key of pending)for(const e of links.get(key)){
    const target=e.to.node
    if(e.kind==='data')data.add(target)
    else gates.add(target)
    pending.add(target)
  }
  return {changes,direct:[...direct],potential:[...data],recheck:[...gates]}
}
