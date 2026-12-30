import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {faultJournal} from '../examples/r8/host-fault.mjs'
import {deliverArtifact} from '../packages/exchange/transport.mjs'

const actor='user',thread='chat',target={kind:'TASK',key:'a'}
const input={actor,thread,target,commandId:'c',expectedCheckpoint:0,expectedRevision:0,throughSeq:2,targetRevision:1}
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'de-r8-'))
  let db,allowed=true
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  return {reopen(){
    db?.close()
    db=new DatabaseSync(join(dir,'journal.sqlite'))
    return faultJournal(db,()=>allowed)
  },deny(){allowed=false}}
}

test('R8-09 injected failure rolls back head, command receipt and outbox. Replay survives restart',t=>{
  const h=setup(t),policy={revision:1}
  for(const phase of ['head','receipt','outbox']){
    const j=h.reopen()
    assert.throws(()=>j.complete(input,policy,step=>{if(step===phase)throw Error('INJECTED')}),/INJECTED/)
  }
  const first=h.reopen().complete(input,policy),j=h.reopen()
  assert.deepEqual(j.complete(input,policy),first)
  assert.throws(()=>j.complete({...input,throughSeq:3},policy),/CONFLICT/)
  assert.throws(()=>j.complete({...input,target:{kind:'DAG'}},policy),/CONFLICT/)
  const args=[actor,thread,target,first.request.requestId]
  assert.equal(j.claim(...args),true)
  assert.equal(h.reopen().claim(...args),false)
  h.deny()
  assert.throws(()=>h.reopen().complete(input,policy),/DENIED/)
})

test('R8-09 WAITING preserves a request but cannot claim. Notes have no request',t=>{
  const j=setup(t).reopen()
  const a=j.complete(input,{revision:1,frozen:true})
  assert.equal(a.state,'WAITING')
  assert.equal(j.claim(actor,thread,target,a.request.requestId),false)
  const b=j.complete({...input,commandId:'c2',expectedRevision:1,expectedCheckpoint:2,throughSeq:4},{revision:1,notesOnly:true})
  assert.equal(b.state,'NOT_EXECUTED')
  assert.equal(b.request,null)
  assert.equal(b.summary.round,2)
})

test('R8-09 lost acknowledgement only permits readback after restart',async t=>{
  const h=setup(t),request={scope:'s',requestId:'r',artifactRef:'a',digest:'a'.repeat(64)}
  let count=0
  const ports={authorize:()=>true,transfer(){count++;throw Error('LOST')},readbackDigest:()=>request.digest}
  const send=r=>deliverArtifact(r,h.reopen().transport(ports))
  assert.equal((await send(request)).state,'unknown')
  await assert.rejects(send({...request,artifactRef:'b'}),/CONFLICT/)
  assert.equal((await send(request)).state,'verified')
  assert.equal((await send(request)).state,'verified')
  assert.equal(count,1)
})
