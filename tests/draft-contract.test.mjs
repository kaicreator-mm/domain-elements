import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {scaffold} from '../tools/scaffold.mjs'
import {validateManifest} from '../tools/validate.mjs'

const PROD=['packages/data/elements.json','packages/cli/bindings.mjs','packages/cli/catalog.json']

test('generated draft imports, executes, tests and passes the production validator',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-draft-contract-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'draft');mkdirSync(out)
  const before=PROD.map(file=>readFileSync(file))
  scaffold('data.text.reverse',out)
  const manifest=JSON.parse(readFileSync(join(out,'elements.draft.json'),'utf8'))
  assert.equal(manifest[0].contract,'text-lines-v1')
  const module=await import(pathToFileURL(join(out,'element.mjs')).href)
  assert.equal(module.reverse.name,'reverse')
  assert.deepEqual(module.reverse(manifest[0].example),manifest[0].expected)
  assert.equal(validateManifest(manifest,new Map([['data.text.reverse',module.reverse]])),manifest)
  const generated=spawnSync(process.execPath,['--test',join(out,'element.test.mjs')],{encoding:'utf8'})
  assert.equal(generated.status,0,generated.stderr)
  assert.match(readFileSync(join(out,'CHECKLIST.md'),'utf8'),/text-lines-v1/)
  assert.deepEqual(PROD.map(file=>readFileSync(file)),before)
})

test('invalid or colliding symbols leave the target directory empty',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-draft-invalid-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'draft');mkdirSync(out)
  for(const id of ['data.text.validate','data.text.eval','data.text.arguments'])
    assert.throws(()=>scaffold(id,out),error=>error.code==='INVALID_ID',id)
  assert.deepEqual(readdirSync(out),[])
})
