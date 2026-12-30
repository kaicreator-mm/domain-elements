import {isAbsolute,posix} from 'node:path'

// A trusted R8 Executor binds the local or SSH host. Never accept free Git flags.
function fail(code){throw Object.assign(Error(code),{code})}
async function invoke(host,args,signal){
  const {executor,cwd,program='git',timeoutMs}=host
  if(typeof cwd!=='string'||!cwd||!isAbsolute(cwd))fail('INVALID_ROOT')
  const r=await executor.run({program,cwd,args:['--no-pager','--no-optional-locks',...args],
    env:{GIT_TERMINAL_PROMPT:'0',LC_ALL:'C'},timeoutMs},signal)
  if(r.status!=='completed')fail(r.status==='failed'?'GIT_FAILED':'GIT_UNKNOWN')
  if(typeof r.stdout!=='string')fail('INVALID_OUTPUT')
  return r.stdout
}
const oid=s=>/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s)
function revision(s){
  if(typeof s!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,255}$/.test(s)||s.includes('..'))fail('INVALID_REF')
  return s
}
export async function resolve(host,{ref='HEAD'}={},signal){
  const commit=(await invoke(host,['rev-parse','--verify','--end-of-options',revision(ref)+'^{commit}'],signal)).trim()
  if(!oid(commit))fail('INVALID_OUTPUT')
  const tree=(await invoke(host,['rev-parse','--verify',commit+'^{tree}'],signal)).trim()
  if(!oid(tree))fail('INVALID_OUTPUT')
  return {commit,tree}
}
export async function status(host,input={},signal){
  const raw=await invoke(host,['status','--porcelain=v1','--no-renames','-z'],signal)
  return {clean:!raw,entries:raw.split('\0').filter(Boolean).map(row=>({code:row.slice(0,2),path:row.slice(3)}))}
}
export async function diff(host,{from,to,staged=false}={},signal){
  if(typeof staged!=='boolean'||(to!==undefined&&(staged||from===undefined)))fail('INVALID_RANGE')
  const args=['diff','--no-ext-diff','--no-textconv','--no-color']
  if(staged)args.push('--cached')
  for(const ref of [from,to])if(ref!==undefined)args.push((await resolve(host,{ref},signal)).commit)
  return {patch:await invoke(host,[...args,'--'],signal)}
}
export async function log(host,{ref='HEAD',limit=20}={},signal){
  if(!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID_LIMIT')
  const {commit}=await resolve(host,{ref},signal)
  const raw=await invoke(host,['log','--no-show-signature','-z','--format=%H%x00%T%x00%s','-n',String(limit),commit,'--'],signal)
  const fields=raw.split('\0')
  if(fields.pop()!==''||fields.length%3)fail('INVALID_OUTPUT')
  const rows=[]
  for(let i=0;i<fields.length;i+=3){
    if(!oid(fields[i])||!oid(fields[i+1]))fail('INVALID_OUTPUT')
    rows.push({commit:fields[i],tree:fields[i+1],subject:fields[i+2]})
  }
  return rows
}
// Normalize host spelling without converting remote POSIX paths to Windows paths.
const slotPath=path=>{
  const windows=/^(?:[A-Za-z]:[\\/]|\\\\)/.test(path)||(process.platform==='win32'&&path.startsWith('//'))
  const normalized=posix.normalize(windows?path.replaceAll('\\','/'):path).replace(/\/+$/,'')||'/'
  return windows?normalized.toLowerCase():normalized
}
export async function worktree(host,{action='list',slot,ref='HEAD'}={},signal){
  if(typeof host.cwd!=='string'||!host.cwd||!isAbsolute(host.cwd))fail('INVALID_ROOT')
  if(action==='list'){
    const raw=await invoke(host,['worktree','list','--porcelain','-z'],signal)
    return raw.split('\0\0').filter(Boolean).map(record=>{
      const fields=record.split('\0')
      return {path:fields[0].slice(9),commit:fields.find(s=>s.startsWith('HEAD '))?.slice(5),
        detached:fields.includes('detached')}
    })
  }
  const path=host.slots?.get(slot)
  if(typeof path!=='string'||!path||!isAbsolute(path)||path.startsWith('-')||slotPath(path)===slotPath(host.cwd))fail('UNKNOWN_SLOT')
  if(action==='add'){
    const pin=await resolve(host,{ref},signal)
    await invoke(host,['worktree','add','--detach','--',path,pin.commit],signal)
    return {slot,...pin}
  }
  if(action==='remove'){
    const rows=await worktree(host,{},signal)
    if(!rows.slice(1).some(row=>slotPath(row.path)===slotPath(path)&&row.detached))fail('NOT_DETACHED_SLOT')
    await invoke(host,['worktree','remove','--',path],signal)
    return {slot,removed:true}
  }
  fail('INVALID_ACTION')
}
