import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {scaffold} from '../tools/scaffold.mjs'
import {inspectCandidate} from '../tools/candidate.mjs'

const PROD=['packages/data/elements.json','packages/engineering/elements.json','packages/cli/bindings.mjs','packages/cli/catalog.json']
const complete=manifest=>{
  const [entry]=manifest
  entry.summary='Derived synthetic candidate with explicit behavior'
  entry.origin.change='Narrows the parent behavior for a synthetic consumer need'
  entry.origin.evidenceRef='local:candidate-test-and-generated-selftest'
  return manifest
}

test('text, pairs and directional engineering parents generate independent executable drafts',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-candidate-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const before=PROD.map(file=>readFileSync(file))
  for(const [parent,id] of [
    ['data.text.dedup','data.text.reverse'],
    ['data.pairs.dedup','data.pairs.compact'],
    ['engineering.testing.boundaries','engineering.testing.first-boundary']
  ]){
    const out=join(tmp,id);mkdirSync(out)
    const generated=scaffold(id,out,{from:parent})
    assert.equal(generated.parentId,parent)
    const manifest=JSON.parse(readFileSync(join(out,'elements.draft.json'),'utf8'))
    assert.equal(manifest[0].origin.parentVersion,'0.1.0-alpha.12')
    assert.throws(()=>inspectCandidate(out),error=>error.code==='INCOMPLETE_CANDIDATE')
    const selftest=spawnSync(process.execPath,['--test',join(out,'element.test.mjs')],{encoding:'utf8'})
    assert.equal(selftest.status,0,selftest.stderr)
    writeFileSync(join(out,'elements.draft.json'),JSON.stringify(complete(manifest),null,2))
    const accepted=inspectCandidate(out)
    assert.equal(accepted.status,'candidate')
    // Static inspection must not execute even a syntactically hostile core file.
    writeFileSync(join(out,'element.mjs'),'throw new Error("MUST_NOT_EXECUTE")')
    assert.equal(inspectCandidate(out).status,'candidate')
  }
  assert.deepEqual(PROD.map(file=>readFileSync(file)),before)
})

test('unknown parent version and incompatible contract changes are rejected',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-candidate-negative-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'draft');mkdirSync(out)
  scaffold('data.text.reverse',out,{from:'data.text.dedup'})
  const manifest=complete(JSON.parse(readFileSync(join(out,'elements.draft.json'),'utf8')))
  manifest[0].origin.parentVersion='0.0.0'
  writeFileSync(join(out,'elements.draft.json'),JSON.stringify(manifest))
  assert.throws(()=>inspectCandidate(out),error=>error.code==='PARENT_VERSION')
  manifest[0].origin.parentVersion='0.1.0-alpha.12';manifest[0].outputContract='parallel-pairs-v1'
  writeFileSync(join(out,'elements.draft.json'),JSON.stringify(manifest))
  assert.throws(()=>inspectCandidate(out),error=>error.code==='INCOMPATIBLE_CONTRACT')
})

test('existing ids and unknown parents fail before any writes',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-candidate-empty-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'draft');mkdirSync(out)
  assert.throws(()=>scaffold('data.text.dedup',out,{from:'data.text.normalize'}),error=>error.code==='ID_EXISTS')
  assert.throws(()=>scaffold('data.text.reverse',out,{from:'data.text.unknown'}),error=>error.code==='UNKNOWN_PARENT')
  assert.deepEqual(readdirSync(out),[])
})
