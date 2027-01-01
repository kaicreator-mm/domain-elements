import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {elementRegistry} from '../packages/ui/messages.mjs'
import {
  buildConversationRows,contactTaskView,outboundConfirmationCheck,
  candidateCardFor,existingTaskPreview,createInboxStore,applyCandidateConfirm,
  missingComponentFallback,demoChecklist
} from '../examples/r14/inbox.mjs'
import {T0,DAY} from '../examples/r14/fixtures.mjs'

const actors={
  'user-1':{name:'我',avatar:'我',kind:'human'},
  'contact-1':{name:'联系人',avatar:'联',kind:'human'},
  'reviewer-1':{name:'审核人',avatar:'审',kind:'human'},
  'virtual:ride-bot':{name:'任务助手·ride',avatar:'R',kind:'virtual'},
  'virtual:print-bot':{name:'任务助手·print',avatar:'P',kind:'virtual'},
  'virtual:history-bot':{name:'任务助手·history',avatar:'H',kind:'virtual'}
}
const tasks=[
  {taskId:'ride',title:'机场接送',phase:'active',revision:5,actorId:'virtual:ride-bot',
    values:{time:'08:00',pickup:'机场'},relations:{related:['plan']},inheritWhitelist:['time']},
  {taskId:'plan',title:'电话卡套餐',phase:'active',revision:3,actorId:'virtual:ride-bot',
    values:{tariff:'5GB'},relations:{related:['ride']}},
  {taskId:'print-contact',title:'联系任务 · 打印材料',phase:'active',revision:1,
    actorId:'virtual:print-bot',values:{copies:1,paper:'a4'},inheritWhitelist:['copies']},
  {taskId:'history',title:'历史打印任务',phase:'completed',revision:3,
    actorId:'virtual:history-bot',values:{copies:2},resultRef:'result-print-v1',
    relations:{related:['plan'],derivedFrom:{taskId:'plan',revision:3}}}
]
const participants=[
  {taskId:'ride',participantId:'user-1',channelId:'im-1',visibility:'private'},
  {taskId:'ride',participantId:'contact-1',channelId:'im-1',visibility:'contact'},
  {taskId:'print-contact',participantId:'user-1',channelId:'im-1',visibility:'private'},
  {taskId:'print-contact',participantId:'contact-1',channelId:'im-1',visibility:'contact'},
  {taskId:'print-contact',participantId:'reviewer-1',channelId:'im-2',visibility:'shared'}
]
const conversations=[
  {conversationId:'conv:ride',taskId:'ride',kind:'task',title:'机场接送',actorId:'user-1',
    cursor:3,readSequence:1},
  {conversationId:'conv:plan',taskId:'plan',kind:'task',title:'电话卡套餐',actorId:'user-1',
    cursor:1,readSequence:1},
  {conversationId:'conv:print',taskId:'print-contact',kind:'task',title:'打印材料',
    actorId:'user-1',cursor:2,readSequence:0},
  {conversationId:'conv:history',taskId:'history',kind:'task',title:'历史打印任务',
    actorId:'user-1',cursor:2,readSequence:0}
]
const messages=[
  {id:'m1',conversationId:'conv:ride',senderId:'助手',sequence:1,type:'text',payload:{text:'已安排'}},
  {id:'m2',conversationId:'conv:ride',senderId:'user-1',sequence:2,type:'text',payload:{text:'我自己'}},
  {id:'m3',conversationId:'conv:ride',senderId:'助手',sequence:3,type:'text',payload:{text:'最新回复'}},
  {id:'p1',conversationId:'conv:print',senderId:'助手',sequence:1,type:'text',payload:{text:'请确认'}},
  {id:'p2',conversationId:'conv:print',senderId:'contact-1',sequence:2,type:'text',payload:{text:'收到'}},
  {id:'h1',conversationId:'conv:history',senderId:'助手',sequence:1,type:'text',payload:{text:'已完成'}}
]

test('D10 conversation rows compute unread, cursor, actor identity, drafts and read-only history',()=>{
  const rows=buildConversationRows({
    conversations,tasks,messages,
    readState:{'conv:print':1},drafts:{plan:{ref:'draft:plan'}},
    participants,actors,selfId:'user-1'
  })
  assert.deepEqual(rows.map(row=>row.rowKey),
    ['task:ride','task:history','task:print-contact','task:plan'])
  const ride=rows.find(row=>row.taskId==='ride')
  assert.equal(ride.actor.kind,'virtual')
  assert.equal(ride.actor.name,'任务助手·ride')
  assert.equal(ride.unread,1) // m3 only; own m2 and read m1 excluded
  assert.equal(ride.cursor,3)
  assert.equal(ride.lastSummary,'最新回复')
  assert.deepEqual(ride.relatedIds,['plan'])
  assert.deepEqual(ride.participantRefs,['user-1','contact-1'].sort())
  assert.equal(ride.draftRef,null)
  assert.deepEqual(ride.nextActions,['继续','查看'])
  assert.equal(ride.readOnly,false)
  const print=rows.find(row=>row.taskId==='print-contact')
  assert.equal(print.unread,1) // p2 after read seq1
  const history=rows.find(row=>row.taskId==='history')
  assert.equal(history.readOnly,true)
  assert.deepEqual(history.nextActions,['查看','派生'])
  assert.equal(history.resultRef,'result-print-v1')
  assert.deepEqual(history.relatedIds,['plan'])
  assert.equal(history.progress.status,'completed')
  const plan=rows.find(row=>row.taskId==='plan')
  assert.equal(plan.draftRef,'draft:plan')
  // Both tasks share the same human contact participant.
  const contactTasks=rows.filter(row=>row.participantRefs.includes('contact-1'))
  assert.deepEqual(contactTasks.map(row=>row.taskId).sort(),['print-contact','ride'])
})

test('D10 N09/N20 contact view separates virtual/human, multi-task participant and private drafts',()=>{
  const view=contactTaskView({
    tasks,participants,actors,
    drafts:{'print-contact':{private:{text:'私下说一句'}}},
    outbox:[{commandId:'cmd-1',taskId:'print-contact',recipient:'contact-1',state:'sent',
      attempts:1}],
    confirmations:[{confirmationId:'c-1',taskId:'print-contact',state:'used'}],
    inbox:[{externalEventId:'late-1',taskId:'print-contact',reason:'CLOSED'}]
  })
  const contact=view.participants.find(item=>item.participantId==='contact-1')
  assert.equal(contact.actor.kind,'human')
  assert.equal(contact.isHuman,true)
  assert.deepEqual(contact.tasks.map(task=>task.taskId),['print-contact','ride'])
  const print=contact.tasks.find(task=>task.taskId==='print-contact')
  assert.equal(print.participants.length,3) // user-1, contact-1, reviewer-1
  assert.equal(print.taskActor.isVirtual,true)
  assert.equal(print.taskActor.kind,'virtual')
  assert.equal(print.participants.find(item=>item.participantId==='contact-1').actor.kind,'human')
  assert.deepEqual(print.privateDraft,{text:'私下说一句'})
  assert.equal(print.outbound.length,1)
  assert.equal(print.outbound[0].sentOnly,true)
  assert.equal(print.outbound[0].completed,false)
  assert.equal(print.phase,'active')
  assert.equal(print.readOnly,false)
  assert.equal(print.inbox[0].reason,'CLOSED')
  assert.ok(view.identities.virtual.every(item=>item.kind==='virtual'))
  assert.ok(view.identities.human.every(item=>item.kind==='human'))
  assert.equal(view.identities.virtual.some(item=>item.actorId==='virtual:print-bot'),true)
  assert.equal(view.identities.human.some(item=>item.actorId==='contact-1'),true)
  const ride=contact.tasks.find(task=>task.taskId==='ride')
  assert.equal(ride.participants.length,2)
  assert.equal(ride.privateDraft,null)
})

test('D10 N20 outbound confirmation requires exact recipient/channel/body/attachment/version',()=>{
  const confirmation={
    confirmationId:'c-1',taskId:'print-contact',recipient:'contact-1',
    channel_id:'im-1',body:'请确认打印材料',attachment_digest:'sha256:demo',
    task_revision:1,state:'valid'
  }
  const draft={recipient:'contact-1',channelId:'im-1',body:'请确认打印材料',
    attachmentDigest:'sha256:demo',taskRevision:1}
  const frozen=structuredClone({confirmation,draft})
  const ok=outboundConfirmationCheck({confirmation,draft})
  assert.equal(ok.valid,true)
  assert.equal(ok.canSend,true)
  assert.equal(ok.reason,'CONFIRMED')
  assert.deepEqual({confirmation,draft},frozen)
  for(const change of [
    {recipient:'contact-2'},{channelId:'im-2'},{body:'改后的正文'},
    {attachmentDigest:'sha256:other'},{taskRevision:2}
  ]){
    const result=outboundConfirmationCheck({confirmation,draft:{...draft,...change}})
    assert.equal(result.valid,false)
    assert.equal(result.canSend,false)
    assert.equal(result.reason,'CONFIRM_STALE')
    assert.equal(result.invalidated,true)
  }
  assert.equal(outboundConfirmationCheck({confirmation:null,draft}).reason,'CONFIRM_REQUIRED')
  assert.equal(outboundConfirmationCheck({
    confirmation:{...confirmation,state:'invalidated'},draft
  }).reason,'CONFIRM_REQUIRED')
  assert.equal(outboundConfirmationCheck({
    confirmation:{...confirmation,state:'used'},draft
  }).reason,'CONFIRM_USED')
  // Private input never appears in the outbox model on its own.
  const view=contactTaskView({
    tasks,participants,actors,drafts:{ride:{private:'私下备注'}},outbox:[]
  })
  assert.equal(view.participants.find(item=>item.participantId==='contact-1')
    .tasks.find(task=>task.taskId==='ride').outbound.length,0)
})

test('D10 candidate prefill, existing-task preview and derived whitelist never mutate before confirm',()=>{
  const ride=structuredClone(tasks.find(task=>task.taskId==='ride'))
  const frozenRide=structuredClone(ride)
  const preview=existingTaskPreview({taskId:'ride',task:ride,text:'把机场接送改到十点'})
  assert.equal(preview.requiresConfirmation,true)
  assert.equal(preview.canApply,true)
  assert.deepEqual(preview.missing,[])
  assert.deepEqual(preview.diff,[{field:'time',before:'08:00',after:'10:00'}])
  assert.deepEqual(ride,frozenRide)
  const build=structuredClone(tasks.find(task=>task.taskId==='plan'))
  build.taskId='build';build.values={config:'node20'}
  const buildPreview=existingTaskPreview({taskId:'build',task:build,
    text:'同时修改昨天的构建配置，'})
  assert.deepEqual(buildPreview.missing,['config'])
  assert.equal(buildPreview.canApply,false)
  assert.deepEqual(build.values,{config:'node20'})
  const completed=existingTaskPreview({taskId:'history',task:tasks.find(task=>task.taskId==='history'),
    text:'继续历史任务',operation:'update'})
  assert.equal(completed.readOnly,true)
  assert.equal(completed.applicable,false)
  const print=candidateCardFor({definitionId:'print',text:'再帮我打印两份材料。'})
  assert.deepEqual(print.values,{copies:2,paper:'a4',color:false})
  assert.equal(print.requiresConfirmation,true)
  assert.deepEqual(print.fieldSources,{copies:'user',paper:'default',color:'default'})
  assert.equal(candidateCardFor({definitionId:'repair',text:'车辆故障需要检修。'}).values.issue,
    '车辆故障')
  assert.equal(candidateCardFor({definitionId:'regression',
    text:'创建一个浏览器回归测试任务。'}).values.suite,'smoke')
  assert.equal(candidateCardFor({definitionId:'vocabulary',
    text:'创建一个新词表验证实验。'}).values.name,'vocabulary-v1')
  const follow=candidateCardFor({
    definitionId:'print',task:{taskId:'history',values:{copies:2,paper:'a4',token:'secret',
      authorization:'grant'},revision:3,inheritWhitelist:['copies']},
    decision:'FOLLOW_CARD'
  })
  assert.deepEqual(follow.values,{copies:2})
  assert.deepEqual(follow.fieldSources,{copies:'inherited'})
  assert.equal(Object.hasOwn(follow.values,'token'),false)
  assert.equal(Object.hasOwn(follow.values,'authorization'),false)
  const trainingFollow=candidateCardFor({
    definitionId:'training',task:{taskId:'training',revision:9,
      values:{learningRate:0.001,epochs:12},inheritWhitelist:['learningRate']},
    decision:'FOLLOW_CARD'
  })
  assert.deepEqual(trainingFollow.values,{learningRate:0.001})
  const readOnly=candidateCardFor({definitionId:'training',decision:'READ_ONLY',
    task:{taskId:'training',phase:'completed'}})
  assert.equal(readOnly.kind,'read_only')
  assert.equal(readOnly.readOnly,true)
})

test('D10 draft/deferred store survives day switch/reload and duplicate confirm is idempotent',()=>{
  const map=new Map()
  const store=createInboxStore(map)
  store.setDay(1)
  assert.equal(store.getDay(),1)
  store.saveDraft('fields:ride',{preferredTime:'10:00',notify:false})
  assert.deepEqual(store.loadDraft('fields:ride').value,{preferredTime:'10:00',notify:false})
  store.savePending('router:city',[{slot:'text',id:'1',values:{text:'未发'}}])
  assert.equal(store.loadPending('router:city').length,1)
  assert.equal(store.markRead('conv:ride',2),2)
  assert.equal(store.readState()['conv:ride'],2)
  const proposal={proposalId:'proposal:p1',definitionId:'print',title:'打印材料',
    schema:{type:'object',properties:{copies:{type:'integer',required:true}}},
    values:{copies:2},fieldSources:{copies:'user'},status:'draft',day:1}
  store.defer(proposal)
  store.setDay(2)
  const restored=createInboxStore(map) // simulated reload of same storage backend
  assert.equal(restored.getDay(),2)
  assert.deepEqual(restored.loadDraft('fields:ride').value,{preferredTime:'10:00',notify:false})
  assert.deepEqual(restored.listDeferred().map(item=>item.proposalId),['proposal:p1'])
  const pendingProposal=restored.listDeferred()[0]
  const first=applyCandidateConfirm({
    proposals:[pendingProposal],tasks:[],proposalId:'proposal:p1',values:{copies:2},
    requestId:'confirm:p1',title:'打印材料'
  })
  assert.equal(first.replay,false)
  assert.ok(first.taskId.startsWith('task-'))
  assert.equal(first.tasks.length,1)
  assert.equal(first.proposals[0].status,'consumed')
  assert.equal(first.tasks[0].phase,'active')
  const replay=applyCandidateConfirm({
    proposals:first.proposals,tasks:first.tasks,proposalId:'proposal:p1',values:{copies:2},
    requestId:'confirm:p1',title:'打印材料'
  })
  assert.equal(replay.replay,true)
  assert.equal(replay.taskId,first.taskId)
  assert.equal(replay.tasks.length,1)
  const duplicate=applyCandidateConfirm({
    proposals:first.proposals,tasks:first.tasks,proposalId:'proposal:p1',values:{copies:2},
    requestId:'confirm:other',title:'打印材料'
  })
  assert.equal(duplicate.error,'ALREADY_CONSUMED')
  const cancelled=applyCandidateConfirm({
    proposals:[{...proposal,status:'cancelled'}],tasks:[],proposalId:'proposal:p1',
    values:{copies:2},requestId:'c'
  })
  assert.equal(cancelled.error,'CANCELLED')
  const derived=applyCandidateConfirm({
    proposals:[{...proposal,proposalId:'proposal:p2',
      derivedFrom:{taskId:'task-old',revision:4,fields:['copies']}}],
    tasks:[{taskId:'task-old',phase:'completed',values:{copies:1}}],
    proposalId:'proposal:p2',values:{copies:2},requestId:'c2',title:'派生'
  })
  assert.equal(derived.taskId,'task-1')
  assert.deepEqual(derived.task.relations,{derivedFrom:{taskId:'task-old',revision:4,fields:['copies']}})
  assert.equal(derived.tasks.find(task=>task.taskId==='task-old').phase,'completed')
  assert.deepEqual(derived.tasks.find(task=>task.taskId==='task-old').values,{copies:1})
  assert.equal(restored.resolveDeferred('proposal:p1').proposalId,'proposal:p1')
  assert.deepEqual(restored.listDeferred(),[])
  // localStorage-like backend works identically.
  const fakeLocal={data:new Map(),getItem(k){return this.data.has(k)?this.data.get(k):null},
    setItem(k,v){this.data.set(k,String(v))},removeItem(k){this.data.delete(k)}}
  const local=createInboxStore(fakeLocal)
  local.setDay(2);local.saveDraft('a',{x:1});local.defer(proposal)
  assert.deepEqual(createInboxStore(fakeLocal).loadDraft('a').value,{x:1})
  assert.equal(createInboxStore(fakeLocal).listDeferred().length,1)
})

test('D10 N13 missing renderer degrades to read-only summary without extending execution',()=>{
  const registry=elementRegistry()
  assert.equal(typeof registry.get('ui.form',1),'function')
  const ok=missingComponentFallback(registry,{element:'ui.form',version:1})
  assert.equal(ok.mounted,true)
  assert.equal(ok.missing,false)
  const missing=missingComponentFallback(registry,{element:'r14.missing',version:1,
    summary:'缺失组件摘要'})
  assert.equal(missing.mounted,false)
  assert.equal(missing.missing,true)
  assert.equal(missing.text,'缺失组件摘要')
  const plain=missingComponentFallback(registry,{text:'普通文本'})
  assert.equal(plain.mounted,false)
  assert.equal(plain.missing,false)
  assert.equal(plain.text,'普通文本')
  const degradedRegistry={get:(name,version)=>name==='ui.form'?undefined:registry.get(name,version)}
  const degraded=missingComponentFallback(degradedRegistry,{element:'ui.form',version:1,
    summary:'表单缺失降级'})
  assert.equal(degraded.mounted,false)
  assert.equal(degraded.missing,true)
  assert.equal(degraded.text,'表单缺失降级')
})

test('D10 browser example composes existing UI Elements for the full checklist',()=>{
  assert.deepEqual(demoChecklist(),[
    'Router Chat','Task Chat 会话列表','Task Chat 详情','新任务候选卡',
    '已有任务调整预览','等待与执行进度','关联任务','联系人任务',
    '历史只读任务','基于历史任务派生新任务','草稿与跨日恢复'
  ])
  const source=readFileSync(new URL('../examples/r14/index.html',import.meta.url),'utf8')
  for(const symbol of ['mountMessages','mountForm','mountEditor','mountFields',
    'mountCollection','mountProgress','elementRegistry','messageStore',
    'segmentMessage','planRoutes','missingComponentFallback'])
    assert.ok(source.includes(symbol),symbol)
  for(const id of ['tab-task','tab-router','tab-contact','conversations','task-chat',
    'router-chat','pending','progress','related','fields','contact-tasks',
    'private-editor','confirm-form','outbox','day1','day2','remount','degrade',
    'derive'])
    assert.ok(source.includes(`id="${id}"`),id)
  assert.ok(source.includes('history'))
  assert.ok(source.includes('历史只读'))
  assert.ok(source.includes('私下输入不会自动'))
  assert.ok(source.includes('旧卡已锁定'))
  assert.ok(source.includes('缺失组件降级'))
  assert.ok(source.includes('跨日恢复'))
  assert.equal(/fetch\s*\(|XMLHttpRequest|WebSocket/.test(source),false)
  assert.equal(/<script\s+src=/.test(source),false)
  assert.ok(T0>0&&DAY>0)
})
