import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {scaffold} from '../tools/scaffold.mjs'

const work = t => {
  const tmp = mkdtempSync(join(tmpdir(),'de-scaffold-'))
  t.after(() => rmSync(tmp,{recursive:true,force:true}))
  const out = join(tmp,'draft'); mkdirSync(out)
  return {tmp,out}
}
const PROD = ['packages/data/elements.json','packages/cli/bindings.mjs','packages/cli/catalog.json']
const snapshot = () => PROD.map(f => readFileSync(join(process.cwd(),f)))

test('scaffold fills an empty dir with core, manifest, skill, tests and checklist', t => {
  const {out} = work(t)
  const r = scaffold('data.text.shout',out)
  assert.equal(r.symbol,'shout')
  assert.deepEqual(r.files,['CHECKLIST.md','SKILL.md','element.mjs','element.test.mjs','elements.draft.json'].sort())
  const core = readFileSync(join(out,'element.mjs'),'utf8')
  assert.match(core,/export function shout/)
  assert.match(core,/EXPECTED_TEXT_ARRAY/)
  const manifest = JSON.parse(readFileSync(join(out,'elements.draft.json'),'utf8'))
  assert.equal(manifest[0].id,'data.text.shout')
  assert.equal(manifest[0].symbol,'shout')
  assert.equal(manifest[0].contract,'text-lines-v1')
  const generated = spawnSync(process.execPath,['--test',join(out,'element.test.mjs')],{encoding:'utf8'})
  assert.equal(generated.status,0,generated.stderr)
})

test('refuses malformed, reserved or already registered ids', t => {
  const {out} = work(t)
  for (const bad of ['nodots','data.text.','data.text.a.b','data.text.UPPER','data.text.new','data.text.null',
    'data.text.validate','data.text.eval','data.text.arguments'])
    assert.throws(() => scaffold(bad,out),e => e.code === 'INVALID_ID',bad)
  assert.throws(() => scaffold('data.text.dedup',out),e => e.code === 'ID_EXISTS')
})

test('refuses missing or non-empty dirs (no overwrite)', t => {
  const {tmp,out} = work(t)
  assert.throws(() => scaffold('data.text.shout',join(tmp,'nope')),e => e.code === 'DIR_MISSING')
  scaffold('data.text.shout',out)
  assert.throws(() => scaffold('data.text.other',out),e => e.code === 'NOT_EMPTY')
})

test('never touches production files and writes only the five fixed files', t => {
  const {out} = work(t)
  const before = snapshot()
  scaffold('data.text.shout',out)
  assert.deepEqual(snapshot(),before)
  assert.deepEqual(readdirSync(out).sort(),['CHECKLIST.md','SKILL.md','element.mjs','element.test.mjs','elements.draft.json'])
})

test('CLI emits one JSON envelope with coded refusals', t => {
  const {out} = work(t)
  const bad = spawnSync(process.execPath,['tools/scaffold.mjs','data.text.new',out],{encoding:'utf8'})
  assert.equal(bad.status,2)
  assert.deepEqual(JSON.parse(bad.stdout),{ok:false,error:{code:'INVALID_ID'}})
  const ok = spawnSync(process.execPath,['tools/scaffold.mjs','data.text.shout',out],{encoding:'utf8'})
  assert.equal(ok.status,0)
  assert.equal(JSON.parse(ok.stdout).result.symbol,'shout')
})
