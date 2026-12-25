import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {deduplicatePairs} from '../packages/data/index.mjs'
import {search,describe,plan,run,verify} from '@kaicreator/domain-elements-cli'
import {npmCli} from '../tools/bundle.mjs'

const id = 'data.pairs.dedup'
const p = (source,target) => ({source,target})

test('dedup uses the full pair as the unit and keeps one-to-many, many-to-one and order', () => {
  const pairs = [p('a','b'),p('a','c'),p('a','b'),p('x','b'),p('a','c')]
  assert.deepEqual(deduplicatePairs(pairs),[p('a','b'),p('a','c'),p('x','b')])
  assert.deepEqual(deduplicatePairs([]),[])
})

test('structured comparison is immune to separator collisions', () => {
  // A naive "source+SEP+target" key would merge these; exact pair keys must not.
  const pairs = [p('a\u0000b','c'),p('a','b\u0000c'),p('a|b','c'),p('a','b|c'),p('a\u0000b','c'),
    p('{"source":"a","target":"b"}','x'),p('a','{"source":"a","target":"b"}')]
  const out = deduplicatePairs(pairs)
  // The repeated ('a\u0000b','c') is the only true duplicate; a naive joined key
  // would also merge ('a\u0000b','c') with ('a','b\u0000c') — it must not.
  assert.equal(out.length,6)
  assert.deepEqual(out[0],p('a\u0000b','c'))
  assert.deepEqual(out[1],p('a','b\u0000c'))
  assert.deepEqual(out[4],p('{"source":"a","target":"b"}','x'))
})

test('exact match only: Burmese and combining marks are never normalized away', () => {
  const pairs = [p('အ','ာ'),p('အ','ာ'),p('e\u0301','é'),p('é','e\u0301')]
  assert.deepEqual(deduplicatePairs(pairs),[p('အ','ာ'),p('e\u0301','é'),p('é','e\u0301')])
  const original = Object.freeze([p('a','b')])
  assert.deepEqual(deduplicatePairs(original),[p('a','b')])
})

test('rejects null, missing fields, extra fields and oversized arrays', () => {
  for (const bad of [null,42,'x',[null],[p('a')],[{source:'a',target:'b',extra:1}],[[p('a','b')]],
    [p('a',5)],Array(50001).fill(p('a','b'))])
    assert.throws(() => deduplicatePairs(bad),/EXPECTED_PAIRS_ARRAY/,JSON.stringify(bad).slice(0,40))
})

test('registry exposes the pairs contract and plan rejects mixed pipelines', () => {
  const d = describe(id)
  assert.equal(d.contract,'parallel-pairs-v1')
  assert.equal(d.symbol,'deduplicatePairs')
  const text = 'data.text.dedup'
  for (const mixed of [[text,id],[id,text],[text,'data.text.nonempty',id]])
    assert.throws(() => plan(mixed),/INCOMPATIBLE_CONTRACT/,mixed.join('+'))
  assert.equal(plan([id])[0].contract,'parallel-pairs-v1')
  assert.deepEqual(run([id],[p('a','b'),p('a','b')]),[p('a','b')])
  for (const bad of [null,['a','b'],[p('a')]])
    assert.throws(() => run([id],bad),/EXPECTED_PAIRS_ARRAY/,JSON.stringify(bad).slice(0,40))
})

test('search serves pair intents and keeps text dedup out of parallel-corpus queries', () => {
  assert.equal(search('句对去重')[0].id,id)
  assert.equal(search('parallel')[0].id,id)
  const corpus = search('平行语料').map(e => e.id)
  assert.equal(corpus[0],id)
  assert.ok(!corpus.includes('data.text.dedup'))
})

test('verify covers all eighteen verified ids', () => {
  assert.deepEqual(verify(),
    [
    'agent.context.window','agent.handoff.package','agent.llm.fields','agent.llm.route',
    'artifact.exchange','artifact.manifest','core.draft.sync','core.json.canonical',
    'data.pairs.dedup','data.text.dedup','data.text.nonempty','data.text.normalize',
    'engineering.testing.boundaries','engineering.testing.counterexamples','storage.rclone','ui.chat.page',
    'ui.dag.page','ui.list.page'])
})

test('CLI runs pairs dedup and refuses mixed pipelines with one JSON envelope', () => {
  const cli = (args,input = '') => {
    const r = spawnSync(process.execPath,['packages/cli/de.mjs',...args],{input,encoding:'utf8'})
    return {status:r.status,body:JSON.parse(r.stdout)}
  }
  const ok = cli(['run',id],'[{"source":"အ","target":"ာ"},{"source":"a","target":"b"},{"source":"အ","target":"ာ"}]')
  assert.equal(ok.status,0)
  assert.deepEqual(ok.body,{ok:true,result:[p('အ','ာ'),p('a','b')]})
  const mixed = cli(['run','data.text.dedup',id],'[]')
  assert.equal(mixed.status,2)
  assert.deepEqual(mixed.body,{ok:false,error:{code:'INCOMPATIBLE_CONTRACT'}})
})

test('external offline install serves pairs dedup end to end', t => {
  const tmp = mkdtempSync(join(tmpdir(),'de-pairs-'))
  t.after(() => rmSync(tmp,{recursive:true,force:true}))
  const npm = (cwd,...args) => execFileSync(process.execPath,[npmCli(),...args,
    '--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd,encoding:'utf8'})
  const files = ['data','engineering','agent','core','ui','exchange','cli'].map(name => JSON.parse(npm(tmp,'pack',resolve('packages',name),'--json'))[0].filename)
  const cwd = join(tmp,'consumer'); mkdirSync(cwd)
  writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  npm(cwd,'install',...files.map(f => join(tmp,f)))
  const bin = 'node_modules/@kaicreator/domain-elements-cli/de.mjs'
  const node = (args,input = '') => JSON.parse(execFileSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8'}))
  assert.equal(node(['verify']).result.length,18)
  assert.deepEqual(node(['run',id],'[{"source":"x","target":"y"},{"source":"x","target":"y"}]'),
    {ok:true,result:[p('x','y')]})
})
