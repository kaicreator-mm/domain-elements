// Host policy selects a model and binds Net. No tools, retries or model fallback.
import {validateFields,validateSchema,parseJson} from '@kaicreator/de-core/fields'

function requireValue(ok,code,extra){
  if(!ok)throw Object.assign(new Error(code),{code},extra)
}
export async function generate({net,model,path='/v1/chat/completions'},input,signal){
  requireValue(!signal?.aborted,'CANCELLED')
  requireValue(typeof model==='string'&&model.trim()&&model.length<=256,'MODEL')
  requireValue(input&&Object.keys(input).every(k=>['prompt','schema'].includes(k)),'INVALID_REQUEST')
  let prompt,schema
  try{({prompt,schema}=structuredClone(input))}catch{requireValue(false,'INVALID_REQUEST')}
  requireValue(typeof prompt==='string'&&prompt.trim()&&schema?.type==='object'&&!schema.nullable,'INVALID_REQUEST')
  validateSchema(schema,{})
  const body=JSON.stringify({model,stream:false,response_format:{type:'json_object'},messages:[
    {role:'system',content:'Return only one JSON object matching this field contract: '+JSON.stringify(schema)},
    {role:'user',content:prompt}
  ]})
  const {stream}=await import('@kaicreator/de-net').catch(error=>{
    if(error.code==='ERR_MODULE_NOT_FOUND')requireValue(false,'NET_UNAVAILABLE')
    throw error
  })
  requireValue(net&&typeof net==='object'&&!Array.isArray(net),'NET_UNAVAILABLE')
  requireValue(!signal?.aborted,'CANCELLED')
  const response=await stream({...net,headers:{'content-type':'application/json',...net.headers}},
    {method:'POST',path,body},signal)
  if(signal?.aborted||!response.ok){
    await response.cancel().catch(()=>{})
    requireValue(!signal?.aborted,'CANCELLED')
    requireValue(false,'HTTP',{status:response.status})
  }
  const parts=[]
  for await(const chunk of response.body)parts.push(chunk)
  const responseBody=Buffer.concat(parts)
  let envelope
  try{envelope=parseJson(new TextDecoder('utf-8',{fatal:true}).decode(responseBody))}
  catch(error){if(error?.code!=='DUPLICATE_FIELD')requireValue(false,'INVALID_RESPONSE');throw error}
  requireValue(Array.isArray(envelope?.choices)&&envelope.choices.length===1,'INVALID_RESPONSE')
  const choice=envelope.choices[0]
  requireValue(choice?.finish_reason!=='length','TRUNCATED')
  requireValue(choice?.finish_reason==='stop','INCOMPLETE')
  const msg=choice.message
  requireValue(msg?.role==='assistant'&&
    (msg.tool_calls==null||Array.isArray(msg.tool_calls)&&msg.tool_calls.length===0)&&
    msg.function_call==null,'INVALID_RESPONSE')
  requireValue(!msg.refusal,'REFUSED')
  requireValue(typeof msg.content==='string','INVALID_RESPONSE')
  requireValue(msg.content.length<=65536,'LIMIT')
  return validateFields(schema,parseJson(msg.content))
}
