import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/npm-cli.mjs'

const run=(env,args=[])=>spawnSync(process.execPath,['tools/sdk-smoke.mjs',...args],{env,encoding:'utf8'})
const cleanEnv=()=>{const env={...process.env};delete env.npm_execpath;delete env.DH_SDK_TGZ;delete env.DH_SDK_SHA256;return env}

test('missing SDK package is BLOCKED, not a code failure',()=>{
  const result=run(cleanEnv())
  assert.equal(result.status,2)
  assert.equal(JSON.parse(result.stdout).error.code,'BLOCKED')
})

test('fake packages are used only for digest, version and name rejection',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-sdk-preflight-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const pack=(name,version)=>{
    const dir=join(tmp,(name+'-'+version).replaceAll(/[^a-z0-9]/g,'-'));mkdirSync(dir)
    writeFileSync(join(dir,'package.json'),JSON.stringify({name,version}))
    const [result]=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',dir,'--json','--ignore-scripts',
      '--pack-destination',tmp,'--loglevel=error'],{encoding:'utf8'}))
    return join(tmp,result.filename)
  }
  for(const [tgz,sha,code,status] of [
    [pack('@kaicreator/domain-harness','0.11.11'),'0'.repeat(64),'DIGEST_MISMATCH',1],
    [pack('@kaicreator/domain-harness','0.11.10'),undefined,'VERSION_MISMATCH',1],
    [pack('@kaicreator/not-harness','0.11.11'),undefined,'PACKAGE_NAME',1]
  ]){
    const env=cleanEnv();env.DH_SDK_TGZ=tgz;if(sha)env.DH_SDK_SHA256=sha
    const result=run(env)
    assert.equal(result.status,status,result.stdout)
    assert.deepEqual(JSON.parse(result.stdout).error.code,code)
  }
})

test('engineering package remains independent of the SDK',()=>{
  const pkg=JSON.parse(readFileSync('packages/engineering/package.json','utf8'))
  assert.equal(pkg.dependencies,undefined)
  assert.equal(pkg.peerDependencies,undefined)
})
