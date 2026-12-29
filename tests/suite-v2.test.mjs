import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,unlinkSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {exportBundle,verifyBundle,npmCli} from '../tools/bundle.mjs'

const FLAGS=['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']
const fixture=t=>{const tmp=mkdtempSync(join(tmpdir(),'de-suite-v2-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'suite');mkdirSync(out);const bundle=exportBundle(out);return {tmp,out,bundle}}
const refresh=(out,file)=>{const path=join(out,'SHA256SUMS');const digest=createHash('sha256').update(readFileSync(join(out,file))).digest('hex')
  writeFileSync(path,readFileSync(path,'utf8').split('\n').map(line=>line.endsWith('  '+file)?`${digest}  ${file}`:line).join('\n'))}

test('single-package consumers and seven-package CLI install with an empty cache',t=>{
  const {tmp,out,bundle}=fixture(t);verifyBundle(out)
  for(const [name,pkg,expression] of [
    ['data','de-data','import {deduplicate} from "@kaicreator/de-data";console.log(JSON.stringify(deduplicate(["A","A"])))'],
    ['engineering','de-engineering','import {selectBoundaries} from "@kaicreator/de-engineering";console.log(JSON.stringify(selectBoundaries([])))']
  ]){
    const cwd=join(tmp,name);mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
    const file=bundle.files.find(file=>file.startsWith(`kaicreator-${pkg}-`))
    execFileSync(process.execPath,[npmCli(),'install',join(out,file),...FLAGS,'--cache',join(tmp,name+'-empty-cache')],{cwd,encoding:'utf8'})
    const result=execFileSync(process.execPath,['--input-type=module','-e',expression],{cwd,encoding:'utf8'})
    assert.ok(JSON.parse(result).length>=0)
    assert.equal(existsSync(join(cwd,'node_modules/@kaicreator',name==='data'?'de-engineering':'de-data')),false)
  }
  const cwd=join(tmp,'cli');mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  execFileSync(process.execPath,[npmCli(),'install',...bundle.files.map(file=>join(out,file)),...FLAGS,'--cache',join(tmp,'cli-empty-cache')],{cwd,encoding:'utf8'})
  const bin=join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  const verify=JSON.parse(execFileSync(process.execPath,[bin,'verify'],{cwd,encoding:'utf8'})).result
  assert.equal(verify.length,18)
})

test('v2 rejects missing engineering, extras, duplicates, metadata drift and open dependencies; incomplete v2 cannot masquerade as v1',t=>{
  const {tmp,out,bundle}=fixture(t)
  const manifestPath=join(out,'packages.json'),original=readFileSync(manifestPath,'utf8')
  const manifest=JSON.parse(original)
  const reset=()=>{writeFileSync(manifestPath,original);refresh(out,'packages.json')}
  const missing=JSON.parse(original);missing.packages=missing.packages.filter(pkg=>pkg.name!=='@kaicreator/de-engineering')
  writeFileSync(manifestPath,JSON.stringify(missing));refresh(out,'packages.json')
  assert.throws(()=>verifyBundle(out),error=>error.code==='MISSING_PACKAGE')
  reset()
  copyFileSync(join(out,bundle.files[0]),join(out,'extra-package.tgz'))
  assert.throws(()=>verifyBundle(out),error=>error.code==='EXTRA_PACKAGE')
  unlinkSync(join(out,'extra-package.tgz'))
  const duplicate=JSON.parse(original);duplicate.packages.push(duplicate.packages[0])
  writeFileSync(manifestPath,JSON.stringify(duplicate));refresh(out,'packages.json')
  assert.throws(()=>verifyBundle(out),error=>error.code==='DUPLICATE_PACKAGE')
  reset()
  const drift=JSON.parse(original);drift.packages[0].version='9.9.9'
  writeFileSync(manifestPath,JSON.stringify(drift));refresh(out,'packages.json')
  assert.throws(()=>verifyBundle(out),error=>error.code==='PACKAGE_METADATA')
  reset()
  const open=JSON.parse(original);const cli=open.packages.find(pkg=>pkg.name==='@kaicreator/domain-elements-cli')
  cli.dependencies['@kaicreator/de-engineering']='9.9.9'
  writeFileSync(manifestPath,JSON.stringify(open));refresh(out,'packages.json')
  assert.throws(()=>verifyBundle(out),error=>error.code==='DEPENDENCY_NOT_CLOSED')
  reset();assert.equal(verifyBundle(out).format,2)

  const legacy=join(tmp,'legacy');mkdirSync(legacy)
  const files=bundle.files.filter(file=>/kaicreator-(de-data|domain-elements-cli)-/.test(file))
  for(const file of files)copyFileSync(join(out,file),join(legacy,file))
  writeFileSync(join(legacy,'VERSION'),bundle.version+'\n')
  writeFileSync(join(legacy,'SHA256SUMS'),files.map(file=>`${createHash('sha256').update(readFileSync(join(legacy,file))).digest('hex')}  ${file}\n`).join(''))
  assert.throws(()=>verifyBundle(legacy),error=>error.code==='DEPENDENCY_NOT_CLOSED')
})

test('a real closed two-package v1 fixture verifies and installs with an empty cache',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-legacy-v1-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const legacy=join(tmp,'suite');mkdirSync(legacy)
  const sources=[
    ['data','@kaicreator/de-data',{},
      "export const ids=['data.text.dedup','data.text.nonempty','data.text.normalize','data.pairs.dedup']"],
    ['cli','@kaicreator/domain-elements-cli',{'@kaicreator/de-data':'0.1.0-alpha.1'},
      "import {ids} from '@kaicreator/de-data';export const verify=()=>ids"]
  ]
  for(const [dir,name,dependencies,code] of sources){
    const source=join(tmp,dir);mkdirSync(source)
    writeFileSync(join(source,'package.json'),JSON.stringify({name,version:'0.1.0-alpha.1',type:'module',exports:'./index.mjs',dependencies}))
    writeFileSync(join(source,'index.mjs'),code)
    execFileSync(process.execPath,[npmCli(),'pack',source,'--json','--pack-destination',legacy,...FLAGS],{encoding:'utf8'})
  }
  const version='0.1.0-alpha.1',files=['kaicreator-de-data-0.1.0-alpha.1.tgz','kaicreator-domain-elements-cli-0.1.0-alpha.1.tgz']
  writeFileSync(join(legacy,'VERSION'),version+'\n')
  writeFileSync(join(legacy,'SHA256SUMS'),files.map(file=>`${createHash('sha256').update(readFileSync(join(legacy,file))).digest('hex')}  ${file}\n`).join(''))
  assert.equal(verifyBundle(legacy).format,1)
  const cwd=join(tmp,'consumer');mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  execFileSync(process.execPath,[npmCli(),'install',...files.map(file=>join(legacy,file)),...FLAGS,'--cache',join(tmp,'empty-cache')],{cwd,encoding:'utf8'})
  const result=execFileSync(process.execPath,['--input-type=module','-e',
    "import {verify} from '@kaicreator/domain-elements-cli';console.log(JSON.stringify(verify()))"],{cwd,encoding:'utf8'})
  assert.equal(JSON.parse(result).length,4)
})

test('same-version legacy CLI with an absent dependency still fails closure',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-legacy-open-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const version='0.1.0-alpha.1', sums=[]
  for(const name of ['de-data','domain-elements-cli']){
    const dir=join(tmp,name)
    mkdirSync(dir)
    const dependencies=name==='de-data'?{}:{'@kaicreator/de-engineering':version}
    writeFileSync(join(dir,'package.json'),JSON.stringify({name:'@kaicreator/'+name,version,dependencies}))
    const [{filename}]=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',dir,'--json','--pack-destination',tmp,...FLAGS],{encoding:'utf8'}))
    sums.push(createHash('sha256').update(readFileSync(join(tmp,filename))).digest('hex')+'  '+filename)
  }
  writeFileSync(join(tmp,'SHA256SUMS'),sums.join('\n')+'\n')
  writeFileSync(join(tmp,'VERSION'),version+'\n')
  assert.throws(()=>verifyBundle(tmp),error=>error.code==='DEPENDENCY_NOT_CLOSED')
})
