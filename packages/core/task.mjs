// Pure transitions. Persistence, authorization, request replay and dispatch belong to the host.
function check(ok,code){
  if(!ok)throw Object.assign(new TypeError(code),{code})
}
const id=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256
const record=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
// Private comparison material. Keep it with trusted state, never in a card.
function canonical(value){
  return JSON.stringify(value,(_,v)=>record(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
}
const validName=v=>id(v)&&/^[A-Za-z][\w.-]{0,63}$/.test(v)&&
  !v.split('.').some(k=>['constructor','prototype','__proto__'].includes(k))
function accepts(f,v){
  if(v===null)return f.nullable===true
  if(f.type==='integer'?!Number.isSafeInteger(v):typeof v!==f.type)return false
  if(typeof v==='number'&&(!Number.isFinite(v)||v<f.min||v>f.max))return false
  if(typeof v==='string'&&v.length>4000)return false
  return !f.enum||f.enum.includes(v)
}
export function structuredTask({fields,validate=()=>[],output=values=>values}){
  const schema=new Map()
  check(Array.isArray(fields)&&fields.length>0&&fields.length<=128,'SCHEMA')
  for(const f of structuredClone(fields)){
    check(record(f)&&validName(f.name)&&!schema.has(f.name)&&
      ['string','number','integer','boolean'].includes(f.type)&&
      [f.min,f.max].every(x=>x===undefined||Number.isFinite(x))&&!(f.min>f.max)&&
      (f.enum===undefined||Array.isArray(f.enum)&&f.enum.length>0&&f.enum.length<=256&&f.enum.every(x=>x!==null&&accepts(f,x))),'SCHEMA')
    schema.set(f.name,f)
  }
  function verify(values){
    check(record(values),'FIELDS')
    for(const [name,value] of Object.entries(values))
      check(schema.has(name)&&accepts(schema.get(name),value),'INVALID_FIELD')
  }
  function start({id:taskId,values={},context={}}){
    check(id(taskId)&&record(context),'TASK')
    verify(values)
    return structuredClone({id:taskId,context,values,revision:0,status:'draft'})
  }
  function advance(current,event){
    check(current.status==='draft','CLOSED')
    check(Number.isSafeInteger(current.revision)&&current.revision>=0&&current.revision<Number.MAX_SAFE_INTEGER&&
      event.revision===current.revision,'STALE')
    if(event.taskId!==undefined)check(event.taskId===current.id,'BINDING')
    if(event.proposal!==undefined)check(event.proposal===canonical(event.values),'PROPOSAL_CHANGED')
    const state=structuredClone(current)
    verify(state.values)
    if(event.kind==='edit'){
      verify(event.values)
      check(Object.keys(event.values).length,'EMPTY')
      Object.assign(state.values,event.values)
      state.changes={...state.changes,...event.values}
    }else check(event.kind==='accept','ACTION')
    const {values,context}=structuredClone(state)
    const issues=validate(values,context)
    check(Array.isArray(issues)&&!issues.length,'CONSTRAINT')
    const missing=[...schema.values()].filter(f=>f.required&&(values[f.name]==null||
      typeof values[f.name]==='string'&&!values[f.name].trim())).map(f=>f.name)
    state.revision++
    if(event.kind==='edit')return {state,missing}
    check(!missing.length,'INCOMPLETE')
    state.status='accepted'
    return {state,result:output(values,context)}
  }
  return {start,advance,fields:()=>structuredClone([...schema.values()])}
}

// binding must come from the authenticated host, never the message envelope.
export function submission(message,binding){
  const p=message?.payload
  check(record(binding)&&record(p)&&message.v===1&&id(message.id)&&
    ['actor','taskId','conversationId','messageId','interactionId','token'].every(k=>id(binding[k]))&&
    message.conversationId===binding.conversationId&&message.replyTo===binding.messageId&&
    p.interactionId===binding.interactionId&&p.token===binding.token,'BINDING')
  check(message.type==='element.submit'&&p.action==='submit_fields','ACTION')
  check(record(p.values)&&Object.values(p.values).every(v=>v===null||typeof v==='boolean'||typeof v==='string'||Number.isFinite(v))&&
    Array.isArray(binding.allowed)&&Object.keys(p.values).length>0&&
    Object.keys(p.values).every(k=>validName(k)&&binding.allowed.includes(k)),'FIELDS')
  return {...binding.snapshot,kind:'edit',values:structuredClone(p.values),revision:binding.revision}
}
export function taskProcessor(task,{parse=()=>null}={}){
  return {
    process(state,msg,binding){
      check(state.status==='draft','CLOSED')
      check(id(binding?.actor)&&binding.taskId===state.id&&id(msg?.id)&&msg.v===1&&
        id(binding.conversationId)&&binding.conversationId===msg.conversationId,'BINDING')
      if(msg.type!=='text')return task.advance(state,submission(msg,binding))
      check(binding.revision===state.revision,'STALE')
      if(task.snapshot){
        check(canonical(binding.snapshot)===canonical(task.snapshot(state)),'STALE')
        check(state.used<state.maxMessages,'BUDGET')
      }
      const text=msg.payload?.text
      check(typeof text==='string'&&text.trim()&&text.length<=4000,'TEXT')
      const values=parse(text,structuredClone(state))
      if(values===null)return {state,request:{...binding.snapshot,kind:'interpret',taskId:state.id,revision:state.revision,
        requestId:msg.id,interactionId:binding.interactionId,conversationId:binding.conversationId,
        actor:binding.actor,allowed:structuredClone(binding.allowed),text}}
      check(record(values)&&Object.keys(values).every(k=>binding.allowed?.includes(k)),'FIELDS')
      return task.advance(state,{...binding.snapshot,kind:'edit',values,revision:state.revision})
    },
    // An internal reply creates a reviewable candidate only. Never expose as a chat action.
    suggest(state,request,values){
      check(request?.kind==='interpret'&&request.taskId===state.id&&id(request.requestId),'BINDING')
      check(record(values)&&Array.isArray(request.allowed)&&Object.keys(values).every(k=>request.allowed.includes(k)),'FIELDS')
      const {text,allowed,kind,...origin}=request
      const edit={...origin,proposal:canonical(values),
        kind:'edit',taskId:request.taskId,revision:request.revision,requestId:request.requestId,
        interactionId:request.interactionId,conversationId:request.conversationId,values:structuredClone(values)}
      task.advance(state,edit)
      return {state,candidate:edit}
    },
    // The host supplies the original stored request after checking cancellation and identity.
    adopt(state,request,candidate,binding){
      check(binding.actor===request.actor&&binding.taskId===state.id&&binding.revision===state.revision&&
        request.interactionId===binding.interactionId&&request.conversationId===binding.conversationId&&
        Object.keys(candidate.values).every(k=>binding.allowed.includes(k)),'BINDING')
      const verified=this.suggest(state,request,candidate.values).candidate
      check(canonical(verified)===canonical(candidate),'PROPOSAL_CHANGED')
      return task.advance(state,verified)
    }
  }
}

// Composition of trusted pure functions. No scheduler or manifest-defined code.
export function flowTask(nodes){
  check(Array.isArray(nodes)&&nodes.length>0&&nodes.length<=128,'FLOW')
  const remaining=new Map(),order=[]
  for(const {name,needs=[],run} of nodes){
    check(validName(name)&&!remaining.has(name)&&Array.isArray(needs)&&needs.length<=128&&
      new Set(needs).size===needs.length&&typeof run==='function','NODE')
    remaining.set(name,{name,needs:[...needs],run})
  }
  for(const node of remaining.values())check(node.needs.every(k=>remaining.has(k)),'MISSING_DEPENDENCY')
  while(remaining.size){
    const ready=[...remaining.values()].filter(n=>n.needs.every(k=>!remaining.has(k)))
    check(ready.length,'CYCLE')
    for(const node of ready){order.push(node);remaining.delete(node.name)}
  }
  return async input=>{
    const results={}
    for(const {name,needs,run} of order){
      const deps=Object.fromEntries(needs.map(k=>[k,results[k]]))
      results[name]=await run(structuredClone(input),structuredClone(deps))
    }
    return results
  }
}

// Server-only projection. Persist binding separately; send only message to the UI.
export function taskCard(task,state,{actor,conversationId,messageId,interactionId,token,sequence,
  title='任务草案',allow, senderId='service'}){
  check(state.status==='draft'&&[actor,conversationId,messageId,interactionId,token,senderId].every(id)&&
    Number.isSafeInteger(sequence)&&sequence>0,'BINDING')
  check(allow===undefined||Array.isArray(allow)&&new Set(allow).size===allow.length,'FIELDS')
  const fields=task.fields().filter(f=>allow===undefined||allow.includes(f.name)).map(f=>{
    const {name,type,label,required,nullable,min,max,enum:options}=f
    return {name,type,label,required,nullable,min,max,enum:options,value:state.values[name]}
  })
  check(fields.length&&(!allow||Array.isArray(allow)&&allow.length===fields.length),'FIELDS')
  const binding={actor,conversationId,messageId,interactionId,token,taskId:state.id,
    snapshot:task.snapshot?.(state),revision:state.revision,allowed:fields.map(f=>f.name)}
  const message={v:1,id:messageId,sequence,conversationId,senderId,type:'element',
    payload:{element:'ui.form',version:1,interactionId,token,action:'submit_fields',props:{title,fields}}}
  return {binding,message}
}

// The host retrieves a previous receipt by (actor, taskId, conversationId, requestId)
// in the same transaction as the revision check. No durable state in this module.
export function applySubmission(task,state,message,binding,previous){
  check(state.id===binding.taskId&&id(binding.actor),'BINDING')
  const event=submission(message,binding)
  const identity=[binding.actor,state.id,binding.conversationId,message.id]
  const fingerprint=canonical([identity,binding.snapshot,binding.messageId,binding.interactionId,binding.revision,
    Object.keys(event.values).sort().map(k=>[k,event.values[k]])])
  if(previous){
    check(previous.fingerprint===fingerprint,'REQUEST_CONFLICT')
    return {state,replay:true,receipt:previous}
  }
  const next=task.advance(state,event)
  return {...next,replay:false,receipt:{identity,fingerprint,revision:next.state.revision}}
}

// One business definition for a standalone interaction or a DAG node.
// The caller persists state and applies authorization. No scheduler is created here.
export function defineTask({id:definitionId,version,goal,implementation,checkResult,maxMessages=100}){
  check([definitionId,version,goal].every(id)&&typeof implementation?.start==='function'&&
    typeof implementation.advance==='function'&&typeof checkResult==='function'&&
    Number.isSafeInteger(maxMessages)&&maxMessages>0,'DEFINITION')
  const definition=Object.freeze({definitionId,version,goal,maxMessages})
  function current(s){
    check(s.definitionId===definitionId&&s.version===version&&s.maxMessages===maxMessages&&
      Number.isSafeInteger(s.used)&&s.used>=0&&s.used<=maxMessages,'DEFINITION')
  }
  function start({id:instanceId,nodeId=null,contextVersion,context={},values={}}){
    check(id(contextVersion)&&(nodeId===null||id(nodeId)),'BINDING')
    return {...implementation.start({id:instanceId,context,values}),...definition,
      nodeId,contextVersion,used:0}
  }
  function snapshot(s){
    current(s)
    return {taskId:s.id,definitionId,version,nodeId:s.nodeId,contextVersion:s.contextVersion,
      basis:canonical([s.values,s.context.revision??null,s.used]),revision:s.revision}
  }
  function advance(s,event){
    const binding=snapshot(s)
    check(Object.entries(binding).every(([k,v])=>event[k]===v),'STALE')
    check(s.status==='draft','CLOSED')
    if(event.kind==='cancel')return {state:{...s,status:'cancelled',revision:s.revision+1}}
    check(event.kind==='accept'||event.kind==='edit'||event.kind==='message','ACTION')
    if(event.kind!=='accept')check(s.used<maxMessages,'BUDGET')
    // Count admitted user interactions only. Receipts and retries bypass this transition.
    const next=event.kind==='message'?{state:{...s,revision:s.revision+1}}:implementation.advance(s,event)
    if(event.kind==='accept')check(checkResult(next.result)===true,'RESULT')
    else next.state.used=s.used+1
    return next
  }
  // Review exactly the output the host displayed. Output functions must be pure.
  function preview(s){
    const shown=snapshot(s)
    const {result}=advance(s,{...shown,kind:'accept'})
    return {shown,result}
  }
  function confirm(s,review){
    const next=advance(s,{...review.shown,kind:'accept'})
    check(canonical(next.result)===canonical(review.result),'RESULT_CHANGED')
    return next
  }
  function follow(previous,input){
    current(previous)
    check(previous.id!==input.id&&
      (previous.status!=='draft'||previous.used===maxMessages),'RELATION')
    const successor=start(input)
    return {...successor,relation:{kind:previous.status==='accepted'?'revises':
      previous.status==='cancelled'?'retries':'continues',from:previous.id,revision:previous.revision}}
  }
  return {definition,start,snapshot,preview,confirm,advance,follow,fields:()=>{check(typeof implementation.fields==='function','NO_FIELDS');return implementation.fields()}}
}
