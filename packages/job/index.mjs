import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

function fail(code){throw Object.assign(Error(code),{code})}
function unit(id){
  if(typeof id!=='string'||!/^de-[0-9a-f]{32}$/.test(id))fail('INVALID_JOB')
  return id+'.service'
}
async function invoke({executor,timeoutMs=15000},program,args,signal){
  return executor.run({program,args:['--user',...args],timeoutMs,env:{LC_ALL:'C'}},signal)
}
const unavailable=(id,r)=>({id,state:'unknown',code:r.code??'MANAGER_UNAVAILABLE'})
export async function submit(host,{recipe,args=[]},signal){
  const program=host.recipes?.get(recipe)
  if(typeof program!=='string'||!program.startsWith('/')||program.includes('\0'))fail('UNKNOWN_RECIPE')
  if(!Array.isArray(args)||!Array.from(args).every(a=>typeof a==='string'&&!a.includes('\0')))fail('INVALID_ARGS')
  const id='de-'+randomUUID().replaceAll('-','')
  const r=await invoke(host,'systemd-run',['--unit='+unit(id),'--service-type=exec','--remain-after-exit',
    '--expand-environment=no','--property=StandardOutput=journal','--property=StandardError=journal',
    '--',program,...args],signal)
  // A lost reply can follow successful creation. Preserve the ID for reconciliation.
  return r.status==='completed'?{id,state:'submitted'}:unavailable(id,r)
}

export async function status(host,{id},signal){
  const fields='LoadState,ActiveState,SubState,Result,ExecMainCode,ExecMainStatus,InvocationID'
  const r=await invoke(host,'systemctl',['show','--no-pager','--property='+fields,unit(id)],signal)
  if(r.status!=='completed')return unavailable(id,r)
  const p=Object.fromEntries(r.stdout.trim().split('\n').map(line=>line.split('=')))
  if(p.LoadState!=='loaded'||!/^[0-9a-f]{32}$/.test(p.InvocationID))return {id,state:'unknown',code:'NO_RECORD'}
  const common={id,invocation:p.InvocationID}
  const exited=p.ExecMainCode==='1'&&/^\d+$/.test(p.ExecMainStatus)
  const signaled=['2','3'].includes(p.ExecMainCode)&&/^\d+$/.test(p.ExecMainStatus)&&Number(p.ExecMainStatus)>0
  if(p.ActiveState==='failed')return {...common,state:'failed',reason:p.Result,exitCode:exited?Number(p.ExecMainStatus):null,
    ...(signaled?{signal:Number(p.ExecMainStatus)}:{})}
  if(p.ActiveState==='active'&&p.SubState==='exited'&&signaled)
    return {...common,state:'stopped',reason:p.Result,signal:Number(p.ExecMainStatus)}
  if(p.ActiveState==='active'&&p.SubState==='exited'&&p.Result==='success'&&exited&&p.ExecMainStatus==='0')
    return {...common,state:'completed',exitCode:0}
  if(p.ActiveState==='active'&&p.SubState==='running')return {...common,state:'running'}
  if(p.ActiveState==='activating')return {...common,state:'starting'}
  return {...common,state:'unknown',code:'UNSETTLED'}
}
export async function logs(host,{id,lines=100},signal){
  if(!Number.isInteger(lines)||lines<1||lines>1000)fail('INVALID_LIMIT')
  const current=await status(host,{id},signal)
  if(!current.invocation)return current
  const r=await invoke(host,'journalctl',['--no-pager','--quiet','-o','cat','-n',String(lines),
    '_SYSTEMD_INVOCATION_ID='+current.invocation],signal)
  return r.status==='completed'?{...current,text:r.stdout}:unavailable(id,r)
}
export async function result(host,{id},signal){
  const current=await status(host,{id},signal)
  return {...current,terminal:['completed','failed','stopped'].includes(current.state)}
}

const changed=(id,invocation,observedInvocation)=>({
  id,invocation,observedInvocation,state:'unknown',code:'INVOCATION_CHANGED',terminal:false
})

// Bound only the post-SIGTERM reconciliation window. A transport may ignore
// AbortSignal, so race its reply as well as requesting cancellation.
async function settle(host,{id,invocation},signal){
  const budget=3000
  const deadline=performance.now()+budget
  const timeoutMs=host.timeoutMs??15000
  const controller=new AbortController()
  const combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal
  const pending=()=>({id,invocation,state:'unknown',terminal:false,
    code:signal?.aborted?'CANCELLED':'CANCEL_PENDING'})
  if(combined.aborted)return pending()
  const timer=setTimeout(()=>controller.abort(),budget)
  const {promise:interrupted,resolve}=Promise.withResolvers()
  const interrupt=()=>resolve(null)
  combined.addEventListener('abort',interrupt,{once:true})
  try{
    for(;;){
      const remaining=Math.ceil(deadline-performance.now())
      if(remaining<=0||combined.aborted)return pending()
      const probe={executor:host.executor,timeoutMs:Math.min(timeoutMs,remaining)}
      const next=await Promise.race([result(probe,{id},combined),interrupted])
      if(combined.aborted||performance.now()>=deadline)return pending()
      if(next.invocation&&next.invocation!==invocation)return changed(id,invocation,next.invocation)
      if(next.code==='TIMEOUT'&&remaining<=timeoutMs)return pending()
      if(!['starting','running'].includes(next.state))return {...next,invocation}
      try{await sleep(Math.min(100,deadline-performance.now()),undefined,{signal:combined})}
      catch(error){if(!combined.aborted)throw error;return pending()}
    }
  }finally{
    clearTimeout(timer)
    combined.removeEventListener('abort',interrupt)
    controller.abort()
  }
}

export async function cancel(host,{id,invocation},signal){
  const current=await result(host,{id},signal)
  if(invocation!==undefined&&current.invocation&&current.invocation!==invocation)
    return changed(id,invocation,current.invocation)
  if(!['starting','running'].includes(current.state))return current
  // stop can unload a transient unit; a terminal signal preserves its invocation record.
  const r=await invoke(host,'systemctl',['kill','--kill-whom=all','--signal=SIGTERM',unit(id)],signal)
  if(r.status!=='completed')return {...unavailable(id,r),invocation:current.invocation,terminal:false}
  return settle(host,current,signal)
}
