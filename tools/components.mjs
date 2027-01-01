import {complete} from './signatures.mjs'
import {readFileSync} from 'node:fs'
import {HOST_SOURCES} from './packages.mjs'
export const legacy=[
    ['core.graph.graphIndex','core/graph','graphIndex','图索引与子图 / Graph DAG'],
    ['core.dag.analyzeDag','core/dag','analyzeDag','分层与环诊断 / Graph DAG'],
    ['core.dag.validateDag','core/dag','validateDag','无环校验 / Graph DAG'],
    ['core.task-dag.bindTask','core/task-dag','bindTask','任务实例绑定 / Graph DAG'],
    ['core.task-dag.selectionIndex','core/task-dag','selectionIndex','授权选择范围 / Graph DAG'],
    ['core.task-dag.projectTasks','core/task-dag','projectTasks','运行投影 / Graph DAG'],
    ['core.task-dag.runCursor','core/task-dag','runCursor','事件缺口 / Graph DAG'],
    ['core.graph-change.graphDiff','core/graph-change','graphDiff','影响与差异 / Graph DAG'],
    ['core.graph-change.applyChanges','core/graph-change','applyChanges','候选变更 / Graph DAG'],
    ['core.graph-store.memoryGraphStore','core/graph-store','memoryGraphStore','内存事务 / Graph DAG'],
    ['core.graph-store.sqliteGraphStore','core/graph-store','sqliteGraphStore','SQLite 事务 / Graph DAG'],
    ['core.graph-store.graphService','core/graph-store','graphService','提案与审核 / Graph DAG'],
    ['ui.graph.mountGraph','ui/graph','mountGraph','图与列表 / Graph DAG'],
    ['ui.graph.renderers','ui/graph','renderers','渲染扩展 / Graph DAG'],
    ['ui.graph.layeredLayout','ui/graph','layeredLayout','分层布局 / Graph DAG'],
    ['ui.graph-editor.draftJournal','ui/graph-editor','draftJournal','编辑历史 / Graph DAG'],
    ['ui.graph-editor.mountGraphEditor','ui/graph-editor','mountGraphEditor','图编辑器 / Graph DAG'],
    ['ui.task-dag.mountTaskDag','ui/task-dag','mountTaskDag','监控与详情 / Graph DAG'],
    ['ui.task-dag.mountReview','ui/task-dag','mountReview','差异审核 / Graph DAG'],
    ['ui.task-dag.registerDagCard','ui/task-dag','registerDagCard','历史图卡片 / Graph DAG'],
    ['ui.editor','ui/messages','mountEditor','独立文本编辑器 / Task Chat'],
    ['core.task.definition','core/task','defineTask','任务定义与实例 / Task Chat DAG'],
    ['core.history.memory','core/history','memoryHistory','内存消息存储 / Task Chat'],
    ['core.history.sqlite','core/history','sqliteHistory','SQLite 消息存储 / Task Chat'],
    ['ui.messages','ui/messages','mountMessages','IM 消息列表、输入与增量回执 / Task Chat'],
    ['ui.form','ui/messages','mountForm','独立表单与消息卡片 / Task Chat Form'],
    ['ui.registry','ui/messages','elementRegistry','组件渲染器，内置 Form、DAG 和 List / Task Chat'],
    ['ui.history','ui/messages','messageStore','按序去重与补读游标 / Task Chat'],
    ['core.task.structured','core/task','structuredTask','结构驱动任务 / Task Chat'],
    ['core.task.flow','core/task','flowTask','纯函数依赖组合 / Task data flow'],
    ['core.task.processor','core/task','taskProcessor','输入路由和候选建议 / Task Chat'],
    ['core.task.card','core/task','taskCard','任务字段投影与服务端绑定 / Task Chat'],
    ['core.task.submit','core/task','applySubmission','草案提交与回执重放 / Task Chat']
  ]

import {resolveEffects} from '../packages/cli/effects.mjs'
const additions=[
  ['core/fields','validateFields interactionReply'],
  ['core/draft','draftController'],
  ['core/storage','scopedHistory borrowedGraphStore'],
  ['ui/form','mountFields fieldRegistry'],
  ['ui/editor','mountDraftEditor'],
  ['ui/collection','collection mountCollection'],
  ['ui/lifecycle','controlledMount'],
  ['engineering/evaluation','sampleEvidence'],
  ['data/batch','distinctBatches'],
  ['exchange/transport','deliverArtifact'],
  ['agent/candidate','decodeCandidate mapOutcome'],
  ['core/router','planRoutes'],
  ['core/task-policy','guardTransition'],
  ['core/proposal','reduceProposal'],
  ['core/task-memory','planMemory'],
  ['core/task-template','validateTemplate'],
  ['data/task-view','assessData']
]
const pure=new Set(['core.fields.validateFields','core.fields.interactionReply',
  'ui.collection.collection','engineering.evaluation.sampleEvidence',
  'core.router.planRoutes','core.task-policy.guardTransition','core.proposal.reduceProposal',
  'core.task-memory.planMemory','core.task-template.validateTemplate','data.task-view.assessData'])
export function buildIndex(entries,versions){
  function descriptor(id,name,path,symbol,use,runtime,effects,role){
    return {descriptorVersion:1,id,contractVersion:'1',package:name,packageVersion:versions[name],
      subpath:path,symbol,role,use,runtime:[runtime],effects,inputs:[],outputs:[],requires:[],aliases:[]}
  }
  const descriptors=entries.map(e=>({
    ...descriptor(e.id,e.package,'.',e.symbol,'json-sync','node',[],'function'),
    inputs:[{id:e.inputContract,revision:1}],outputs:[{id:e.outputContract,revision:1}]
  }))
  const rows=[...legacy,...additions.flatMap(([path,names])=>names.split(' ').map(n=>[path.replace('/','.')+'.'+n,path,n]))]
  for(const [id,path,symbol] of rows){
    const [pkg,sub]=path.split('/')
    const mount=symbol.startsWith('mount')||['controlledMount','registerDagCard'].includes(symbol)
    const storage=['storage','graph-store','history'].includes(sub)&&pkg==='core'
    const transport=pkg==='exchange'
    const runtime=mount||symbol==='elementRegistry'?'browser':transport||storage?'node':'portable'
    const effects=pure.has(id)?[]:transport?['storage','network','process','host-callback']:storage?['storage','host-callback']:
      mount||symbol==='elementRegistry'?['dom','host-callback']:['host-callback']
    const d=descriptor(id,'@kaicreator/de-'+pkg,'./'+sub,symbol,transport?'host-only':mount?'mount':'factory',
      runtime,effects,transport?'adapter':storage?'store':mount?'component':'function')
    if(symbol==='mountTaskDag')d.requires.push({id:'ui.graph.mountGraph',version:'1',optional:false})
    if(symbol==='registerDagCard')d.requires.push({id:'ui.registry',version:'1',optional:false})
    descriptors.push(d)
  }
  const core='@kaicreator/de-core'
  descriptors.push(descriptor('core.fields.validateSchema',core,'./fields','validateSchema','factory','portable',[],'function'))
  for(const [symbol,runtime] of [['memoryStorage','portable'],['sqliteStorage','node']]){
    descriptors.push(descriptor('core.kv.'+symbol,core,'./kv',symbol,'factory',runtime,['storage','host-callback'],'store'))
  }
  descriptors.push(
    descriptor('core.record.sqliteRecords',core,'./record','sqliteRecords','factory','node',['storage','host-callback'],'store'),
    descriptor('core.config.config',core,'./config','config','factory','portable',['storage','host-callback'],'store'),
    descriptor('ui.progress.mountProgress','@kaicreator/de-ui','./progress','mountProgress','mount','browser',['dom','host-callback'],'component')
  )
  descriptors.push(
    descriptor('core.localization.localization',core,'./localization','localization','factory','portable',['host-callback'],'function'),
    descriptor('core.search.sqliteSearch',core,'./search','sqliteSearch','factory','node',['storage','host-callback'],'store'),
    descriptor('core.document.documentBlocks',core,'./document','documentBlocks','factory','portable',['host-callback'],'function')
  )
  descriptors.push(
    descriptor('agent.model.generate','@kaicreator/de-agent','./model','generate','host-only','node',['model','network','host-callback'],'adapter'),
    descriptor('core.dataset.importJsonl',core,'./dataset','importJsonl','host-only','node',['storage','host-callback'],'adapter'),
    descriptor('core.media.probeMedia',core,'./media','probeMedia','host-only','node',['storage','process','network','host-callback'],'adapter')
  )
  for(const {directory,package:name} of HOST_SOURCES){
    const load=file=>JSON.parse(readFileSync(new URL('../packages/'+directory+'/'+file,import.meta.url),'utf8'))
    const pkg=load('package.json')
    if(pkg.name!==name)throw Error('PACKAGE')
    for(const {id,symbol,input,output,aliases} of load('elements.json')){
      const prefix=directory==='net'?'net.http':directory
      if(id!==prefix+'.'+symbol||!input||!output)throw Error('HOST_CONTRACT')
      const effects=directory==='net'?['network','host-callback']:
        directory==='artifact'&&['inspect','resolve'].includes(symbol)?['host-callback']:
        ['storage','network','process','host-callback']
      const d=descriptor(id,name,'.',symbol,'host-only','node',effects,'adapter')
      d.packageVersion=pkg.version
      d.inputs=[{id:directory+'-'+input,revision:1}]
      d.outputs=[{id:directory+'-'+output,revision:1}]
      d.aliases=aliases
      descriptors.push(d)
    }
  }
  for(const d of descriptors){
    if(!d.packageVersion)throw Error('PACKAGE')
    resolveEffects(descriptors,d.id,{runtime:d.runtime[0]==='browser'?'browser':'node',
      allow:['dom','host-callback','storage','network','process','model']})
  }
  return {legacy,descriptors,signatures:complete(descriptors)}
}
