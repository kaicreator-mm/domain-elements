// Advisory only. No transport, credential lookup, or authorization.
function reject(code){throw Object.assign(new TypeError(code),{code})}
function exact(value,keys){
  return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))
}
export function selectModel(input){
  if(!exact(input,['mode','pin','profiles','inputTokens','tools']))reject('BAD_POLICY')
  const {mode,pin,profiles,inputTokens,tools}=input
  if(!['off','pin','inherit'].includes(mode)||typeof pin!=='string'||typeof tools!=='boolean'||
    !Number.isSafeInteger(inputTokens)||inputTokens<0||!Array.isArray(profiles)||profiles.length>128)
    reject('BAD_POLICY')
  const ids=new Set()
  for(const p of profiles){
    if(!exact(p,['id','limit','enabled','approved','available','tools'])||typeof p.id!=='string'||!p.id.trim()||ids.has(p.id)||!Number.isSafeInteger(p.limit)||p.limit<1||
      ['enabled','approved','available','tools'].some(k=>typeof p[k]!=='boolean'))reject('BAD_PROFILE')
    ids.add(p.id)
  }
  if(mode==='off')return {id:'',reason:'OFF'}
  const options=mode==='pin'?profiles.filter(p=>p.id===pin):profiles
  for(const p of options){
    if(p.enabled&&p.approved&&p.available&&(!tools||p.tools)&&inputTokens<=p.limit)
      return {id:p.id,reason:'MATCH'}
  }
  return {id:'',reason:mode==='pin'?'PIN_UNAVAILABLE':'NO_MATCH'}
}

// Only flat JSON string records are allowed, including inside an optional JSON fence.
export function parseReply({raw,fields}){
  if(typeof raw!=='string'||raw.length>65536||!Array.isArray(fields)||!fields.length||fields.length>64||
    new Set(fields).size!==fields.length||fields.some(k=>typeof k!=='string'||!k.trim()||['__proto__','prototype','constructor'].includes(k)))reject('INVALID_REQUEST')
  const body=raw.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i,'$1')
  let result
  try { result=JSON.parse(body) } catch { reject('INVALID_JSON') }
  if(!result||Array.isArray(result)||typeof result!=='object'||Object.values(result).some(v=>typeof v!=='string'))
    reject('WRONG_FIELDS')
  const count=body.match(/"(?:[^"\\]|\\.)*"\s*:/g)?.length??0
  if(count!==Object.keys(result).length)reject('DUPLICATE_FIELD')
  if(count!==fields.length||fields.some(k=>!Object.hasOwn(result,k)))reject('WRONG_FIELDS')
  return result
}

// Use caller-supplied measured costs, never infer a tokenizer from string length.
export function fitHistory({turns,budget,reserved}){
  if(!Array.isArray(turns)||turns.length>2048||![budget,reserved].every(n=>Number.isSafeInteger(n)&&n>=0)||
    turns.some(t=>!t||typeof t.user!=='string'||typeof t.assistant!=='string'||!Number.isSafeInteger(t.cost)||t.cost<=0))
    reject('BAD_BUDGET')
  if(reserved>budget)reject('CONTEXT_INSUFFICIENT')
  let start=turns.length,used=reserved
  while(start>0&&turns[start-1].cost<=budget-used) used+=turns[--start].cost
  return {turns:turns.slice(start).map(({user,assistant,cost})=>({user,assistant,cost})),used,dropped:start}
}
