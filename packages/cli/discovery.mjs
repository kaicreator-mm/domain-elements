// Static, closed catalog only. No dynamic import, evaluation or host resolution.
import catalog from './catalog.json' with {type:'json'}
import index from './index.json' with {type:'json'}
import {resolveEffects} from './effects.mjs'

const sync=new Map(catalog.entries.map(e=>[e.id,e]))
const rows=new Map(index.descriptors.map(d=>[d.id,d]))
function row(id){
  if(!rows.has(id))throw Object.assign(Error('UNKNOWN_ELEMENT'),{code:'UNKNOWN_ELEMENT'})
  return rows.get(id)
}
function signature(id){
  return Object.hasOwn(index.signatures,id)?index.signatures[id]:null
}
export function contract(id){
  const d=row(id)
  const s=signature(id)
  let usage
  if(d.use==='json-sync'){
    const {input,output,example,expected,avoid}=sync.get(id)
    usage={kind:'json-sync',input,output,example,expected,avoid}
    if(id==='ui.list.page')usage.constraints=[{when:'sort is nonempty',memberOf:'columns',code:'BAD_LIST'}]
  }else if(!s){
    usage={kind:'host-binding',skill:d.package+'/SKILL.md',requiresHost:true}
  }else usage={kind:'import',skill:d.package+'/SKILL.md'}
  return structuredClone({...d,entry:d.package+d.subpath.slice(1),signature:s,usage})
}
function collect(shape,tokens){
  tokens.push(shape.type)
  if(shape.name)tokens.push(shape.name)
  for(const child of shape.fields??[])collect(child,tokens)
  for(const child of shape.variants??[])collect(child,tokens)
}
// ICU tokenization works offline. Match literal intent words, never execute query text.
const segmenter=new Intl.Segmenter('zh',{granularity:'word'})
const stop=new Set('and or with this that how can the for from please create a an to using use in on is it what show me get 一个 如何 使用 帮我 需要 进行'.split(' '))
function terms(q){
  const parts=[...segmenter.segment(q)].filter(x=>x.isWordLike).map(x=>x.segment)
  if(parts.length<2)return []
  return [...new Set(parts.filter(x=>x.length>1&&!stop.has(x)))]
}
function legacyMatch(text,word){
  if(!/^[a-z0-9]+(?:\s+[a-z0-9]+)*$/.test(word))return text.includes(word)
  return new RegExp('(?:^|[^a-z0-9])'+word).test(text)
}
function relevance(words,primary,vocabulary,tokens){
  const groups=[primary,vocabulary,tokens].map(xs=>xs.map(x=>x.toLowerCase()))
  let hits=0,weight=0
  for(const word of words){
    const group=groups.findIndex((xs,i)=>xs.some(x=>i===1?legacyMatch(x,word):x.includes(word)))
    if(group<0)continue
    hits++
    weight+=3-group
  }
  return hits>=Math.ceil(words.length/2)&&hits>0?hits*1000+weight:0
}
export function discover(query=''){
  if(typeof query!=='string'||query.length>256)throw Object.assign(Error('INVALID_QUERY'),{code:'INVALID_QUERY'})
  const q=query.trim().toLowerCase()
  const matches=[],words=terms(q)
  for(const {id,use,inputs,outputs,aliases,symbol} of rows.values()){
    const s=signature(id)
    const legacy=sync.get(id)
    const summary=s?.summary??legacy?.summary??aliases[0]??symbol
    const methods=s?.result.methods??[]
    const primary=[id,symbol,...aliases,...inputs.map(x=>x.id),...outputs.map(x=>x.id),
      ...methods.flatMap(name=>[symbol+'.'+name,id+'.'+name])]
    if(!legacy)primary.push(summary)
    const vocabulary=legacy?[summary,...legacy.terms]:[]
    if(s?.prerequisites?.program)primary.push(s.prerequisites.program)
    if(s?.keywords)primary.push(...s.keywords)
    const tokens=[]
    if(s){
      for(const p of s.parameters)collect(p,tokens)
      collect(s.result,tokens)
      tokens.push(...methods)
      for(const call of [...Object.values(s.result.calls??{}),s.result.invoke,...Object.values(s.callbacks??{})]){
        if(!call)continue
        for(const param of call.parameters)collect(param,tokens)
        collect(call.result,tokens)
      }
    }
    const contains=v=>v.toLowerCase().includes(q)
    const vocabularyContains=v=>legacyMatch(v.toLowerCase(),q)
    // Exact-name matches stay primary. Legacy words need an ASCII boundary so
    // "table" does not match "Stable" while prefixes such as "read" still work.
    const rank=[!q||id.toLowerCase()===q,primary.some(v=>v.toLowerCase()===q),
      primary.some(contains),vocabulary.some(vocabularyContains),tokens.some(contains)].indexOf(true)
    const score=words.length?relevance(words,primary,vocabulary,tokens):0
    // Prefer a complete module name over incidental prefixes in sibling modules.
    const parts=id.split('.')
    const moduleMatch=parts.length===3&&parts[1]===(words.length===1?words[0]:q)
    if(rank>=0||score)matches.push({rank:rank<0?5:rank,score:score+Number(moduleMatch),item:{id,use,summary,inputs,outputs}})
  }
  return structuredClone(matches.sort((a,b)=>a.rank-b.rank||b.score-a.score).map(x=>x.item))
}

// Only reviewed result → argument bindings. No inference from field spelling,
// generic JS types, authority-bearing task receipts or equal method names.
const routes=[
  ['core.kv.memoryStorage','core.config.config','storage'],
  ['core.kv.sqliteStorage','core.config.config','storage'],
  ['core.record.sqliteRecords','core.search.sqliteSearch','records'],
  ['core.history.memory','core.storage.scopedHistory','storage'],
  ['core.history.sqlite','core.storage.scopedHistory','storage'],
  ['core.graph-store.memoryGraphStore','core.graph-store.graphService','transaction'],
  ['core.graph-store.sqliteGraphStore','core.graph-store.graphService','transaction'],
  ['core.graph-change.applyChanges','core.dag.analyzeDag','graph'],
  ['core.graph-change.applyChanges','core.dag.validateDag','graph'],
  ['core.graph.graphIndex','core.dag.analyzeDag','graph','graph'],
  ['core.dag.validateDag','ui.graph.layeredLayout','layers','layers'],
  ['core.task.structured','core.task.definition','options.implementation'],
  ['core.task.structured','core.task.processor','task'],
  ['ui.form.fieldRegistry','ui.form.mountFields','options.registry'],
  ['core.draft.draftController','ui.editor.mountDraftEditor','options.controller'],
  ['ui.registry','ui.task-dag.registerDagCard','registry'],
  ['file.read','core.document.documentBlocks','chunks'],
  ['file.read','core.dataset.importJsonl','chunks']
]
function route([from,to,path,project]){
  const a=row(from),b=row(to),s=signature(to)
  const [arg,field]=path.split('.')
  const position=s.parameters.findIndex(p=>p.name===arg)
  const param=s.parameters[position]
  const slot=field?param.fields.find(f=>f.name===field):param
  const source=project?signature(from).result.fields.find(f=>f.name===project).type:a.outputs[0].id
  if(!slot||source!==slot.type||a.outputs[0].revision!==1||b.inputs[0].revision!==1)
    throw Error('STALE_ROUTE')
  const runtime=['node','browser'].filter(rt=>[a,b].every(d=>d.runtime.includes('portable')||d.runtime.includes(rt)))
  if(!runtime.length)throw Error('NO_RUNTIME')
  const effects=new Set()
  const allow=[...new Set(index.descriptors.flatMap(d=>d.effects))]
  for(const rt of runtime)for(const root of [from,to]){
    const closure=resolveEffects(index.descriptors,root,{runtime:rt,allow})
    for(const e of closure.effects)effects.add(e)
  }
  const remaining=s.parameters.filter(p=>p.required&&p!==param).map(p=>p.name)
  if(field)for(const f of param.fields)if(f.required&&f!==slot)remaining.push(arg+'.'+f.name)
  return {from,to,project:project??null,path,position,type:source,revision:1,remaining,runtime,effects:[...effects]}
}
export function connect(from,to){
  row(from)
  if(to!==undefined)row(to)
  const candidates=routes.filter(([a,b])=>a===from&&(to===undefined||b===to)).map(route)
  return {advisory:true,candidates}
}
