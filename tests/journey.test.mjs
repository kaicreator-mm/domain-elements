import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/bundle.mjs'

// Automated reuse journey: two fully independent temp consumers walk
// search -> describe -> resolve -> install -> run -> verify -> feedback.
// This proves catalog, CLI, contracts and the local log wiring. It does NOT
// prove real business adoption (docs/journey.md keeps that boundary).
const ROOT = process.cwd()
const PACK_FLAGS = ['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']

const packBoth = tmp => ['data','cli'].map(name =>
  JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',resolve(ROOT,'packages',name),
    '--json','--pack-destination',tmp,...PACK_FLAGS],{encoding:'utf8'}))[0].filename)

const consumer = t => {
  const tmp = mkdtempSync(join(tmpdir(),'de-journey-'))
  t.after(() => rmSync(tmp,{recursive:true,force:true}))
  const cwd = join(tmp,'consumer'); mkdirSync(cwd)
  writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  const npm = (...args) => execFileSync(process.execPath,[npmCli(),...args,...PACK_FLAGS],{cwd,encoding:'utf8'})
  const files = packBoth(tmp)
  npm('install',...files.map(f => join(tmp,f)))
  const bin = join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  const de = (args,input = '') => {
    const r = spawnSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8'})
    return {status:r.status,body:JSON.parse(r.stdout),stderr:r.stderr}
  }
  const feedback = entry => {
    const r = spawnSync(process.execPath,[join(ROOT,'tools/feedback.mjs'),'record',JSON.stringify(entry),join(tmp,'feedback.jsonl')],{encoding:'utf8'})
    assert.equal(r.status,0,r.stdout)
    return JSON.parse(r.stdout).result
  }
  const stats = () => {
    const r = spawnSync(process.execPath,[join(ROOT,'tools/feedback.mjs'),'stats',join(tmp,'feedback.jsonl')],{encoding:'utf8'})
    return JSON.parse(r.stdout).result
  }
  return {cwd,tmp,files,de,feedback,stats,version:JSON.parse(readFileSync(join(cwd,
    'node_modules/@kaicreator/de-data/package.json'),'utf8')).version}
}

test('Chinese journey: text dedup from natural need to feedback', t => {
  const c = consumer(t)
  const hits = c.de(['search','移除重复行'])
  assert.equal(hits.status,0)
  assert.equal(hits.body.result[0].id,'data.text.dedup')
  assert.deepEqual(Object.keys(hits.body.result[0]).sort(),['avoid','id','score','summary'])
  const d = c.de(['describe','data.text.dedup'])
  assert.equal(d.body.result.contract,'text-lines-v1')
  assert.match(d.body.result.avoid,/paired or structured records/)
  // The journey data is plain text lines, so the avoid boundary does not block adoption.
  const r = c.de(['resolve','data.text.dedup'])
  assert.equal(r.body.result[0].contract,'text-lines-v1')
  const run = c.de(['run','data.text.dedup'],'["b","a","b","a"]')
  assert.equal(run.status,0)
  assert.deepEqual(run.body,{ok:true,result:['b','a']})
  assert.equal(c.de(['verify']).body.result.length,4)
  assert.deepEqual(c.feedback({id:'data.text.dedup',version:c.version,result:'ok',ms:9}),
    {id:'data.text.dedup',version:c.version,result:'ok',ms:9})
  assert.deepEqual(c.stats().byVersion[c.version],{ok:1,reject:0,unconfirmed:0,total:1})
})

test('English journey: wrong candidate rejected by avoid, pairs adopted, reinstall offline', t => {
  const c = consumer(t)
  // 错选: generic dedup query surfaces the text element, whose avoid forbids paired records.
  const first = c.de(['describe','data.text.dedup']).body.result
  assert.match(first.avoid,/paired or structured records/)
  // The journey data is aligned pairs, so the candidate is rejected and the search is refined.
  const refined = c.de(['search','parallel corpus dedup']).body.result.map(e => e.id)
  assert.equal(refined[0],'data.pairs.dedup')
  assert.ok(!refined.includes('data.text.dedup'))
  const d = c.de(['describe','data.pairs.dedup']).body.result
  assert.equal(d.contract,'parallel-pairs-v1')
  // resolve refuses mixed contracts even when the need looks similar.
  const mixed = c.de(['resolve','data.text.dedup','data.pairs.dedup'])
  assert.equal(mixed.status,2)
  assert.equal(mixed.body.error.code,'INCOMPATIBLE_CONTRACT')
  assert.equal(c.de(['resolve','data.pairs.dedup']).body.result[0].contract,'parallel-pairs-v1')
  const run = c.de(['run','data.pairs.dedup'],
    '[{"source":"x","target":"y"},{"source":"x","target":"z"},{"source":"x","target":"y"}]')
  assert.equal(run.status,0)
  assert.deepEqual(run.body,{ok:true,result:[{source:'x',target:'y'},{source:'x',target:'z'}]})
  // Runtime rejection path is part of the journey experience, not a failure of it.
  assert.equal(c.de(['run','data.pairs.dedup'],'["not","pairs"]').body.error.code,'EXPECTED_PAIRS_ARRAY')
  assert.deepEqual(c.feedback({id:'data.pairs.dedup',version:c.version,result:'ok',ms:14}),
    {id:'data.pairs.dedup',version:c.version,result:'ok',ms:14})
  c.feedback({id:'data.pairs.dedup',version:c.version,result:'reject',code:'EXPECTED_PAIRS_ARRAY',ms:2})
  assert.deepEqual(c.stats().byVersion[c.version],{ok:1,reject:1,unconfirmed:0,total:2})
  // 离线重装: wipe node_modules and reinstall offline from the same packed tarballs.
  rmSync(join(c.cwd,'node_modules'),{recursive:true,force:true})
  assert.equal(existsSync(join(c.cwd,'node_modules')),false)
  execFileSync(process.execPath,[npmCli(),'install',...c.files.map(f => join(c.tmp,f)),...PACK_FLAGS],
    {cwd:c.cwd,encoding:'utf8'})
  const rerun = c.de(['run','data.pairs.dedup'],'[{"source":"a","target":"b"},{"source":"a","target":"b"}]')
  assert.deepEqual(rerun.body,{ok:true,result:[{source:'a',target:'b'}]})
  assert.equal(c.de(['verify']).body.result.length,4)
})
