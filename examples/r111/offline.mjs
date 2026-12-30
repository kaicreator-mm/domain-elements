// Fixed host code only. Never execute arbitrary symbols, programs or paths from metadata.
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {local} from '@kaicreator/de-executor'
import {probeMedia} from '@kaicreator/de-core/media'
const cli=join(process.cwd(),'node_modules/@kaicreator/domain-elements-cli/de.mjs')
function de(args,input){
  const out=JSON.parse(execFileSync(process.execPath,[cli,...args],{
    input:input===undefined?'':JSON.stringify(input),encoding:'utf8'}))
  assert.equal(out.ok,true)
  return out.result
}
for(const id of ['agent.llm.route','artifact.manifest']){
  const {usage}=de(['contract',id])
  assert.deepEqual(de(['run',id],usage.example),usage.expected)
}
const {signature}=de(['contract','core.media.probeMedia'])
assert.equal(signature.prerequisites.program,'ffprobe')
const executor=local()
const path=join(process.cwd(),'r111-silence.wav')
const generated=await executor.run({program:'ffmpeg',args:['-nostdin','-v','error','-n','-f','lavfi',
  '-i','anullsrc=r=16000:cl=mono','-t','1',path]})
assert.equal(generated.status,'completed',generated.stderr||generated.code)
const metadata=await probeMedia({executor},path)
assert.equal(metadata.streams[0].sampleRate,16000)
assert.equal(metadata.durationSeconds,1)
await assert.rejects(probeMedia({executor},'relative.wav'),{code:'PATH'})
console.log(JSON.stringify({ok:true,result:{cliExamples:2,probe:'wav',sampleRate:16000}}))
