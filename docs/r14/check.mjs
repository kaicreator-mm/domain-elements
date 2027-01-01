import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {validateDag} from '@kaicreator/de-core/dag'
import tasks from './tasks.json' with {type:'json'}
import cases from './cases.json' with {type:'json'}
const ids=new Set(tasks.map(t=>t[0])), covered=new Set()
assert.equal(ids.size,tasks.length)
for(const [id,p,deps,scope,goal,tests] of tasks){
  assert(/^D\d\d$/.test(id)&&/^P[012]$/.test(p)&&scope&&goal)
  assert.equal(new Set(deps).size,deps.length)
  for(const d of deps)assert(ids.has(d)&&tasks.find(t=>t[0]===d)[1]<=p)
  if(tests!=='ALL')for(const n of tests.split(' ')){
    assert(Object.hasOwn(cases.checks,n))
    if(p!=='P2')covered.add(n)
  }
}
assert.equal(covered.size,Object.keys(cases.checks).length)
const graph={schema:'graph.v1',ref:{host:'de',scope:'architecture',graphId:'r14',revision:'1'},
 sourceDigest:createHash('sha256').update(JSON.stringify(tasks)).digest('hex'),
 nodes:tasks.map(([id])=>({id,label:id,ports:[]})),
 edges:tasks.flatMap(([id,,deps])=>deps.map(d=>({id:d+'-'+id,kind:'control',from:{node:d},to:{node:id}})))}
const {layers}=validateDag(graph)
const ancestors=new Set(['D12'])
for(const id of layers.flat().reverse())if(ancestors.has(id))for(const d of tasks.find(t=>t[0]===id)[2])ancestors.add(d)
for(const [id,p] of tasks)if(p!=='P2')assert(ancestors.has(id))
for(const [,text,parts] of cases.journeys){
  assert.equal(parts.join(''),text)
  assert.equal(parts.length,cases.expected.length)
}
const done=new Set(process.argv.slice(2))
for(const id of done)assert(ids.has(id)&&tasks.find(t=>t[0]===id)[2].every(d=>done.has(d)),'invalid completion set')
const ready=tasks.filter(([id,,deps])=>!done.has(id)&&deps.every(d=>done.has(d))).map(t=>t[0])
console.log(JSON.stringify({ok:true,result:{layers,ready,checks:covered.size}}))
