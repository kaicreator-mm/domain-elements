#!/usr/bin/env node
// DE03 SDK 0.11.11 acceptance. Real local tgz, real offline install into a temp
// consumer, real harness run. No mocks, no network, no committed tgz.
// BLOCKED (exit 2) when DH_SDK_TGZ is absent; coded failure (exit 1) on drift.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {existsSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import dataPkg from '../packages/data/package.json' with {type:'json'}
import {npmCli} from './npm-cli.mjs'

export function reject(code) { throw Object.assign(new Error(code),{code}) }
const NPM_FLAGS = ['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']

// Minimal ustar reader: locate one entry by exact path in the gunzipped tarball.
function tarEntry(tar,name) {
  for (let off = 0; off + 512 <= tar.length;) {
    const block = tar.subarray(off,off + 512)
    if (block.every(b => b === 0)) return null
    const nul = block.subarray(0,100).indexOf(0)
    const entry = block.subarray(0,nul < 0 ? 100 : nul).toString()
    const size = parseInt(block.subarray(124,136).toString().replace(/[^0-7]/g,''),8) || 0
    const start = off + 512
    if (entry === name) return tar.subarray(start,start + size)
    off = start + Math.ceil(size / 512) * 512
  }
  return null
}

function blocked(message) {
  console.log(JSON.stringify({ok:false,error:{code:'BLOCKED',message}}))
  process.exitCode = 2
}

export async function runSmoke({tgz = process.env.DH_SDK_TGZ, expectedSha = process.env.DH_SDK_SHA256} = {}) {
  if (!tgz) return blocked('DH_SDK_TGZ must point at an existing, verifiable domain-harness 0.11.11 tgz')
  if (!existsSync(tgz) || !statSync(tgz).isFile()) return blocked(`DH_SDK_TGZ not found: ${tgz}`)
  const bytes = readFileSync(tgz)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const size = bytes.length
  if (expectedSha && expectedSha !== sha256) reject('DIGEST_MISMATCH')
  const manifest = JSON.parse(tarEntry(gunzipSync(bytes),'package/package.json'))
  if (manifest.name !== '@kaicreator/domain-harness') reject('PACKAGE_NAME')
  if (manifest.version !== dataPkg.peerDependencies['@kaicreator/domain-harness']) reject('VERSION_MISMATCH')

  const tmp = mkdtempSync(join(tmpdir(),'de-sdk-'))
  try {
    writeFileSync(join(tmp,'package.json'),'{"private":true,"type":"module"}')
    const packages=['data','exchange','executor','file'].map(name=>{
      const [pkg]=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',
        fileURLToPath(new URL('../packages/'+name,import.meta.url)),'--json','--pack-destination',tmp,...NPM_FLAGS],
        {encoding:'utf8'}))
      return join(tmp,pkg.filename)
    })
    try {
      execFileSync(process.execPath,[npmCli(),'install',resolve(tgz),...packages,...NPM_FLAGS],{cwd:tmp,encoding:'utf8'})
    } catch (error) {
      const output=`${error.stderr??''}\n${error.stdout??''}\n${error.message}`
      if (/ENOTCACHED|No cached version|offline.*(?:missing|unavailable)/i.test(output))
        return blocked('SDK transitive dependencies are not available in the offline npm cache')
      throw error
    }
    writeFileSync(join(tmp,'smoke.mjs'),CONSUMER_SCRIPT)
    const checks = JSON.parse(execFileSync(process.execPath,[join(tmp,'smoke.mjs')],{cwd:tmp,encoding:'utf8'}))
    console.log(JSON.stringify({ok:true,result:{sdk:{name:manifest.name,version:manifest.version,sha256,size,tgz:resolve(tgz)},checks}}))
  } finally { rmSync(tmp,{recursive:true,force:true}) }
}

// Runs inside the offline consumer where both real packages are installed.
const CONSUMER_SCRIPT = `
import assert from 'node:assert/strict'
import {CleanTextElement} from '@kaicreator/de-data/workflow'
import {normalize,nonempty,deduplicate} from '@kaicreator/de-data'
import {StandardWorkflowSession,routeWorkflowOutcome} from '@kaicreator/domain-harness'
const ok = value => ({status:'COMPLETE',value})
const stop = (status,code) => ({status,reason:{code,message:code}})
const deps = {current:()=>true,knowledge:{current:()=>({epoch:1,context:{scope:'root',revisions:new Map()}}),
  equal:Object.is,maxItems:0},limits:{maxWork:1000000,maxEvents:40,maxActiveScopes:4,maxActiveMs:5000,
  maxSettlementMs:1000,maxNoProgress:8},executionFlow:{maxRecords:40}}
const session = () => new StandardWorkflowSession({maxCalls:4,maxSteps:8,maxDepth:0},deps)
const element = new CleanTextElement()

// 有效: element outcome equals the pure core pipeline result.
const input = [' အ ','  ','အ','','e\\u0301','é','A','a']
const good = await element.run(input)
assert.equal(good.status,'COMPLETE')
assert.deepEqual(good.value,deduplicate(nonempty(normalize(input))))

// consumer-kit StandardWorkflowSession pattern: same outcome through real session machinery.
const wrapped = await session().run(root => root.invokeOutcome(() => good),
  {goal:'clean text pipeline',requiredKnowledge:[],terminalReads:0,
   validate:v => Array.isArray(v) ? ok(undefined) : stop('REJECT','NOT_TEXT_ARRAY')})
assert.deepEqual(wrapped,good)
const routed = await routeWorkflowOutcome(wrapped,
  {COMPLETE:r => r.value,REJECT:() => null,UNKNOWN:() => null,FAILED:() => null,ASK:() => null,WAIT:() => null})
assert.deepEqual(routed,good.value)

// Completion-policy rejection stays a REJECT terminal with the business code.
const policyReject = await session().run(root => root.invokeOutcome(() => good),
  {goal:'clean text pipeline',requiredKnowledge:[],terminalReads:0,validate:() => stop('REJECT','NOT_TEXT_ARRAY')})
assert.equal(policyReject.status,'REJECT')
assert.equal(policyReject.reason.code,'NOT_TEXT_ARRAY')

// 拒绝: every invalid input maps to REJECT EXPECTED_TEXT_ARRAY, input untouched.
for (const bad of [null,42,['a',1],'x',Array(50001).fill('')]) {
  const r = await element.run(structuredClone?.(bad) ?? bad)
  assert.equal(r.status,'REJECT',JSON.stringify(r).slice(0,80))
  assert.equal(r.reason.code,'EXPECTED_TEXT_ARRAY')
}

// 异常终态: a throwing handler becomes a FAILED terminal inside the session.
const boom = await session().run(() => { throw new Error('boom') })
assert.equal(boom.status,'FAILED')
assert.equal(boom.reason.code,'WORKFLOW_COMPLETION_REQUIRED')

import {executorElement} from '@kaicreator/de-executor/workflow'
import {fileElement} from '@kaicreator/de-file/workflow'
import {local as localExecutor} from '@kaicreator/de-executor'
import {local as localFile} from '@kaicreator/de-file'
const targets=new Map([['here',localExecutor()]])
const files=new Map([['work',localFile(process.cwd())]])
const ref={endpoint:'work',path:'proof.bin'}
const execute=executorElement(targets)
const receipt=await execute.run({target:'here',program:process.execPath,args:['-e','0']})
assert.equal(receipt.status,'COMPLETE')
assert.equal((await fileElement(files,'write').run({...ref,data:Buffer.from('abc')})).status,'COMPLETE')
const digest=await session().run(root=>root.invokeOutcome(()=>fileElement(files,'hash').run(ref)),
  {goal:'hash proof',requiredKnowledge:[],terminalReads:0,validate:()=>ok(undefined)})
assert.equal(digest.status,'COMPLETE')
assert.equal(digest.value,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
assert.equal((await fileElement(files,'verify').run({...ref,sha256:'0'.repeat(64)})).status,'REJECT')
process.stdout.write(JSON.stringify({executor:true,file:true,valid:true,reject:true,exceptional:true,routing:true,coreEquality:true}))
`

const [cmd] = process.argv.slice(2)
if (!cmd || cmd === 'run') {
  await runSmoke().catch(error => {
    console.log(JSON.stringify({ok:false,error:{code:error.code ?? 'SMOKE_FAILED',message:error.message}}))
    process.exitCode = error.code && error.code !== 'INTERNAL' ? 1 : 1
  })
} else {
  console.log(JSON.stringify({ok:false,error:{code:'USAGE'}}))
  process.exitCode = 2
}
