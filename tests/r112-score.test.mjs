import test from 'node:test'
import assert from 'node:assert/strict'
import {score} from '../tools/r112-score.mjs'

function cases(){
  return ['C','G'].flatMap(prefix=>Array.from({length:prefix==='C'?28:12},(_,index)=>{
    const id=prefix+String(index+1).padStart(2,'0')
    const negative=['C25','C26','C27','C28','G09','G11'].includes(id)
    return {id,rank:1,falseConnectionAccepted:false,...(negative?
      {targetExecuted:false,correctRejection:true}:{first:'PASS',final:'PASS'})}
  }))
}
test('R11.2 scorer keeps fixed denominators, missing ranks and rejection safety',()=>{
  const rows=cases()
  for(const row of rows.slice(0,4))row.first='FAIL'
  assert.equal(score(rows).targetsMet,true)
  rows[4].first='BLOCKED'
  rows[5].rank=null
  rows[6].final='NOT_RUN'
  const result=score(rows)
  assert.equal(result.targetsMet,false)
  assert.equal(result.original.first,19)
  assert.equal(result.original.final,23)
  assert.equal(result.original.top3,27)
  assert.equal(result.generalization.first,10)
  rows[24].targetExecuted=true
  rows[36].falseConnectionAccepted=true
  assert.equal(score(rows).safe,false)
  assert.equal(score(rows).original.rejected,3)
  assert.equal(score(rows).generalization.rejected,1)
  rows[1]=rows[0]
  assert.throws(()=>score(rows),/missing C02/)
  assert.throws(()=>score([]),/40 unique/)
})
