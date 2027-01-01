import {addCallDetails} from './call-details.mjs'
// Build-time only. Object insertion order is the positional ABI. A trailing ?
// marks omission, not nullability. Emit arrays with explicit names and flags.
function fields(shape){
  return Object.entries(shape).map(([key,value])=>({
    name:key.replace(/\?$/,''),required:!key.endsWith('?'),
    ...(typeof value==='string'?{type:value}:value)
  }))
}
const obj=(shape,type='object')=>({type,fields:fields(shape)})
const api=(type,...methods)=>({type,methods})
const graphRef=obj({host:'string',scope:'string',graphId:'string',revision:'string'},'graph-ref')
const graph=obj({schema:{type:'string',enum:['graph.v1']},ref:graphRef,sourceDigest:'string',
  nodes:obj({id:'string',label:'string',ports:'port[]'},'node[]'),edges:obj({id:'string',kind:'control|data|reference',from:'endpoint',to:'endpoint','ruleRef?':'string'},'edge[]')},'graph-v1')
const report=obj({valid:'boolean',layers:'node-id[][]',cycles:'cycle[]',blocked:'node-id[]'},'dag-report')
const scope=obj({host:'string',tenant:'string',actor:'string',kind:'string',target:'string'},'scope')
const db='DatabaseSync',host='HTMLElement',fn='callback',signal='AbortSignal'
const auth={scope,authorize:{type:fn,arguments:['scope','key','operation'],returns:'boolean'}}
const stream={type:'file-stream',accepts:['Iterable<Uint8Array>','AsyncIterable<Uint8Array>']}
const messageFields=obj({name:'string',type:'string|integer|number|boolean','label?':'string',
  'required?':'boolean','nullable?':'boolean','min?':'number','max?':'number','enum?':'scalar[]'},'task-field[]')
const txn='graph-transaction'
const history=api('message-history','append','list')
const kv=api('scoped-kv','get','set','delete')
const view=api('graph-view','update','focus','fitView','destroy')
const disposable=api('mount-handle','destroy')
const updatable=type=>api(type,'update','destroy')
const registry=api('element-registry','register','get')
const initial=obj({graph,'layers?':'node-id[][]','selection?':'locator','locators?':'Map','mode?':'string','viewState?':'view-state'},'graph-model')
const mount={host,initial,'events?':'graph-events'}
const binding=obj({ref:graphRef,nodeId:'string',externalTaskRef:'string',contextVersion:'string',
  'definition?':'definition-ref','instanceId?':'string','conversationId?':'string','round?':'integer','checkpoint?':'string'},'task-binding')
const task='task-implementation'
const decision={decisionKey:'string',intentId:'string',revision:'integer'}
const schema='field-schema',value='json-value'
const signatures=Object.create(null)
function add(id,summary,args,output,failures,mode='sync'){
  if(Object.hasOwn(signatures,id))throw Error('Duplicate '+id)
  signatures[id]={revision:1,summary,mode,parameters:fields(args),
    result:typeof output==='string'?{type:output}:output,failures:failures.split(' ')}
}

add('core.graph.graphIndex','建立图索引',{input:graph},
  obj({graph,nodes:'Map',edges:'Map',up:'Map',down:'Map',walk:fn,subgraph:fn},'graph-index'),'SHAPE DANGLING')
add('core.dag.analyzeDag','分析依赖分层与环',{graph},report,'SHAPE DANGLING')
add('core.dag.validateDag','校验无环依赖图',{graph},report,'CYCLE SHAPE')
add('core.task-dag.bindTask','绑定任务节点与实例',{graph,binding,'taskState?':'task-state','registered?':binding},binding,'BINDING REGISTRATION INSTANCE')
add('core.task-dag.selectionIndex','限定授权选择范围',{graph,'locators?':'locator[]'},'locator-validator','TARGET PROJECTION')
add('core.task-dag.projectTasks','投影任务运行状态',{graph,overlay:obj({ref:graphRef,sourceDigest:'string',rows:'run-row[]','runId?':'string','online?':'boolean','complete?':'boolean','current?':'boolean','mode?':'string'})},obj({ref:graphRef,nodeId:'string',runId:'string|null',attemptId:'string|null',gate:'string',validity:'string',status:'string',reasons:'string[]',actions:'string[]'},'task-projection[]'),'STALE_BASE CYCLE')
add('core.task-dag.runCursor','检测事件重复和缺口',{ref:graphRef,runId:'string','sequence?':'integer'},
  {type:'event-consumer',returns:['apply','duplicate','reload']},'CURSOR')
add('core.graph-change.graphDiff','比较图变更影响',{before:graph,after:graph},
  obj({changes:'change[]',direct:'node-id[]',potential:'node-id[]',recheck:'node-id[]'},'graph-diff'),'SCOPE SHAPE')
add('core.graph-change.applyChanges','应用图节点与边变更',{base:graph,ops:{type:'graph-operation[]',variants:[obj({op:'removeNode|removeEdge',id:'string'}),obj({op:'addNode|replaceNode',value:'node'}),obj({op:'addEdge|replaceEdge',value:'edge'})]}},graph,'OPS UNSUPPORTED OP_TARGET CYCLE')
add('core.graph-store.memoryGraphStore','创建内存图事务',{},txn,'BUSY ASYNC')
add('core.graph-store.sqliteGraphStore','创建 SQLite 图事务',{db,'options?':obj({'busyTimeout?':'integer'})},txn,'sqlite')
add('core.graph-store.graphService','装配图审核与提交服务',{transaction:txn,options:obj({authorize:fn,basis:fn,'now?':fn,'ttl?':'integer','dialect?':'string','translate?':fn,'validate?':fn,'impact?':fn})},
  api('graph-service','initialize','preview','commit','read','head','revoke','events'),'CONFIG STALE_BASE')
add('ui.graph.mountGraph','挂载依赖图',mount,view,'dom')
add('ui.graph.renderers','创建图渲染器注册表',{},api('graph-renderers','register','get'),'RENDERER')
add('ui.graph.layeredLayout','计算分层坐标',{layers:'node-id[][]','options?':obj({'width?':'number','height?':'number','gap?':'number','direction?':'right|down'})},'layout-map','invalid-layers')
add('ui.graph-editor.draftJournal','管理编辑草稿历史',{'limit?':'integer'},api('draft-journal','slot'),'TARGET')
add('ui.graph-editor.mountGraphEditor','挂载图编辑器',{host,options:obj({graph,slot:'journal-slot',preflight:fn,intent:fn,complete:'boolean',editable:'boolean','invalidate?':fn})},disposable,'READ_ONLY dom')
add('ui.task-dag.mountTaskDag','挂载任务图与详情',{...mount,initial:{...initial,type:'task-graph-model'}},view,'dom')
add('ui.task-dag.mountReview','挂载变更审核',{host,model:obj({graph,diff:'graph-diff',review:'review',base:graphRef,'authorizedReview?':fn},'review-model'),intent:fn},disposable,'dom')
add('ui.task-dag.registerDagCard','注册历史图卡片',{registry:'element-registry',options:obj({resolve:fn,open:fn})},registry,'RENDERER STALE_CARD')
add('ui.editor','挂载文本编辑器',{host,'options?':obj({'value?':'string','placeholder?':'string','submit?':fn})},
  api('editor-handle','getValue','setValue','clear','isDirty','setReadonly','focus','destroy'),'dom')
add('core.task.definition','定义任务与实例生命周期',{options:obj({id:'string',version:'string',goal:'string',implementation:task,checkResult:fn,'maxMessages?':'integer'})},
  api('defined-task','start','snapshot','preview','confirm','advance','follow','fields'),'DEFINITION')
add('core.history.memory','创建内存消息历史',{},history,'REQUEST_CONFLICT')
add('core.history.sqlite','创建 SQLite 消息历史',{db},history,'sqlite REQUEST_CONFLICT')
add('ui.messages','挂载对话与消息回执',{host,options:obj({conversationId:'string',selfId:'string','title?':'string','messages?':'message[]','channel?':'channel','after?':'integer','canInteract?':fn,'journal?':'message-journal','editor?':fn,'registry?':'element-registry','newId?':fn})},
  api('messages-view','update','isDirty','hasText','cursor','destroy'),'SENDER MESSAGE')
add('ui.form','挂载表单收集回复',{host,options:obj({'title?':'string',fields:{...messageFields,type:'form-field[]',fields:[...messageFields.fields,...fields({'value?':'scalar|null'})]},'onSubmit?':fn})},
  api('form-view','readValues','isDirty','lock','destroy'),'FIELDS SCHEMA')
add('ui.registry','创建消息组件注册表',{},registry,'RENDERER')
add('ui.history','合并消息与补读游标',{conversationId:'string','options?':obj({'after?':'integer'})},api('message-window','merge','cursor','messages'),'MESSAGE CONFLICT')
add('core.task.structured','创建结构化任务',{options:obj({fields:messageFields,'validate?':fn,'output?':fn})},api(task,'start','advance','fields'),'SCHEMA')
add('core.task.flow','组合依赖执行流程',{nodes:obj({name:'string','needs?':'string[]',run:fn},'flow-node[]')},'async-flow','FLOW CYCLE MISSING_DEPENDENCY')
add('core.task.processor','处理任务消息和候选',{task,'options?':obj({'parse?':fn})},api('task-processor','process','suggest','adopt'),'CLOSED BINDING STALE')
add('core.task.card','生成任务卡片和服务端绑定',{task,state:'task-state',options:obj({actor:'string',conversationId:'string',messageId:'string',interactionId:'string',token:'string',sequence:'integer','title?':'string','allow?':'string[]','senderId?':'string'})},
  obj({binding:'submission-binding',message:'message'},'task-card'),'BINDING')
add('core.task.submit','提交草稿并检查重放',{task,state:'task-state',message:'message',binding:'submission-binding','previous?':'receipt'},
  obj({state:'task-state',replay:'boolean',receipt:'receipt'},'submission-result'),'BINDING STALE')
add('core.fields.validateFields','校验字段并返回快照',{schema,value},'validated-value','REQUIRED RANGE')
const interactionResponse={
  type:'object',
  fields:fields({...decision,action:'string',
    'text?':{type:'string',requiredWhen:{action:'text'}},
    'values?':{type:'record',requiredWhen:{action:'submit'}}}),
  constraints:[
    {when:{action:'revise'},exactlyOneOf:['text','values']},
    {when:{action:'text'},forbidden:['values']},
    {when:{action:'submit'},forbidden:['text']},
    {when:{action:['no-fit','reject','cancel']},forbidden:['text','values']},
    {when:{action:'revise',present:'values'},nonEmpty:['values']},
    {when:{action:['text','revise'],present:'text'},nonBlank:['text']}
  ]
}
add('core.fields.interactionReply','校验交互回复',{prompt:obj({...decision,actions:'string[]','fields?':'field[]'}),response:interactionResponse},'interaction-reply','STALE ACTION LIMIT')
add('core.draft.draftController','管理草稿版本与回执',{identity:obj(Object.fromEntries('host tenant actor kind target authEpoch baseRef schemaRef contextRef'.split(' ').map(k=>[k,'string']))),initial:'string','options?':obj({'parse?':fn,'validate?':fn})},
  api('draft-controller','read','edit','matches','begin','settle','destroy'),'IDENTITY STALE DISPOSED')
add('core.storage.scopedHistory','隔离消息历史',{storage:'message-history',scope,authorize:{type:fn,arguments:['scopeTuple','conversation','operation'],returns:'boolean'}},api('scoped-history','append','list'),'SCOPE DENIED')
add('core.storage.borrowedGraphStore','借用单次图事务',{tx:obj({active:'boolean',get:fn,run:fn})},'single-use-transaction','TX_CLOSED')
add('ui.form.mountFields','挂载可扩展字段',{host,options:obj({fields:'field[]',registry:'field-registry',validate:fn,'initial?':'record',change:fn,'readonly?':'boolean'})},api('fields-view','read','destroy'),'FIELDS FIELD')
add('ui.form.fieldRegistry','注册字段渲染器',{},api('field-registry','register','resolve'),'RENDERER AMBIGUOUS')
add('ui.editor.mountDraftEditor','挂载草稿编辑器',{host,options:obj({controller:'draft-controller',label:'string','readonly?':'boolean','onChange?':fn})},updatable('draft-view'),'dom')
add('ui.collection.collection','管理分页请求与位置',{},api('collection-controller','reset','read','request','accept','position','destroy'),'POSITION')
add('ui.collection.mountCollection','挂载分页列表',{host,initial:obj({columns:'string[]','page?':'page','labels?':'record','local?':'list-options'}),'options?':obj({'open?':fn,'navigate?':fn})},updatable('collection-view'),'dom')
add('ui.lifecycle.controlledMount','控制挂载更新与销毁',{host,factory:fn,'onFailure?':fn},updatable('controlled-view'),'dom')
add('engineering.evaluation.sampleEvidence','选取边界与反例证据',{input:obj({kind:'boundary|counterexample',revision:'string',samples:obj({id:'string',item:'evaluated-item'},'sample[]'),complete:'boolean'})},
  obj({revision:'string',complete:'boolean',total:'integer',covered:'integer',selected:'selection[]'},'sample-evidence'),'SAMPLES')
add('data.batch.distinctBatches','分批去重文本与句对',{source:'iterable-batches',options:obj({kind:'text|pairs','limit?':'integer','maxRows?':'integer','maxBatches?':'integer','signal?':signal})},
  {type:'distinct-event',variants:[obj({complete:'false',items:'item[]'}),obj({complete:'true',rows:'integer',distinct:'integer'})]},'CONFIG LIMIT','async-iterable')
add('exchange.transport.deliverArtifact','传输工件并核验摘要',{request:obj({requestId:'string',artifactRef:'string',scope:'string',digest:'sha256'}),
  host:obj({authorize:fn,reserve:fn,transfer:fn,releaseUnstarted:fn,readbackDigest:fn,markVerified:fn})},
  obj({state:'verified|unknown|mismatch',requestId:'string'},'delivery-result'),'IDENTITY DENIED CONFLICT','promise')
const identity=obj(Object.fromEntries('scope target base schema context generation requestId model dialect'.split(' ').map(k=>[k,'string'])))
add('agent.candidate.decodeCandidate','解码模型候选并检查请求身份',{raw:'string',options:obj({issued:identity,current:identity,validate:fn,'previous?':value,'signal?':signal})},
  obj({kind:'candidate',value:'record'},'model-candidate'),'STALE LIMIT SCHEMA NO_PROGRESS')
add('agent.candidate.mapOutcome','仅映射已完成的工作流结果',{outcome:obj({status:'COMPLETE|ASK|WAIT|UNKNOWN|REJECT|FAILED','value?':{type:'domain-value',requiredWhen:{status:'COMPLETE'}}}),validate:fn,next:fn},'outcome|callback-result','STATUS TERMINAL')
add('core.fields.validateSchema','校验结构并返回错误路径',{schema,value},
  {type:'validation-result',variants:[obj({ok:'true',value}),obj({ok:'false',error:obj({code:'string',path:'segment[]'})})]},'SCHEMA RANGE REQUIRED')
add('core.kv.memoryStorage','创建作用域内存键值存储',{map:'Map',...auth},kv,'MAP SCOPE DENIED')
add('core.kv.sqliteStorage','创建作用域 SQLite 键值存储',{db,...auth},kv,'SQLITE SCOPE DENIED')
add('core.record.sqliteRecords','存储版本化记录',{db,scope,authorize:{type:fn,arguments:['scope','null','operation'],returns:'boolean'},schema:'object-schema'},api('record-store','create','update','get','delete','list'),'SCHEMA DENIED DUPLICATE STALE')
add('core.config.config','读取分层配置与偏好',{storage:'scoped-kv',properties:'preference-rules',defaults:'record','application?':'record'},api('preferences','get','set','reset'),'SENSITIVE PREFERENCE UNKNOWN_FIELD')
add('ui.progress.mountProgress','挂载可取消的进度条',{host,'options?':obj({'subscribe?':fn,'cancel?':fn,'onFailure?':fn})},api('progress-view','update','destroy'),'SUBSCRIPTION')
add('core.localization.localization','本地化字典与数字日期格式化',{dictionaries:'locale-dictionaries','options?':obj({'locale?':'string|callback','fallback?':'string[]'})},api('localizer','lookup','number','date'),'DICTIONARY MESSAGE LOCALE')
add('core.search.sqliteSearch','检索记录并重查授权',{records:'record-store',fields:'string[]','options?':obj({'maxRows?':'integer','maxBytes?':'integer'})},api('search-index','refresh','find','close'),'FIELDS LIMIT NOT_READY CLOSED')
add('core.document.documentBlocks','解析文本和 Markdown 文档',{chunks:stream,'options?':obj({'format?':'text|markdown','parser?':{type:'CommonMark-parser',requiredWhen:{format:'markdown'}},'maxBytes?':'integer','maxBlocks?':'integer'})},
  obj({kind:'string',text:'string',start:'integer',end:'integer'},'document-block[]'),'PARSER BINARY LIMIT','promise')
add('agent.model.generate','调用模型生成结构化结果',{host:obj({net:'net-host',model:'string','path?':'string'}),input:obj({prompt:'string',schema:'object-schema'}),'signal?':signal},
  {type:'generated-object',conformsTo:'input.schema'},'NET_UNAVAILABLE HTTP TRUNCATED INCOMPLETE INVALID_RESPONSE','promise')
const source={path:'string',bytes:'integer',sha256:'sha256'}
add('core.dataset.importJsonl','按批导入并验证 JSONL 数据集',{chunks:stream,options:obj({schema:'object-schema',source:obj(source),'batchSize?':'integer','maxRows?':'integer','maxLineBytes?':'integer','maxBytes?':'integer'}),
  sink:obj({stage:{type:fn,arguments:['batch']},commit:{type:fn,arguments:['receipt']},rollback:fn}),'signal?':signal},obj({...source,rows:'integer'},'dataset-receipt'),'SOURCE INTEGRITY ROLLBACK_FAILED CANCELLED','promise')
add('core.media.probeMedia','探测音视频媒体属性',{host:obj({executor:'executor','program?':'string','timeoutMs?':'integer'}),path:'absolute-path','signal?':signal},
  obj({format:'string',durationSeconds:'number|null',streams:obj({index:'integer',type:'audio|video',codec:'string','sampleRate?':'integer','channels?':'integer','width?':'integer','height?':'integer'},'stream[]')},'media-metadata'),'TOOL_MISSING UNKNOWN PROBE_FAILED INVALID_MEDIA','promise')

// R14 pure planning functions. All are synchronous, portable and effect-free.
add('core.router.planRoutes','统一任务路由与归属预览',{input:'route-input-v1'},'route-plan-v1','SHAPE LIMIT SEGMENT')
add('core.task-policy.guardTransition','业务生命周期转移守卫',{input:'transition-request-v1'},'transition-decision-v1','SHAPE LIMIT')
add('core.proposal.reduceProposal','任务提议状态归约与确认意图',{input:'proposal-reduction-v1'},'proposal-reduction-result-v1','SHAPE LIMIT SCHEMA')
add('core.task-memory.planMemory','长期记忆规划、合并、失效与上下文预算',{input:'memory-plan-request-v1'},'memory-plan-result-v1','SHAPE LIMIT BAD_BUDGET CONTEXT_INSUFFICIENT')
add('core.task-template.validateTemplate','声明式任务模板发布前校验',{input:'template-validation-request-v1'},'template-validation-result-v1','SHAPE LIMIT')
add('data.task-view.assessData','任务驱动数据需求视图与缺口评估',{input:'data-assessment-request-v1'},'data-assessment-result-v1','SHAPE LIMIT')

export function complete(descriptors){
  const missing=descriptors.filter(d=>!d.inputs.length||!d.outputs.length)
  if(new Set(missing.map(d=>d.id)).size!==missing.length||missing.length!==Object.keys(signatures).length)throw Error('COVERAGE')
  for(const d of missing){
    const s=signatures[d.id]
    if(!Object.hasOwn(signatures,d.id)||d.inputs.length||d.outputs.length)throw Error('CONTRACT '+d.id)
    d.inputs=[{id:d.id+'.args',revision:s.revision}]
    d.outputs=[{id:s.result.type,revision:s.revision}]
  }
  const enriched=structuredClone(signatures)
  addCallDetails(enriched,{fields,obj,graph:structuredClone(graph),graphRef:structuredClone(graphRef)})
  return structuredClone(enriched)
}
