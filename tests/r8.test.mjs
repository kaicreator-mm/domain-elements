import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {local,ssh,run,check} from '@kaicreator/de-executor'
import * as file from '@kaicreator/de-file'
import {inspect,plan,resolveEffects} from '@kaicreator/domain-elements-cli'

const fixture=async t=>{
  const root=await mkdtemp(join(tmpdir(),'de-r8-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return {root,fs:file.local(root)}
}

test('E01 literal argv, input, env, working directory and nonzero exit',async t=>{
  const {root}=await fixture(t)
  const targets=new Map([['here',local()]])
  assert.equal((await check(targets,{target:'here'})).status,'completed')
  const result=await run(targets,{target:'here',program:process.execPath,cwd:root,
    args:['-e',`process.stdin.pipe(process.stdout);console.error(process.argv[1]+process.env.X);process.exitCode=4`,'a $b;'],
    env:{X:'x'},stdin:'中文'})
  assert.equal(result.exitCode,4)
  assert.equal(result.status,'failed')
  assert.equal(result.stdout,'中文')
  assert.equal(result.stderr.trim(),'a $b;x')
  await assert.rejects(run(targets,{target:'missing',program:'true'}),/UNKNOWN_TARGET/)
})

test('E01 bounded output, spawn failure, timeout and cancellation',async()=>{
  const exec=local({maxOutput:64})
  const wait={program:process.execPath,args:['-e','setInterval(()=>{},1000)']}
  assert.equal((await exec.run({...wait,timeoutMs:30})).status,'timeout')
  assert.equal((await exec.run(wait,AbortSignal.timeout(30))).status,'cancelled')
  assert.equal((await exec.run(wait,AbortSignal.abort())).status,'cancelled')
  assert.equal((await exec.run({program:'de-missing-r8-program'})).code,'ENOENT')
  assert.equal((await exec.run({...wait,args:['-e','console.log("x".repeat(1000))']})).status,'limit')
})

test('E02 transport errors and invalid definitions',async()=>{
  assert.throws(()=>ssh({host:'-bad'}),/INVALID/)
  const remote=ssh({host:'loop',executable:process.execPath})
  await assert.rejects(remote.run({program:'true',env:{'bad name':'a'}}),/INVALID/)
  await assert.rejects(remote.run({program:'true',args:['a\0']}),/INVALID/)
  await assert.rejects(remote.run({program:'true',cwd:'relative'}),/INVALID/)
})

test('F01/F03 streamed copy, SHA-256, conflicts, empty and missing',async t=>{
  const {fs}=await fixture(t)
  const endpoints=new Map([['tmp',fs]])
  const ref=path=>({endpoint:'tmp',path})
  await file.write(endpoints,{...ref('a'),data:Buffer.from('abc')})
  const result=await file.copy(endpoints,{source:ref('a'),target:ref('b')})
  assert.equal(result.sha256,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(await file.verify(endpoints,{...ref('b'),sha256:'0'.repeat(64)}),false)
  await assert.rejects(file.copy(endpoints,{source:ref('b'),target:ref('a')}),/CONFLICT/)
  await fs.write('empty',Buffer.alloc(0))
  assert.equal((await fs.stat('empty')).size,0)
  assert.equal(await fs.stat('absent'),null)
  assert.equal((await fs.list()).length,3)
})

test('F01 scope, read-only, interrupted writes',async t=>{
  const {fs,root}=await fixture(t)
  for(const p of ['../x','/foo','C:/foo','x\\y','./x','x//y',''])await assert.rejects(fs.write(p,Buffer.alloc(0)))
  await assert.rejects(file.local(root,{readOnly:true}).write('x',Buffer.alloc(0)),/DENIED/)
  async function* broken(){yield Buffer.from('a');throw Error('broken')}
  await assert.rejects(fs.write('x',broken()),/broken/)
  assert.deepEqual(await fs.list(),[])
  await symlink(root,join(root,'link'),'junction')
  await assert.rejects(fs.write('link/x',Buffer.alloc(0)),/OUT_OF_SCOPE/)
})

test('I01 nine host descriptors, never executable via synchronous CLI',()=>{
  const rows=inspect()
  const ops=rows.filter(d=>/^(file|executor)\./.test(d.id))
  assert.equal(ops.length,9)
  for(const op of ops){
    assert.equal(op.use,'host-only')
    assert.throws(()=>plan([op.id]),/UNKNOWN_ELEMENT/)
    assert.throws(()=>resolveEffects(rows,op.id),/EFFECT/)
  }
})

test('F02 validate remote scope without invoking a tool',async()=>{
  const fs=file.rclone({executable:'/does/not/exist',remote:'test:'})
  await assert.rejects(fs.stat('../escape'),/OUT_OF_SCOPE/)
  await assert.rejects(fs.list('/abs'),/OUT_OF_SCOPE/)
  await assert.rejects(file.rclone({readOnly:true}).write('a',Buffer.alloc(0)),/DENIED/)
})

test('F03 target readback mismatch fails, raced local creates never overwrite',async t=>{
  const {fs}=await fixture(t)
  const results=await Promise.allSettled([1,2].map(i=>fs.write('same',Buffer.from([i]))))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'CONFLICT')
  const corrupt={...fs,async *read(){yield Buffer.from('different')}}
  await assert.rejects(file.copy(new Map([['a',fs],['b',corrupt]]),
    {source:{endpoint:'a',path:'same'},target:{endpoint:'b',path:'copy'}}),/INTEGRITY/)
})
