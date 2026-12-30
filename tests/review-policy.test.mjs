import assert from 'node:assert/strict'
import test from 'node:test'
import {PrioritySelectionElement, KnowledgeTracingElement, ReviewIntervalElement} from '@kaicreator/de-data/review'

test('priority respects order, skips disabled queues, stops on first match',()=>{
  const picker=new PrioritySelectionElement()
  const queues=Object.freeze([{reason:'a',items:[1],enabled:false},{reason:'b',items:Object.freeze([2,3,4])}])
  const visited=[]
  assert.deepEqual(picker.select(queues,n=>{visited.push(n);return n===3}),{reason:'b',item:3})
  assert.deepEqual(visited,[2,3])
  assert.equal(picker.select(queues,()=>false),undefined)
  assert.throws(()=>picker.select(queues,async()=>false),/SYNC_PREDICATE/)
})
test('BKT separates observation from transition and rejects bad probabilities',()=>{
  const model=new KnowledgeTracingElement()
  const p=Object.freeze({slip:0.1,guess:0.2,learn:0.3})
  assert.equal(model.update(0.5,true,p),0.9/1.1+(1-0.9/1.1)*0.3)
  assert.ok(model.update(0.5,false,p)<0.5)
  assert.equal(model.update(0,true,{...p,guess:0}),0)
  for(const x of [NaN,Infinity,-1,1.1]) {
    assert.throws(()=>model.update(x,true,p))
    assert.throws(()=>model.update(0.5,true,{...p,slip:x}))
  }
  assert.throws(()=>model.update(0.5,true,{...p,guess:0.9}))
  assert.throws(()=>model.update(0.5,1,p))
})
test('box bounds and exponential retention are independent of grading policy',()=>{
  const review=new ReviewIntervalElement()
  assert.equal(review.nextBox(2,true,3),3)
  assert.equal(review.nextBox(3,true,3),3)
  assert.equal(review.nextBox(3,false,3),0)
  assert.equal(review.retention(0,0),1)
  assert.equal(review.retention(3,3),0.9)
  assert.equal(review.days(0,0.9),1)
  assert.equal(review.days(5,0.9),5)
  assert.equal(review.days(5,0.9,'legacy'),Math.ceil(5*Math.log(0.9)/Math.log(0.9)))
  assert.throws(()=>review.days(5,0.9,'unknown'))
  assert.throws(()=>review.nextBox(-1,true,3))
  for(const r of [0,1,NaN]) assert.throws(()=>review.days(3,r))
})
