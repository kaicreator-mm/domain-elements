import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,appendFileSync,unlinkSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {exportBundle,verifyBundle,npmCli} from '../tools/bundle.mjs'

const fresh=t=>{const tmp=mkdtempSync(join(tmpdir(),'de-bundle-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'bundle');mkdirSync(out);return {tmp,out}}

test('export fills an empty dir with seven packages, metadata and covered SHA256SUMS',t=>{
  const {out}=fresh(t);const b=exportBundle(out)
  assert.equal(b.version,'0.1.0-alpha.12');assert.equal(b.format,2);assert.equal(b.files.length,13)
  const sums=readFileSync(join(out,'SHA256SUMS'),'utf8')
  for(const file of [...b.files,'VERSION','packages.json'])assert.match(sums,new RegExp(`^([0-9a-f]{64})  ${file}$`,'m'))
  assert.equal(JSON.parse(readFileSync(join(out,'packages.json'),'utf8')).packages.length,13)
  assert.equal(verifyBundle(out).format,2)
})

test('refuses missing dir, non-empty dir and repeat export (no overwrite)',t=>{
  const {tmp,out}=fresh(t)
  assert.throws(()=>exportBundle(join(tmp,'nope')),e=>e.code==='DIR_MISSING')
  const dirty=join(tmp,'dirty');mkdirSync(dirty);writeFileSync(join(dirty,'keep.txt'),'x')
  assert.throws(()=>exportBundle(dirty),e=>e.code==='NOT_EMPTY')
  exportBundle(out);assert.throws(()=>exportBundle(out),e=>e.code==='NOT_EMPTY')
})

test('verify rejects checksum drift in packages and metadata',t=>{
  const {out}=fresh(t);const b=exportBundle(out)
  appendFileSync(join(out,b.files[0]),'tampered')
  assert.throws(()=>verifyBundle(out),e=>e.code==='CHECKSUM_MISMATCH')
})

test('verify rejects missing packages and missing checksums',t=>{
  const {out}=fresh(t);const b=exportBundle(out)
  unlinkSync(join(out,b.files[1]));assert.throws(()=>verifyBundle(out),e=>e.code==='MISSING_PACKAGE')
  const {out:bare}=fresh(t);assert.throws(()=>verifyBundle(bare),e=>e.code==='MISSING_SUMS')
})

test('verify rejects path escape, malformed sums, incomplete sums and version drift',t=>{
  const {out}=fresh(t);const b=exportBundle(out)
  const original=readFileSync(join(out,'SHA256SUMS'),'utf8')
  const hash=original.split('\n')[0].slice(0,64)
  writeFileSync(join(out,'SHA256SUMS'),`${hash}  ../../escape.tgz\n`)
  assert.throws(()=>verifyBundle(out),e=>e.code==='PATH_ESCAPE')
  writeFileSync(join(out,'SHA256SUMS'),'not-a-sums-line\n')
  assert.throws(()=>verifyBundle(out),e=>e.code==='MALFORMED_SUMS')
  writeFileSync(join(out,'SHA256SUMS'),original.split('\n').find(line=>line.endsWith('  '+b.files[0]))+'\n')
  assert.throws(()=>verifyBundle(out),e=>e.code==='EXTRA_PACKAGE')
  writeFileSync(join(out,'SHA256SUMS'),original)
  writeFileSync(join(out,'VERSION'),'9.9.9\n')
  assert.throws(()=>verifyBundle(out),e=>e.code==='CHECKSUM_MISMATCH')
})

test('verified bundle installs offline into a clean consumer and verifies all 18 exact ids',t=>{
  const {tmp,out}=fresh(t);const b=exportBundle(out);verifyBundle(out)
  const cwd=join(tmp,'consumer');mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  execFileSync(process.execPath,[npmCli(),'install','--offline','--ignore-scripts','--no-audit','--no-fund',
    '--loglevel=error',...b.files.map(f=>join(out,f))],{cwd,encoding:'utf8'})
  const bin='node_modules/@kaicreator/domain-elements-cli/de.mjs'
  const run=(args,input='')=>JSON.parse(execFileSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8'}))
  assert.deepEqual(run(['verify']).result,[
  'agent.context.window','agent.handoff.package','agent.llm.fields','agent.llm.route',
  'artifact.exchange','artifact.manifest','core.draft.sync','core.json.canonical',
  'data.pairs.dedup','data.text.dedup','data.text.nonempty','data.text.normalize',
  'engineering.testing.boundaries','engineering.testing.counterexamples','storage.rclone','ui.chat.page',
  'ui.dag.page','ui.list.page'])
  assert.deepEqual(run(['run','data.text.dedup'],'["a","a","b"]'),{ok:true,result:['a','b']})
})

test('CLI emits one JSON envelope with coded refusals',t=>{
  const {out}=fresh(t)
  const bad=spawnSync(process.execPath,['tools/bundle.mjs','bogus',out],{encoding:'utf8'})
  assert.equal(bad.status,2);assert.deepEqual(JSON.parse(bad.stdout),{ok:false,error:{code:'USAGE'}})
  const missing=spawnSync(process.execPath,['tools/bundle.mjs','export',join(out,'nope')],{encoding:'utf8'})
  assert.equal(missing.status,2);assert.deepEqual(JSON.parse(missing.stdout),{ok:false,error:{code:'DIR_MISSING'}})
})
