import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {CONTRACTS,validateManifest} from '../tools/validate.mjs'
import {describe,plan,run} from '../packages/cli/registry.mjs'
import elements from '../packages/data/elements.json' with {type:'json'}

const ids = ['data.text.normalize','data.text.nonempty','data.text.dedup']

test('existing entries explicitly declare their family contract', () => {
  for (const e of elements)
    assert.equal(e.contract, e.id.startsWith('data.pairs.') ? 'parallel-pairs-v1' : 'text-lines-v1', e.id)
  for (const id of ids) {
    const d = describe(id)
    assert.equal(d.contract,'text-lines-v1')
    assert.deepEqual(d.input,CONTRACTS['text-lines-v1'].input)
    assert.deepEqual(d.output,CONTRACTS['text-lines-v1'].output)
  }
  assert.deepEqual(plan(ids).map(s => s.contract),['text-lines-v1','text-lines-v1','text-lines-v1'])
})

test('parallel-pairs-v1 contract uses {source,target} string records, text contract unchanged', () => {
  const c = CONTRACTS['parallel-pairs-v1']
  assert.deepEqual(c.input.items.properties,{source:{type:'string'},target:{type:'string'}})
  assert.deepEqual(c.input.items.required,['source','target'])
  assert.equal(c.input.items.additionalProperties,false)
  assert.equal(c.input.maxItems,50000)
  assert.deepEqual(c.input,c.output)
  assert.deepEqual(CONTRACTS['text-lines-v1'].input,{type:'array',items:{type:'string'},maxItems:50000})
  assert.deepEqual(CONTRACTS['text-lines-v1'].input,CONTRACTS['text-lines-v1'].output)
})

test('synthetic pairs entries validate in memory only, never in production files', () => {
  const pairsDedup = pairs => {
    if (!Array.isArray(pairs) || Array.from(pairs).some(p => !p || typeof p !== 'object' ||
        Array.isArray(p) || Object.keys(p).length !== 2 ||
        typeof p.source !== 'string' || typeof p.target !== 'string'))
      throw new TypeError('EXPECTED_PAIRS_ARRAY')
    return [...new Map(pairs.map(p => [JSON.stringify([p.source,p.target]),p])).values()]
  }
  const good = {id:'data.pairs.dedup',symbol:'pairsDedup',contract:'parallel-pairs-v1',
    summary:'Exact sentence-pair deduplication / 句对精确去重',terms:['pairs','句对去重'],
    avoid:'Independent line dedup',example:[{source:'a',target:'b'},{source:'a',target:'b'}],
    expected:[{source:'a',target:'b'}]}
  const bindings = new Map([['data.pairs.dedup',pairsDedup]])
  assert.deepEqual(validateManifest([structuredClone(good)],bindings),[good])
  for (const [mutate,code] of [
    [m => { delete m.example[0].target },'SAMPLE_MISMATCH'],
    [m => { m.example[0].extra = 1 },'SAMPLE_MISMATCH'],
    [m => { m.example = 'nope' },'SAMPLE_MISMATCH'],
    [m => { m.expected = [{source:'a'}] },'SAMPLE_MISMATCH'],
    [m => { m.contract = 'text-lines-v1' },'SAMPLE_MISMATCH'],
    [m => { m.contract = 'nope' },'UNKNOWN_CONTRACT']
  ]) {
    const bad = structuredClone(good)
    mutate(bad)
    assert.throws(() => validateManifest([bad],bindings),e => e.code === code,
      JSON.stringify(bad).slice(0,60))
  }
})

test('run keeps text behavior and checks the input boundary', () => {
  assert.deepEqual(run(ids,[' အ ','  ','အ','e\u0301','é','A','a']),['အ','é','A','a'])
  for (const bad of ['nope',42,{source:'a',target:'b'},[{source:'a',target:'b'}]])
    assert.throws(() => run(ids,bad),/EXPECTED_TEXT_ARRAY/,JSON.stringify(bad))
})

test('CLI maps a pairs-shaped input to the EXPECTED_TEXT_ARRAY envelope', () => {
  const p = spawnSync(process.execPath,['packages/cli/de.mjs','run',...ids],
    {input:'[{"source":"a","target":"b"}]',encoding:'utf8'})
  assert.equal(p.status,2)
  assert.deepEqual(JSON.parse(p.stdout),{ok:false,error:{code:'EXPECTED_TEXT_ARRAY'}})
})
