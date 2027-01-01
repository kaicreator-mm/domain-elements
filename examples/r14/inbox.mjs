// Pure composition model for the R14 IM reference example.
// It projects conversation rows, contact task bindings, drafts, candidate
// prefill/preview and outbound confirmation guards. The browser page composes
// the existing UI Elements on top of these functions; no chat product or
// network transport is created here.
import {DOMAINS} from './fixtures.mjs'

const TERMINAL=new Set(['completed','cancelled'])
const PHASE_LABELS={
  active:'进行中',waitingUser:'等待确认',waitingExternal:'等待外部',
  waitingPrerequisite:'等待前置',failedRecoverable:'可恢复失败',
  completed:'已完成',cancelled:'已取消'
}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value))

function phaseProgress(phase){
  if(phase==='completed')return {label:'已完成',status:'completed',value:1}
  if(phase==='cancelled')return {label:'已取消',status:'cancelled',value:0}
  if(phase==='failedRecoverable')return {label:'可恢复失败',status:'failed',value:0}
  if(phase==='waitingExternal')return {label:'等待外部',status:'running',value:0.3}
  if(phase==='waitingUser')return {label:'等待确认',status:'running',value:0.2}
  if(phase==='waitingPrerequisite')return {label:'等待前置',status:'running',value:0.1}
  return {label:'执行中',status:'running',value:0.5}
}
function nextActions(phase){
  if(TERMINAL.has(phase))return ['查看','派生']
  if(phase==='waitingUser')return ['查看','确认']
  if(phase==='waitingExternal'||phase==='waitingPrerequisite')return ['查看','等待']
  if(phase==='failedRecoverable')return ['查看','重试']
  return ['继续','查看']
}
function actorOf(actorId,actors){
  const actor=actors instanceof Map?actors.get(actorId):actors?.[actorId]
  if(!actor)return {name:actorId??'未知',avatar:'?',kind:'unknown'}
  return {name:actor.name??actorId??'未知',avatar:actor.avatar??'?',kind:actor.kind??'unknown'}
}
function messageSummary(message){
  if(!message)return ''
  const payload=message.payload??{}
  if(typeof payload.text==='string'&&payload.text)return payload.text
  if(typeof payload.summary==='string'&&payload.summary)return payload.summary
  if(payload.status)return payload.status
  if(payload.props?.title)return payload.props.title
  return message.type??''
}
function relationIds(relations){
  if(!relations)return []
  if(Array.isArray(relations))return relations
  const values=[]
  for(const value of Object.values(relations)){
    if(typeof value==='string')values.push(value)
    else if(record(value)&&typeof value.taskId==='string')values.push(value.taskId)
    else if(Array.isArray(value))for(const item of value)
      if(typeof item==='string')values.push(item)
  }
  return [...new Set(values)]
}

export function buildConversationRows({
  conversations=[],tasks=[],messages=[],readState={},drafts={},
  participants=[],actors={},selfId
}={}){
  if(!Array.isArray(conversations))throw new TypeError('CONVERSATIONS')
  const taskMap=tasks instanceof Map?tasks:new Map(
    (Array.isArray(tasks)?tasks:Object.values(tasks??{})).map(task=>[task.taskId??task.id,task]))
  const messagesByConversation=new Map()
  if(Array.isArray(messages)){
    for(const message of messages){
      if(!message?.conversationId)continue
      if(!messagesByConversation.has(message.conversationId))
        messagesByConversation.set(message.conversationId,[])
      messagesByConversation.get(message.conversationId).push(message)
    }
  }else if(record(messages)){
    for(const [conversationId,list] of Object.entries(messages))
      messagesByConversation.set(conversationId,Array.isArray(list)?[...list]:[])
  }
  const participantsByTask=new Map()
  for(const binding of participants){
    if(!participantsByTask.has(binding.taskId))participantsByTask.set(binding.taskId,[])
    participantsByTask.get(binding.taskId).push(binding.participantId)
  }
  const rows=[]
  for(const conversation of conversations){
    const taskId=conversation.taskId??null
    const task=taskId?taskMap.get(taskId):null
    const list=(messagesByConversation.get(conversation.conversationId)??[])
      .slice().sort((a,b)=>(a.sequence??0)-(b.sequence??0))
    const last=list.at(-1)
    const phase=task?.phase??conversation.phase??'active'
    const readSeq=readState[conversation.conversationId]??conversation.readSequence??0
    const unread=list.filter(message=>{
      if((message.sequence??0)<=readSeq)return false
      if(selfId!==undefined&&message.senderId===selfId)return false
      return true
    }).length
    const draft=drafts[taskId??conversation.conversationId]??null
    const rowKey=taskId?`task:${taskId}`:`conversation:${conversation.conversationId}`
    rows.push({
      rowKey,conversationId:conversation.conversationId,taskId,
      title:conversation.title??task?.title??taskId??conversation.conversationId,
      actor:actorOf(task?.actorId??conversation.actorId,actors),
      lastSummary:messageSummary(last)||PHASE_LABELS[phase]||phase,
      unread,phase,progress:task?.progress??phaseProgress(phase),
      draftRef:draft?(draft.ref??`draft:${taskId??conversation.conversationId}`):null,
      cursor:Math.max(conversation.cursor??0,last?.sequence??0),
      relatedIds:relationIds(task?.relations),
      participantRefs:[...new Set(participantsByTask.get(taskId)??[])].sort(),
      resultRef:task?.resultRef??null,
      nextActions:nextActions(phase),
      readOnly:TERMINAL.has(phase)
    })
  }
  rows.sort((a,b)=>b.cursor-a.cursor||a.rowKey.localeCompare(b.rowKey))
  return rows
}

export function contactTaskView({
  tasks=[],participants=[],actors={},outbox=[],confirmations=[],
  inbox=[],drafts={}
}={}){
  const taskList=Array.isArray(tasks)?tasks:Object.values(tasks??{})
  const taskMap=new Map(taskList.map(task=>[task.taskId??task.id,task]))
  const virtual=[]
  const human=[]
  for(const [actorId,actor] of actors instanceof Map?actors:Object.entries(actors??{})){
    const entry={actorId,name:actor.name??actorId,avatar:actor.avatar??'?',
      kind:actor.kind??'unknown'}
    if(entry.kind==='virtual')virtual.push(entry)
    else if(entry.kind==='human')human.push(entry)
  }
  const byParticipant=new Map()
  for(const binding of participants){
    if(!byParticipant.has(binding.participantId))byParticipant.set(binding.participantId,[])
    byParticipant.get(binding.participantId).push(binding)
  }
  const result=[]
  for(const [participantId,bindings] of byParticipant){
    const participant=actorOf(participantId,actors)
    const contactTasks=bindings.map(binding=>{
      const task=taskMap.get(binding.taskId)
      const taskParticipants=participants.filter(item=>item.taskId===binding.taskId)
      const taskOutbox=outbox.filter(item=>item.taskId===binding.taskId)
        .map(item=>({...clone(item),sentOnly:item.state==='sent',completed:false}))
      const taskConfirmations=confirmations.filter(item=>item.taskId===binding.taskId)
        .map(item=>clone(item))
      const taskInbox=inbox.filter(item=>item.taskId===binding.taskId).map(item=>clone(item))
      const taskDraft=drafts[binding.taskId]??null
      const taskActor=actorOf(task?.actorId,actors)
      return {
        taskId:binding.taskId,title:task?.title??binding.taskId,
        phase:task?.phase??'active',visibility:binding.visibility,
        readOnly:TERMINAL.has(task?.phase??'active'),
        taskActor:{...taskActor,isVirtual:taskActor.kind==='virtual'},
        participants:taskParticipants.map(item=>({...clone(item),
          actor:actorOf(item.participantId,actors)})),
        privateDraft:taskDraft?.private?clone(taskDraft.private):null,
        outbound:taskOutbox,confirmations:taskConfirmations,inbox:taskInbox
      }
    })
    // The same human participant can be linked to multiple independent tasks.
    contactTasks.sort((a,b)=>a.taskId.localeCompare(b.taskId))
    result.push({participantId,actor:participant,isHuman:participant.kind==='human',
      tasks:contactTasks})
  }
  result.sort((a,b)=>a.participantId.localeCompare(b.participantId))
  virtual.sort((a,b)=>a.actorId.localeCompare(b.actorId))
  human.sort((a,b)=>a.actorId.localeCompare(b.actorId))
  return {participants:result,identities:{virtual,human}}
}

export function outboundConfirmationCheck({
  confirmation,draft={},recipient,channelId,body,attachmentDigest,taskRevision
}={}){
  if(!confirmation||confirmation.state!=='valid')
    return {valid:false,canSend:false,reason:confirmation?.state==='used'?'CONFIRM_USED':'CONFIRM_REQUIRED',
      requiresConfirmation:true}
  const fields={
    recipient:recipient??draft.recipient,
    channelId:channelId??draft.channelId,
    body:body??draft.body,
    attachmentDigest:attachmentDigest??draft.attachmentDigest,
    taskRevision:taskRevision??draft.taskRevision
  }
  const confirmChannel=confirmation.channel_id??confirmation.channelId
  const confirmDigest=confirmation.attachment_digest??confirmation.attachmentDigest
  const confirmRevision=confirmation.task_revision??confirmation.taskRevision
  const matches=confirmation.recipient===fields.recipient&&
    confirmChannel===fields.channelId&&
    confirmation.body===fields.body&&
    confirmDigest===fields.attachmentDigest&&
    confirmRevision===fields.taskRevision
  if(!matches)return {valid:false,canSend:false,reason:'CONFIRM_STALE',
    requiresConfirmation:true,invalidated:true}
  return {valid:true,canSend:true,reason:'CONFIRMED',requiresConfirmation:false,
    fields}
}

const CN_DIGITS={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}
function parseChineseNumber(text){
  if(/^\d+$/.test(text))return Number(text)
  if(text==='十')return 10
  if(text.length===1&&CN_DIGITS[text])return CN_DIGITS[text]
  if(text.startsWith('十')&&CN_DIGITS[text.slice(1)])return 10+CN_DIGITS[text.slice(1)]
  if(text.endsWith('十')&&CN_DIGITS[text[0]])return CN_DIGITS[text[0]]*10
  return null
}
function parseCopies(text){
  const match=/([一二两三四五六七八九十\d]+)\s*份/.exec(text)
  if(!match)return 1
  return parseChineseNumber(match[1])??1
}
function parseHour(text){
  const match=/([一二两三四五六七八九十\d]{1,3})\s*点/.exec(text)
  if(!match)return null
  const hour=parseChineseNumber(match[1])
  if(hour===null||hour<0||hour>23)return null
  return `${String(hour).padStart(2,'0')}:00`
}

// Domain-specific presentation rules for the synthetic demo only. Generic
// Router/Proposal/Host components stay domain-agnostic.
export function candidateCardFor({definitionId,text,task=null,decision='NEW_TASK'}){
  if(decision==='READ_ONLY')
    return {kind:'read_only',definitionId,readOnly:true,allowed:['查看','派生'],
      message:'历史结果只读，可基于它派生新任务。'}
  if(decision==='FOLLOW_CARD'){
    const inherited={}
    const whitelist=task?.inheritWhitelist??(definitionId==='training'?['learningRate']:['copies'])
    for(const field of whitelist){
      if(record(task?.values)&&Object.hasOwn(task.values,field))inherited[field]=clone(task.values[field])
    }
    const schema=definitionId==='training'
      ?{type:'object',properties:{learningRate:{type:'number',required:true,min:0,max:1,label:'学习率'}}}
      :{type:'object',properties:{copies:{type:'integer',required:true,min:1,max:100,label:'份数'}}}
    return {kind:'follow_card',definitionId,title:`基于历史任务派生 ${definitionId}`,
      schema,readOnly:false,values:inherited,
      fieldSources:Object.fromEntries(Object.keys(inherited).map(key=>[key,'inherited'])),
      requiresConfirmation:true}
  }
  if(definitionId==='print'){
    return {kind:'candidate',definitionId,title:'打印材料',
      schema:{type:'object',properties:{
        copies:{type:'integer',required:true,min:1,max:100,label:'份数'},
        paper:{type:'string',required:true,enum:['a4','letter'],label:'纸张'},
        color:{type:'boolean',label:'彩色'}
      }},
      values:{copies:parseCopies(text),paper:'a4',color:false},
      fieldSources:{copies:'user',paper:'default',color:'default'},
      requiresConfirmation:true}
  }
  if(definitionId==='repair'){
    return {kind:'candidate',definitionId,title:'车辆检修',
      schema:{type:'object',properties:{
        issue:{type:'string',required:true,label:'问题'},
        urgent:{type:'boolean',label:'加急'}
      }},
      values:{issue:text.includes('车辆故障')?'车辆故障':'例行检修',urgent:false},
      fieldSources:{issue:'user',urgent:'default'},requiresConfirmation:true}
  }
  if(definitionId==='regression'){
    return {kind:'candidate',definitionId,title:'浏览器回归测试',
      schema:{type:'object',properties:{
        suite:{type:'string',required:true,enum:['smoke','full'],label:'范围'},
        browser:{type:'string',required:true,label:'浏览器'}
      }},
      values:{suite:text.includes('浏览器')?'smoke':'full',browser:'chromium'},
      fieldSources:{suite:'user',browser:'default'},requiresConfirmation:true}
  }
  if(definitionId==='vocabulary'){
    return {kind:'candidate',definitionId,title:'新词表验证实验',
      schema:{type:'object',properties:{
        name:{type:'string',required:true,label:'词表名称'},
        epochs:{type:'integer',required:true,min:1,max:20,label:'轮次'}
      }},
      values:{name:'vocabulary-v1',epochs:3},
      fieldSources:{name:'default',epochs:'default'},requiresConfirmation:true}
  }
  return {kind:'candidate',definitionId,title:definitionId,
    schema:{type:'object',properties:{note:{type:'string',required:true,label:'说明'}}},
    values:{note:text},fieldSources:{note:'user'},requiresConfirmation:true}
}

export function existingTaskPreview({taskId,task,text,operation='update'}){
  if(!task)return {taskId,operation,missing:['task'],diff:[],requiresConfirmation:true,applicable:false}
  if(TERMINAL.has(task.phase))
    return {taskId,operation,readOnly:true,diff:[],requiresConfirmation:false,applicable:false,
      message:'已完成任务只读，可派生新任务。'}
  const before=clone(task.values??{})
  const after=clone(before)
  const missing=[]
  if(taskId==='ride'){
    const time=parseHour(text)
    if(time===null)missing.push('time')
    else after.time=time
  }else if(taskId==='build'){
    if(!/--\w+|配置\s*\w+/.test(text))missing.push('config')
    else after.config=text
  }else if(taskId==='training'){
    if(!/[0-9]\s*(?:%|e-|倍)?/.test(text)||!text.includes('学习率'))missing.push('learningRate')
    else after.learningRate='待用户填入具体幅度'
  }else if(taskId==='evaluation'){
    after.note=text
  }
  const diff=[]
  for(const key of Object.keys(after)){
    if(JSON.stringify(before[key])!==JSON.stringify(after[key]))
      diff.push({field:key,before:before[key],after:after[key]})
  }
  return {
    taskId,operation,applicable:true,readOnly:false,before,after,diff,
    missing,requiresConfirmation:true,
    canApply:missing.length===0,draftRef:`preview:${taskId}`
  }
}

export function createInboxStore(storage){
  const backend=storage??new Map()
  const read=key=>{
    if(backend instanceof Map)return backend.get(key)
    const raw=backend.getItem(key)
    return raw===null||raw===undefined?undefined:JSON.parse(raw)
  }
  const write=(key,value)=>{
    if(backend instanceof Map){
      if(value===undefined)backend.delete(key)
      else backend.set(key,clone(value))
    }else if(value===undefined)backend.removeItem(key)
    else backend.setItem(key,JSON.stringify(value))
  }
  const prefix='de-r14:'
  const api={
    saveDraft(scopeKey,value){
      write(prefix+'draft:'+scopeKey,
        {ref:'draft:'+scopeKey,value:clone(value),updatedAt:Date.now()})
    },
    loadDraft(scopeKey){return read(prefix+'draft:'+scopeKey)??null},
    clearDraft(scopeKey){write(prefix+'draft:'+scopeKey,undefined)},
    savePending(scopeKey,items){write(prefix+'pending:'+scopeKey,clone(items))},
    loadPending(scopeKey){return read(prefix+'pending:'+scopeKey)??[]},
    defer(proposal){
      if(!id(proposal?.proposalId))throw new TypeError('PROPOSAL')
      const records=read(prefix+'deferred')??{}
      records[proposal.proposalId]=clone(proposal)
      write(prefix+'deferred',records)
    },
    listDeferred(){
      const records=read(prefix+'deferred')??{}
      return Object.values(records).sort((a,b)=>
        String(a.proposalId).localeCompare(String(b.proposalId)))
    },
    resolveDeferred(proposalId){
      const records=read(prefix+'deferred')??{}
      const found=records[proposalId]??null
      delete records[proposalId]
      write(prefix+'deferred',records)
      return found
    },
    markRead(conversationId,sequence){
      const reads=read(prefix+'read')??{}
      reads[conversationId]=Math.max(reads[conversationId]??0,sequence)
      write(prefix+'read',reads)
      return reads[conversationId]
    },
    readState(){return read(prefix+'read')??{}},
    setDay(day){write(prefix+'day',day)},
    getDay(){return read(prefix+'day')??1}
  }
  return api
}

export function applyCandidateConfirm({
  proposals=[],tasks=[],proposalId,values,requestId,title
}){
  const proposalList=Array.isArray(proposals)?proposals:Object.values(proposals??{})
  const taskList=Array.isArray(tasks)?tasks:Object.values(tasks??{})
  const proposal=proposalList.find(item=>item.proposalId===proposalId)
  if(!proposal)return {error:'NOT_FOUND'}
  if(proposal.status==='consumed'){
    if(proposal.receipt?.requestId===requestId)
      return {replay:true,taskId:proposal.receipt.taskId,proposalId,
        proposals:proposalList,tasks:taskList}
    return {error:'ALREADY_CONSUMED',proposalId}
  }
  if(proposal.status==='cancelled')return {error:'CANCELLED',proposalId}
  if(proposal.status==='expired')return {error:'EXPIRED',proposalId}
  const numericIds=taskList.map(task=>Number(String(task.taskId).replace(/[^0-9]/g,''))||0)
  const nextNumber=Math.max(0,...numericIds)+1
  const taskId=`task-${nextNumber}`
  const nextTask={
    taskId,title:title??proposal.title??proposal.definitionId,definitionId:proposal.definitionId,
    phase:'active',revision:0,values:clone(values),actorId:`virtual:${taskId}`,
    relations:proposal.derivedFrom?{derivedFrom:clone(proposal.derivedFrom)}:null,
    proposalId:proposalId,createdDay:proposal.day??1
  }
  const nextProposal={...clone(proposal),status:'consumed',
    receipt:{requestId,taskId,proposalId},values:clone(values)}
  return {
    replay:false,task:nextTask,taskId,proposalId,
    proposals:proposalList.map(item=>item.proposalId===proposalId?nextProposal:item),
    tasks:[...taskList.filter(item=>item.taskId!==taskId),nextTask]
  }
}

export function missingComponentFallback(registry,payload){
  if(!payload||typeof payload!=='object')
    return {mounted:false,text:'当前版本不支持此组件',missing:true}
  if(payload.element===undefined)return {mounted:false,text:payload.text??'',missing:false}
  const mount=registry?.get?.(payload.element,payload.version)
  if(typeof mount!=='function')
    return {mounted:false,text:payload.summary??'当前版本不支持此组件',missing:true}
  return {mounted:true,mount,missing:false}
}

export function demoChecklist(){
  return [
    'Router Chat','Task Chat 会话列表','Task Chat 详情','新任务候选卡',
    '已有任务调整预览','等待与执行进度','关联任务','联系人任务',
    '历史只读任务','基于历史任务派生新任务','草稿与跨日恢复'
  ]
}

export {DOMAINS}
