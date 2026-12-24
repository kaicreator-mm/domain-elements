import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,existsSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/npm-cli.mjs'

test('pinned Tally original and installed engineering package agree on development and boundary vectors',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-tally-consumer-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const [pack]=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',resolve('packages/engineering'),
    '--json','--pack-destination',tmp,'--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{encoding:'utf8'}))
  const cwd=join(tmp,'consumer');mkdirSync(cwd)
  writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  execFileSync(process.execPath,[npmCli(),'install',join(tmp,pack.filename),'--offline','--ignore-scripts',
    '--no-audit','--no-fund','--loglevel=error','--cache',join(tmp,'empty-cache')],{cwd,encoding:'utf8'})
  for(const file of ['compare.mjs','original-counterexample.mjs'])
    copyFileSync(resolve('examples/tally-consumer',file),join(cwd,file))
  const result=JSON.parse(execFileSync(process.execPath,[join(cwd,'compare.mjs')],{cwd,encoding:'utf8'}))
  assert.equal(existsSync(join(cwd,'node_modules/@kaicreator/de-data')),false)
  assert.equal(existsSync(join(cwd,'node_modules/@kaicreator/domain-elements-cli')),false)
  assert.deepEqual(result.development.original,result.development.packaged)
  assert.deepEqual(result.development.packaged.map(item=>[item.row.n,item.observed]),[[3,false],[8,true],[0,'NON_BOOLEAN']])
  assert.deepEqual(result.duplicates.original,result.duplicates.packaged)
  assert.deepEqual(result.duplicates.packaged.map(item=>item.row.n),[3,4,8])
  assert.deepEqual(result.categories.original,result.categories.packaged)
  assert.deepEqual(result.categories.packaged.map(item=>item.row.id),['A','B','C'])
  assert.ok(result.categories.packaged.length<=3)
})
