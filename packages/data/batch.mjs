import {validate,validatePairs} from './index.mjs'

// Pull-based. Only the explicit final record means a complete result.
export async function* distinctBatches(source,{kind,limit=50000,maxRows=100000,maxBatches=4096,signal}={}){
  if(!['text','pairs'].includes(kind)||![limit,maxRows,maxBatches].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1000000))
    throw Error('CONFIG')
  const seen=new Set()
  let rows=0,batches=0
  signal?.throwIfAborted()
  for await(const batch of source){
    signal?.throwIfAborted()
    if(++batches>maxBatches)throw Error('LIMIT')
    const out=[]
    for(const item of (kind==='text'?validate:validatePairs)(batch)){
      if(++rows>maxRows)throw Error('LIMIT')
      const key=kind==='text'?item:JSON.stringify([item.source,item.target])
      if(!seen.has(key)){
        if(seen.size>=limit)throw Error('LIMIT')
        seen.add(key);out.push(structuredClone(item))
      }
    }
    yield {complete:false,items:out}
    signal?.throwIfAborted()
  }
  signal?.throwIfAborted()
  yield {complete:true,rows,distinct:seen.size}
}
