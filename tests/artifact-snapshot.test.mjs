import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {create} from '@kaicreator/de-artifact'

const header={packageId:'build',direction:'outbox',peer:'consumer',handoffId:'handoff-1',
  scope:{projectId:'one',versionId:'v1',repoId:'repo',ref:'main'},
  source:{repository:'test/example',commit:'1'.repeat(40),tree:'2'.repeat(40)}}
const request={header,files:[{path:'a.bin'},{path:'b.bin'}]}
function fixture(){
  const reads=[]
  const provider={async *read(path){
    reads.push(path)
    const buf=Buffer.from('ab')
    yield buf
    buf.fill(99)
    yield buf
  }}
  return {reads,endpoint:'work',endpoints:new Map([['work',provider]])}
}
test('bounded snapshots own the exact hashed chunks with one read per file',async()=>{
  const host=fixture()
  const result=await create({...host,snapshotBytes:8},request)
  assert.deepEqual(host.reads,['a.bin','b.bin'])
  for(const file of result.manifest.files){
    const data=result.snapshot.get(file.path)
    assert.equal(data.toString(),'abcc')
    assert.equal(createHash('sha256').update(data).digest('hex'),file.sha256)
  }
  const legacy=await create(fixture(),request)
  assert.deepEqual(Object.keys(legacy),['manifest','ref'])
  assert.deepEqual(result.ref,legacy.ref)
})
test('snapshot budget is host-only, aggregate, and cannot relax manifest limits',async()=>{
  const host=fixture()
  for(const snapshotBytes of [0,-1,1.5,Infinity,'8',null])
    await assert.rejects(create({...host,snapshotBytes},request),{code:'INVALID_REQUEST'})
  assert.deepEqual(host.reads,[])
  await assert.rejects(create({...host,snapshotBytes:7},request),{code:'LIMIT'})
  await assert.rejects(create({...host,snapshotBytes:8,limits:{maxFileBytes:3}},request),{code:'LIMIT'})
  assert.equal((await create(host,{...request,snapshotBytes:8})).snapshot,undefined)
})
