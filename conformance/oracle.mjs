// Independent of the SDK, Python fixture generator and JSON Schema validator.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)))
const keys=(obj,s)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===s.split(',').length&&s.split(',').every(k=>Object.hasOwn(obj,k))
const valid=x=>x.status==='COMPLETE'?keys(x,'status,value'):
  keys(x,'reason,status')&&['ASK','REJECT','FAILED','WAIT','UNKNOWN'].includes(x.status)&&
  keys(x.reason,'code,message')&&Object.values(x.reason).every(s=>typeof s==='string'&&s.length>0)
const outcomes=read('vectors.json'),queries=read('query-vectors.json')
assert.equal(outcomes.length,140)
assert.equal(queries.length,588)
for(const t of outcomes)assert.equal(Boolean(valid(t.input)),t.valid)
for(const {source,limits:{maxReturned:r,maxVisited:v},predicate,expected} of [...queries,
  {source:[2,2,2],predicate:'even',limits:{maxVisited:3,maxReturned:2},expected:{items:[2,2],visited:2,complete:false,truncated:true,truncationReason:'RESULT_LIMIT'}}]){
  assert.ok(['all','even'].includes(predicate))
  const matches=source.map((x,i)=>i).filter(i=>predicate==='all'||source[i]%2===0)
  const cut=r===0?0:r>matches.length?Infinity:matches[r-1]+1
  const visited=Math.min(source.length,cut,v),complete=visited===source.length
  const result={visited,items:matches.filter(i=>i<visited).map(i=>source[i]),complete,truncated:!complete}
  if(!complete)result.truncationReason=cut<=v?'RESULT_LIMIT':'VISIT_LIMIT'
  assert.deepEqual(result,expected)
}
console.log('Independent vector checks passed')
