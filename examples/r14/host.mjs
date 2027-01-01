// Reference R14 Host persistence and transaction example.
// SQLite is replaceable; the unit of work is an authenticated transaction that
// consumes one proposal into one TaskInstance and one main conversation. No
// network or external business action is executed here. Existing SQLite history
// and the legacy card submission port are reused rather than reimplemented.
import {sqliteHistory} from '../../packages/core/history.mjs'
import {reduceProposal} from '../../packages/core/proposal.mjs'
import {guardTransition} from '../../packages/core/task-policy.mjs'
import {planRoutes} from '../../packages/core/router.mjs'
import {segmentMessage} from './segment.mjs'
import {submissionPort} from '../task-chat/transaction.mjs'

const DAY=86400000
const PHASE_TERMINAL=new Set(['completed','cancelled'])
const OPS=new Set(['answer','continue','resume','update','new','follow','read','relation','replan','unknown'])

function fail(code){throw Object.assign(new Error(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value))

function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
  if(record(value))return '{'+Object.keys(value).sort().map(key=>
    JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}'
  return JSON.stringify(value)
}
function mapSqlite(error){
  if(error&&/busy|locked/i.test(String(error.message)))return Object.assign(new Error('BUSY'),{code:'BUSY',cause:error})
  return error
}

export function derivePartitionKey(policy,at,{sessionId}={}){
  if(!record(policy)||!id(policy.zone)||!id(policy.policyVersion)||
    !['day','week','month','session','continuous'].includes(policy.period)||
    !Number.isSafeInteger(at)||at<0)fail('PARTITION_POLICY')
  let cutover=policy.cutover??'00:00'
  let cutoverMinutes=0
  if(Number.isSafeInteger(cutover)&&cutover>=0&&cutover<1440)cutoverMinutes=cutover
  else if(typeof cutover==='string'){
    const match=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(cutover)
    if(!match)fail('PARTITION_POLICY')
    cutoverMinutes=Number(match[1])*60+Number(match[2])
  }else fail('PARTITION_POLICY')
  let formatter
  try{
    formatter=new Intl.DateTimeFormat('en-US',{timeZone:policy.zone,year:'numeric',
      month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  }catch{fail('PARTITION_POLICY')}
  if(policy.period==='continuous')return 'continuous'
  if(policy.period==='session'){
    if(!id(sessionId??policy.sessionId))fail('PARTITION_POLICY')
    return 'session:'+(sessionId??policy.sessionId)
  }
  const parts=Object.fromEntries(formatter.formatToParts(new Date(at))
    .filter(part=>part.type!=='literal').map(part=>[part.type,part.value]))
  const year=Number(parts.year),month=Number(parts.month),day=Number(parts.day)
  const minutes=Number(parts.hour)*60+Number(parts.minute)
  let dayNumber=Date.UTC(year,month-1,day)/DAY
  if(minutes<cutoverMinutes)dayNumber-=1
  const date=new Date(dayNumber*DAY)
  const iso=date.toISOString().slice(0,10)
  if(policy.period==='day')return iso
  if(policy.period==='week'){
    const dow=(date.getUTCDay()+6)%7
    const start=new Date((dayNumber-dow)*DAY).toISOString().slice(0,10)
    return 'week:'+start
  }
  return 'month:'+iso.slice(0,7)
}

function initSchema(db){
  if(typeof db?.exec!=='function'||typeof db?.prepare!=='function')fail('SQLITE')
  db.exec(`
    CREATE TABLE IF NOT EXISTS r14_counter(name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_actor(
      actor_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('virtual','human')),
      display_name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_proposal(
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, actor TEXT NOT NULL, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_task(
      task_id TEXT PRIMARY KEY, scope TEXT NOT NULL, definition_id TEXT NOT NULL,
      definition_version TEXT NOT NULL, phase TEXT NOT NULL, revision INTEGER NOT NULL,
      context_version TEXT NOT NULL, values_json TEXT NOT NULL, result_ref TEXT,
      relations_json TEXT NOT NULL, actor_id TEXT NOT NULL, proposal_id TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_conversation(
      conversation_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('router','task')),
      router_id TEXT, partition_key TEXT, policy_version TEXT, scope TEXT NOT NULL,
      task_id TEXT UNIQUE, actor_id TEXT NOT NULL, title TEXT NOT NULL,
      cursor INTEGER NOT NULL, read_sequence INTEGER NOT NULL, sealed INTEGER NOT NULL,
      created_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS r14_router_partition
      ON r14_conversation(router_id,partition_key,policy_version) WHERE kind='router';
    CREATE TABLE IF NOT EXISTS r14_participant(
      task_id TEXT NOT NULL, participant_id TEXT NOT NULL, channel_id TEXT NOT NULL,
      visibility TEXT NOT NULL, PRIMARY KEY(task_id,participant_id,channel_id));
    CREATE TABLE IF NOT EXISTS r14_run(
      run_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, attempt INTEGER NOT NULL,
      input_revision INTEGER NOT NULL, outcome TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_dag_node(
      graph_ref TEXT NOT NULL, node_id TEXT NOT NULL, task_id TEXT NOT NULL,
      PRIMARY KEY(graph_ref,node_id));
    CREATE TABLE IF NOT EXISTS r14_schedule_event(
      event_id TEXT NOT NULL, revision INTEGER NOT NULL, task_id TEXT NOT NULL,
      step_ref TEXT NOT NULL, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
      zone TEXT NOT NULL, PRIMARY KEY(event_id,revision));
    CREATE TABLE IF NOT EXISTS r14_receipt(
      scope TEXT NOT NULL, actor TEXT NOT NULL, request_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, response_json TEXT NOT NULL,
      PRIMARY KEY(scope,actor,request_id));
    CREATE TABLE IF NOT EXISTS r14_policy(
      router_id TEXT NOT NULL, policy_version TEXT NOT NULL, policy_json TEXT NOT NULL,
      PRIMARY KEY(router_id,policy_version));
    CREATE TABLE IF NOT EXISTS r14_confirmation(
      confirmation_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, recipient TEXT NOT NULL,
      channel_id TEXT NOT NULL, body TEXT NOT NULL, attachment_digest TEXT NOT NULL,
      task_revision INTEGER NOT NULL, approved_by TEXT NOT NULL, state TEXT NOT NULL,
      created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS r14_outbox(
      command_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, recipient TEXT NOT NULL,
      channel_id TEXT NOT NULL, body TEXT NOT NULL, attachment_digest TEXT NOT NULL,
      task_revision INTEGER NOT NULL, confirmation_id TEXT NOT NULL, state TEXT NOT NULL,
      attempts INTEGER NOT NULL, external_receipt TEXT, created_at INTEGER NOT NULL,
      submitted_by TEXT NOT NULL DEFAULT '', dispatch_token TEXT, claimed_at INTEGER);
    CREATE TABLE IF NOT EXISTS r14_inbox(
      external_event_id TEXT PRIMARY KEY, task_id TEXT, participant_id TEXT,
      channel_id TEXT, in_reply_to TEXT, attempt INTEGER, reason TEXT NOT NULL,
      payload_json TEXT NOT NULL, created_at INTEGER NOT NULL);
  `)
  const outboxColumns=new Set(db.prepare('PRAGMA table_info(r14_outbox)').all().map(row=>row.name))
  for(const [name,ddl] of [['submitted_by',"submitted_by TEXT NOT NULL DEFAULT ''"],
    ['dispatch_token','dispatch_token TEXT'],['claimed_at','claimed_at INTEGER']]){
    if(!outboxColumns.has(name))db.exec(`ALTER TABLE r14_outbox ADD COLUMN ${ddl}`)
  }
}

function normalizeDefinitions(definitions){
  const list=[]
  const push=raw=>{
    if(!record(raw))fail('DEFINITIONS')
    const definitionId=raw.definitionId??raw.id
    if(!id(definitionId)||!id(raw.version)||raw.schema!==undefined&&
      (!record(raw.schema)||raw.schema.type!=='object'))fail('DEFINITIONS')
    list.push({
      definitionId,version:raw.version,title:raw.title??definitionId,
      schema:raw.schema===undefined?null:clone(raw.schema),
      inherit:raw.inherit??{allowed:[]},
      initialPhase:raw.initialPhase??'active',
      template:raw.template===undefined?null:clone(raw.template),
      published:raw.published!==false
    })
  }
  if(definitions instanceof Map)for(const value of definitions.values())push(value)
  else if(Array.isArray(definitions))for(const value of definitions)push(value)
  else if(record(definitions))for(const [key,value] of Object.entries(definitions)){
    push(record(value)&&(value.definitionId??value.id)?{...(value.definitionId??value.id?{}:{id:key}),...value}:value)
  }else if(definitions!==undefined)fail('DEFINITIONS')
  return list
}

export function createHost({db,definitions=[],hooks={},authorizeRead,authorizeOutbound,authorizeTaskAction}={}){
  if(!record(hooks)||
    (authorizeRead!==undefined&&typeof authorizeRead!=='function')||
    (authorizeOutbound!==undefined&&typeof authorizeOutbound!=='function')||
    (authorizeTaskAction!==undefined&&typeof authorizeTaskAction!=='function'))fail('SHAPE')
  initSchema(db)
  const history=sqliteHistory(db)
  const definitionList=normalizeDefinitions(definitions)
  function findDefinition(ref){
    let definitionId,version
    if(typeof ref==='string'){definitionId=ref;version=undefined}
    else if(record(ref)&&id(ref.definitionId)&&id(ref.version)){definitionId=ref.definitionId;version=ref.version}
    else return null
    const matches=definitionList.filter(item=>item.definitionId===definitionId&&
      (version===undefined||item.version===version)&&item.published===true)
    if(!matches.length)return null
    if(version===undefined&&matches.length>1)return null
    return matches[0]
  }
  function policyFor(definition){
    return {
      schema:definition.schema??undefined,
      inherit:definition.inherit??{allowed:[]}
    }
  }
  function transact(stage,work,localHooks=hooks){
    try{db.exec('BEGIN IMMEDIATE')}catch(error){throw mapSqlite(error)}
    let result
    try{
      result=work()
      localHooks?.beforeCommit?.(stage,result)
      db.exec('COMMIT')
    }catch(error){
      if(db.isTransaction)try{db.exec('ROLLBACK')}catch{}
      throw mapSqlite(error)
    }
    localHooks?.afterCommit?.(stage,result)
    return result
  }
  function allocate(prefix){
    const row=db.prepare('INSERT INTO r14_counter(name,value) VALUES(?,1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value').get(prefix)
    return `${prefix}-${row.value}`
  }
  function ensureActor(actorId,kind,displayName,localHooks){
    if(!id(actorId)||!['human','virtual'].includes(kind)||!id(displayName))fail('ACTOR')
    const existing=db.prepare('SELECT kind FROM r14_actor WHERE actor_id=?').get(actorId)
    if(existing){
      if(existing.kind!==kind)fail('ACTOR_CONFLICT')
      return
    }
    db.prepare('INSERT INTO r14_actor(actor_id,kind,display_name) VALUES(?,?,?)')
      .run(actorId,kind,displayName)
    localHooks?.afterActorInsert?.(actorId)
  }
  function taskRow(taskId){
    return db.prepare('SELECT * FROM r14_task WHERE task_id=?').get(taskId)
  }
  function taskView(row){
    if(!row)return null
    return {
      taskId:row.task_id,scope:row.scope,
      definitionRef:{definitionId:row.definition_id,version:row.definition_version},
      phase:row.phase,revision:row.revision,contextVersion:row.context_version,
      values:JSON.parse(row.values_json),resultRef:row.result_ref,
      relations:JSON.parse(row.relations_json),actorId:row.actor_id,
      proposalId:row.proposal_id,createdAt:row.created_at
    }
  }
  function canAccessTask(scope,actor,task){
    if(!task||task.scope!==scope||!id(actor))return false
    if(typeof authorizeRead==='function'&&
      authorizeRead({scope,actor,task:taskView(task)})!==true)return false
    const owner=db.prepare(`SELECT actor_id FROM r14_conversation WHERE kind='task' AND task_id=?`).get(task.task_id)
    if(owner?.actor_id===actor)return true
    const bound=db.prepare('SELECT 1 FROM r14_participant WHERE task_id=? AND participant_id=? LIMIT 1')
      .get(task.task_id,actor)
    return !!bound
  }
  // Read/participant access never implies a business write. Ownership comes only
  // from the task's main conversation; collaborators need an explicit action grant.
  function checkTaskAction({scope,actor,task,action,recipient,channelId}){
    if(!canAccessTask(scope,actor,task)||!id(action))return false
    const owners=db.prepare(`SELECT scope,actor_id FROM r14_conversation WHERE kind='task' AND task_id=?`)
      .all(task.task_id)
    if(owners.length!==1||owners[0].scope!==task.scope||!id(owners[0].actor_id))return false
    let allowed=owners[0].actor_id===actor
    if(typeof authorizeTaskAction==='function'){
      try{
        allowed=authorizeTaskAction({scope,actor,task:taskView(task),action,
          ...(recipient===undefined?{}:{recipient}),
          ...(channelId===undefined?{}:{channelId})})===true
      }catch{return false}
    }
    return allowed
  }
  function externalBinding(taskId,participantId,channelId){
    const binding=db.prepare(`SELECT * FROM r14_participant WHERE task_id=? AND participant_id=? AND channel_id=?`)
      .get(taskId,participantId,channelId)
    if(!binding||!['contact','shared'].includes(binding.visibility))return null
    return binding
  }
  function checkOutboundPolicy({purpose,scope,actor,task,recipient,channelId,confirmation,outbox}){
    if(!canAccessTask(scope,actor,task))return false
    if(typeof authorizeOutbound==='function'&&authorizeOutbound({
      purpose,scope,actor,task:taskView(task),
      ...(recipient===undefined?{}:{recipient}),
      ...(channelId===undefined?{}:{channelId}),
      ...(confirmation===undefined?{}:{confirmation:{...confirmation}}),
      ...(outbox===undefined?{}:{outbox:outboxView(outbox)})
    })!==true)return false
    return true
  }
  function rawConfirmation(confirmationId){
    return db.prepare('SELECT * FROM r14_confirmation WHERE confirmation_id=?').get(confirmationId)
  }
  function rawOutbox(commandId){
    return db.prepare('SELECT * FROM r14_outbox WHERE command_id=?').get(commandId)
  }
  function confirmationView(row){
    if(!row)return null
    return {confirmationId:row.confirmation_id,taskId:row.task_id,recipient:row.recipient,
      channelId:row.channel_id,body:row.body,attachmentDigest:row.attachment_digest,
      taskRevision:row.task_revision,approvedBy:row.approved_by,state:row.state,createdAt:row.created_at}
  }
  function conversationView(row){
    if(!row)return null
    return {
      conversationId:row.conversation_id,kind:row.kind,routerId:row.router_id,
      partitionKey:row.partition_key,policyVersion:row.policy_version,scope:row.scope,
      taskId:row.task_id,actorId:row.actor_id,title:row.title,cursor:row.cursor,
      readSequence:row.read_sequence,sealed:row.sealed===1,createdAt:row.created_at
    }
  }
  function proposalRow(proposalId){
    return db.prepare('SELECT * FROM r14_proposal WHERE id=?').get(proposalId)
  }
  function receiptRow(scope,actor,requestId){
    return db.prepare('SELECT * FROM r14_receipt WHERE scope=? AND actor=? AND request_id=?')
      .get(scope,actor,requestId)
  }
  function saveReceipt(scope,actor,requestId,fingerprint,response){
    db.prepare('INSERT INTO r14_receipt(scope,actor,request_id,fingerprint,response_json) VALUES(?,?,?,?,?)')
      .run(scope,actor,requestId,fingerprint,JSON.stringify(response))
  }
  function readReplay(scope,actor,requestId,fingerprint){
    const existing=receiptRow(scope,actor,requestId)
    if(!existing)return null
    if(existing.fingerprint!==fingerprint)throw Object.assign(new Error('REQUEST_CONFLICT'),{code:'REQUEST_CONFLICT'})
    const response=JSON.parse(existing.response_json)
    if(response.taskId){
      const task=taskRow(response.taskId)
      if(!task||task.scope!==scope)fail('DENIED')
    }
    if(typeof authorizeRead==='function'&&!authorizeRead({scope,actor,response}))
      fail('DENIED')
    return response
  }
  function createProposal({scope,actor,proposal}){
    if(!id(scope)||!id(actor)||!record(proposal)||!id(proposal.id))fail('SHAPE')
    transact('createProposal',()=>{
      const existing=proposalRow(proposal.id)
      if(existing){
        if(existing.scope===scope&&existing.actor===actor&&existing.json===canonical(proposal))
          return
        fail('DUPLICATE')
      }
      db.prepare('INSERT INTO r14_proposal(id,scope,actor,json) VALUES(?,?,?,?)')
        .run(proposal.id,scope,actor,canonical(proposal))
    })
    return {proposalId:proposal.id}
  }
  function loadProposalForUpdate(scope,actor,proposalId){
    const row=proposalRow(proposalId)
    if(!row)fail('NOT_FOUND')
    if(row.scope!==scope||row.actor!==actor)fail('DENIED')
    const proposal=JSON.parse(row.json)
    const definition=findDefinition(proposal.definitionRef)
    if(!definition)fail('INVALID_DEFINITION')
    return {row,proposal,definition,policy:policyFor(definition)}
  }
  function applyProposalEvent({scope,actor,proposalId,event,now}){
    if(!id(scope)||!id(actor)||!id(proposalId)||!record(event)||
      !Number.isSafeInteger(now)||now<0)fail('SHAPE')
    if(event.kind==='confirm')fail('USE_CONFIRM_TRANSACTION')
    return transact('proposalEvent',()=>{
      const {proposal,policy}=loadProposalForUpdate(scope,actor,proposalId)
      const result=reduceProposal({proposal,event,now,policy})
      db.prepare('UPDATE r14_proposal SET json=? WHERE id=?').run(canonical(result.next),proposalId)
      hooks.afterProposalEvent?.(proposalId,result)
      return result
    })
  }
  function confirmProposal({scope,actor,proposalId,event,now,context={}}){
    if(!id(scope)||!id(actor)||!id(proposalId)||!record(event)||event.kind!=='confirm'||
      !id(event.requestId)||!Number.isSafeInteger(now)||now<0||!record(context))fail('SHAPE')
    const requestId=event.requestId
    const fingerprint=canonical({action:'confirmProposal',scope,proposalId,
      expectedRevision:event.expectedRevision,reviewRef:event.reviewRef??null})
    const response=transact('confirmProposal',()=>{
      const replay=readReplay(scope,actor,requestId,fingerprint)
      if(replay)return {...replay,replay:true}
      const {proposal,definition,policy}=loadProposalForUpdate(scope,actor,proposalId)
      if(db.prepare('SELECT task_id FROM r14_task WHERE proposal_id=?').get(proposalId))
        fail('ALREADY_CONSUMED')
      const next=reduceProposal({proposal,event,now,policy})
      if(next.issues.length){
        const code=next.issues[0].code
        fail(code==='INVALID_FIELDS'||code==='REQUIRED'?'INVALID_FIELDS':code)
      }
      if(!next.createIntent)fail('NO_CREATE_INTENT')
      const intent=next.createIntent
      if(intent.definitionRef!==undefined){
        const resolved=findDefinition(intent.definitionRef)
        if(!resolved||resolved.definitionId!==definition.definitionId||
          resolved.version!==definition.version)fail('INVALID_DEFINITION')
      }
      const taskId=allocate('task')
      const conversationId=allocate('conv')
      const humanActor=context.actorName??actor
      ensureActor(actor,'human',humanActor,hooks)
      const virtualActorId=`virtual:${taskId}`
      ensureActor(virtualActorId,'virtual',definition.title,hooks)
      const derivedFrom=intent.derivedFrom?{taskId:intent.derivedFrom.taskId,revision:intent.derivedFrom.revision}:null
      if(derivedFrom){
        const source=taskRow(derivedFrom.taskId)
        if(!source||source.scope!==scope)fail('DERIVED_SOURCE')
      }
      const phase=definition.initialPhase
      const relations={derivedFrom}
      db.prepare(`INSERT INTO r14_task(task_id,scope,definition_id,definition_version,phase,revision,
        context_version,values_json,result_ref,relations_json,actor_id,proposal_id,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        taskId,scope,definition.definitionId,definition.version,phase,0,
        intent.contextVersion,canonical(intent.values),null,canonical(relations),
        virtualActorId,proposalId,now)
      hooks.afterTaskInsert?.(taskId)
      db.prepare(`INSERT INTO r14_conversation(conversation_id,kind,router_id,partition_key,
        policy_version,scope,task_id,actor_id,title,cursor,read_sequence,sealed,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        conversationId,'task',null,null,null,scope,taskId,actor,'任务',0,0,0,now)
      hooks.afterConversationInsert?.(conversationId)
      db.prepare(`INSERT INTO r14_participant(task_id,participant_id,channel_id,visibility)
        VALUES(?,?,?,?)`).run(taskId,actor,context.channelId??'host-chat','private')
      if(Array.isArray(context.participants)){
        for(const participant of context.participants){
          if(!record(participant)||!id(participant.participantId)||!id(participant.channelId)||
            !['private','shared','contact'].includes(participant.visibility))fail('PARTICIPANT')
          db.prepare(`INSERT OR IGNORE INTO r14_participant(task_id,participant_id,channel_id,visibility)
            VALUES(?,?,?,?)`).run(taskId,participant.participantId,participant.channelId,participant.visibility)
        }
      }
      db.prepare('UPDATE r14_proposal SET json=? WHERE id=?').run(canonical(next.next),proposalId)
      hooks.afterConsumeUpdate?.(proposalId)
      const response={proposalId,taskId,conversationId,status:'consumed',
        revision:next.next.revision,definitionRef:{definitionId:definition.definitionId,version:definition.version},
        derivedFrom}
      saveReceipt(scope,actor,requestId,fingerprint,response)
      hooks.afterReceiptInsert?.(requestId)
      return response
    })
    return response
  }
  function openRouter({scope,actor,routerId,policy,now,sessionId,hooks:localHooks}={}){
    if(!id(scope)||!id(actor)||!id(routerId)||!Number.isSafeInteger(now)||now<0)fail('SHAPE')
    const partitionKey=derivePartitionKey(policy,now,{sessionId})
    const effectiveHooks={...hooks,...(localHooks??{})}
    return transact('openRouter',()=>{
      ensureActor(actor,'human',actor,effectiveHooks)
      const existingPolicy=db.prepare('SELECT policy_json FROM r14_policy WHERE router_id=? AND policy_version=?')
        .get(routerId,policy.policyVersion)
      if(existingPolicy){
        if(existingPolicy.policy_json!==canonical(policy))fail('POLICY_CONFLICT')
      }else{
        db.prepare('INSERT INTO r14_policy(router_id,policy_version,policy_json) VALUES(?,?,?)')
          .run(routerId,policy.policyVersion,canonical(policy))
      }
      let row=db.prepare(`SELECT * FROM r14_conversation WHERE kind='router' AND router_id=? AND
        partition_key=? AND policy_version=?`).get(routerId,partitionKey,policy.policyVersion)
      let inserted=false
      if(!row){
        const conversationId=allocate('router')
        const result=db.prepare(`INSERT INTO r14_conversation(conversation_id,kind,router_id,partition_key,
          policy_version,scope,task_id,actor_id,title,cursor,read_sequence,sealed,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(router_id,partition_key,policy_version)
          WHERE kind='router' DO NOTHING`).run(
          conversationId,'router',routerId,partitionKey,policy.policyVersion,scope,null,actor,
          'Router '+routerId,0,0,0,now)
        inserted=result.changes===1
        row=db.prepare(`SELECT * FROM r14_conversation WHERE kind='router' AND router_id=? AND
          partition_key=? AND policy_version=?`).get(routerId,partitionKey,policy.policyVersion)
        if(inserted){
          db.prepare(`UPDATE r14_conversation SET sealed=1 WHERE kind='router' AND router_id=? AND
            conversation_id<>?`).run(routerId,row.conversation_id)
          effectiveHooks.afterPartitionInsert?.(row.conversation_id)
        }
      }
      return {...conversationView(row),readOnly:row.sealed===1,inserted}
    },effectiveHooks)
  }
  function handleMessage({scope,actor,origin,conversationId,messageId,text,currentId,
    visible,definitions,rules,model,actions,context,now}){
    if(!id(scope)||!id(actor)||!id(origin)||!id(conversationId)||!id(messageId)||
      typeof text!=='string'||!Number.isSafeInteger(now)||now<0)fail('SHAPE')
    const fingerprint=canonical({action:'handleMessage',origin,text,
      actions:actions??null})
    return transact('handleMessage',()=>{
      const conversationRow=db.prepare('SELECT * FROM r14_conversation WHERE conversation_id=?').get(conversationId)
      if(!conversationRow)fail('CONVERSATION_NOT_FOUND')
      if(conversationRow.scope!==scope||conversationRow.kind!=='router'&&conversationRow.kind!=='task')
        fail('DENIED')
      if(typeof authorizeRead==='function'&&!authorizeRead({scope,actor,conversation:conversationView(conversationRow)}))
        fail('DENIED')
      let task=null
      if(conversationRow.kind==='router'){
        if(conversationRow.actor_id!==actor)fail('DENIED')
      }else{
        task=taskRow(conversationRow.task_id)
        if(!task)fail('TASK_NOT_FOUND')
        if(!checkTaskAction({scope,actor,task,action:'message'}))fail('DENIED')
        if(PHASE_TERMINAL.has(task.phase))fail('CLOSED')
      }
      const replay=readReplay(scope,actor,messageId,fingerprint)
      if(replay)return {...replay,replay:true}
      if(conversationRow.sealed===1)fail('PARTITION_READ_ONLY')
      const parts=segmentMessage({
        v:1,messageId,origin,text,
        ...(currentId===undefined?{}:{currentId}),
        visible:visible??[],definitions:definitions??[],rules:rules??[],
        ...(model===undefined?{}:{model}),
        ...(actions===undefined?{}:{actions}),
        ...(context===undefined?{}:{context:{...context,now:context.now??now}})
      })
      const plan=planRoutes({
        v:1,messageId,origin,text,
        ...(currentId===undefined?{}:{currentId}),
        visible:(visible??[]).map(task=>({id:task.id,revision:task.revision,phase:task.phase,
          allowedOps:[...task.allowedOps]})),
        definitions:[...(definitions??[])],
        parts
      })
      const sequence=history.append({
        v:1,id:messageId,conversationId,type:'text',senderId:actor,
        payload:{text,origin}
      }).sequence
      db.prepare('UPDATE r14_conversation SET cursor=?,read_sequence=? WHERE conversation_id=?')
        .run(sequence,sequence,conversationId)
      const response={plan,conversationId,messageId,sequence,replay:false}
      saveReceipt(scope,actor,messageId,fingerprint,response)
      return response
    })
  }
  function transitionTaskCommand({scope,actor,taskId,entry='api',event,evidence,now},internal){
    if(!id(scope)||!id(actor)||!id(taskId)||!id(entry)||!record(event)||
      !Number.isSafeInteger(now)||now<0)fail('SHAPE')
    return transact('transitionTask',()=>{
      const row=taskRow(taskId)
      if(!row)fail('NOT_FOUND')
      if(row.scope!==scope)fail('DENIED')
      if(!canAccessTask(scope,actor,row))fail('DENIED')
      if(!checkTaskAction({scope,actor,task:row,action:event.kind}))fail('DENIED')
      const definition=findDefinition({definitionId:row.definition_id,version:row.definition_version})
      if(!definition||!definition.template)fail('INVALID_DEFINITION')
      const state=JSON.parse(row.values_json)
      const storedState=JSON.parse(row.relations_json)
      let expectedRevision
      if(internal){
        // Only the trusted function port reaches Run-correlated validation.
        // External JSON can never select this branch through entry or fields.
        const command=event.internalCommand
        const valid=record(command)&&id(command.commandId)&&id(command.runRef)&&
          Number.isSafeInteger(command.attempt)&&command.attempt>=1&&
          Number.isSafeInteger(command.inputRevision)&&command.inputRevision>=0&&
          (event.expectedRevision===undefined||event.expectedRevision===command.inputRevision)
        if(!valid)fail('INTERNAL_COMMAND')
        const run=db.prepare('SELECT * FROM r14_run WHERE run_id=?').get(command.runRef)
        if(!run||run.task_id!==taskId||run.attempt!==command.attempt||
          run.input_revision!==row.revision||command.inputRevision!==row.revision)
          fail('INTERNAL_COMMAND')
        expectedRevision=row.revision
      }else{
        // External writes (message/API/oldCard/quickReply/tool/callback/deepLink)
        // must supply their own expectedRevision; never substitute row.revision.
        if(!Number.isSafeInteger(event.expectedRevision)||event.expectedRevision<0)
          fail('REVISION_REQUIRED')
        expectedRevision=event.expectedRevision
      }
      const instance={
        taskId:row.task_id,revision:row.revision,phase:row.phase,
        ...(storedState.state===undefined?{}:{state:storedState.state}),
        ...(storedState.attempts===undefined?{}:{attempts:storedState.attempts}),
        ...(storedState.runRef===undefined?{}:{runRef:storedState.runRef}),
        ...(storedState.deadlineAt===undefined?{}:{deadlineAt:storedState.deadlineAt})
      }
      const fullEvent={...event,taskId,expectedRevision}
      const result=guardTransition({instance,event:fullEvent,template:definition.template,
        evidence,now})
      if(!result.allowed)throw Object.assign(new Error(result.reason),{code:result.reason})
      const nextRelations={...storedState}
      if(event.kind==='retry'){
        nextRelations.attempts=(storedState.attempts??1)+1
        if(event.runRef)nextRelations.runRef=event.runRef
        if(event.runRef){
          db.prepare(`INSERT INTO r14_run(run_id,task_id,attempt,input_revision,outcome)
            VALUES(?,?,?,?,?)`).run(event.runRef,taskId,nextRelations.attempts,row.revision,'active')
        }
      }
      const nextResultRef=event.resultRef!==undefined&&event.resultRef!==null
        ?event.resultRef:row.result_ref
      const updated=db.prepare(`UPDATE r14_task SET phase=?,revision=?,relations_json=?,result_ref=?
        WHERE task_id=? AND revision=?`)
        .run(result.nextPhase,row.revision+1,canonical(nextRelations),nextResultRef,taskId,row.revision)
      if(updated.changes!==1)fail('STALE')
      // Phase and revision moved: unclaimed pending commands must not start.
      // Commands already claimed (dispatching) or awaiting reconciliation
      // (unknown) represent in-flight external attempts and keep their states.
      db.prepare(`UPDATE r14_outbox SET state='cancelled' WHERE task_id=? AND state='pending'`)
        .run(taskId)
      return {...result,revision:row.revision+1,entry,values:state}
    })
  }
  function transitionTask(input){
    // The client-facing port explicitly rejects attempts to select or smuggle
    // the trusted command contract, even when all referenced Run data is real.
    if(record(input)&&(input.entry==='internal'||
      record(input.event)&&input.event.internalCommand!==undefined))fail('DENIED')
    return transitionTaskCommand(input,false)
  }
  function transitionInternalTask(input){
    // Trusted composition-root capability: not present in any JSON dispatch map.
    return transitionTaskCommand({...input,entry:'internal'},true)
  }
  function seedLegacyDraft(taskId,state){
    submissionPort(db,{advance(){throw Object.assign(new Error('UNUSED'),{code:'UNUSED'})}},()=>null)
    db.prepare('INSERT INTO draft(id,json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json')
      .run(taskId,JSON.stringify(state))
  }
  function legacyCardPort(task,resolve){
    const port=submissionPort(db,task,resolve)
    return function submit(actor,taskId,message){
      const row=taskRow(taskId)
      if(row&&PHASE_TERMINAL.has(row.phase))fail('CLOSED')
      return port(actor,taskId,message)
    }
  }
  function getTask(taskId){return taskView(taskRow(taskId))}
  function getConversation(conversationId){
    return conversationView(db.prepare('SELECT * FROM r14_conversation WHERE conversation_id=?').get(conversationId))
  }
  function listConversations({scope,kind}={}){
    let rows
    if(scope!==undefined&&kind!==undefined)
      rows=db.prepare('SELECT * FROM r14_conversation WHERE scope=? AND kind=? ORDER BY created_at,conversation_id').all(scope,kind)
    else if(scope!==undefined)
      rows=db.prepare('SELECT * FROM r14_conversation WHERE scope=? ORDER BY created_at,conversation_id').all(scope)
    else rows=db.prepare('SELECT * FROM r14_conversation ORDER BY created_at,conversation_id').all()
    return rows.map(conversationView)
  }
  function getProposal(proposalId){
    const row=proposalRow(proposalId)
    return row?JSON.parse(row.json):null
  }
  function listMessages(conversationId){return history.list(conversationId,{limit:500})}
  function addDagNode({graphRef,nodeId,taskId}){
    if(!record(graphRef)||!id(nodeId)||!id(taskId))fail('SHAPE')
    db.prepare('INSERT OR REPLACE INTO r14_dag_node(graph_ref,node_id,task_id) VALUES(?,?,?)')
      .run(canonical(graphRef),nodeId,taskId)
  }
  function addScheduleEvent({eventId,revision,taskId,stepRef,interval,zone}){
    if(!id(eventId)||!Number.isSafeInteger(revision)||!id(taskId)||!id(stepRef)||
      !record(interval)||!Number.isSafeInteger(interval.start)||!Number.isSafeInteger(interval.end)||
      interval.start>=interval.end||!id(zone))fail('SHAPE')
    db.prepare(`INSERT OR REPLACE INTO r14_schedule_event(event_id,revision,task_id,step_ref,
      start_ms,end_ms,zone) VALUES(?,?,?,?,?,?,?)`)
      .run(eventId,revision,taskId,stepRef,interval.start,interval.end,zone)
  }
  function addRun({runId,taskId,attempt,inputRevision,outcome}){
    if(!id(runId)||!id(taskId)||!Number.isSafeInteger(attempt)||attempt<1||
      !Number.isSafeInteger(inputRevision)||inputRevision<0||!id(outcome))fail('SHAPE')
    db.prepare('INSERT INTO r14_run(run_id,task_id,attempt,input_revision,outcome) VALUES(?,?,?,?,?)')
      .run(runId,taskId,attempt,inputRevision,outcome)
  }

  // --- Actors, participants and explicit outbound confirmation ---
  function registerActor({actorId,kind,displayName}){
    if(!id(actorId)||!['virtual','human'].includes(kind)||!id(displayName))fail('SHAPE')
    transact('registerActor',()=>ensureActor(actorId,kind,displayName,hooks))
    return db.prepare('SELECT * FROM r14_actor WHERE actor_id=?').get(actorId)
  }
  function getActor(actorId){return db.prepare('SELECT * FROM r14_actor WHERE actor_id=?').get(actorId)??null}
  function bindParticipant({taskId,participantId,channelId,visibility}){
    if(!id(taskId)||!id(participantId)||!id(channelId)||
      !['private','shared','contact'].includes(visibility))fail('SHAPE')
    transact('bindParticipant',()=>{
      const task=taskRow(taskId)
      if(!task)fail('NOT_FOUND')
      if(PHASE_TERMINAL.has(task.phase))fail('CLOSED')
      if(!db.prepare('SELECT actor_id FROM r14_actor WHERE actor_id=?').get(participantId))
        fail('ACTOR_NOT_FOUND')
      db.prepare(`INSERT INTO r14_participant(task_id,participant_id,channel_id,visibility)
        VALUES(?,?,?,?) ON CONFLICT(task_id,participant_id,channel_id) DO UPDATE SET visibility=excluded.visibility`)
        .run(taskId,participantId,channelId,visibility)
    })
  }
  function unbindParticipant({taskId,participantId,channelId}){
    if(!id(taskId)||!id(participantId)||!id(channelId))fail('SHAPE')
    transact('unbindParticipant',()=>{
      db.prepare('DELETE FROM r14_participant WHERE task_id=? AND participant_id=? AND channel_id=?')
        .run(taskId,participantId,channelId)
    })
  }
  function getParticipants(taskId){
    return db.prepare('SELECT * FROM r14_participant WHERE task_id=? ORDER BY participant_id,channel_id')
      .all(taskId).map(row=>({...row}))
  }
  function createConfirmation({scope,actor,taskId,recipient,channelId,body,attachmentDigest,
    taskRevision,confirmationId,now}){
    if(!id(scope)||!id(actor)||!id(taskId)||!id(recipient)||!id(channelId)||
      typeof body!=='string'||!body.trim()||!id(attachmentDigest)||
      !Number.isSafeInteger(taskRevision)||taskRevision<0||
      !Number.isSafeInteger(now)||now<0||
      (confirmationId!==undefined&&!id(confirmationId)))fail('SHAPE')
    return transact('createConfirmation',()=>{
      const task=taskRow(taskId)
      if(!task||task.scope!==scope)fail('DENIED')
      if(PHASE_TERMINAL.has(task.phase))fail('CLOSED')
      if(task.revision!==taskRevision)fail('STALE')
      if(!checkTaskAction({scope,actor,task,action:'outbound.confirm',recipient,channelId}))fail('DENIED')
      if(!checkOutboundPolicy({purpose:'confirm',scope,actor,task,recipient,channelId}))fail('DENIED')
      if(!externalBinding(taskId,recipient,channelId))fail('PARTICIPANT_UNBOUND')
      if(confirmationId){
        const existing=rawConfirmation(confirmationId)
        if(existing){
          if(existing.approved_by!==actor)fail('DENIED')
          const same=existing.task_id===taskId&&existing.recipient===recipient&&
            existing.channel_id===channelId&&existing.body===body&&
            existing.attachment_digest===attachmentDigest&&existing.task_revision===taskRevision
          if(!same)fail('REQUEST_CONFLICT')
          return confirmationView(existing)
        }
      }
      const confirmation=confirmationId??allocate('confirmation')
      db.prepare(`INSERT INTO r14_confirmation(confirmation_id,task_id,recipient,channel_id,body,
        attachment_digest,task_revision,approved_by,state,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(confirmation,taskId,recipient,channelId,body,
        attachmentDigest,taskRevision,actor,'valid',now)
      return confirmationView(rawConfirmation(confirmation))
    })
  }
  function getConfirmation(confirmationId,auth){
    const row=rawConfirmation(confirmationId)
    if(!row)return null
    if(auth!==undefined){
      if(!record(auth)||!id(auth.actor)||!id(auth.scope))fail('DENIED')
      const task=taskRow(row.task_id)
      const allowed=row.approved_by===auth.actor&&canAccessTask(auth.scope,auth.actor,task)&&
        checkOutboundPolicy({purpose:'readConfirmation',scope:auth.scope,actor:auth.actor,
          task,confirmation:row,recipient:row.recipient,channelId:row.channel_id})
      if(!allowed)fail('DENIED')
    }
    return {...row}
  }
  function requestSend({scope,actor,taskId,recipient,channelId,body,attachmentDigest,
    taskRevision,confirmationId,commandId,now}){
    if(!id(scope)||!id(actor)||!id(taskId)||!id(recipient)||!id(channelId)||
      typeof body!=='string'||!body.trim()||!id(attachmentDigest)||
      !Number.isSafeInteger(taskRevision)||taskRevision<0||!id(confirmationId)||
      !Number.isSafeInteger(now)||now<0||
      (commandId!==undefined&&!id(commandId)))fail('SHAPE')
    const result=transact('requestSend',()=>{
      const task=taskRow(taskId)
      if(!task||task.scope!==scope)fail('DENIED')
      if(commandId){
        const existing=rawOutbox(commandId)
        if(existing){
          const conf=rawConfirmation(existing.confirmation_id)
          const submitter=existing.submitted_by||conf?.approved_by
          const authorized=submitter===actor&&conf?.approved_by===actor&&
            checkOutboundPolicy({purpose:'replay',scope,actor,task,
              recipient,channelId,confirmation:conf,outbox:existing})
          if(!authorized)fail('DENIED')
          const same=existing.task_id===taskId&&existing.recipient===recipient&&
            existing.channel_id===channelId&&existing.body===body&&
            existing.attachment_digest===attachmentDigest&&existing.task_revision===taskRevision&&
            existing.confirmation_id===confirmationId
          if(!same)fail('REQUEST_CONFLICT')
          return {outbox:outboxView(existing),replay:true}
        }
      }
      if(PHASE_TERMINAL.has(task.phase))fail('CLOSED')
      const confirmation=rawConfirmation(confirmationId)
      if(!confirmation||confirmation.task_id!==taskId)
        return {error:'INVALID_CONFIRMATION'}
      // Identity and authorization checks run before any confirmation state
      // inspection/mutation so an unauthorized caller cannot probe or pollute it.
      if(confirmation.approved_by!==actor||
        !checkTaskAction({scope,actor,task,action:'outbound.submit',recipient,channelId})||
        !checkOutboundPolicy({purpose:'submit',scope,actor,task,confirmation,
          recipient,channelId}))
        fail('DENIED')
      if(confirmation.state!=='valid')
        return {error:'INVALID_CONFIRMATION'}
      const matches=confirmation.recipient===recipient&&confirmation.channel_id===channelId&&
        confirmation.body===body&&confirmation.attachment_digest===attachmentDigest&&
        confirmation.task_revision===taskRevision&&task.revision===taskRevision
      if(!matches){
        db.prepare(`UPDATE r14_confirmation SET state='invalidated' WHERE confirmation_id=?`).run(confirmationId)
        return {error:'CONFIRMATION_STALE'}
      }
      if(!externalBinding(taskId,recipient,channelId))fail('PARTICIPANT_UNBOUND')
      const command=commandId??allocate('command')
      const attemptRevision=task.revision
      db.prepare(`INSERT INTO r14_outbox(command_id,task_id,recipient,channel_id,body,
        attachment_digest,task_revision,confirmation_id,state,attempts,external_receipt,created_at,
        submitted_by,dispatch_token,claimed_at) VALUES(?,?,?,?,?,?,?,?,'pending',0,NULL,?,?,NULL,NULL)`)
        .run(command,taskId,recipient,channelId,body,attachmentDigest,attemptRevision,
          confirmationId,now,actor)
      db.prepare(`UPDATE r14_confirmation SET state='used' WHERE confirmation_id=?`).run(confirmationId)
      return {outbox:outboxView(rawOutbox(command)),replay:false}
    })
    if(result?.error)fail(result.error)
    return result
  }
  function outboxView(row){
    if(!row)return null
    return {commandId:row.command_id,taskId:row.task_id,recipient:row.recipient,
      channelId:row.channel_id,body:row.body,attachmentDigest:row.attachment_digest,
      taskRevision:row.task_revision,confirmationId:row.confirmation_id,state:row.state,
      attempts:row.attempts,externalReceipt:row.external_receipt,createdAt:row.created_at}
  }
  function getOutbox(commandId,auth){
    const row=rawOutbox(commandId)
    if(!row)return null
    if(auth!==undefined){
      if(!record(auth)||!id(auth.actor)||!id(auth.scope))fail('DENIED')
      const task=taskRow(row.task_id)
      const conf=rawConfirmation(row.confirmation_id)
      const submitter=row.submitted_by||conf?.approved_by
      const allowed=(submitter===auth.actor||conf?.approved_by===auth.actor)&&
        checkOutboundPolicy({purpose:'readOutbox',scope:auth.scope,actor:auth.actor,
          task,confirmation:conf,outbox:row})
      if(!allowed)fail('DENIED')
    }
    return outboxView(row)
  }
  function listOutbox(){return db.prepare('SELECT * FROM r14_outbox ORDER BY created_at,command_id').all().map(outboxView)}
  // Shared pre-dispatch validation. Runs inside the caller's transaction so
  // the outbox claim CAS and task/binding/policy checks cannot interleave.
  function validateOutboxStart(row,action){
    const task=taskRow(row.task_id)
    if(!task)fail('NOT_FOUND')
    if(PHASE_TERMINAL.has(task.phase))fail('CLOSED')
    if(task.revision!==row.task_revision)fail('STALE')
    const submitter=row.submitted_by
    if(!id(submitter))fail('DENIED')
    const conf=rawConfirmation(row.confirmation_id)
    if(!conf||conf.task_id!==task.task_id||conf.state!=='used'||
      conf.approved_by!==submitter||conf.recipient!==row.recipient||
      conf.channel_id!==row.channel_id||conf.body!==row.body||
      conf.attachment_digest!==row.attachment_digest||
      conf.task_revision!==row.task_revision)
      fail('INVALID_CONFIRMATION')
    if(!externalBinding(task.task_id,row.recipient,row.channel_id))
      fail('PARTICIPANT_UNBOUND')
    if(!checkTaskAction({scope:task.scope,actor:submitter,task,action,
      recipient:row.recipient,channelId:row.channel_id}))fail('DENIED')
    if(!checkOutboundPolicy({purpose:'dispatch',scope:task.scope,actor:submitter,
      task,recipient:row.recipient,channelId:row.channel_id,confirmation:conf,outbox:row}))
      fail('DENIED')
    return {task,conf}
  }
  function requirePendingState(row){
    if(!row)fail('NOT_FOUND')
    if(row.state==='unknown')fail('UNKNOWN_RESULT')
    if(row.state==='dispatching')fail('ALREADY_CLAIMED')
    if(row.state==='cancelled')fail('OUTBOX_CANCELLED')
    if(row.state!=='pending')fail('NOT_PENDING')
  }
  // Atomic claim/start of one pending outbox command. Safe for two workers:
  // BEGIN IMMEDIATE + CAS on state='pending' ensures only one claimant wins.
  function claimOutbound({commandId,now,workerId}={}){
    if(!id(commandId)||!Number.isSafeInteger(now)||now<0||
      (workerId!==undefined&&!id(workerId)))fail('SHAPE')
    return transact('claimOutbound',()=>{
      const row=rawOutbox(commandId)
      requirePendingState(row)
      validateOutboxStart(row,'outbound.claim')
      const token=allocate('dispatch')
      const updated=db.prepare(`UPDATE r14_outbox SET state='dispatching',attempts=attempts+1,
        dispatch_token=?,claimed_at=? WHERE command_id=? AND state='pending'`)
        .run(token,now,commandId)
      if(updated.changes!==1)fail('ALREADY_CLAIMED')
      return {claimed:true,dispatchToken:token,outbox:outboxView(rawOutbox(commandId))}
    })
  }
  // Record the real outcome of an already-claimed command. Deliberately does NOT
  // require the task to still be active: external facts that already happened
  // must be recorded and reconciled, without reopening the task.
  function recordOutboundResult({commandId,dispatchToken,result,receipt,now}={}){
    if(!id(commandId)||!id(dispatchToken)||
      !['sent','unknown','failed'].includes(result)||
      !Number.isSafeInteger(now)||now<0||(result==='sent'&&!id(receipt)))fail('SHAPE')
    return transact('recordOutboundResult',()=>{
      const row=rawOutbox(commandId)
      if(!row)fail('NOT_FOUND')
      if(row.state==='unknown')fail('UNKNOWN_RESULT')
      if(row.state!=='dispatching')fail('NOT_DISPATCHING')
      if(row.dispatch_token!==dispatchToken)fail('BINDING')
      if(result==='sent'){
        db.prepare(`UPDATE r14_outbox SET state='sent',external_receipt=? WHERE command_id=?`)
          .run(receipt,commandId)
      }else if(result==='unknown'){
        db.prepare(`UPDATE r14_outbox SET state='unknown',external_receipt=NULL WHERE command_id=?`)
          .run(commandId)
      }else{
        db.prepare(`UPDATE r14_outbox SET state='failed',external_receipt=NULL WHERE command_id=?`)
          .run(commandId)
      }
      return outboxView(rawOutbox(commandId))
    })
  }
  // Reference one-shot helper: when dispatchToken is supplied, records the
  // outcome of a prior claim. Without a token, atomically claims and records a
  // single in-process attempt after validateOutboxStart. Never performs network IO.
  function dispatchOutbound({commandId,result='sent',receipt,now,dispatchToken}={}){
    if(!id(commandId)||!['sent','unknown','failed'].includes(result)||
      !Number.isSafeInteger(now)||now<0||(result==='sent'&&!id(receipt))||
      (dispatchToken!==undefined&&!id(dispatchToken)))fail('SHAPE')
    if(dispatchToken!==undefined)
      return recordOutboundResult({commandId,dispatchToken,result,receipt,now})
    return transact('dispatchOutbound',()=>{
      const row=rawOutbox(commandId)
      requirePendingState(row)
      validateOutboxStart(row,'outbound.dispatch')
      const updated=db.prepare(`UPDATE r14_outbox SET state=?,attempts=attempts+1,
        external_receipt=?,claimed_at=? WHERE command_id=? AND state='pending'`)
        .run(result,result==='sent'?receipt:null,now,commandId)
      if(updated.changes!==1)fail('NOT_PENDING')
      return outboxView(rawOutbox(commandId))
    })
  }
  function reconcileOutbound({commandId,found,receipt}){
    if(!id(commandId)||typeof found!=='boolean'||(found&&!id(receipt)))fail('SHAPE')
    return transact('reconcileOutbound',()=>{
      const row=rawOutbox(commandId)
      if(!row)fail('NOT_FOUND')
      if(row.state!=='unknown')fail('NOT_UNKNOWN')
      if(found){
        db.prepare(`UPDATE r14_outbox SET state='sent',external_receipt=? WHERE command_id=?`)
          .run(receipt,commandId)
      }else{
        db.prepare(`UPDATE r14_outbox SET state='failed' WHERE command_id=?`).run(commandId)
      }
      return outboxView(rawOutbox(commandId))
    })
  }
  function inboxRow(row){
    if(!row)return null
    return {...row,payload:JSON.parse(row.payload_json)}
  }
  function listInbox(){return db.prepare('SELECT * FROM r14_inbox ORDER BY created_at,external_event_id').all().map(inboxRow)}
  function receiveReply({externalEventId,taskId,participantId,channelId,inReplyTo,attempt,body,now}){
    if(!id(externalEventId)||!id(participantId)||!id(channelId)||
      (taskId!==undefined&&!id(taskId))||(inReplyTo!==undefined&&!id(inReplyTo))||
      (attempt!==undefined&&(!Number.isSafeInteger(attempt)||attempt<1))||
      typeof body!=='string'||!body.trim()||!Number.isSafeInteger(now)||now<0)fail('SHAPE')
    const payload=canonical({taskId:taskId??null,participantId,channelId,
      inReplyTo:inReplyTo??null,attempt:attempt??null,body})
    return transact('receiveReply',()=>{
      const existing=db.prepare('SELECT * FROM r14_inbox WHERE external_event_id=?').get(externalEventId)
      if(existing){
        if(existing.payload_json!==payload)fail('REQUEST_CONFLICT')
        return {duplicate:true,delivered:false,reason:existing.reason,
          externalEventId,destination:existing.task_id??null}
      }
      const store=(destination,reason)=>{
        db.prepare(`INSERT INTO r14_inbox(external_event_id,task_id,participant_id,channel_id,
          in_reply_to,attempt,reason,payload_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)`).run(
          externalEventId,destination,participantId,channelId,inReplyTo??null,attempt??null,
          reason,payload,now)
        return {duplicate:false,delivered:false,reason,externalEventId,destination}
      }
      let outbox=null
      if(inReplyTo){
        outbox=db.prepare(`SELECT * FROM r14_outbox WHERE external_receipt=? OR command_id=?`)
          .get(inReplyTo,inReplyTo)??null
      }
      let resolvedTaskId=taskId??null
      if(!resolvedTaskId&&outbox)resolvedTaskId=outbox.task_id
      if(!resolvedTaskId)return store(null,'UNKNOWN_TASK')
      const task=taskRow(resolvedTaskId)
      if(!task)return store(resolvedTaskId,'UNKNOWN_TASK')
      if(PHASE_TERMINAL.has(task.phase))return store(resolvedTaskId,'CLOSED')
      const binding=db.prepare(`SELECT * FROM r14_participant WHERE task_id=? AND participant_id=? AND channel_id=?`)
        .get(resolvedTaskId,participantId,channelId)
      if(!binding)return store(resolvedTaskId,'UNBOUND_PARTICIPANT')
      if(!outbox)return store(resolvedTaskId,'UNMATCHED_RECEIPT')
      if(outbox.task_id!==resolvedTaskId||outbox.channel_id!==channelId||
        outbox.recipient!==participantId)return store(resolvedTaskId,'MISMATCH_RECEIPT')
      if(outbox.state!=='sent')return store(resolvedTaskId,'NOT_SENT')
      if(attempt!==undefined&&attempt!==outbox.attempts)
        return store(resolvedTaskId,'MISMATCH_ATTEMPT')
      const conversation=db.prepare(`SELECT * FROM r14_conversation WHERE kind='task' AND task_id=?`)
        .get(resolvedTaskId)
      if(!conversation)return store(resolvedTaskId,'NO_CONVERSATION')
      const sequence=history.append({
        v:1,id:'reply:'+externalEventId,conversationId:conversation.conversation_id,
        type:'text',senderId:participantId,payload:{text:body,inReplyTo:outbox.external_receipt??null}
      }).sequence
      db.prepare(`INSERT INTO r14_inbox(external_event_id,task_id,participant_id,channel_id,
        in_reply_to,attempt,reason,payload_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)`).run(
        externalEventId,resolvedTaskId,participantId,channelId,inReplyTo??null,attempt??null,
        'DELIVERED',payload,now)
      return {duplicate:false,delivered:true,reason:'DELIVERED',externalEventId,
        destination:resolvedTaskId,conversationId:conversation.conversation_id,sequence}
    })
  }
  function count(table){
    if(!['r14_task','r14_conversation','r14_receipt','r14_proposal','r14_inbox','r14_outbox','r14_participant','r14_run'].includes(table))fail('SHAPE')
    return db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n
  }

  return {
    history,
    createProposal,applyProposalEvent,confirmProposal,getProposal,
    openRouter,handleMessage,getConversation,listConversations,listMessages,
    transitionTask,transitionInternalTask,getTask,seedLegacyDraft,legacyCardPort,
    addDagNode,addScheduleEvent,addRun,
    registerActor,getActor,bindParticipant,unbindParticipant,getParticipants,
    createConfirmation,getConfirmation,requestSend,getOutbox,listOutbox,
    claimOutbound,recordOutboundResult,dispatchOutbound,reconcileOutbound,receiveReply,listInbox,count
  }
}
