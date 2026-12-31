import test from 'node:test'
import assert from 'node:assert/strict'
import {paired} from '../tools/r1231-paired.mjs'
const head='1'.repeat(40),base='61e116f80fda63be8631ecacb389d539cbd31ffd'
const ids=['C','G'].flatMap(p=>Array.from({length:p==='C'?28:12},(_,i)=>p+String(i+1).padStart(2,'0')))
const lock={agent:'fixture',settings:'a'.repeat(64),questions:'b'.repeat(64),oracle:'c'.repeat(64),
  checks:Object.fromEntries(ids.map(id=>[id,['business','boundary']]))}
function rounds(){
  const attempt=()=>({exit:0,audited:true,status:'PASS',assertions:{business:true,boundary:true}})
  return [base,head,base,head].map((sha,n)=>({...lock,head:sha,session:String(n),rows:ids.map((id,i)=>({
    id,rank:1,first:attempt(),final:attempt(),falseConnectionAccepted:false,targetCalls:0,
    receipt:(n*40+i).toString(16).padStart(64,'0')
  }))}))
}
test('paired audit rejects omitted assertions, drift, duplicate evidence and fake successes',()=>{
  assert.equal(paired(lock,rounds(),head).passed,true)
  for(const mutate of [
    r=>delete r.rows[18].final.assertions.boundary,r=>r.rows[15].first.audited=false,
    r=>r.rows[23].final.exit=1,r=>r.agent='different',r=>r.session='0',
    r=>r.rows[1].receipt=r.rows[0].receipt,r=>r.oracle='d'.repeat(64),r=>r.rows.pop()
  ]){
    const input=rounds()
    mutate(input[3])
    assert.throws(()=>paired(lock,input,head))
  }
  const input=rounds()
  input[1].rows[24].targetCalls=1
  assert.equal(paired(lock,input,head).passed,false)
})
test('both candidate rounds must pass, honest baseline failures remain visible',()=>{
  const input=rounds()
  input[0].rows[0].final={status:'FAIL'}
  const report=paired(lock,input,head)
  assert.equal(report.passed,true)
  assert.equal(report.pairs[0].finalDelta,1)
  input[3].rows[0].final={status:'NOT_RUN'}
  assert.equal(paired(lock,input,head).passed,false)
})
