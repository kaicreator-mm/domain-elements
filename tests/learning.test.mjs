import test from 'node:test'
import assert from 'node:assert/strict'
import {ExactAnswerElement, ChoiceSetElement} from '@kaicreator/de-data/learning'

test('exact comparison respects normalization, locale and case',()=>{
  const e=new ExactAnswerElement()
  assert.equal(e.matches(' ＡＢ ','ab',false),true)
  assert.equal(e.matches(' ＡＢ ','ab',true),false)
  assert.equal(e.matches('e\u0301','é',true),true)
  assert.equal(e.matches('ab','a b',false),false)
  assert.throws(()=>e.matches('x',null,false),TypeError)
  assert.throws(()=>e.matches('x','x',1),TypeError)
})
test('answer key resolves one nonempty option without changing order',()=>{
  const e=new ChoiceSetElement()
  assert.equal(e.resolve(Object.freeze(['first','second']),1),'second')
  for(const args of [[['a','Ａ'],0],[['a',' '],0],[['a','b'],2],[['a','b'],-1],[['a','b'],0.2],[['a'],0],[[,'a'],1],[null,0]]) {
    assert.throws(()=>e.resolve(...args),/INVALID_CHOICE_SET/)
  }
})
