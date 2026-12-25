import test from 'node:test'
import assert from 'node:assert/strict'
import {CONTRACTS,matchesSchema,assertContract} from '../packages/cli/contracts.mjs'
import {validateManifest} from '../tools/validate.mjs'
import {run} from '../packages/cli/registry.mjs'
import {bindings} from '../packages/cli/bindings.mjs'

const observation={row:{n:1,active:true},expected:true,observed:false}
const decision={row:{n:1,active:true},accept:false}

test('engineering schemas accept bounded rows and reject prototype keys, extras, unsafe numbers and bad enums',()=>{
  assertContract('observations-v1',[observation])
  assertContract('decisions-v1',[decision])
  assertContract('boundary-pairs-v1',[{field:'n',left:decision,right:{row:{n:2,active:true},accept:true}}])
  const badValues=[
    {...observation,row:{constructor:'x'}},
    {...observation,extra:true},
    {...observation,observed:'MAYBE'},
    {...observation,row:{n:Number.MAX_SAFE_INTEGER+1}},
    {...observation,row:{n:Infinity}},
    {...observation,row:{}}
  ]
  for(const bad of badValues)
    assert.throws(()=>assertContract('observations-v1',[bad]),error=>error.code==='EXPECTED_OBSERVATIONS_ARRAY')
  assert.equal(matchesSchema(CONTRACTS['observations-v1'].input,Array(4097).fill(observation)),false)
  const parsed=JSON.parse('{"row":{"__proto__":"x"},"expected":true,"observed":true}')
  assert.equal(matchesSchema(CONTRACTS['observations-v1'].input,[parsed]),false)
})

test('manifest normalizes directional contracts and rejects conflicts in memory',()=>{
  function convert(lines){return lines.map(source=>({source,target:source}))}
  const item={id:'data.synthetic.convert',symbol:'convert',inputContract:'text-lines-v1',
    outputContract:'parallel-pairs-v1',summary:'Synthetic directional conversion',terms:['synthetic'],
    avoid:'Production registration',example:['a'],expected:[{source:'a',target:'a'}]}
  assert.equal(validateManifest([item],new Map([['data.synthetic.convert',convert]]))[0],item)
  for(const patch of [
    {contract:'text-lines-v1'},
    {inputContract:'unknown-v1'},
    {outputContract:'unknown-v1'}
  ])assert.throws(()=>validateManifest([{...item,...patch}],new Map([['data.synthetic.convert',convert]])),
    error=>['CONTRACT_CONFLICT','UNKNOWN_CONTRACT'].includes(error.code))
})

test('mixed pipelines execute zero steps and bad intermediate output stops the next step',t=>{
  const text='data.text.dedup',pairs='data.pairs.dedup',next='data.text.nonempty'
  const originalText=bindings.get(text),originalPairs=bindings.get(pairs),originalNext=bindings.get(next)
  t.after(()=>{bindings.set(text,originalText);bindings.set(pairs,originalPairs);bindings.set(next,originalNext)})
  let calls=0
  bindings.set(text,()=>{calls++;return []})
  assert.throws(()=>run([text,pairs],[]),error=>error.code==='INCOMPATIBLE_CONTRACT')
  assert.equal(calls,0)
  bindings.set(text,()=>[1])
  bindings.set(next,()=>{calls++;return []})
  assert.throws(()=>run([text,next],['a']),error=>error.code==='OUTPUT_CONTRACT')
  assert.equal(calls,0)
  bindings.set(text,originalText)
  bindings.set(next,originalNext)
  assert.deepEqual(run([text,next],['a','','a']),['a'])
})

test('contract module loads without repository tools or element bindings',async()=>{
  const module=await import('../packages/cli/contracts.mjs')
  assert.equal(typeof module.assertContract,'function')
  assert.deepEqual(Object.keys(module.CONTRACTS).sort(),
    ['boundary-pairs-v1','chat-query-v1','chat-view-v1','dag-view-v1','decisions-v1','draft-sync-v1',
    'draft-v1','exchange-request-v1','exchange-result-v1','flat-row-v1','handoff-request-v1',
    'handoff-result-v1','history-budget-v1','list-query-v1','list-view-v1','manifest-request-v1',
    'manifest-result-v1','observations-v1','parallel-pairs-v1','policy-v1','rclone-request-v1',
    'rclone-result-v1','recent-turns-v1','reply-v1','selection-v1','string-fields-v1',
    'string-v1','task-graph-v1','text-lines-v1'])
})
