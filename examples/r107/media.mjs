// Optional integration probe. Uses synthetic silence and a test pattern only.
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {local} from '@kaicreator/de-executor'
import {probeMedia} from '@kaicreator/de-core/media'

const root=await mkdtemp(join(tmpdir(),"学习 ' မြန်မာ-"))
const executor=local()
const host={executor,program:process.env.FFPROBE??'ffprobe'}
async function sample(name,args){
  const path=join(root,name)
  const r=await executor.run({program:process.env.FFMPEG??'ffmpeg',
    args:['-nostdin','-v','error',...args,'-t','1',path]})
  assert.equal(r.status,'completed',r.code??r.stderr)
  return probeMedia(host,path)
}
try{
  const silence=['-f','lavfi','-i','anullsrc=r=16000:cl=mono']
  const audio=await sample('课程.wav',[...silence,'-c:a','pcm_s16le'])
  assert.equal(audio.durationSeconds,1)
  assert.equal(audio.streams[0].sampleRate,16000)
  assert.equal(audio.streams[0].channels,1)
  const video=await sample('素材.mp4',['-f','lavfi','-i','testsrc2=size=160x96:rate=10',...silence,
    '-c:v','mpeg4','-threads','1','-c:a','aac'])
  const picture=video.streams.find(s=>s.type==='video')
  assert.equal(picture.width,160)
  assert.equal(picture.height,96)
  assert.ok(video.streams.some(s=>s.type==='audio'))
  assert.ok(Math.abs(video.durationSeconds-1)<0.1)
  const bad=join(root,'broken.mp4')
  await writeFile(bad,'invalid media')
  await assert.rejects(probeMedia(host,bad),{code:'PROBE_FAILED'})
  console.log(JSON.stringify({ok:true,audio,video,corrupt:'PROBE_FAILED'}))
}finally{await rm(root,{recursive:true,force:true})}
