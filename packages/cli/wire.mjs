// Integer-only transport. Validate the original tokens before JS numeric conversion.
function check(ok,code='SHAPE'){if(!ok)throw Object.assign(new TypeError(code),{code})}
const key=v=>typeof v==='string'&&v.trim()&&v.length<=256
const exact=(x,names)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===names.length&&names.every(k=>Object.hasOwn(x,k))

export function parseWire(raw){
  if(typeof raw==='string')check(raw.length<=65536&&raw.isWellFormed(),'UTF8')
  const bytes=typeof raw==='string'?Buffer.from(raw):raw
  check(bytes instanceof Uint8Array&&bytes.byteLength<=65536,'BYTES')
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  const lex=/[ \r\n\t]*("(?:[^"\\\u0000-\u001f]|\\.)*"|-?(?:0|[1-9]\d*)|true|false|null|[{}[\],:])/y
  let i=0,count=0
  function token(){
    lex.lastIndex=i
    const m=lex.exec(text)
    check(m,'JSON')
    i=lex.lastIndex
    return m[1]
  }
  function string(t){
    check(t.startsWith('"'),'JSON')
    const value=JSON.parse(t)
    check(value.isWellFormed(),'UTF8')
    return value
  }
  function read(t,depth){
    check(depth<=16&&++count<=10000,'LIMIT')
    if(t==='{'){
      const entries=[],seen=new Set()
      let name=token()
      if(name==='}')return {}
      for(;;){
        const k=string(name)
        check(!seen.has(k),'DUPLICATE')
        check(!['__proto__','constructor','prototype'].includes(k),'KEY')
        seen.add(k)
        check(token()===':','JSON')
        entries.push([k,read(token(),depth+1)])
        const end=token()
        if(end==='}')return Object.fromEntries(entries)
        check(end===',','JSON')
        name=token()
      }
    }
    if(t==='['){
      const values=[]
      let first=token()
      if(first===']')return values
      for(;;){
        values.push(read(first,depth+1))
        const end=token()
        if(end===']')return values
        check(end===',','JSON')
        first=token()
      }
    }
    if(t[0]==='"')return string(t)
    if(['null','false','true'].includes(t))return JSON.parse(t)
    check(t.length<=17&&t!=='-0'&&/^-?\d+$/.test(t)&&BigInt(t)>=-9007199254740991n&&BigInt(t)<=9007199254740991n,'INTEGER')
    return Number(t)
  }
  const value=read(token(),0)
  check(/^[ \r\n\t]*$/.test(text.slice(i)),'JSON')
  return value
}
const strings=(obj,names)=>exact(obj,names)&&names.every(k=>key(obj[k]))
const id=['intentId','decisionKey','revision','action']
export function decodeWire(profile,raw){
  const x=parseWire(raw)
  switch(profile){
    case 'outcome@1':
      if(x?.status==='COMPLETE')check(exact(x,['status','value']))
      else check(exact(x,['status','reason'])&&['ASK','WAIT','REJECT','FAILED','UNKNOWN'].includes(x.status)&&
        exact(x.reason,['code','message'])&&Object.values(x.reason).every(s=>typeof s==='string'&&s.length>0))
      break
    case 'integer-query@1':
      check(exact(x,['source','predicate','limits'])&&Array.isArray(x.source)&&x.source.length<=5&&
        x.source.every(Number.isSafeInteger)&&['all','even'].includes(x.predicate)&&
        exact(x.limits,['maxVisited','maxReturned'])&&Object.values(x.limits).every(v=>Number.isInteger(v)&&v>=0&&v<=6))
      break
    case 'selection@1':
      check(exact(x,['ref','nodeId','projection','sourceDigest'])&&strings(x.ref,['host','scope','graphId','revision'])&&
        key(x.sourceDigest)&&key(x.nodeId)&&['source','expanded'].includes(x.projection))
      break
    case 'candidate@1':
      check(exact(x,['binding','value'])&&strings(x.binding,['scope','target','base','schema','context','generation','requestId','model','dialect'])&&
        x.value!==null&&typeof x.value==='object'&&!Array.isArray(x.value))
      break
    case 'reply@1':{
      check(key(x?.intentId)&&key(x.decisionKey)&&Number.isSafeInteger(x.revision)&&x.revision>=0)
      const action=x.action
      if(['reject','no-fit','cancel'].includes(action))check(exact(x,id))
      else if(action==='text'||action==='revise'&&Object.hasOwn(x,'text'))
        check(exact(x,[...id,'text'])&&typeof x.text==='string'&&x.text.trim())
      else check(['submit','revise'].includes(action)&&exact(x,[...id,'values'])&&x.values&&typeof x.values==='object'&&
        !Array.isArray(x.values)&&(action==='submit'||Object.keys(x.values).length>0))
      break
    }
    case 'artifact@1':
      check(strings(x,['scope','artifactRef','requestId','digest'])&&/^[a-f0-9]{64}$/.test(x.digest))
      break
    default:check(false,'PROFILE')
  }
  return x
}
