import {posix,win32} from 'node:path'
import {check,id} from './graph.mjs'
import {parseJson,validateFields} from './fields.mjs'

const positive={type:'integer',min:1}
const metadata={type:'object',properties:{
  format:{type:'string',required:true,minLength:1,maxLength:256},
  durationSeconds:{type:'number',required:true,nullable:true,min:0},
  streams:{type:'array',required:true,minItems:1,maxItems:256,items:{type:'object',properties:{
    index:{type:'integer',min:0,required:true},type:{type:'string',enum:['audio','video'],required:true},
    codec:{type:'string',required:true,minLength:1,maxLength:128},
    sampleRate:positive,channels:positive,width:positive,height:positive
  }}}
}}
const formats='wav,flac,mp3,aac,ogg,opus,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts'
const numeric=value=>{
  check(typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value),'INVALID_MEDIA')
  return Number(value)
}

// Host supplies an authorized absolute path on the selected Executor.
export async function probeMedia({executor,program='ffprobe',timeoutMs=15000},path,signal){
  check(typeof path==='string'&&!path.includes('\0')&&
    ((posix.isAbsolute(path)&&!path.startsWith('//'))||
      (win32.isAbsolute(path)&&/^[A-Za-z]:/.test(path))),'PATH')
  check(!signal?.aborted,'CANCELLED')
  const result=await executor.run({program,timeoutMs,args:[
    '-v','error','-protocol_whitelist','file','-format_whitelist',formats,
    '-show_entries','format=format_name,duration:stream=index,codec_type,codec_name,sample_rate,channels,width,height',
    '-of','json','-i',path
  ]},signal)
  // Killing SSH cannot confirm remote cancellation, timeout or output limit.
  if(result.status==='unknown')check(false,'UNKNOWN')
  check(!signal?.aborted,'CANCELLED')
  if(result.status!=='completed'||result.exitCode!==0){
    if(result.code==='ENOENT'||result.exitCode===127)check(false,'TOOL_MISSING')
    if(['TIMEOUT','LIMIT','CANCELLED'].includes(result.code))check(false,result.code)
    check(false,result.exitCode===null?'EXECUTOR_FAILED':'PROBE_FAILED')
  }
  try{
    const {format,streams}=parseJson(result.stdout)
    const tracks=streams.filter(s=>['audio','video'].includes(s.codec_type)).map(s=>{
      const item={index:s.index,type:s.codec_type,codec:s.codec_name}
      if(s.codec_type==='audio'){
        if(s.sample_rate!==undefined)item.sampleRate=numeric(s.sample_rate)
        if(s.channels!==undefined)item.channels=s.channels
      }else{
        if(s.width!==undefined)item.width=s.width
        if(s.height!==undefined)item.height=s.height
      }
      return item
    })
    check(new Set(tracks.map(t=>t.index)).size===tracks.length&&id(format.format_name),'INVALID_MEDIA')
    const durationSeconds=format.duration===undefined||format.duration==='N/A'?null:numeric(format.duration)
    return validateFields(metadata,{format:format.format_name,durationSeconds,streams:tracks})
  }catch{check(false,'INVALID_MEDIA')}
}
