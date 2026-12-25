import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {exportBundle,verifyBundle,npmCli} from '../tools/bundle.mjs'

const FLAGS=['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']
const suite=t=>{const tmp=mkdtempSync(join(tmpdir(),'de-agent-offline-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'suite');mkdirSync(out);const bundle=exportBundle(out);verifyBundle(out)
  const sums=readFileSync(join(out,'SHA256SUMS'),'utf8')
  for(const file of bundle.files){const digest=createHash('sha256').update(readFileSync(join(out,file))).digest('hex')
    assert.match(sums,new RegExp(digest+'  '+file))}
  return {tmp,out,bundle}}
const consumer=(fixture,name,t)=>{
  const cwd=join(fixture.tmp,name);mkdirSync(cwd);writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  const install=()=>execFileSync(process.execPath,[npmCli(),'install',...fixture.bundle.files.map(file=>join(fixture.out,file)),...FLAGS],{cwd,encoding:'utf8'})
  install()
  const bin=join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  const de=(args,input='')=>{const result=spawnSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8'})
    return {status:result.status,body:JSON.parse(result.stdout),stderr:result.stderr}}
  const feedback=(id,result,code)=>de(['feedback','record'],JSON.stringify({id,version:'0.1.0-alpha.2',result,ms:2,...(code?{code}:{})}))
  t.diagnostic(`${name} offline suite: ${fixture.bundle.files.map(file=>createHash('sha256').update(readFileSync(join(fixture.out,file))).digest('hex')).join(',')} on ${process.platform}`)
  return {cwd,bin,de,feedback,reinstall:()=>{rmSync(join(cwd,'node_modules'),{recursive:true,force:true});install()}}
}

test('Chinese source-free consumer: paired corpus, bounded feedback and independent log',t=>{
  const fixture=suite(t),c=consumer(fixture,'chinese',t)
  const hits=c.de(['search','中缅翻译数据去重'])
  assert.equal(hits.status,0);const id=hits.body.result[0].id
  assert.equal(id,'data.pairs.dedup')
  assert.equal(c.de(['describe',id]).body.result.inputContract,'parallel-pairs-v1')
  assert.equal(c.de(['resolve',id]).body.result[0].inputContract,'parallel-pairs-v1')
  const input=[{source:'အ',target:'ာ'},{source:'x',target:'y'},{source:'အ',target:'ာ'}]
  const run=c.de(['run',id],JSON.stringify(input))
  assert.deepEqual(run.body,{ok:true,result:[input[0],input[1]]})
  assert.equal(c.feedback(id,'ok').status,0)
  assert.equal(c.de(['run',id],'["not-pairs"]').body.error.code,'EXPECTED_PAIRS_ARRAY')
  assert.equal(c.feedback(id,'reject','EXPECTED_PAIRS_ARRAY').status,0)
  assert.equal(c.feedback(id,'unconfirmed').status,0)
  const stats=c.de(['feedback','stats']).body.result
  assert.deepEqual(stats.byVersion['0.1.0-alpha.2'],{ok:1,reject:1,unconfirmed:1,total:3})
  assert.deepEqual(stats.byElement[id]['0.1.0-alpha.2'],{ok:1,reject:1,unconfirmed:1,total:3})
  assert.match(readFileSync(join(c.cwd,'.local','feedback.jsonl'),'utf8'),/data\.pairs\.dedup/)
  c.reinstall()
  assert.equal(c.de(['verify']).body.result.length,18)
  assert.deepEqual(c.de(['run',id],JSON.stringify(input)).body.result,[input[0],input[1]])
})

test('English source-free consumer: counterexamples, boundaries, mismatch rejection and isolated stats',t=>{
  const fixture=suite(t),c=consumer(fixture,'english',t)
  const counter=c.de(['search','counterexamples']).body.result[0].id
  assert.equal(counter,'engineering.testing.counterexamples')
  const observations=[{row:{id:'A'},expected:true,observed:false},{row:{id:'B'},expected:true,observed:false},
    {row:{id:'C'},expected:false,observed:true}]
  assert.equal(c.de(['resolve',counter]).status,0)
  assert.deepEqual(c.de(['run',counter],JSON.stringify(observations)).body.result.map(item=>item.row.id),['A','C','B'])
  assert.equal(c.feedback(counter,'ok').status,0)
  const boundary=c.de(['search','decision boundary pairs']).body.result[0].id
  assert.equal(boundary,'engineering.testing.boundaries')
  const decisions=[{row:{n:1,active:true},accept:false},{row:{n:2,active:true},accept:true},{row:{n:3,active:true},accept:true}]
  const pairs=c.de(['run',boundary],JSON.stringify(decisions)).body.result
  assert.equal(pairs.length,1);assert.equal(pairs[0].field,'n');assert.equal(pairs[0].left.row.n,1);assert.equal(pairs[0].right.row.n,2)
  assert.equal(c.feedback(boundary,'ok').status,0)
  const mismatch=c.de(['run','data.text.dedup',counter],JSON.stringify(observations))
  assert.equal(mismatch.status,2);assert.equal(mismatch.body.error.code,'INCOMPATIBLE_CONTRACT')
  assert.equal(c.feedback(counter,'unconfirmed').status,0)
  const stats=c.de(['feedback','stats']).body.result
  assert.deepEqual(stats.byVersion['0.1.0-alpha.2'],{ok:2,reject:0,unconfirmed:1,total:3})
  assert.equal(stats.byElement[counter]['0.1.0-alpha.2'].total,2)
  assert.equal(stats.byElement[boundary]['0.1.0-alpha.2'].total,1)
  assert.ok(!stats.byElement['data.pairs.dedup'])
  c.reinstall()
  assert.equal(c.de(['verify']).body.result.length,18)
  assert.deepEqual(c.de(['run',boundary],JSON.stringify(decisions)).body.result,pairs)
})
