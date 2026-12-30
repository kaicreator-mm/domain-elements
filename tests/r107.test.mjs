import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {generate} from '@kaicreator/de-agent/model'
import {importJsonl} from '@kaicreator/de-core/dataset'
import {probeMedia} from '@kaicreator/de-core/media'
import {inspect,plan} from '@kaicreator/domain-elements-cli'
import {local} from '@kaicreator/de-executor'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import * as artifact from '@kaicreator/de-artifact'
import {local as disk,read} from '@kaicreator/de-file'

const schema={type:'object',properties:{label:{type:'string',required:true,minLength:1}}}
const prompt='请返回 JSON'
const reply=(content,finish_reason='stop')=>({choices:[{finish_reason,message:{role:'assistant',content}}]})
async function loopback(t,respond){
  const server=createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    respond(req,res,JSON.parse(body))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  return {net:{origin:'http://127.0.0.1:'+server.address().port,methods:['POST']},model:'test-model'}
}
test('I01 two applications share one schema over Net POST',async t=>{
  const requests=[]
  const host=await loopback(t,(req,res,body)=>{
    requests.push([req.url,req.method,body.model,body.messages.at(-1).content])
    res.end(JSON.stringify(reply('{"label":"通过"}')))
  })
  for(const prompt of ['task JSON','lesson JSON']){
    assert.deepEqual(await generate(host,{prompt,schema}),{label:'通过'})
    assert.deepEqual(requests.at(-1),['/v1/chat/completions','POST',host.model,prompt])
  }
  await assert.rejects(generate(host,{prompt,schema,model:'other'}))
  await assert.rejects(generate(host,{prompt,schema:{type:'object',properties:{x:{type:'unknown'}}}}))
  assert.equal(requests.length,2)
})
test('I01 truncated, refusal, invalid syntax, duplicate keys and wrong fields fail closed',async t=>{
  const responses=[reply('{}','length'),reply('{}','tool_calls'),{choices:[]},
    reply('{"label":'),reply('{"label":"x","la\\u0062el":"y"}'),reply('{"other":"y"}'),
    {choices:[{finish_reason:'stop',message:{role:'assistant',refusal:'no',content:'{"label":"x"}'}}]}]
  const host=await loopback(t,(_,res)=>res.end(JSON.stringify(responses.shift())))
  for(const code of ['TRUNCATED','INCOMPLETE','INVALID_RESPONSE','INVALID_JSON','DUPLICATE_FIELD','UNKNOWN_FIELD','REFUSED'])
    await assert.rejects(generate(host,{prompt,schema}),{code})
})
test('I01 HTTP error, timeout, size, pre-cancel and denied method',async t=>{
  let count=0
  const host=await loopback(t,(_,res)=>{if(++count===1){res.writeHead(503);res.end('private')}})
  const run=(opts,signal)=>generate({...host,net:{...host.net,...opts}},{prompt,schema},signal)
  await assert.rejects(run({methods:['GET']}),{code:'DENIED'})
  await assert.rejects(run({},AbortSignal.abort()),{code:'CANCELLED'})
  await assert.rejects(run({maxBytes:2}),{code:'LIMIT'})
  await assert.rejects(run({}),{code:'HTTP',status:503})
  await assert.rejects(run({timeoutMs:50}),{code:'TIMEOUT'})
})
function descriptor(data){
  return {path:'samples.jsonl',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
}
function sink(){
  return {pending:[],published:[],async stage(batch){this.pending.push(batch)},
    async commit(){this.published=this.pending;this.pending=[]},
    async rollback(){this.pending=[];this.reverted=true}}
}
const data=Buffer.from('{"label":"中文"}\r\n{"label":"မြန်မာ"}')
test('D02 split UTF8, CRLF, unterminated final row and provenance',async()=>{
  const target=sink(),source=descriptor(data)
  const result=await importJsonl(Array.from(data,b=>Uint8Array.of(b)),{source,schema,batchSize:1},target)
  assert.equal(result.rows,2)
  assert.equal(result.sha256,source.sha256)
  assert.deepEqual(target.published,[[{line:1,value:{label:'中文'}}],[{line:2,value:{label:'မြန်မာ'}}]])
})
test('D02 line errors, bad bytes, caps and changed source never publish staged rows',async()=>{
  for(const [tail,code] of [['{','INVALID_JSON'],['{}','REQUIRED'],['\n','EMPTY_LINE'],[Buffer.from([255]),'ENCODING']]){
    const raw=Buffer.concat([Buffer.from('{"label":"a"}\n'),Buffer.from(tail)])
    const target=sink()
    await assert.rejects(importJsonl([raw],{source:descriptor(raw),schema,batchSize:1},target),{code,line:2})
    assert.ok(target.reverted)
    assert.equal(target.published.length,0)
  }
  for(const [extra,code] of [[{maxRows:1},'LIMIT'],[{maxLineBytes:3},'LIMIT'],[{source:{...descriptor(data),sha256:'0'.repeat(64)}},'INTEGRITY']]){
    const target=sink()
    await assert.rejects(importJsonl([data],{source:descriptor(data),schema,...extra},target),{code})
    assert.equal(target.published.length,0)
  }
})
test('D02 cancel, interruption and sink error roll back',async()=>{
  for(const mode of ['cancel','broken','stage']){
    const ctl=new AbortController(),target=sink()
    if(mode==='stage')target.stage=()=>{throw Error('stage')}
    async function* input(){
      yield data
      if(mode==='cancel')ctl.abort()
      else throw Error('broken')
    }
    await assert.rejects(importJsonl(input(),{source:descriptor(data),schema,batchSize:1},target,ctl.signal),
      mode==='cancel'?{code:'CANCELLED'}:new RegExp(mode))
    assert.ok(target.reverted)
    assert.deepEqual(target.published,[])
  }
})
test('D02 Artifact resolve → File stream → import → same length tamper',async t=>{
  const root=await mkdtemp(join(tmpdir(),'de 资料-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const path='data.jsonl',host={endpoint:'local',endpoints:new Map([['local',disk(root)]])}
  await writeFile(join(root,path),data)
  const item=await artifact.create(host,{header:{schema:'domain-artifact/v2',packageId:'dataset',peer:'reader',direction:'outbox',handoffId:'h',
    scope:{projectId:'p',versionId:'1'},source:{kind:'dataset',id:'lesson',version:'v1'}},files:[{path}]})
  const resolved=await artifact.resolve({...host,lookup:()=>item.manifest},item.ref)
  const run=()=>importJsonl(read(host.endpoints,{endpoint:'local',path}),{schema,source:resolved.manifest.files[0]},sink())
  assert.equal((await run()).rows,2)
  await writeFile(join(root,path),data.toString().replace('中文','语文'))
  await assert.rejects(run(),{code:'INTEGRITY'})
})
test('C02 fixed argv and normalized audio/video streams',async()=>{
  const path=join(tmpdir(),'课 程.mp4')
  const executor={run:async req=>{
    assert.equal(req.program,'ffprobe')
    assert.deepEqual(req.args,[
      '-v','error','-protocol_whitelist','file',
      '-format_whitelist','wav,flac,mp3,aac,ogg,opus,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts',
      '-show_entries','format=format_name,duration:stream=index,codec_type,codec_name,sample_rate,channels,width,height',
      '-of','json','-i',path
    ])
    return {status:'completed',exitCode:0,stdout:JSON.stringify({format:{format_name:'mov,mp4',duration:'2.5'},
      streams:[{index:0,codec_type:'audio',codec_name:'aac',channels:2,sample_rate:'44100'},
        {index:1,codec_type:'video',codec_name:'h264',width:320,height:240}]})}
  }}
  const value=await probeMedia({executor},path)
  assert.equal(value.durationSeconds,2.5)
  assert.equal(value.streams[0].sampleRate,44100)
  assert.equal(value.streams[1].width,320)
})
test('C02 missing program, invalid path, malformed receipt and no streams',async()=>{
  const path=join(tmpdir(),'media.wav')
  await assert.rejects(probeMedia({executor:local(),program:join(tmpdir(),'de-no-such-ffprobe')},path),{code:'TOOL_MISSING'})
  for(const invalid of ['-h','https://example.org/a','relative.mp4'])await assert.rejects(probeMedia({executor:local()},invalid),{code:'PATH'})
  for(const stdout of ['{','{}','{"format":{"format_name":"wav"},"streams":[]}'])
    await assert.rejects(probeMedia({executor:{run:async()=>({status:'completed',exitCode:0,stdout})}},path),{code:'INVALID_MEDIA'})
})
test('R10.7 descriptors are host-only',()=>{
  for(const id of ['agent.model.generate','core.dataset.importJsonl','core.media.probeMedia']){
    assert.equal(inspect().find(d=>d.id===id)?.use,'host-only')
    assert.throws(()=>plan([id]))
  }
})
test('D02 cancellation releases a stalled input and rolls back',async()=>{
  const ctl=new AbortController(),target=sink()
  let closed=false
  const source={ [Symbol.asyncIterator](){return this},
    next(){return new Promise(()=>{})},return(){closed=true;return {done:true}} }
  const pending=importJsonl(source,{schema,source:descriptor(data)},target,ctl.signal)
  setImmediate(()=>ctl.abort())
  await assert.rejects(Promise.race([pending,new Promise((_,reject)=>setTimeout(()=>reject(Error('stalled')),500))]),{code:'CANCELLED'})
  assert.ok(closed&&target.reverted)
})
test('D02 duplicate field, BOM, truncation, rollback on commit failure',async()=>{
  const bad=Buffer.from('{"label":"a","la\\u0062el":"b"}')
  await assert.rejects(importJsonl([bad],{schema,source:descriptor(bad)},sink()),{code:'DUPLICATE_FIELD',line:1})
  const bom=Buffer.concat([Buffer.from([239,187,191]),data])
  const target=sink()
  assert.equal((await importJsonl([bom],{schema,source:descriptor(bom)},target)).rows,2)
  await assert.rejects(importJsonl([data.subarray(0,data.indexOf(10)+1)],{schema,source:descriptor(data)},sink()),{code:'INTEGRITY'})
  const broken=sink()
  broken.commit=()=>{throw Error('commit')}
  await assert.rejects(importJsonl([data],{schema,source:descriptor(data)},broken),/commit/)
  assert.ok(broken.reverted)
})
test('C02 known failure, timeout, limit and uncertain remote outcomes stay distinct',async()=>{
  for(const [status,code,expected] of [['failed',undefined,'PROBE_FAILED'],['timeout','TIMEOUT','TIMEOUT'],['limit','LIMIT','LIMIT'],['unknown','SSH_TRANSPORT','UNKNOWN']]){
    const executor={run:async()=>({status,code,exitCode:status==='failed'?1:null,stdout:'{}'})}
    await assert.rejects(probeMedia({executor},join(tmpdir(),'x.wav')),{code:expected})
  }
})

test('I01 invalid bindings and envelope duplicate fields have coded failures',async t=>{
  await assert.rejects(generate({model:'test-model'},{prompt,schema}),{code:'NET_UNAVAILABLE'})
  let calls=0
  const net={origin:'http://127.0.0.1',methods:['POST'],fetch:async()=>{calls++;return new Response('{}')}}
  await assert.rejects(generate({model:'test-model',net},{prompt,schema:{type:'object',properties:{bad:()=>true}}}),{code:'INVALID_REQUEST'})
  assert.equal(calls,0)
  const host=await loopback(t,(_,res)=>res.end('{"choices":[],"ch\\u006fices":[]}'))
  await assert.rejects(generate(host,{prompt,schema}),{code:'DUPLICATE_FIELD'})
})

test('I01 empty tool call lists are inert but actual calls are rejected',async t=>{
  const responses=[{choices:[{finish_reason:'stop',message:{role:'assistant',content:'{"label":"ok"}',tool_calls:[]}}]},
    {choices:[{finish_reason:'stop',message:{role:'assistant',content:'{"label":"bad"}',tool_calls:[{id:'call',type:'function'}]}}]}]
  const host=await loopback(t,(_,res)=>res.end(JSON.stringify(responses.shift())))
  assert.deepEqual(await generate(host,{prompt,schema}),{label:'ok'})
  await assert.rejects(generate(host,{prompt,schema}),{code:'INVALID_RESPONSE'})
})

test('D02 rollback failure retains the coded cause and source line',async()=>{
  const target=sink()
  target.rollback=()=>{throw Error('rollback unavailable')}
  const raw=Buffer.from('{')
  await assert.rejects(importJsonl([raw],{schema,source:descriptor(raw)},target),error=>{
    assert.equal(error.code,'ROLLBACK_FAILED')
    assert.equal(error.cause.code,'INVALID_JSON')
    assert.equal(error.cause.line,1)
    assert.equal(error.errors.length,2)
    return true
  })
})

test('C02 remote cancellation stays unknown and remote missing tools are classified',async()=>{
  const ctl=new AbortController()
  const executor={run:async()=>{ctl.abort();return {status:'unknown',code:'CANCELLED',exitCode:null,stdout:''}}}
  await assert.rejects(probeMedia({executor},join(tmpdir(),'x.wav'),ctl.signal),{code:'UNKNOWN'})
  const missing={run:async()=>({status:'failed',exitCode:127,stdout:'',stderr:'env: ffprobe: No such file or directory'})}
  await assert.rejects(probeMedia({executor:missing},join(tmpdir(),'x.wav')),{code:'TOOL_MISSING'})
})

test('I01 HTTP status is not hidden by an oversized error response',async()=>{
  let calls=0,cancelled=0
  const body=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(2048))},cancel(){cancelled++}})
  const net={origin:'http://127.0.0.1',methods:['POST'],maxBytes:512,fetch:async()=>{
    calls++
    return new Response(body,{status:401})
  }}
  await assert.rejects(generate({model:'test-model',net},{prompt,schema}),{code:'HTTP',status:401})
  assert.equal(calls,1)
  assert.equal(cancelled,1)
})

test('I01 cancellation after response headers releases the body',async()=>{
  const ctl=new AbortController()
  let cancelled=0
  const body=new ReadableStream({pull(){},cancel(){cancelled++}})
  const net={origin:'http://127.0.0.1',methods:['POST'],fetch:async()=>{
    ctl.abort()
    return new Response(body)
  }}
  await assert.rejects(generate({model:'test-model',net},{prompt,schema},ctl.signal),{code:'CANCELLED'})
  assert.equal(cancelled,1)
})
