// R14 synthetic fixtures shared by the contract, domain and acceptance tests.
// Every value is public, synthetic data. Rules are keyword rules injected into
// the generic segmenter; no fixture stores a whole-message answer table.
import cases from '../../docs/r14/cases.json' with {type:'json'}

export const T0 = Date.UTC(2027,0,1,0,0,0)
export const MINUTE = 60000
export const HOUR = 60*MINUTE
export const DAY = 24*HOUR

export function deepFreeze(value){
  if(value&&typeof value==='object'){
    for(const child of Object.values(value))deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

// Frozen v1 export snapshot captured at implementation base b84a64c.
// D11 adds descriptors after these entries and may not mutate the legacy set.
export const LEGACY_EXPORTS = deepFreeze({
  count:104,
  descriptorSha256:'9fbccda4d6265ca45c93cd902ef0f11f5eb04af1d5ad24c0de4c526bbe1a2900',
  signatureSha256:'4d2fa25b0aa59b16c8d106ca779b4ed84a81575dfbb55895792238b7593ba371',
  ids:[
    'agent.candidate.decodeCandidate','agent.candidate.mapOutcome','agent.context.window',
    'agent.handoff.package','agent.llm.fields','agent.llm.route','agent.model.generate',
    'artifact.create','artifact.exchange','artifact.inspect','artifact.manifest','artifact.resolve',
    'artifact.verify','core.config.config','core.dag.analyzeDag','core.dag.validateDag',
    'core.dataset.importJsonl','core.document.documentBlocks','core.draft.draftController',
    'core.draft.sync','core.fields.interactionReply','core.fields.validateFields',
    'core.fields.validateSchema','core.graph-change.applyChanges','core.graph-change.graphDiff',
    'core.graph-store.graphService','core.graph-store.memoryGraphStore','core.graph-store.sqliteGraphStore',
    'core.graph.graphIndex','core.history.memory','core.history.sqlite','core.json.canonical',
    'core.kv.memoryStorage','core.kv.sqliteStorage','core.localization.localization',
    'core.media.probeMedia','core.record.sqliteRecords','core.search.sqliteSearch',
    'core.storage.borrowedGraphStore','core.storage.scopedHistory','core.task-dag.bindTask',
    'core.task-dag.projectTasks','core.task-dag.runCursor','core.task-dag.selectionIndex',
    'core.task.card','core.task.definition','core.task.flow','core.task.processor',
    'core.task.structured','core.task.submit','data.batch.distinctBatches','data.pairs.dedup',
    'data.text.dedup','data.text.nonempty','data.text.normalize','engineering.evaluation.sampleEvidence',
    'engineering.testing.boundaries','engineering.testing.counterexamples',
    'exchange.transport.deliverArtifact','executor.check','executor.run','file.copy','file.hash',
    'file.list','file.read','file.stat','file.verify','file.write','git.diff','git.log',
    'git.resolve','git.status','git.worktree','job.cancel','job.logs','job.result','job.status',
    'job.submit','net.http.request','net.http.stream','storage.rclone','ui.chat.page',
    'ui.collection.collection','ui.collection.mountCollection','ui.dag.page','ui.editor',
    'ui.editor.mountDraftEditor','ui.form','ui.form.fieldRegistry','ui.form.mountFields',
    'ui.graph-editor.draftJournal','ui.graph-editor.mountGraphEditor','ui.graph.layeredLayout',
    'ui.graph.mountGraph','ui.graph.renderers','ui.history','ui.lifecycle.controlledMount',
    'ui.list.page','ui.messages','ui.progress.mountProgress','ui.registry',
    'ui.task-dag.mountReview','ui.task-dag.mountTaskDag','ui.task-dag.registerDagCard'
  ],
  sync:[
    'agent.context.window','agent.handoff.package','agent.llm.fields','agent.llm.route',
    'artifact.exchange','artifact.manifest','core.draft.sync','core.json.canonical',
    'data.pairs.dedup','data.text.dedup','data.text.nonempty','data.text.normalize',
    'engineering.testing.boundaries','engineering.testing.counterexamples','storage.rclone',
    'ui.chat.page','ui.dag.page','ui.list.page'
  ],
  components:[
    'core.graph.graphIndex','core.dag.analyzeDag','core.dag.validateDag','core.task-dag.bindTask',
    'core.task-dag.selectionIndex','core.task-dag.projectTasks','core.task-dag.runCursor',
    'core.graph-change.graphDiff','core.graph-change.applyChanges','core.graph-store.memoryGraphStore',
    'core.graph-store.sqliteGraphStore','core.graph-store.graphService','ui.graph.mountGraph',
    'ui.graph.renderers','ui.graph.layeredLayout','ui.graph-editor.draftJournal',
    'ui.graph-editor.mountGraphEditor','ui.task-dag.mountTaskDag','ui.task-dag.mountReview',
    'ui.task-dag.registerDagCard','ui.editor','core.task.definition','core.history.memory',
    'core.history.sqlite','ui.messages','ui.form','ui.registry','ui.history','core.task.structured',
    'core.task.flow','core.task.processor','core.task.card','core.task.submit'
  ]
})

// Frozen public error / decision vocabulary for the six R14 core surfaces.
export const ERROR_CODES = deepFreeze({
  planRoutes:['SHAPE','LIMIT','SEGMENT'],
  guardTransition:['SHAPE','LIMIT'],
  reduceProposal:['SHAPE','LIMIT','SCHEMA'],
  planMemory:['SHAPE','LIMIT','BAD_BUDGET','CONTEXT_INSUFFICIENT'],
  assessData:['SHAPE','LIMIT'],
  validateTemplate:['SHAPE','LIMIT']
})

export const ROUTE_DECISIONS = deepFreeze([
  'DIRECT_ANSWER','PASS_THROUGH','EXISTING_TASK','UPDATE_EXISTING','NEW_TASK','MULTI_TASK',
  'CLARIFY','UPDATE_RELATION','REPLAN_DAG','READ_ONLY','FOLLOW_CARD'
])

export const PART_OPS = deepFreeze([
  'answer','continue','resume','update','new','follow','read','relation','replan','unknown'
])

export const PHASES = deepFreeze([
  'active','waitingUser','waitingExternal','waitingPrerequisite',
  'failedRecoverable','completed','cancelled'
])

// Object keys frozen for the eight R14 identity records (contracts.md §身份与责任).
export const IDENTITY_KEYS = deepFreeze({
  TaskDefinition:['definitionId','version','goal','templateDigest','schemaVersion'],
  TaskInstance:['taskId','revision','definitionRef','phase','contextVersion','valuesRef','resultRef','relations','interactionRef'],
  TaskProposal:['id','revision','definitionRef','schemaVersion','source','values','fieldSources','expiresAt','status','contextVersion'],
  TaskProposalDerived:['id','revision','definitionRef','schemaVersion','source','values','fieldSources','expiresAt','status','contextVersion','derivedFrom'],
  Conversation:['conversationId','kind','routerId','partitionKey','taskId','actorId','title','cursor','readSequence'],
  ExecutionRun:['runId','taskId','attempt','inputRevision','outcome'],
  DAGNode:['graphRef','nodeId','taskId'],
  ScheduleEvent:['eventId','revision','taskId','stepRef','interval','zone'],
  ParticipantBinding:['taskId','participantId','channelId','visibility']
})

export const defRef=(definitionId,version='1.0.0')=>deepFreeze({definitionId,version})

export const IDENTITY_FIXTURES = deepFreeze({
  TaskDefinition:{
    definitionId:'print',version:'1.0.0',goal:'打印材料',
    templateDigest:'a'.repeat(64),schemaVersion:'1'
  },
  TaskInstance:{
    taskId:'task-print-1',revision:2,definitionRef:defRef('print'),phase:'active',
    contextVersion:'ctx-1',valuesRef:'values-print-1',resultRef:null,
    relations:{derivedFrom:null},interactionRef:'interaction-1'
  },
  TaskProposal:{
    id:'proposal-print-1',revision:1,definitionRef:defRef('print'),schemaVersion:'1',
    source:{messageId:'msg-a',key:'msg-a:seg:2'},values:{copies:2},
    fieldSources:{copies:'user'},expiresAt:T0+HOUR,status:'draft',contextVersion:'ctx-1'
  },
  TaskProposalDerived:{
    id:'proposal-print-2',revision:0,definitionRef:defRef('print'),schemaVersion:'1',
    source:{messageId:'msg-follow',key:'msg-follow:seg:0'},values:{copies:1},
    fieldSources:{copies:'inherited'},expiresAt:T0+HOUR,status:'draft',contextVersion:'ctx-1',
    derivedFrom:{taskId:'task-print-1',revision:2,fields:['copies']}
  },
  Conversation:{
    conversationId:'router-city-2027-01-01',kind:'router',routerId:'router-city',
    partitionKey:'2027-01-01',taskId:null,actorId:'actor-user-1',title:'城市生活',
    cursor:0,readSequence:0
  },
  ExecutionRun:{
    runId:'run-print-1',taskId:'task-print-1',attempt:1,
    inputRevision:2,outcome:'running'
  },
  DAGNode:{
    graphRef:{host:'de',scope:'city',graphId:'city-demo',revision:'1'},
    nodeId:'print',taskId:'task-print-1'
  },
  ScheduleEvent:{
    eventId:'schedule-ride-1',revision:3,taskId:'task-ride-1',
    stepRef:'ride-step',interval:{start:T0+HOUR,end:T0+2*HOUR},zone:'Asia/Yangon'
  },
  ParticipantBinding:{
    taskId:'task-print-1',participantId:'participant-contact-1',
    channelId:'channel-im-1',visibility:'private'
  }
})

// Synthetic domain catalogs. Domain rules own the vocabulary; the generic
// segmenter and Router receive them as data.
const definition=(definitionId,goal,schemaVersion='1')=>({definitionId,version:'1.0.0',goal,schemaVersion})

export const DOMAINS = deepFreeze({
  city:{
    id:'city',
    label:'城市生活',
    definitions:[
      definition('plan','电话卡套餐办理'),
      definition('ride','机场接送安排'),
      definition('print','打印材料'),
      definition('repair','车辆检修')
    ],
    tasks:[
      {id:'plan',revision:3,phase:'active',allowedOps:['continue','update','read','follow'],
        kind:'plan',title:'电话卡套餐',aliases:['套餐','电话卡'],definitionRef:'plan',
        values:{tariff:'5GB'}},
      {id:'ride',revision:5,phase:'active',allowedOps:['update','read','cancel','follow'],
        kind:'ride',title:'机场接送',aliases:['机场接送','接送'],definitionRef:'ride',
        values:{time:'08:00',pickup:'机场'}}
    ],
    rules:[
      {id:'city.tariff.question',terms:['套餐','流量'],negativeTerms:['取消套餐'],op:'continue',
        target:{mode:'current'},
        positiveExamples:['这个套餐多少流量？'],negativeExamples:['帮我打印两份材料。']},
      {id:'city.current.continue',terms:['继续当前任务'],negativeTerms:['不要继续'],op:'continue',
        target:{mode:'current'},
        positiveExamples:['继续当前任务'],negativeExamples:['不要继续当前任务']},
      {id:'city.ride.reschedule',terms:['机场接送','接送'],requiredTerms:['改'],
        negativeTerms:['取消机场接送','查询机场接送'],op:'update',
        target:{mode:'taskKind',kind:'ride'},patchRef:'patch.city.ride.time',
        positiveExamples:['另外帮我把昨天的机场接送改到十点，'],negativeExamples:['机场接送的历史记录']},
      {id:'city.print.new',terms:['打印'],negativeTerms:['打印预览','不要打印'],op:'new',
        definitionRef:'print',target:{mode:'definition',definitionRef:'print'},
        positiveExamples:['再帮我打印两份材料。'],negativeExamples:['不要打印']},
      {id:'city.repair.new',terms:['车辆故障','检修'],negativeTerms:[],op:'new',
        definitionRef:'repair',target:{mode:'definition',definitionRef:'repair'},
        positiveExamples:['车辆故障需要检修，'],negativeExamples:['查询车辆保养']}
    ]
  },
  software:{
    id:'software',
    label:'软件工程',
    definitions:[
      definition('review','代码审核'),
      definition('build','构建配置'),
      definition('regression','浏览器回归测试')
    ],
    tasks:[
      {id:'review',revision:7,phase:'active',allowedOps:['continue','read','follow'],
        kind:'review',title:'代码审核',aliases:['审核','代码审核'],definitionRef:'review',
        values:{scope:'src'}},
      {id:'build',revision:2,phase:'active',allowedOps:['update','read','cancel','follow'],
        kind:'build',title:'构建配置',aliases:['构建配置','构建'],definitionRef:'build',
        values:{config:'node20'}}
    ],
    rules:[
      {id:'software.review.continue',terms:['审核'],negativeTerms:['结束审核','删除审核'],op:'continue',
        target:{mode:'current'},
        positiveExamples:['继续当前审核，'],negativeExamples:['删除审核记录']},
      {id:'software.build.update',terms:['构建配置'],requiredTerms:['构建配置','修改'],
        negativeTerms:['删除构建配置'],op:'update',
        target:{mode:'taskKind',kind:'build'},patchRef:'patch.software.build.config',
        positiveExamples:['同时修改昨天的构建配置，'],negativeExamples:['构建配置说明']},
      {id:'software.regression.new',terms:['浏览器回归测试','回归测试'],negativeTerms:['取消回归测试','查看回归测试'],op:'new',
        definitionRef:'regression',target:{mode:'definition',definitionRef:'regression'},
        positiveExamples:['再创建一个浏览器回归测试任务。'],negativeExamples:['查看回归测试结果']}
    ]
  },
  training:{
    id:'training',
    label:'模型训练',
    definitions:[
      definition('evaluation','模型评测'),
      definition('training','训练计划'),
      definition('vocabulary','词表验证实验')
    ],
    tasks:[
      {id:'evaluation',revision:4,phase:'active',allowedOps:['continue','read','follow'],
        kind:'evaluation',title:'模型评测',aliases:['评测','模型评测'],definitionRef:'evaluation',
        values:{model:'base'}},
      {id:'training',revision:9,phase:'completed',allowedOps:['read','follow'],
        kind:'training',title:'之前的训练',aliases:['训练','之前训练'],definitionRef:'training',
        resultRef:'result-training-v1',previous:true,values:{learningRate:0.001,epochs:12}}
    ],
    rules:[
      {id:'training.evaluation.continue',terms:['评测'],negativeTerms:['终止评测','评测报告'],op:'continue',
        target:{mode:'current'},
        positiveExamples:['继续当前评测，'],negativeExamples:['评测报告在哪']},
      {id:'training.rate.update',terms:['学习率'],requiredTerms:['训练','学习率'],
        negativeTerms:['删除训练'],op:'update',
        target:{mode:'taskKind',kind:'training'},patchRef:'patch.training.learningRate',
        positiveExamples:['把之前的训练学习率调低，'],negativeExamples:['学习率是什么意思']},
      {id:'training.vocabulary.new',terms:['词表验证','词表'],negativeTerms:['删除词表','旧词表'],op:'new',
        definitionRef:'vocabulary',target:{mode:'definition',definitionRef:'vocabulary'},
        positiveExamples:['另外创建一个新词表验证实验。'],negativeExamples:['旧词表在哪里']},
      {id:'training.follow.new',terms:['派生'],requiredTerms:['训练','派生'],negativeTerms:[],op:'follow',
        definitionRef:'training',target:{mode:'taskKind',kind:'training'},patchRef:'patch.training.follow',
        positiveExamples:['另外基于之前的训练派生一个新实验。'],negativeExamples:['继续当前评测，']}
    ]
  },
  learning:{
    id:'learning',
    label:'学习应用',
    definitions:[
      definition('practice','练习活动'),
      definition('review-plan','复习策略')
    ],
    tasks:[
      {id:'practice-a',revision:2,phase:'active',allowedOps:['continue','update','read','follow'],
        kind:'practice',title:'练习一',aliases:['练习一','练习'],definitionRef:'practice',sourceRef:'source-learn-1'},
      {id:'practice-b',revision:1,phase:'waitingUser',allowedOps:['continue','update','read','follow'],
        kind:'practice',title:'练习二',aliases:['练习二','练习'],definitionRef:'practice',sourceRef:'source-learn-1'}
    ],
    rules:[
      {id:'learning.practice.continue',terms:['练习'],negativeTerms:['删除练习'],op:'continue',
        target:{mode:'taskKind',kind:'practice'},
        positiveExamples:['继续练习一，'],negativeExamples:['删除练习记录']}
    ]
  }
})

// Ambiguous and adversarial visible sets are kept separate from baseline journeys.
export const AMBIGUOUS_VISIBLE = deepFreeze([
  {id:'ride-a',revision:1,phase:'active',allowedOps:['update','read'],kind:'ride',title:'机场接送 A',aliases:['机场接送']},
  {id:'ride-b',revision:1,phase:'active',allowedOps:['update','read'],kind:'ride',title:'机场接送 B',aliases:['机场接送']}
])

export const TRAINING_EDITABLE_VISIBLE = deepFreeze([
  DOMAINS.training.tasks[0],
  {...DOMAINS.training.tasks[1],id:'training',revision:3,phase:'active',allowedOps:['update','read','follow'],
    resultRef:null}
])

export const LEARNING_SOURCE = deepFreeze({
  id:'source-learn-1',version:2,kind:'artifact',scope:'learning',
  refs:[{id:'source-learn-1',version:2}]
})

export const LEARNING_RESULT_HISTORY = deepFreeze([
  {taskId:'practice-a',revision:2,resultRef:'result-practice-a-v2',score:0.82,passed:true},
  {taskId:'practice-b',revision:1,resultRef:'result-practice-b-v1',score:0.64,passed:false}
])

export const TRAINING_RESULT_V1 = deepFreeze({
  taskId:'training',revision:9,resultRef:'result-training-v1',
  metrics:{accuracy:0.91,loss:0.17},learningRate:0.001,epochs:12
})

export const journeyCases = deepFreeze({
  A:{
    name:'A',domain:'city',
    text:cases.journeys[0][1],spans:cases.journeys[0][2],
    currentId:'plan',visible:DOMAINS.city.tasks,
    definitions:DOMAINS.city.definitions.map(d=>d.definitionId),
    expected:cases.expected
  },
  A_extra:{
    name:'A_extra',domain:'city',
    text:'车辆故障需要检修，同时打印材料。',
    spans:['车辆故障需要检修，','同时打印材料。'],
    currentId:'plan',visible:DOMAINS.city.tasks,
    definitions:DOMAINS.city.definitions.map(d=>d.definitionId),
    expected:['NEW_TASK','NEW_TASK']
  },
  B:{
    name:'B',domain:'software',
    text:cases.journeys[1][1],spans:cases.journeys[1][2],
    currentId:'review',visible:DOMAINS.software.tasks,
    definitions:DOMAINS.software.definitions.map(d=>d.definitionId),
    expected:cases.expected
  },
  C:{
    name:'C',domain:'training',
    text:cases.journeys[2][1],spans:cases.journeys[2][2],
    currentId:'evaluation',visible:DOMAINS.training.tasks,
    definitions:DOMAINS.training.definitions.map(d=>d.definitionId),
    expected:['PASS_THROUGH','READ_ONLY','NEW_TASK']
  },
  C_editable:{
    name:'C_editable',domain:'training',
    text:cases.journeys[2][1],spans:cases.journeys[2][2],
    currentId:'evaluation',visible:TRAINING_EDITABLE_VISIBLE,
    definitions:DOMAINS.training.definitions.map(d=>d.definitionId),
    expected:cases.expected
  },
  C_follow:{
    name:'C_follow',domain:'training',
    text:'继续当前评测，另外基于之前的训练派生一个新实验。',
    spans:['继续当前评测，','另外基于之前的训练派生一个新实验。'],
    currentId:'evaluation',visible:DOMAINS.training.tasks,
    definitions:DOMAINS.training.definitions.map(d=>d.definitionId),
    expected:['PASS_THROUGH','FOLLOW_CARD']
  }
})

export const ROUTER_ENTRIES = deepFreeze(['router-chat','task-chat'])

// Both chat entries build the same v1 Router input from one logical message.
export function routerInput(message,compiled){
  const {origin,messageId,currentId,visible,definitions,parts}=compiled
  return {
    v:1,messageId,origin,
    text:message.text,
    ...(currentId===undefined?{}:{currentId}),
    visible:visible.map(({id,revision,phase,allowedOps})=>({id,revision,phase,allowedOps:[...allowedOps]})),
    definitions:[...definitions],
    parts:parts.map(part=>structuredClone(part))
  }
}

// Generic journey assertion helper reused by Router Chat and Task Chat tests.
export function decisionsOf(plan){
  return plan.rows.map(row=>row.decision)
}
