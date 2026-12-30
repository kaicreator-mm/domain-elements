import test from 'node:test'
import assert from 'node:assert/strict'
import {SourceEvidenceElement} from '@kaicreator/de-core/source-evidence'
import {ChatContentElement} from '@kaicreator/de-agent/chat-content'

test('nonempty lines preserve source offsets, Unicode and repeated text',()=>{
  const evidence=new SourceEvidenceElement()
  const rows=evidence.lines('\ufeff alpha\r\n \n မြန်မာ \r\nalpha')
  assert.deepEqual(rows,[{line:1,quote:'alpha'},{line:3,quote:'မြန်မာ'},{line:4,quote:'alpha'}])
  const has=evidence.index(rows)
  rows[0].quote='other'
  assert.equal(has(1,'alph'),true)
  assert.equal(has(4,'alpha'),true)
  for(const [line,text] of [[2,'alpha'],[1,'other'],['1','alpha'],[1,' '],[3,'alpha'],[1,'ALPHA']])
    assert.equal(has(line,text),false)
  assert.throws(()=>evidence.index([rows[0],rows[0]]),/INVALID_SOURCE/)
})
const model=new ChatContentElement()
const envelope={choices:[{finish_reason:'stop',message:{role:'assistant',content:'{}'}}]}
test('strict by default, explicit compatibility only for omitted metadata',()=>{
  assert.equal(model.read(envelope),'{}')
  const sparse={choices:[{message:{content:'{}'}}]}
  assert.throws(()=>model.read(sparse),/INCOMPLETE/)
  assert.equal(model.read(sparse,{allowMissingMetadata:true}),'{}')
  assert.throws(()=>model.read(envelope,{limit:1}),/LIMIT/)
  assert.throws(()=>model.read({choices:[...envelope.choices,...envelope.choices]}))
  for(const patch of [{finish_reason:'length'},{finish_reason:null},{finish_reason:'tool_calls'}])
    assert.throws(()=>model.read({choices:[{...sparse.choices[0],...patch}]},{allowMissingMetadata:true}))
  for(const patch of [{role:'user'},{role:null},{refusal:'no'},{tool_calls:[{}]},{function_call:{}},{content:1}])
    assert.throws(()=>model.read({choices:[{message:{content:'{}',...patch}}]},{allowMissingMetadata:true}))
})
