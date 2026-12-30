import test from 'node:test'
import assert from 'node:assert/strict'
import {inspect,plan,resolveEffects} from '@kaicreator/domain-elements-cli'
import {readFileSync} from 'node:fs'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,sep} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {local} from '@kaicreator/de-executor'
import {local as disk} from '@kaicreator/de-file'
import * as artifact from '@kaicreator/de-artifact'
import * as git from '@kaicreator/de-git'
import * as net from '@kaicreator/de-net'
import * as job from '@kaicreator/de-job'

async function temp(t){
  const root=await mkdtemp(join(tmpdir(),'de test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
test('A01 I01 seven principles, sixteen isolated host operations',async()=>{
  const principles=readFileSync('docs/design-principles.md','utf8')
  for(let i=1;i<=7;i++)assert.ok(principles.includes('DE-P0'+i))
  const all=inspect()
  const ops=all.filter(d=>['artifact','git','net','job'].some(k=>d.package==='@kaicreator/de-'+k))
  assert.equal(ops.length,16)
  for(const d of ops){
    assert.equal(d.use,'host-only')
    assert.equal(typeof (await import(d.package))[d.symbol],'function')
    assert.throws(()=>plan([d.id]),/UNKNOWN_ELEMENT/)
    assert.throws(()=>resolveEffects(all,d.id),/EFFECT/)
  }
})

test('A02 materialized R4 manifest, pinned lookup and independent R8 readback',async t=>{
  const root=await temp(t)
  const endpoints=new Map([['work',disk(root)]])
  const host={endpoints,endpoint:'work'}
  const header={packageId:'build',direction:'outbox',peer:'consumer',handoffId:'handoff-1',
    scope:{projectId:'one',versionId:'v1',repoId:'repo',ref:'main'},
    source:{repository:'test/example',commit:'1'.repeat(40),tree:'2'.repeat(40)}}
  await writeFile(join(root,'a.bin'),'abc')
  const item=await artifact.create(host,{header,files:[{path:'a.bin'}]})
  assert.equal(artifact.inspect(host,item.manifest).totalBytes,3)
  host.lookup=key=>key===item.ref.sha256?item.manifest:null
  assert.deepEqual((await artifact.resolve(host,item.ref)).ref,item.ref)
  assert.equal((await artifact.verify(host,item)).verified,true)
  await writeFile(join(root,'a.bin'),'xyz')
  assert.equal((await artifact.verify(host,item)).verified,false)
  await assert.rejects(artifact.resolve(host,{...item.ref,version:'v2'}),/STALE/)
  await assert.rejects(artifact.resolve(host,{...item.ref,sha256:'0'.repeat(64)}),/NOT_FOUND/)
  await assert.rejects(artifact.create(host,{header,files:[{path:'../a'}]}))
  await assert.rejects(artifact.create({...host,limits:{maxFileBytes:2}},{header,files:[{path:'a.bin'}]}))
})

test('G01 real Git history, literal names, detached worktree and dirty removal',async t=>{
  const root=await temp(t)
  const cwd=join(root,'repo')
  const slot=join(root,'副本')
  const host={executor:local(),cwd,slots:new Map([['scratch',slot]])}
  execFileSync('git',['init','-q',cwd])
  const cmd=(...args)=>execFileSync('git',['-c','user.email=demo@example.invalid','-c','user.name=Demo','-c','commit.gpgsign=false',...args],{cwd})
  await writeFile(join(cwd,'测 试.txt'),'one\n')
  cmd('add','.');cmd('commit','-qm','initial')
  const pin=await git.resolve(host)
  assert.equal(pin.commit,cmd('rev-parse','HEAD').toString().trim())
  assert.equal((await git.log(host))[0].tree,pin.tree)
  assert.equal((await git.status(host)).clean,true)
  await writeFile(join(cwd,'测 试.txt'),'two\n')
  assert.equal((await git.status(host)).entries[0].path,'测 试.txt')
  assert.match((await git.diff(host)).patch,/\+two/)
  await assert.rejects(git.resolve(host,{ref:'--help'}),/INVALID_REF/)
  await assert.rejects(git.worktree(host,{action:'add',slot:'other'}),/UNKNOWN_SLOT/)
  await git.worktree(host,{action:'add',slot:'scratch'})
  assert.equal((await git.worktree(host)).length,2)
  await writeFile(join(slot,'dirty'),'keep')
  await assert.rejects(git.worktree(host,{action:'remove',slot:'scratch'}),/GIT_FAILED/)
  await rm(join(slot,'dirty'))
  await git.worktree(host,{action:'remove',slot:'scratch'})
  assert.equal((await git.worktree(host)).length,1)
})

test('G01 normalizes a detached slot alias for removal',async t=>{
  const root=await temp(t)
  const cwd=join(root,'主 仓')
  const slot=join(root,"副本 '引号'")
  execFileSync('git',['init','-q',cwd])
  execFileSync('git',['-c','user.email=demo@example.invalid','-c','user.name=Demo',
    '-c','commit.gpgsign=false','commit','--allow-empty','-qm','initial'],{cwd})
  const host={executor:local(),cwd,slots:new Map([['scratch',slot+sep]])}
  await git.worktree(host,{action:'add',slot:'scratch'})
  assert.equal((await git.worktree(host)).length,2)
  await git.worktree(host,{action:'remove',slot:'scratch'})
  assert.equal((await git.worktree(host)).length,1)
})

test('G01 rejects relative repository roots and slots before invoking Git',async t=>{
  const root=await temp(t)
  const host={executor:local(),cwd:'.',slots:new Map([['scratch','relative']])}
  await assert.rejects(git.status(host),e=>e.code==='INVALID_ROOT')
  await assert.rejects(git.worktree({...host,cwd:root},{action:'add',slot:'scratch'}),e=>e.code==='UNKNOWN_SLOT')
  await assert.rejects(git.worktree({executor:local(),slots:new Map([['scratch',root]])},{action:'add',slot:'scratch'}),e=>e.code==='INVALID_ROOT')
})

test('N01 real Fetch streams, bounded reads, origin and redirect isolation',async t=>{
  let calls=0
  const server=createServer((req,res)=>{
    calls++
    if(req.url==='/redirect'){res.writeHead(302,{location:'/secret'});res.end();return}
    if(req.url==='/slow')return
    if(req.method==='POST'){req.pipe(res);return}
    res.write('abc');res.end('def')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const host={origin:'http://127.0.0.1:'+server.address().port}
  const input={path:'/'}
  assert.equal((await net.request(host,{path:'/redirect'})).status,302)
  assert.equal(calls,1)
  for(const path of ['//example.invalid','/\\example.invalid','https://example.invalid/'])
    await assert.rejects(net.request(host,{path}),/INVALID_PATH/)
  await assert.rejects(net.request(host,{...input,method:'POST'}),/DENIED/)
  assert.equal(calls,1)
  const reply=await net.request({...host,methods:['POST']},{...input,method:'POST',body:'中文'})
  assert.equal(reply.body.toString(),'中文')
  const chunks=[]
  for await(const bytes of (await net.stream(host,input)).body)chunks.push(bytes)
  assert.equal(Buffer.concat(chunks).toString(),'abcdef')
  await assert.rejects(net.request({...host,maxBytes:4},input),/LIMIT/)
  await assert.rejects(net.request({...host,timeoutMs:60},{path:'/slow'}),/TIMEOUT/)
  await assert.rejects(net.request(host,input,AbortSignal.abort()),/CANCELLED/)
})

test('J01 manager transcript: literal argv, reconnect, logs, exit and guarded stop',async()=>{
  const invocation='a'.repeat(32)
  const calls=[]
  let state='running'
  const executor={async run(request){
    calls.push(request)
    const result={status:'completed',stdout:''}
    if(request.program==='journalctl')return {...result,stdout:'example'}
    if(request.args.includes('kill')){state='stopped';return result}
    if(!request.args.includes('show'))return result
    const active=state==='failed'?'failed':'active'
    return {...result,stdout:['LoadState=loaded','InvocationID='+invocation,'ActiveState='+active,
      'SubState='+(state==='stopped'?'exited':state),'ExecMainCode='+(state==='stopped'?2:1),
      'ExecMainStatus='+(state==='failed'?7:state==='stopped'?15:0),
      'Result='+(state==='failed'?'exit-code':'success')].join('\n')}
  }}
  const host={executor,recipes:new Map([['echo','/usr/bin/echo']])}
  await assert.rejects(job.submit(host,{recipe:'missing'}),/UNKNOWN_RECIPE/)
  await assert.rejects(job.cancel(host,{id:'other.service'}),/INVALID_JOB/)
  assert.equal(calls.length,0)
  const receipt=await job.submit(host,{recipe:'echo',args:['a b','$HOME']})
  assert.equal(receipt.state,'submitted')
  assert.deepEqual(calls[0].args.slice(-4),['--','/usr/bin/echo','a b','$HOME'])
  const recovered={executor}
  assert.equal((await job.status(recovered,receipt)).state,'running')
  assert.equal((await job.logs(recovered,receipt)).text,'example')
  assert.equal(calls.at(-1).args.at(-1),'_SYSTEMD_INVOCATION_ID='+invocation)
  assert.equal((await job.cancel(recovered,receipt)).state,'stopped')
  state='exited'
  assert.equal((await job.result(recovered,receipt)).state,'completed')
  state='failed'
  assert.equal((await job.result(recovered,receipt)).exitCode,7)
  assert.equal((await job.cancel(recovered,receipt)).state,'failed')
  assert.equal(calls.filter(r=>r.args.includes('kill')).length,1)
})
test('J01 signal cancellation remains queryable as a terminal non-success',async()=>{
  const id='de-'+'b'.repeat(32)
  const invocation='c'.repeat(32)
  const calls=[]
  let state='running'
  const host={executor:{async run(request){
    calls.push(request)
    if(request.args.includes('kill')){state='stopped';return {status:'completed',stdout:''}}
    return {status:'completed',stdout:['LoadState=loaded','InvocationID='+invocation,
      'ActiveState=active','SubState='+(state==='stopped'?'exited':state),
      'ExecMainCode='+(state==='stopped'?2:1),'ExecMainStatus='+(state==='stopped'?15:0),
      'Result=success'].join('\n')}
  }}}
  const stopped=await job.cancel(host,{id})
  assert.equal(stopped.state,'stopped')
  assert.ok(calls.some(r=>r.args.includes('kill')))
  const final=await job.result(host,{id})
  assert.equal(final.state,'stopped')
  assert.equal(final.signal,15)
  assert.equal(final.terminal,true)
  assert.equal((await job.cancel(host,{id})).terminal,true)
})
test('J01 failed signal retains its signal without inventing an exit code',async()=>{
  const id='de-'+'d'.repeat(32)
  const host={executor:{run:async()=>({status:'completed',stdout:[
    'LoadState=loaded','InvocationID='+'e'.repeat(32),'ActiveState=failed','SubState=failed',
    'ExecMainCode=3','ExecMainStatus=11','Result=core-dump'].join('\n')})}}
  const final=await job.result(host,{id})
  assert.equal(final.state,'failed')
  assert.equal(final.signal,11)
  assert.equal(final.exitCode,null)
  assert.equal(final.terminal,true)
})
test('J01 lost reply preserves job ID, never retries or infers success',async()=>{
  let calls=0
  const host={executor:{run:async()=>{calls++;return {status:'unknown',code:'TIMEOUT'}}},
    recipes:new Map([['one','/bin/true']])}
  const receipt=await job.submit(host,{recipe:'one'})
  assert.match(receipt.id,/^de-[a-f0-9]{32}$/)
  assert.equal(receipt.state,'unknown')
  assert.equal(calls,1)
  assert.equal((await job.result(host,receipt)).terminal,false)
  assert.equal(calls,2)
})

test('V01 Git provenance + HTTP stream + File + Artifact, failed download stays unpublished',async t=>{
  const root=await temp(t)
  const cmd=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',
    '-c','commit.gpgsign=false',...args],{cwd:root})
  cmd('init','-q');cmd('commit','--allow-empty','-qm','fixture')
  const pin=await git.resolve({executor:local(),cwd:root})
  const server=createServer((req,res)=>{res.write('原始');res.end('数据')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const origin='http://127.0.0.1:'+server.address().port
  const fs=disk(root)
  const host={endpoints:new Map([['build',fs]]),endpoint:'build'}
  const path='data.bin'
  const bad=await net.stream({origin,maxBytes:4},{path:'/'})
  await assert.rejects(fs.write(path,bad.body),/LIMIT/)
  assert.equal(await fs.stat(path),null)
  const good=await net.stream({origin},{path:'/'})
  try{await fs.write(path,good.body)}finally{await good.cancel()}
  const item=await artifact.create(host,{files:[{path,kind:'dataset'}],header:{
    packageId:'dataset',direction:'outbox',peer:'client',handoffId:'delivery',
    scope:{projectId:'data',versionId:'1',repoId:'demo',ref:'HEAD'},
    source:{repository:'local/demo',...pin}
  }})
  assert.equal((await artifact.verify(host,item)).verified,true)
  assert.equal(item.manifest.files[0].bytes,12)
  item.manifest.source.commit='0'.repeat(40)
  await assert.rejects(artifact.verify(host,item),/STALE/)
})
