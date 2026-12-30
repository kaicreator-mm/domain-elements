import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from '@kaicreator/de-net'

const input={path:'/invoke',method:'POST',body:'中文'}
function provider(){
  const seen=[]
  const host={origin:'https://example.invalid',methods:['POST'],headers:{Authorization:'Bearer fixture'},
    fetch:async (_,opts)=>{
      seen.push(new Headers(opts.headers))
      assert.equal(opts.redirect,'manual')
      return new Response('ok')
    }}
  return {seen,host}
}
test('host may opt in to one fresh key per POST without mutating shared headers',async()=>{
  const {seen,host}=provider()
  await Promise.all([1,2].map(()=>request({...host,idempotencyPrefix:'demo-'},input)))
  const keys=seen.map(h=>h.get('idempotency-key'))
  assert.match(keys[0],/^demo-[a-f0-9]{32}$/)
  assert.notEqual(keys[0],keys[1])
  assert.equal(seen[0].get('authorization'),host.headers.Authorization)
  await request(host,input)
  assert.equal(seen[2].has('idempotency-key'),false)
  assert.deepEqual(Object.keys(host.headers),['Authorization'])
})
test('independent byte budgets count UTF-8 and preserve the old default',async()=>{
  const {host,seen}=provider()
  await assert.rejects(request({...host,maxBytes:5},input),/LIMIT/)
  await assert.rejects(request({...host,maxRequestBytes:5},input),/LIMIT/)
  await assert.rejects(request({...host,maxRequestBytes:0},input),/INVALID_LIMIT/)
  assert.equal(seen.length,0)
  await request({...host,maxBytes:2,maxRequestBytes:6},input)
  await assert.rejects(request({...host,maxBytes:1,maxRequestBytes:6},input),/LIMIT/)
  assert.equal(seen.length,2)
})
test('reject untrusted, malformed or conflicting key policy before sending',async()=>{
  const {host,seen}=provider()
  await assert.rejects(request(host,{...input,idempotencyPrefix:'inject'}),/INVALID_REQUEST/)
  for(const idempotencyPrefix of ['bad\nvalue',false,'a'.repeat(65)])
    await assert.rejects(request({...host,idempotencyPrefix},input),/INVALID_IDEMPOTENCY/)
  await assert.rejects(request({...host,idempotencyPrefix:'demo-',headers:{'iDempotency-Key':'fixed'}},input),/INVALID_IDEMPOTENCY/)
  assert.equal(seen.length,0)
})
