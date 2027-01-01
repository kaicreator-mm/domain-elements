import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {validateDag} from '@kaicreator/de-core/dag'
import tasks from './tasks.json' with {type:'json'}
import cases from './cases.json' with {type:'json'}

function check(doneList){
  const ids=new Map(tasks.map(t=>[t.id,t]))
  assert.equal(ids.size,tasks.length)
  const covered=new Set()
  for(const t of tasks){
    assert(/^A\d\d$/.test(t.id)&&t.name&&['P0','P1'].includes(t.priority))
    assert.equal(new Set(t.deps).size,t.deps.length)
    for(const d of t.deps)assert(ids.has(d)&&ids.get(d).priority<=t.priority)
    assert(t.cases.length&&new Set(t.cases).size===t.cases.length)
    for(const k of t.cases){
      assert(Object.hasOwn(cases,k)&&cases[k])
      if(t.id!=='A01')covered.add(k)
    }
  }
  assert.equal(covered.size,Object.keys(cases).length)
  const {layers}=validateDag({schema:'graph.v1',
    ref:{host:'de',scope:'architecture',graphId:'r142',revision:'1'},
    sourceDigest:createHash('sha256').update(JSON.stringify([tasks,cases])).digest('hex'),
    nodes:tasks.map(t=>({id:t.id,label:t.name,ports:[]})),
    edges:tasks.flatMap(t=>t.deps.map(d=>({id:d+'-'+t.id,kind:'control',from:{node:d},to:{node:t.id}})))})
  assert.deepEqual(layers[0],['A01'])
  const ancestors=new Set(['A06'])
  for(const id of layers.flat().reverse())if(ancestors.has(id))for(const dep of ids.get(id).deps)ancestors.add(dep)
  assert.equal(ancestors.size,ids.size)
  const done=new Set(doneList)
  assert.equal(done.size,doneList.length)
  for(const id of done)assert(ids.has(id)&&ids.get(id).deps.every(d=>done.has(d)))
  const ready=tasks.filter(t=>!done.has(t.id)&&t.deps.every(d=>done.has(d))).map(t=>t.id)
  return {layers,ready,plannedCases:covered.size}
}
try{console.log(JSON.stringify({ok:true,result:check(process.argv.slice(2))}))}
catch{console.log(JSON.stringify({ok:false,error:{code:'INVALID_PLAN_OR_COMPLETION'}}));process.exitCode=1}
