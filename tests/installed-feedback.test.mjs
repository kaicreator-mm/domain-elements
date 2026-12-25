import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/npm-cli.mjs'

const FLAGS=['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']

test('installed de records bounded feedback independently in two clean consumers',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-installed-feedback-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const files=['data','engineering','agent','core','ui','exchange','cli'].map(name=>JSON.parse(execFileSync(process.execPath,
    [npmCli(),'pack',resolve('packages',name),'--json','--pack-destination',tmp,...FLAGS],{encoding:'utf8'}))[0].filename)
  const make=name=>{
    const cwd=join(tmp,name);mkdirSync(cwd)
    writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
    execFileSync(process.execPath,[npmCli(),'install',...files.map(file=>join(tmp,file)),...FLAGS],{cwd,encoding:'utf8'})
    const bin=join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
    return {cwd,de:(args,input='')=>spawnSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8'})}
  }
  const a=make('consumer-a'),b=make('consumer-b')
  const version=JSON.parse(readFileSync(join(a.cwd,'node_modules/@kaicreator/de-data/package.json'),'utf8')).version
  const record=(client,id,result,code)=>client.de(['feedback','record'],JSON.stringify({id,version,result,ms:3,...(code?{code}:{})}))
  assert.equal(record(a,'data.text.dedup','ok').status,0)
  assert.equal(record(a,'data.text.dedup','reject','EXPECTED_TEXT_ARRAY').status,0)
  assert.equal(record(a,'data.pairs.dedup','unconfirmed').status,0)
  const stats=JSON.parse(a.de(['feedback','stats']).stdout).result
  assert.deepEqual(stats.byVersion[version],{ok:1,reject:1,unconfirmed:1,total:3})
  assert.deepEqual(stats.byElement['data.text.dedup'][version],{ok:1,reject:1,unconfirmed:0,total:2})
  assert.deepEqual(stats.byElement['data.pairs.dedup'][version],{ok:0,reject:0,unconfirmed:1,total:1})
  assert.deepEqual(JSON.parse(b.de(['feedback','stats']).stdout).result,{byVersion:{},byElement:{},suggestions:[]})
  assert.equal(existsSync(join(b.cwd,'.local','feedback.jsonl')),false)
  assert.equal(record(b,'data.pairs.dedup','ok').status,0)
  assert.equal(JSON.parse(b.de(['feedback','stats']).stdout).result.byVersion[version].total,1)
  assert.equal(JSON.parse(a.de(['feedback','stats']).stdout).result.byVersion[version].total,3)

  for(const [input,code] of [
    ['not json','INVALID_JSON'],
    [JSON.stringify({id:'data.text.dedup',version,result:'ok',ms:1,message:'raw'}),'UNKNOWN_FIELD'],
    [JSON.stringify({id:'unknown.element.id',version,result:'ok',ms:1}),'UNKNOWN_ELEMENT'],
    [JSON.stringify({id:'data.text.dedup',version,result:'reject',ms:1}),'CODE_REQUIRED']
  ]){
    const bad=a.de(['feedback','record'],input)
    assert.equal(bad.status,2,bad.stdout)
    assert.deepEqual(JSON.parse(bad.stdout),{ok:false,error:{code}})
  }
})
