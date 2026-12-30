import test from 'node:test'
import assert from 'node:assert/strict'
import {ReviewStreakElement} from '@kaicreator/de-data/review'

test('only request history needed for a possible transition',()=>{
  const streak = new ReviewStreakElement([3,4], 3)
  assert.equal(streak.historyLimit(2),0)
  assert.equal(streak.historyLimit(4),2)
  assert.equal(streak.reached(3,[4]),false)
  assert.equal(streak.reached(4,[3,2,4]),false)
  assert.equal(streak.reached(2,[3,4,4]),false)
  assert.equal(new ReviewStreakElement([1],1).reached(1,[]),true)
})
test('newest first, stop at threshold or first gap and snapshot policy',()=>{
  const ratings = [3,4]
  const streak = new ReviewStreakElement(ratings,2)
  ratings.length=0
  function* history(first){yield first; throw Error('overread')}
  assert.equal(streak.reached(3,history(4)),true)
  assert.equal(streak.reached(4,history(2)),false)
  assert.equal(streak.reached(1,history(4)),false)
  for(const threshold of [-1,0,1.5,NaN])assert.throws(()=>new ReviewStreakElement([1],threshold))
  assert.throws(()=>new ReviewStreakElement([],2))
})
