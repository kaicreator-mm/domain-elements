import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {planView} from '../examples/r124/plan.mjs'

function plan(parents=[[],[],['a','b']],exit='c'){
  const nodes=parents.map((parents,i)=>({id:'abc'[i],parents,goal:'目标 '+i}))
  const body={type:'research.study',standing:'PLAN_ONLY',external:['review'],exit,nodes}
  return {...body,digest:createHash('sha256').update(JSON.stringify(body)).digest('hex')}
}

test('Tally projection preserves joins, external requirements and revision without taking ownership',()=>{
  const p=plan(),v=planView('demo',p)
  assert.deepEqual(v.layers,[['a','b'],['c']])
  assert.equal(v.graph.ref.revision,p.digest)
  assert.equal(v.standing,'PLAN_ONLY')
  p.external.pop()
  assert.deepEqual(v.external,['review'])
  assert.throws(()=>v.graph.nodes.pop(),TypeError)
})
test('routes and edited previews cannot be projected',()=>{
  assert.throws(()=>planView('demo',{route:'clarify'}),{code:'PLAN_ONLY'})
  assert.throws(()=>planView('demo',{...plan(),standing:'APPROVED'}),{code:'PLAN_ONLY'})
  const p=plan()
  p.nodes[0].goal='edited'
  assert.throws(()=>planView('demo',p),{code:'DIGEST'})
})
test('digest alone cannot establish graph validity or exit coverage',()=>{
  for(const [p,code] of [[plan([[],[],['x']]),'DANGLING'],[plan([['c'],[],['a','b']]),'CYCLE'],
    [plan([[],[],['a']]),'DISCONNECTED'],[plan(undefined,'x'),'NODE'],[plan([[],[],['a','a']]),'DUPLICATE_EDGE']]){
    assert.throws(()=>planView('demo',p),{code})
  }
})
