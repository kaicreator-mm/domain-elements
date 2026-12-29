import {selectCounterexamples,selectBoundaries} from './index.mjs'

export function sampleEvidence({kind,revision,samples,complete}){
  const key=k=>typeof k==='string'&&k.trim().length&&k.length<=256
  if(!key(revision)||typeof complete!=='boolean'||!Array.isArray(samples)||samples.length>4096||
    !samples.every(s=>key(s?.id))||new Set(samples.map(s=>s.id)).size!==samples.length)throw Error('SAMPLES')
  const items=samples.map(s=>structuredClone(s.item))
  const ids=new Map(items.map((v,i)=>[v,samples[i].id]))
  let selected
  if(kind==='boundary')selected=selectBoundaries(items).map(p=>({reason:'decision-change',field:p.field,ids:[ids.get(p.left),ids.get(p.right)]}))
  else if(kind==='counterexample')selected=selectCounterexamples(items).map(v=>({reason:'mismatch',ids:[ids.get(v)]}))
  else throw Error('KIND')
  return {revision,complete,total:items.length,covered:new Set(selected.flatMap(v=>v.ids)).size,selected}
}
