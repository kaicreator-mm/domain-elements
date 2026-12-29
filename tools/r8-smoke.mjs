// Explicit opt-in only. The rclone alias points at an isolated temporary directory.
import {strict as assert} from 'node:assert'
import {join} from 'node:path'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {ssh} from '@kaicreator/de-executor'
import * as file from '@kaicreator/de-file'

async function sshSmoke(){
  const remote=ssh({host:process.env.DE_SSH_TARGET,config:process.env.DE_SSH_CONFIG})
  assert.equal((await remote.check()).status,'completed')
  const literal="a b'中文 $HOME ; *"
  const result=await remote.run({program:'sh',args:['-c',
    'printf "%s" "$1|$DE_VALUE|$PWD|"; cat; exit 7','sh',literal],
    cwd:'/tmp',env:{DE_VALUE:literal},stdin:'输入'})
  assert.equal(result.exitCode,7)
  assert.equal(result.stdout,literal+'|'+literal+'|/tmp|输入')
  const lost=await remote.run({program:'sh',args:['-c','exit 255']})
  assert.equal(lost.status,'unknown')
  const timed=await remote.run({program:'sleep',args:['1'],timeoutMs:100})
  assert.equal(timed.status,'unknown')
  assert.equal(timed.code,'TIMEOUT')
}

async function rcloneSmoke(){
  const root=await mkdtemp(join(tmpdir(),'de-smoke-'))
  const old=process.env.RCLONE_CONFIG
  try{
    const dir=join(root,'destination')
    await mkdir(dir)
    process.env.RCLONE_CONFIG=join(root,'rclone.conf')
    await writeFile(process.env.RCLONE_CONFIG,'[de8test]\ntype = alias\nremote = '+dir+'\n')
    const config={executable:process.env.DE_RCLONE,remote:'de8test:'}
    const disk=file.local(root)
    const cloud=file.rclone(config)
    const endpoints=new Map([['local',disk],['remote',cloud]])
    for(const [name,data] of [['中文 file',Buffer.from([0,255,1,2])],['empty',Buffer.alloc(0)]]){
      const source={endpoint:'local',path:name}
      const target={endpoint:'remote',path:'items/'+name}
      await disk.write(name,data)
      const sent=await file.copy(endpoints,{source,target})
      assert.equal(sent.bytes,data.length)
      await assert.rejects(cloud.write(target.path,Buffer.from('changed')),/CONFLICT/)
      assert.equal(await file.verify(endpoints,{...target,sha256:sent.sha256}),true)
      const received=await file.copy(endpoints,{source:target,target:{endpoint:'local',path:name+'.back'}})
      assert.deepEqual(received,sent)
    }
    assert.equal((await cloud.list('items')).length,2)
    assert.equal((await cloud.list()).length,1)
    await assert.rejects(file.rclone({...config,readOnly:true}).write('denied',Buffer.alloc(0)),/DENIED/)
    await assert.rejects(file.rclone({...config,maxBytes:1}).write('limit',Buffer.alloc(2)),/LIMIT/)
  }finally{
    if(old===undefined)delete process.env.RCLONE_CONFIG
    else process.env.RCLONE_CONFIG=old
    await rm(root,{recursive:true,force:true})
  }
}
const checks={ssh:sshSmoke,rclone:rcloneSmoke}
const selected=process.argv.slice(2)
assert(selected.length&&selected.every(name=>Object.hasOwn(checks,name)),'select ssh and/or rclone')
for(const name of selected)await checks[name]()
console.log(JSON.stringify({ok:true,result:selected}))
