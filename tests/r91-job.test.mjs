import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {cancel} from '@kaicreator/de-job'

const id='de-'+'d'.repeat(32)
const original='a'.repeat(32), replacement='b'.repeat(32)
function show(invocation,state='running'){
  return {status:'completed',stdout:[
    'LoadState=loaded','InvocationID='+invocation,'ActiveState=active','SubState='+state,
    'Result=success','ExecMainCode='+(state==='running'?0:1),'ExecMainStatus=0'
  ].join('\n')}
}
function fixture(poll){
  const probes=[]
  let kills=0
  const executor={async run(request,signal){
    if(request.args.includes('kill')){
      assert.ok(request.args.includes('--signal=SIGTERM'))
      kills++
      return {status:'completed'}
    }
    if(!kills)return show(original)
    probes.push({timeout:request.timeoutMs,signal})
    return poll(probes.length)
  }}
  return {executor,probes,get kills(){return kills}}
}

for(const state of ['running','exited']){
  test('P1-01 a replacement '+state+' invocation cannot settle the original cancel',async()=>{
    const host=fixture(n=>n===1?show(original):show(replacement,n===2?state:'exited'))
    const r=await cancel(host,{id})
    assert.deepEqual(r,{id,state:'unknown',terminal:false,code:'INVOCATION_CHANGED',
      invocation:original,observedInvocation:replacement})
    assert.equal(host.kills,1)
    assert.equal(host.probes.length,2)
  })
}
test('P1-01 stale caller receipt stops before SIGTERM',async()=>{
  const host=fixture(()=>show(original,'exited'))
  const r=await cancel(host,{id,invocation:replacement})
  assert.equal(host.kills,0)
  assert.equal(r.code,'INVOCATION_CHANGED')
  assert.equal(r.terminal,false)
})
test('P2-01 polling budget decreases and honors smaller host timeout',async()=>{
  for(const timeoutMs of [15000,350]){
    const host=fixture(n=>show(original,n===1?'running':'exited'))
    host.timeoutMs=timeoutMs
    const r=await cancel(host,{id})
    assert.equal(r.state,'completed')
    const [a,b]=host.probes
    assert.ok(a.timeout<=Math.min(3000,timeoutMs))
    assert.ok(timeoutMs===350?b.timeout===350:b.timeout<a.timeout)
  }
})
test('P2-01 even a non-cooperative slow probe cannot claim late success',{timeout:6500},async()=>{
  const host=fixture(async()=>{await sleep(4000);return show(original,'exited')})
  const start=performance.now()
  const r=await cancel(host,{id})
  const elapsed=performance.now()-start
  assert.equal(r.code,'CANCEL_PENDING')
  assert.equal(r.terminal,false)
  assert.equal(r.invocation,original)
  assert.ok(elapsed>=2900&&elapsed<3900,'elapsed '+elapsed)
  assert.equal(host.probes[0].signal.aborted,true)
  assert.equal(host.probes.length,1)
})
test('P2-01 caller cancellation interrupts an in-flight poll',async()=>{
  const controller=new AbortController()
  const host=fixture(async()=>{controller.abort();await sleep(50);return show(original,'exited')})
  const r=await cancel(host,{id},controller.signal)
  assert.equal(r.code,'CANCELLED')
  assert.equal(r.terminal,false)
  assert.equal(host.kills,1)
})

test('P2-01 interrupt a live R8 child used as a slow status probe',{timeout:8500},async()=>{
  const {local}=await import('@kaicreator/de-executor')
  let child
  const host=fixture(()=>{
    const {timeout,signal}=host.probes[0]
    child=local().run({program:process.execPath,args:['-e','setTimeout(()=>{},6000)'],timeoutMs:timeout},signal)
    return child
  })
  const r=await cancel(host,{id})
  assert.equal(r.code,'CANCEL_PENDING')
  assert.equal(r.terminal,false)
  assert.ok(['timeout','cancelled'].includes((await child).status))
  assert.equal(host.probes.length,1)
})

test('P2-01 an earlier Host transport timeout remains distinguishable',async()=>{
  const host=fixture(()=>({status:'unknown',code:'TIMEOUT'}))
  host.timeoutMs=500
  const r=await cancel(host,{id})
  assert.equal(r.code,'TIMEOUT')
  assert.equal(r.invocation,original)
  assert.equal(r.terminal,false)
})
