import test from 'node:test'
import assert from 'node:assert/strict'
import {RecordIndexElement, StagedActivationElement, SingleFlightElement, PrerequisiteElement} from '@kaicreator/de-data/offline'

test('structured keys preserve component boundaries and reject duplicate or missing references',()=>{
  const index=new RecordIndexElement([[1,'a:b'],[1,'a','b']], row=>row)
  assert.deepEqual(index.require([1,'a:b']),[1,'a:b'])
  assert.throws(()=>index.require(['1','a:b']),/MISSING/)
  assert.throws(()=>new RecordIndexElement(['a','a'], x=>[x]),/DUPLICATE/)
  assert.throws(()=>new RecordIndexElement([null], x=>[x]),/INVALID/)
})
test('only release the new stage on failure and preserve original cause',async()=>{
  const events=[]
  const stage=new StagedActivationElement()
  const prepare=async()=>({value:7,remove:async()=>events.push('remove')})
  assert.equal(await stage.run(prepare,async x=>x.value),7)
  await assert.rejects(stage.run(prepare,async()=>{throw Error('db')}),/db/)
  assert.deepEqual(events,['remove'])
  await assert.rejects(stage.run(async()=>{throw Error('commit')},()=>{}),/commit/)
  assert.deepEqual(events,['remove'])
})
test('one effect per concurrent key, release on failure',async()=>{
  const once=new SingleFlightElement()
  let calls=0
  const work=()=>++calls
  assert.deepEqual(await Promise.all([once.run('a',work),once.run('a',work),once.run('b',work)]),[1,1,2])
  await assert.rejects(once.run('a',()=>{throw Error('fail')}),/fail/)
  assert.equal(await once.run('a',work),3)
})
test('prerequisites reject missing scores above zero and invalid thresholds',()=>{
  const p=new PrerequisiteElement()
  assert.equal(p.met(['a'], new Map(),0.2),false)
  assert.equal(p.met(['a'], new Map([['a',0.5]]),0.5),true)
  assert.throws(()=>p.met([],new Map(),NaN))
})
