// Explicit opt-in. Operate only on transient units created in this run.
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {local,ssh} from '@kaicreator/de-executor'
import {submit,result,logs,cancel} from '@kaicreator/de-job'

const mode=process.argv[2]
assert(['local','ssh'].includes(mode),'select local or ssh')
const bind=()=>mode==='local'?local():ssh({host:process.env.DE_SSH_TARGET,config:process.env.DE_SSH_CONFIG})
const host={executor:bind(),recipes:new Map([['print','/usr/bin/echo'],['fail','/usr/bin/false'],['fail7','/bin/sh'],['wait','/usr/bin/sleep']])}
const created=[]
async function start(recipe,args=[]){
  const item=await submit(host,{recipe,args})
  if(item.state!=='submitted')throw Error('SUBMIT_UNKNOWN '+item.id+' '+item.code)
  created.push(item)
  return item
}
async function poll(item,accept){
  const fresh={executor:bind()}
  for(let i=0;i<30;i++){
    const state=await result(fresh,item)
    if(accept(state))return state
    await sleep(200)
  }
  throw Error('NO_SETTLED_RESULT '+item.id)
}
const proof={}
try{
  const ok=await start('print',['de-r9-check','$HOME'])
  proof.completed=await poll(ok,r=>r.terminal)
  assert.equal(proof.completed.exitCode,0)
  for(let i=0;i<20;i++){
    if((await logs(host,ok)).text?.includes('de-r9-check $HOME')){proof.journal=true;break}
    await sleep(200)
  }
  assert.equal(proof.journal,true)
  proof.failed=await poll(await start('fail'),r=>r.terminal)
  assert.equal(proof.failed.exitCode,1)
  proof.failed7=await poll(await start('fail7',['-c','exit 7']),r=>r.terminal)
  assert.equal(proof.failed7.exitCode,7)
  const running=await start('wait',['25'])
  const initial=await poll(running,r=>r.state==='running')
  // Replace only this smoke run's sleep unit. An old receipt must not kill its successor.
  const restarted=await host.executor.run({program:'systemctl',args:['--user','restart',running.id+'.service']})
  assert.equal(restarted.status,'completed')
  const replacement=await poll(running,r=>r.state==='running'&&r.invocation!==initial.invocation)
  proof.stale=await cancel(host,initial)
  assert.equal(proof.stale.code,'INVOCATION_CHANGED')
  assert.equal(proof.stale.terminal,false)
  assert.equal(proof.stale.invocation,initial.invocation)
  assert.equal(proof.stale.observedInvocation,replacement.invocation)
  const stillRunning=await result(host,running)
  assert.equal(stillRunning.state,'running')
  assert.equal(stillRunning.invocation,replacement.invocation)
  proof.cancel=await cancel(host,replacement)
  assert.equal(proof.cancel.invocation,replacement.invocation)
  assert.equal(proof.cancel.state,'stopped')
  proof.cancelResult=await poll(running,r=>r.terminal)
  assert.equal(proof.cancelResult.state,'stopped')
  assert.equal(proof.cancelResult.invocation,proof.cancel.invocation)
}finally{
  for(const {id} of created){
    const name=id+'.service'
    await host.executor.run({program:'systemctl',args:['--user','stop',name]})
    await host.executor.run({program:'systemctl',args:['--user','reset-failed',name]})
  }
}
console.log(JSON.stringify({ok:true,mode,proof}))
