import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {selectBoundaries} from '@kaicreator/de-engineering'
import {exportBundle,npmCli} from '../tools/bundle.mjs'

const conflict=JSON.stringify([true,false].map(accept=>({row:{n:1},accept})))
const columns=JSON.stringify([{row:{n:1},accept:true},{row:{n:2,active:true},accept:false}])

test('direct function exposes stable domain codes for conflicts and inconsistent columns',()=>{
  assert.throws(()=>selectBoundaries(JSON.parse(conflict)),error=>error.code==='CONTRADICTORY_DECISION')
  assert.throws(()=>selectBoundaries(JSON.parse(columns)),error=>error.code==='INCONSISTENT_DECISION_COLUMNS')
})

test('installed CLI returns actionable domain errors and keeps unknown exceptions internal',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-domain-errors-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'suite');mkdirSync(out);const bundle=exportBundle(out)
  const cwd=join(tmp,'consumer');mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  execFileSync(process.execPath,[npmCli(),'install',...bundle.files.map(file=>join(out,file)),
    '--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd,encoding:'utf8'})
  const bin=join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  for(const [input,code] of [[conflict,'CONTRADICTORY_DECISION'],[columns,'INCONSISTENT_DECISION_COLUMNS']]){
    const result=spawnSync(process.execPath,[bin,'run','engineering.testing.boundaries'],{cwd,input,encoding:'utf8'})
    assert.equal(result.status,2,result.stdout)
    assert.deepEqual(JSON.parse(result.stdout),{ok:false,error:{code}})
  }
  const boundaryPath=join(cwd,'node_modules/@kaicreator/de-engineering/boundaries.mjs')
  writeFileSync(boundaryPath,"export function selectBoundaries(){throw new Error('sensitive detail')}\n")
  const unknown=spawnSync(process.execPath,[bin,'run','engineering.testing.boundaries'],{cwd,input:'[]',encoding:'utf8'})
  assert.equal(unknown.status,1)
  assert.deepEqual(JSON.parse(unknown.stdout),{ok:false,error:{code:'INTERNAL'}})
  assert.doesNotMatch(unknown.stdout,/sensitive detail/)
})
