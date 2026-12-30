import {randomBytes} from 'node:crypto'
// Host binds an origin, allowed methods and credentials. Never follow redirects.
function fail(code){throw Object.assign(Error(code),{code})}
export async function stream(host,input,signal){
  const {origin,methods=['GET'],headers,fetch:send=globalThis.fetch,
    maxBytes=4194304,maxRequestBytes=maxBytes,timeoutMs=30000,idempotencyPrefix}=host
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['method','path','body'].includes(k)))fail('INVALID_REQUEST')
  const {method='GET',path,body}=input
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>67108864||
    !Number.isSafeInteger(maxRequestBytes)||maxRequestBytes<1||maxRequestBytes>67108864||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2147483647)fail('INVALID_LIMIT')
  const base=new URL(origin)
  if(!['https:','http:'].includes(base.protocol)||base.username||base.password||
     base.pathname!=='/'||base.search||base.hash)fail('INVALID_ORIGIN')
  if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||/[\\\x00-\x1f#]/.test(path))fail('INVALID_PATH')
  const url=new URL(path,base)
  if(url.origin!==base.origin||url.username||url.password)fail('INVALID_PATH')
  if(!Array.isArray(methods)||!['GET','HEAD','POST','PUT','PATCH','DELETE'].includes(method)||!methods.includes(method))fail('DENIED')
  if(body!==undefined){
    if(['GET','HEAD'].includes(method)||!(typeof body==='string'||body instanceof Uint8Array))fail('INVALID_BODY')
    if(Buffer.byteLength(body)>maxRequestBytes)fail('LIMIT')
  }
  let outgoing=headers
  if(idempotencyPrefix!==undefined){
    if(method!=='POST'||typeof idempotencyPrefix!=='string'||!/^[a-zA-Z0-9_.-]{1,64}$/.test(idempotencyPrefix))
      fail('INVALID_IDEMPOTENCY')
    outgoing=new Headers(headers)
    if(outgoing.has('Idempotency-Key'))fail('INVALID_IDEMPOTENCY')
    outgoing.set('Idempotency-Key',idempotencyPrefix+randomBytes(16).toString('hex'))
  }
  const timeout=AbortSignal.timeout(timeoutMs)
  const combined=signal?AbortSignal.any([signal,timeout]):timeout
  const failure=()=>fail(combined.aborted?(timeout.aborted?'TIMEOUT':'CANCELLED'):'NETWORK')
  let response
  try{response=await send(url,{method,headers:outgoing,body,redirect:'manual',signal:combined})}
  catch{return failure()}
  const reader=response.body?.getReader()
  let started=false
  async function* chunks(){
    if(started)fail('CONSUMED')
    started=true
    if(!reader)return
    let bytes=0
    try{
      for(;;){
        if(combined.aborted)failure()
        let part
        try{part=await reader.read()}catch{failure()}
        if(part.done)return
        bytes+=part.value.byteLength
        if(bytes>maxBytes)fail('LIMIT')
        yield part.value
      }
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  }
  return {status:response.status,ok:response.ok,headers:Object.fromEntries(response.headers),
    body:chunks(),cancel:async()=>{if(!started&&reader){started=true;try{await reader.cancel()}finally{reader.releaseLock()}}}}
}
export async function request(host,input,signal){
  const {body,cancel,...info}=await stream(host,input,signal)
  const chunks=[]
  for await(const chunk of body)chunks.push(chunk)
  return {...info,body:Buffer.concat(chunks)}
}
