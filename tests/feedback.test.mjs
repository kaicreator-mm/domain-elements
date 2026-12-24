import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,existsSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {record,stats,DEFAULT_FILE} from '../tools/feedback.mjs'

const work = t => {
  const tmp = mkdtempSync(join(tmpdir(),'de-feedback-'))
  t.after(() => rmSync(tmp,{recursive:true,force:true}))
  return {tmp,file:join(tmp,'feedback.jsonl')}
}
const entry = over => ({id:'data.text.dedup',version:'0.1.0-alpha.1',result:'ok',ms:12,...over})

test('record appends bounded JSONL lines and stats groups by version', t => {
  const {file} = work(t)
  record(entry(),{file})
  record(entry({result:'reject',code:'EXPECTED_TEXT_ARRAY',ms:3}),{file})
  record(entry({version:'0.2.0',result:'unconfirmed'}),{file})
  const lines = readFileSync(file,'utf8').trim().split('\n')
  assert.equal(lines.length,3)
  assert.deepEqual(JSON.parse(lines[0]),{id:'data.text.dedup',version:'0.1.0-alpha.1',result:'ok',ms:12})
  const s = stats({file})
  assert.deepEqual(s.byVersion['0.1.0-alpha.1'],{ok:1,reject:1,unconfirmed:0,total:2})
  assert.deepEqual(s.byVersion['0.2.0'],{ok:0,reject:0,unconfirmed:1,total:1})
  assert.deepEqual(Object.keys(s.byVersion),['0.1.0-alpha.1','0.2.0'])
  assert.deepEqual(s.byElement['data.text.dedup']['0.1.0-alpha.1'],{ok:1,reject:1,unconfirmed:0,total:2})
  assert.deepEqual(s.byElement['data.text.dedup']['0.2.0'],{ok:0,reject:0,unconfirmed:1,total:1})
})

test('arbitrary free text can never enter the log', t => {
  const {file} = work(t)
  for (const [bad,code] of [
    [entry({message:'user said: 我的生活句子'}),'UNKNOWN_FIELD'],
    [entry({note:'raw sample data'}),'UNKNOWN_FIELD'],
    [entry({code:'some free text'}),'INVALID_CODE'],
    [entry({result:'reject'}),'CODE_REQUIRED'],
    [entry({result:'excellent'}),'INVALID_RESULT'],
    [entry({id:'data.unknown.element'}),'UNKNOWN_ELEMENT'],
    [entry({ms:-1}),'INVALID_MS'],
    [entry({ms:1.5}),'INVALID_MS'],
    [entry({version:'latest'}),'INVALID_VERSION'],
    [null,'INVALID_ENTRY']
  ]) assert.throws(() => record(bad,{file}),e => e.code === code,JSON.stringify(bad)?.slice(0,60))
  assert.equal(existsSync(file),false)
})

test('default is no write and no upload: stats never creates the file', t => {
  const {tmp,file} = work(t)
  assert.deepEqual(stats({file:join(tmp,'missing.jsonl')}),{byVersion:{},byElement:{},suggestions:[]})
  assert.equal(existsSync(join(tmp,'missing.jsonl')),false)
  assert.ok(DEFAULT_FILE.replace(/\\/g,'/').endsWith('.local/feedback.jsonl'))
})

test('CLI record and stats emit one JSON envelope; stats on missing file stays empty', t => {
  const {file} = work(t)
  const rec = spawnSync(process.execPath,['tools/feedback.mjs','record',
    '{"id":"data.pairs.dedup","version":"0.1.0-alpha.1","result":"ok","ms":5}',file],{encoding:'utf8'})
  assert.equal(rec.status,0,rec.stderr)
  assert.deepEqual(JSON.parse(rec.stdout).result,{id:'data.pairs.dedup',version:'0.1.0-alpha.1',result:'ok',ms:5})
  const bad = spawnSync(process.execPath,['tools/feedback.mjs','record',
    '{"id":"x","version":"0.1.0-alpha.1","result":"ok","ms":5}',file],{encoding:'utf8'})
  assert.equal(bad.status,2)
  assert.deepEqual(JSON.parse(bad.stdout),{ok:false,error:{code:'UNKNOWN_ELEMENT'}})
  const empty = spawnSync(process.execPath,['tools/feedback.mjs','stats',join(file,'..','none.jsonl')],{encoding:'utf8'})
  assert.equal(empty.status,0)
  assert.deepEqual(JSON.parse(empty.stdout).result,{byVersion:{},byElement:{},suggestions:[]})
  const usage = spawnSync(process.execPath,['tools/feedback.mjs'],{encoding:'utf8'})
  assert.equal(usage.status,2)
  assert.deepEqual(JSON.parse(usage.stdout),{ok:false,error:{code:'USAGE'}})
})
