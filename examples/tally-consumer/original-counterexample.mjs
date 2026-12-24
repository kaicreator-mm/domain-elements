// Verbatim runtime reference extracted from kaicreator-mm/tally commit
// 44908465a8a9662380d40bfca7d03e42908d86ba:
// - packages/tally-engineering-business/src/semantic.ts CounterexampleElement.select
// - packages/tally-engineering-business/src/tasks/index.ts digest
// - packages/tally-contracts/src/teams/graph.ts canonicalJson
// semantic.ts SHA-256: 9884677f21a125f2084496efe7531a99fc5e248335d6e2ba334cd69936ae6383
// Only unrelated Host/SDK imports are omitted. No replacement algorithm is written here.
import {createHash} from 'node:crypto'
export function canonicalJson(value,sets=[]){
  const sort=(v,path)=>{
    if(Array.isArray(v)){
      const items=v.map(item=>sort(item,path+'[]'))
      return sets.includes(path)?items.map(item=>JSON.stringify(item)).sort().map(s=>JSON.parse(s)):items
    }
    if(v!==null&&typeof v==='object'){
      const out=Object.create(null)
      for(const key of Object.keys(v).sort())out[key]=sort(v[key],path+'.'+key)
      return out
    }
    return v
  }
  return JSON.stringify(sort(value,''))
}
export const digest=data=>createHash('sha256').update(canonicalJson(data)).digest('hex')
export class CounterexampleElement {
 select(items){
  const out=[],seen=new Set()
  for(const x of items){
   if(x.expected===x.observed)continue
   const k=String(x.expected)+'/'+String(x.observed)
   if(!seen.has(k)){seen.add(k);out.push(x)}
  }
  // Include a distinct second row even if failures are all false negatives.
  for(const x of items){
   if(out.length>=3)break
   if(x.expected!==x.observed&&!out.some(y=>digest(y.row)===digest(x.row)))out.push(x)
  }
  return out.slice(0,3)
 }
}
