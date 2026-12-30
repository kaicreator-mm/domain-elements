import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,copyFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspect,inspectV2,plan,verifyCatalog,decodeWire,parseWire} from '@kaicreator/domain-elements-cli'
import {deliverArtifact} from '@kaicreator/de-exchange/transport'
import vectors from '../conformance/vectors.json' with {type:'json'}
import queries from '../conformance/query-vectors.json' with {type:'json'}
import frozen from '../conformance/r7-ids.json' with {type:'json'}

test('R8-01..03 v1 unaffected and offline discovery without implementation packages',t=>{
  const rows=inspectV2(),query=inspectV2('python')[0]
  assert.equal(rows.length,68)
  assert.deepEqual(rows.slice(0,-1).map(c=>c.id),frozen)
  assert.deepEqual(inspect().map(c=>c.id),frozen)
  assert.equal(rows.filter(c=>c.use==='local').length,18)
  assert.equal(query.implementations.length,2)
  assert.throws(()=>plan([query.id]))
  assert.throws(()=>verifyCatalog([query,query]))
  assert.throws(()=>verifyCatalog([query,{...query,id:'other',aliases:[query.id]}]))
  assert.throws(()=>verifyCatalog([{...query,module:'untrusted'}]))
  const b=structuredClone(query)
  b.profile='v2'
  verifyCatalog([query,b])
  b.inputs[0].schemaDigest='2'.repeat(64)
  assert.throws(()=>verifyCatalog([query,b]))
  const dir=mkdtempSync(join(tmpdir(),'de-discovery-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const name of ['de.mjs','discovery.mjs','index.v2.json'])copyFileSync(new URL('../packages/cli/'+name,import.meta.url),join(dir,name))
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,['de.mjs','inspect-v2','python'],{cwd:dir})).result,[query])
})
test('R8-04 validate original tokens, byte limits, depth and decoded duplicates',()=>{
  for(const s of ['{"n":9007199254740993}','-0','1e1','1.5','[1,]','{}0','{"a":1,"\\u0061":2}',
    '"\\ud800"',' '.repeat(65537),'{"__proto__":0}','['.repeat(17)+'0'+']'.repeat(17),Buffer.from([0xff])])
    assert.throws(()=>parseWire(s))
  assert.deepEqual(parseWire(' [0,false,null,"😀",-9007199254740991] '),[0,false,null,'😀',-9007199254740991])
})
test('R8-06 both profile vector sets and hostile additions',()=>{
  for(const {input,valid} of vectors){
    const read=()=>decodeWire('outcome@1',JSON.stringify(input))
    if(valid)assert.deepEqual(read(),input)
    else assert.throws(read)
  }
  for(const {expected,...x} of queries)assert.deepEqual(decodeWire('integer-query@1',JSON.stringify(x)),x)
  for(const x of [{source:[true]},{predicate:'unknown'},{limits:{maxVisited:-1,maxReturned:0}}]){
    const {expected,...q}=queries[0]
    assert.throws(()=>decodeWire('integer-query@1',JSON.stringify({...q,...x})))
  }
})
test('R8-08 strict action shapes and read-only selection',()=>{
  const x={decisionKey:'d',intentId:'i',revision:1,action:'cancel'}
  assert.deepEqual(decodeWire('reply@1',JSON.stringify(x)),x)
  assert.throws(()=>decodeWire('reply@1',JSON.stringify({...x,values:{}})))
  assert.throws(()=>decodeWire('candidate@1','{"binding":{},"value":{}}'))
  const s={ref:{scope:'p',host:'h',graphId:'g',revision:'1'},nodeId:'a',sourceDigest:'d',projection:'expanded'}
  assert.deepEqual(decodeWire('selection@1',JSON.stringify(s)),s)
  assert.throws(()=>decodeWire('selection@1',JSON.stringify({...s,editable:true})))
})
test('R8-09 revoke during readback cannot reveal mismatch',async()=>{
  let live=true
  const req={scope:'s',artifactRef:'a',requestId:'r',digest:'a'.repeat(64)}
  await assert.rejects(deliverArtifact(req,{authorize:()=>live,reserve:()=>'pending',
    readbackDigest(){live=false;return 'b'.repeat(64)}}),/DENIED/)
})
