import {isDeepStrictEqual} from 'node:util'
import catalog from './catalog.json' with {type:'json'}
import {bindings} from './bindings.mjs'
import {assertContract,CONTRACTS} from './contracts.mjs'
const records = new Map(catalog.entries.map(e=>[e.id,e]))
export function reject(code) { throw Object.assign(new Error(code),{code}) }
export function describe(id) {
  if(!records.has(id) || !bindings.has(id)) reject('UNKNOWN_ELEMENT')
  return structuredClone(records.get(id))
}
const tokens = s => s.toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? []
// Namespace tokens of composite ids are structural, not capability vocabulary.
const STOP = new Set(['data','text'])
// Bilingual lexical intent guards. Manifest avoid text is English-only, so ranking
// cannot see bilingual intent mismatch; these exact-match cues keep documented
// unsupported intents from wrong recommendations. Semantic intents match no
// element at all (whole dedup family suppressed); corpus intents suppress only
// the text row dedup, because data.pairs.dedup is the right answer there.
// Pure string matching, no model.
const PAIR_CUE = /parallel|paired|pairs|corpus|bilingual|平行|语料|配对|句对|中缅|翻译数据/u
const DEDUP_CUE = /dedup|duplicat|去重|重复/u
const MISSELECT_CUES = [
  [/semantic|fuzzy|similarity|相似|语义|模糊|近似/u, ['data.text.dedup','data.pairs.dedup']],
  [PAIR_CUE, ['data.text.dedup']]
]
export function search(query,options = {}) {
  if(typeof query!=='string'||!query.trim()||query.length>512) reject('INVALID_QUERY')
  const inputContract=typeof options==='string' ? options : options?.inputContract
  if(inputContract!==undefined && !CONTRACTS[inputContract]) reject('UNKNOWN_CONTRACT')
  const q=query.toLowerCase().trim()
  const exactId=records.has(q) ? q : null
  const pairIntent=PAIR_CUE.test(q)
  const genericDedup=DEDUP_CUE.test(q) && !pairIntent
  const words=new Set(tokens(q).filter(w=>!STOP.has(w)))
  const blocked=new Set()
  for(const [pattern,ids] of MISSELECT_CUES)
    if(pattern.test(q)) for(const id of ids) blocked.add(id)
  return catalog.entries.map(({id,summary,terms,avoid,capabilities,inputContract:entryInput,outputContract})=>{
    if(inputContract && entryInput!==inputContract) return {id,summary,avoid,score:0}
    const tags=new Map()
    const add=(tag,src)=>{
      if(STOP.has(tag)) return
      if(!tags.has(tag)) tags.set(tag,new Set())
      tags.get(tag).add(src)
    }
    for(const tag of tokens(id)) add(tag,'id')
    for(const tag of tokens(summary)) add(tag,'summary')
    for(const tag of terms) add(tag,'terms')
    for(const tag of capabilities ?? []) add(tag,'capabilities')
    // Generic schema fragments such as "lines" and "v1" are not task intent;
    // domain-specific contract words remain searchable.
    for(const tag of tokens(entryInput).filter(tag=>!['v1','lines'].includes(tag))) add(tag,'contract')
    for(const tag of tokens(outputContract ?? entryInput).filter(tag=>!['v1','lines'].includes(tag))) add(tag,'contract')
    let score=id===q?1000:0
    const matched=[]
    for(const [tag,src] of tags)
      if(words.has(tag) || (/\p{Script=Han}/u.test(tag) && q.includes(tag)))
        matched.push({tag,curated:src.has('id')||src.has('terms')||src.has('capabilities')||src.has('contract')})
    if(score<1000) {
      // A lone match from free summary prose is not evidence of intent.
      if(matched.length===1 && !matched[0].curated) matched.length=0
      for(const {tag} of matched) score+=tag.length
      // Data-shape evidence is explicit: pair cues select the pair element even
      // when its vocabulary is absent; shape-free dedup prefers text rows.
      if(pairIntent && DEDUP_CUE.test(q) && id==='data.pairs.dedup') score+=10
      if(genericDedup && id==='data.text.dedup' && score>0) score+=10
    }
    return {id,summary,avoid,score}
  }).filter(e=>e.score && !blocked.has(e.id) && (!exactId || e.id===exactId))
    .sort((a,b)=>b.score-a.score || (a.id<b.id?-1:1))
    .slice(0,5)
}
export function plan(ids) {
  if(!Array.isArray(ids)||!ids.length||ids.length>12) reject('INVALID_PIPELINE')
  const steps=ids.map(describe)
  for(let i=1;i<steps.length;i++)
    if(steps[i-1].outputContract!==steps[i].inputContract) reject('INCOMPATIBLE_CONTRACT')
  return steps.map(({id,package:pkg,version,symbol,contract,inputContract,outputContract})=>
    ({id,package:pkg,version,symbol,contract,inputContract,outputContract}))
}
export function run(ids,input) {
  const steps=plan(ids)
  let value=input
  for(const {id,inputContract,outputContract} of steps) {
    assertContract(inputContract,value,'input')
    value=bindings.get(id)(value)
    assertContract(outputContract,value,'output')
  }
  return value
}
export function verify() {
  return catalog.entries.map(({id,example,expected})=>{
    if(!isDeepStrictEqual(run([id], example), expected)) reject('EXAMPLE_FAILED')
    return id
  })
}

// Browser components and composable factories are not serializable de run functions.
// Describe only; never import or evaluate an entry supplied by a caller.
export function components(query=''){
  if(typeof query!=='string'||query.length>256)reject('INVALID_QUERY')
  const records=[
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
  return records.filter(row=>row.join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .map(([id,path,symbol,summary])=>({id,entry:'@kaicreator/de-'+path,symbol,summary}))
}
