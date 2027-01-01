// Declarative Task Factory template validator for R14.
// Templates contain data only: no functions, paths, credentials or commands.
// The validator never publishes, executes, or imports a template-selected
// capability. Catalog and bindings are static declarations supplied by Host.
import {createHash} from 'node:crypto'
import {validateSchema} from './fields.mjs'
import {validateDag} from './dag.mjs'
import {isForbiddenInheritKey} from './proposal.mjs'
import {
  templateStates,templateTransitions,PHASES,TERMINAL,KNOWN_PHASE_TRANSITIONS
} from './task-policy.mjs'

const MAX_TEMPLATE_SIZE=262144
const MAX_RETRIES=100
const LAYERS=new Set(['working','episodic','daily','task','semantic','user','experience'])
const REF_KINDS=new Set(['follow','start','new'])
const GAP_ACTIONS=new Set(['wait','manual','collect','verify','refresh','propose','ignore','none'])
const GUARD_TYPES=new Set(['allow','deny','requiresEvidence','prerequisites','boundReceipt','allPrerequisites'])
const VISIBILITIES=new Set(['private','shared','contact'])
const DANGEROUS_KEYS=new Set([
  'command','cmd','argv','executable','shell','script','scripts','entry','entrypoint',
  'path','filePath','module','import','require','url','endpoint','token','secret',
  'credential','credentials','password','apiKey','api_key','authorization'
])
const AUTOMATED_EVENTS=new Set(['retry','timeout','recoverableError','blocked','dispatchAcknowledged'])

function fail(code){throw Object.assign(new TypeError(code),{code})}
const id=value=>typeof value==='string'&&value.trim().length>0&&value.length<=256&&
  !['__proto__','prototype','constructor'].includes(value)
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.getPrototypeOf(value)===Object.prototype
const versionish=value=>(typeof value==='string'&&value.trim().length>0&&value.length<=256)||
  (Number.isSafeInteger(value)&&value>=0)
const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value))

function stableCanonical(value){
  if(Array.isArray(value))return '['+value.map(stableCanonical).join(',')+']'
  if(record(value))return '{'+Object.keys(value).sort().map(key=>
    JSON.stringify(key)+':'+stableCanonical(value[key])).join(',')+'}'
  if(typeof value==='string'||typeof value==='boolean'||value===null)return JSON.stringify(value)
  if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value)
  fail('SHAPE')
}

export function templateDigest(template){
  if(!record(template))fail('SHAPE')
  const content={}
  for(const key of Object.keys(template).sort())if(key!=='digest')content[key]=template[key]
  let encoded
  try{encoded=stableCanonical(content)}catch{fail('SHAPE')}
  if(encoded.length>MAX_TEMPLATE_SIZE)fail('LIMIT')
  return createHash('sha256').update(encoded).digest('hex')
}

function joinPath(base,key){return base?base+'.'+key:key}

function scanTemplate(value,path,issues,{inProperties=false}={}){
  if(typeof value==='function'){issues.push({path,code:'EXECUTABLE'});return}
  if(value===undefined||typeof value==='symbol'||typeof value==='bigint')fail('SHAPE')
  if(value===null||typeof value==='string'||typeof value==='boolean')return
  if(typeof value==='number'){if(!Number.isFinite(value))fail('SHAPE');return}
  if(Array.isArray(value)){
    value.forEach((item,index)=>scanTemplate(item,joinPath(path,String(index)),issues,{}))
    return
  }
  if(!record(value))fail('SHAPE')
  for(const [key,child] of Object.entries(value)){
    const childPath=joinPath(path,key)
    if(!inProperties&&DANGEROUS_KEYS.has(key))issues.push({path:childPath,code:'FORBIDDEN_FIELD'})
    scanTemplate(child,childPath,issues,{inProperties:key==='properties'})
  }
}

function normalizeCatalogEntries(raw){
  const entries=[]
  const push=(value,key)=>{
    if(!record(value))fail('SHAPE')
    const entry={...value}
    if(!id(entry.id)){
      if(key&&id(key))entry.id=key
      else fail('SHAPE')
    }
    entries.push(entry)
  }
  if(raw===undefined||raw===null)return entries
  if(Array.isArray(raw))raw.forEach((value,index)=>push(value,String(index)))
  else if(raw instanceof Map)for(const [key,value] of raw)push(value,key)
  else if(record(raw))for(const [key,value] of Object.entries(raw))push(value,key)
  else fail('SHAPE')
  return entries
}
function normalizeBindings(raw){
  const map=new Map()
  const push=(value,key)=>{
    if(!record(value))fail('SHAPE')
    const entry={...value}
    if(!id(entry.id)){
      if(key&&id(key))entry.id=key
      else fail('SHAPE')
    }
    map.set(entry.id,entry)
  }
  if(raw===undefined||raw===null)return map
  if(Array.isArray(raw))raw.forEach((value,index)=>push(value,String(index)))
  else if(raw instanceof Map)for(const [key,value] of raw)push(value,key)
  else if(record(raw))for(const [key,value] of Object.entries(raw))push(value,key)
  else fail('SHAPE')
  return map
}
function entryVersions(entry){
  if(Array.isArray(entry.versions))return entry.versions.map(value=>String(value))
  if(entry.version!==undefined)return [String(entry.version)]
  if(entry.packageVersion!==undefined)return [String(entry.packageVersion)]
  return []
}
function catalogMatches(entries,ref){
  return entries.filter(entry=>entry.id===ref.id&&
    (ref.version===undefined||entryVersions(entry).includes(String(ref.version))))
}

function parseRefEntry(raw,path,issues){
  if(typeof raw==='string'){
    if(!id(raw)){issues.push({path,code:'REF'});return null}
    return {id:raw,version:undefined,optional:false}
  }
  if(record(raw)){
    if(!id(raw.id)||(raw.version!==undefined&&!versionish(raw.version))||
      (raw.optional!==undefined&&typeof raw.optional!=='boolean')){
      issues.push({path,code:'REF'});return null
    }
    return {...raw,version:raw.version,optional:raw.optional===true}
  }
  issues.push({path,code:'REF'})
  return null
}

function parseContractRef(value){
  if(typeof value==='string'){
    if(!id(value))return null
    const at=value.lastIndexOf('@')
    if(at>0&&at<value.length-1)return {id:value.slice(0,at),version:value.slice(at+1)}
    return {id:value,version:undefined}
  }
  if(record(value)){
    const contractId=value.id??value.contractId
    if(!id(contractId)||(value.version!==undefined&&!versionish(value.version)))return null
    return {id:contractId,version:value.version}
  }
  return null
}

function validateGuardDefinition(value,path,issues){
  if(typeof value==='boolean')return
  if(!record(value)||!GUARD_TYPES.has(value.type)){
    issues.push({path,code:'GUARD'});return
  }
  const refs=value.refs??value.evidence??value.requiredEvidence??value.required
  if(refs!==undefined&&(!Array.isArray(refs)||refs.some(ref=>typeof ref!=='string'||!ref.trim())))
    issues.push({path,code:'GUARD'})
}

function matchesIntent(intent,text){
  if(!record(intent)||!Array.isArray(intent.terms))return false
  const negative=intent.negativeTerms??[]
  if(negative.some(term=>text.includes(term)))return false
  return intent.terms.some(term=>typeof term==='string'&&term&&text.includes(term))
}
function intentIsClarify(intentObject,ambiguity){
  const value=ambiguity??intentObject?.ambiguity
  if(value==='clarify')return true
  return record(value)&&value.policy==='clarify'
}
function siblingPositiveExamples(sibling){
  return sibling.examples?.positive??sibling.intent?.examples?.positive??
    sibling.positiveExamples??[]
}
function siblingMatches(sibling,text){
  if(record(sibling.intent)&&Array.isArray(sibling.intent.terms)&&sibling.intent.terms.length)
    return matchesIntent(sibling.intent,text)
  return siblingPositiveExamples(sibling).includes(text)
}
function parseExamples(template,issues){
  const source=template.examples??template.intent?.examples
  const positive=source?.positive
  const negative=source?.negative
  if(!record(source)||!Array.isArray(positive)||!positive.length||
    positive.some(value=>typeof value!=='string'||!value.trim())){
    issues.push({path:template.examples?'examples.positive':'intent.examples.positive',code:'EXAMPLES'})
  }
  if(!record(source)||!Array.isArray(negative)||!negative.length||
    negative.some(value=>typeof value!=='string'||!value.trim())){
    issues.push({path:template.examples?'examples.negative':'intent.examples.negative',code:'EXAMPLES'})
  }
  const repeat=source?.repeat
  if(repeat!==undefined&&(!Array.isArray(repeat)||
    repeat.some(value=>typeof value!=='string'||!value.trim())))
    issues.push({path:'examples.repeat',code:'EXAMPLES'})
  return {
    positive:Array.isArray(positive)?positive:[],
    negative:Array.isArray(negative)?negative:[],
    repeat:Array.isArray(repeat)?repeat:[]
  }
}

function validateGraph(graph,issues){
  if(!record(graph)){issues.push({path:'graph',code:'GRAPH'});return}
  if(graph.schema==='graph.v1'){
    try{validateDag(structuredClone(graph))}
    catch(error){issues.push({path:'graph',code:error?.code==='CYCLE'?'GRAPH_CYCLE':'GRAPH'})}
    return
  }
  if(!Array.isArray(graph.nodes)||!graph.nodes.length){
    issues.push({path:'graph',code:'GRAPH'});return
  }
  const nodes=new Map()
  for(const [index,raw] of graph.nodes.entries()){
    const path=`graph.nodes[${index}]`
    const nodeId=typeof raw==='string'?raw:record(raw)?raw.id:null
    if(!id(nodeId)||nodes.has(nodeId)){issues.push({path,code:'GRAPH_NODE'});continue}
    const deps=typeof raw==='string'?[]:
      raw.dependsOn??raw.needs??raw.parents??raw.dependencies??[]
    if(!Array.isArray(deps)||deps.some(dep=>!id(dep)))
      issues.push({path,code:'GRAPH_NODE'})
    nodes.set(nodeId,Array.isArray(deps)?deps.filter(dep=>id(dep)):[])
  }
  if(Array.isArray(graph.edges)){
    for(const [index,edge] of graph.edges.entries()){
      const from=edge?.from?.node??edge?.from,to=edge?.to?.node??edge?.to
      if(!record(edge)||!id(from)||!id(to)||!nodes.has(from)||!nodes.has(to)){
        issues.push({path:`graph.edges[${index}]`,code:'GRAPH_DANGLING'});continue
      }
      nodes.get(to).push(from)
    }
  }else if(graph.edges!==undefined)issues.push({path:'graph.edges',code:'GRAPH'})
  for(const [nodeId,deps] of nodes){
    for(const dep of deps)if(!nodes.has(dep))
      issues.push({path:`graph.nodes.${nodeId}`,code:'GRAPH_DANGLING'})
  }
  const color=new Map(),cyclic=new Set()
  const visit=node=>{
    if(color.get(node)===1){cyclic.add(node);return true}
    if(color.get(node)===2)return cyclic.has(node)
    color.set(node,1)
    let cycle=false
    for(const dep of nodes.get(node)??[])if(visit(dep))cycle=true
    color.set(node,2)
    if(cycle)cyclic.add(node)
    return cycle
  }
  for(const nodeId of nodes.keys())visit(nodeId)
  if(cyclic.size)issues.push({path:'graph',code:'GRAPH_CYCLE'})
}

function validateStatesAndTransitions(template,issues){
  let states=null,transitions=null
  try{states=templateStates(template)}
  catch{issues.push({path:'states',code:'STATES'});return}
  try{transitions=templateTransitions(template)}
  catch{issues.push({path:'transitions',code:'TRANSITIONS'});return}
  if(!id(template.initial)||!states.has(template.initial)){
    issues.push({path:'initial',code:'INITIAL'});return
  }
  if(states.get(template.initial)!=='active')
    issues.push({path:'initial',code:'INITIAL'})
  const declaredNames=new Set()
  const addName=value=>{
    if(!id(value)||!states.has(value)){issues.push({path:'states',code:'STATES'});return}
    declaredNames.add(value)
  }
  if(template.states===undefined){
    // Only states actually referenced by initial/transitions are declared.
  }else if(Array.isArray(template.states)){
    for(const entry of template.states){
      if(typeof entry==='string')addName(entry)
      else if(record(entry)&&typeof entry.name==='string')addName(entry.name)
      else issues.push({path:'states',code:'STATES'})
    }
  }else if(record(template.states)){
    for(const name of Object.keys(template.states))addName(name)
  }else{issues.push({path:'states',code:'STATES'});return}
  addName(template.initial)
  for(const transition of transitions){
    if(transition.from!=='*')addName(transition.from)
    addName(transition.to)
  }
  const seen=new Set()
  const edges=new Map([...declaredNames].map(name=>[name,new Set()]))
  const phaseTransitions=new Map()
  const addEdge=(from,to)=>edges.get(from)?.add(to)
  for(const [index,transition] of transitions.entries()){
    const path=`transitions[${index}]`
    const key=`${transition.from}:${transition.kind}`
    if(seen.has(key))issues.push({path,code:'TRANSITION_DUPLICATE'})
    seen.add(key)
    if(transition.from!=='*'&&!states.has(transition.from)){issues.push({path,code:'TRANSITION'})}
    if(!states.has(transition.to)){issues.push({path,code:'TRANSITION'})}
    const fromPhase=transition.from==='*'?null:states.get(transition.from)
    const toPhase=states.get(transition.to)
    if(fromPhase&&TERMINAL.has(fromPhase))issues.push({path,code:'TERMINAL_WRITE'})
    if(toPhase&&TERMINAL.has(toPhase)&&!['finish','cancel'].includes(transition.kind))
      issues.push({path,code:'PHASE'})
    if(transition.kind==='cancel'){
      if(toPhase!=='cancelled')issues.push({path,code:'PHASE'})
    }else if(transition.kind==='edit'){
      if(transition.from==='*'||fromPhase!==toPhase||TERMINAL.has(toPhase))
        issues.push({path,code:'PHASE'})
    }else if(transition.kind==='retry'){
      if(transition.from==='*'||fromPhase!=='failedRecoverable'||toPhase!=='active')
        issues.push({path,code:'PHASE'})
    }else if(KNOWN_PHASE_TRANSITIONS.has(transition.kind)){
      if(transition.kind==='timeout'){
        const waiting=['waitingUser','waitingExternal','waitingPrerequisite']
        if(transition.from==='*'||!waiting.includes(fromPhase)||toPhase!=='failedRecoverable')
          issues.push({path,code:'PHASE'})
      }else{
        const pair=KNOWN_PHASE_TRANSITIONS.get(transition.kind)
        if(transition.from==='*'||fromPhase!==pair[0]||toPhase!==pair[1])
          issues.push({path,code:'PHASE'})
      }
    }else{
      if(transition.from==='*'||fromPhase!==toPhase||TERMINAL.has(toPhase))
        issues.push({path,code:'PHASE'})
    }
    if(transition.guard!==undefined){
      if(typeof transition.guard==='string'){
        if(!record(template.guards)||!Object.hasOwn(template.guards,transition.guard))
          issues.push({path:path+'.guard',code:'UNKNOWN_GUARD'})
      }else if(typeof transition.guard!=='boolean'){
        validateGuardDefinition(transition.guard,path+'.guard',issues)
      }
    }
    const froms=transition.from==='*'
      ?[...declaredNames].filter(name=>!TERMINAL.has(states.get(name)))
      :[transition.from]
    for(const from of froms){
      if(edges.has(from))addEdge(from,transition.to)
      const list=phaseTransitions.get(from)??[]
      list.push(transition)
      phaseTransitions.set(from,list)
    }
  }
  // Reachability from the unique initial state.
  const reachable=new Set([template.initial])
  const queue=[template.initial]
  while(queue.length){
    const current=queue.shift()
    for(const next of edges.get(current)??[]){
      if(!reachable.has(next)){reachable.add(next);queue.push(next)}
    }
  }
  for(const name of declaredNames){
    if(!reachable.has(name))issues.push({path:`states.${name}`,code:'UNREACHABLE'})
  }
  // Every state must be able to reach a terminal phase.
  const terminalNames=[...declaredNames].filter(name=>TERMINAL.has(states.get(name)))
  if(!terminalNames.length)issues.push({path:'states',code:'NO_TERMINAL'})
  const reverse=new Map([...declaredNames].map(name=>[name,new Set()]))
  for(const [from,targets] of edges)for(const to of targets)reverse.get(to)?.add(from)
  const canTerminate=new Set(terminalNames)
  const reverseQueue=[...terminalNames]
  while(reverseQueue.length){
    const current=reverseQueue.shift()
    for(const prev of reverse.get(current)??[]){
      if(!canTerminate.has(prev)){canTerminate.add(prev);reverseQueue.push(prev)}
    }
  }
  for(const name of declaredNames){
    if(!canTerminate.has(name))issues.push({path:`states.${name}`,code:'NO_TERMINAL_PATH'})
  }
  // Waiting states need their exit event and an explicit timeout transition.
  const requiredExit={waitingUser:'userConfirmed',waitingExternal:'externalReceipt',
    waitingPrerequisite:'prerequisitesSatisfied'}
  for(const name of declaredNames){
    const phase=states.get(name)
    if(!['waitingUser','waitingExternal','waitingPrerequisite'].includes(phase))continue
    const outgoing=phaseTransitions.get(name)??[]
    const exit=outgoing.some(transition=>transition.kind===requiredExit[phase]&&
      states.get(transition.to)==='active')
    if(!exit)issues.push({path:`states.${name}`,code:'WAITING_EXIT'})
    const timeout=outgoing.some(transition=>transition.kind==='timeout'&&
      states.get(transition.to)==='failedRecoverable')
    if(!timeout)issues.push({path:`states.${name}`,code:'WAITING_TIMEOUT'})
  }
  // Completion evidence and finish transition.
  const completion=template.completion
  let evidence=null
  if(Array.isArray(completion))evidence=completion
  else if(record(completion)){
    evidence=completion.requiredEvidence??completion.evidence??completion.required??completion.refs
  }
  if(!Array.isArray(evidence)||!evidence.length||evidence.some(value=>
    typeof value!=='string'||!value.trim()))
    issues.push({path:'completion',code:'COMPLETION'})
  const hasFinish=transitions.some(transition=>transition.kind==='finish'&&
    states.get(transition.from)==='active'&&states.get(transition.to)==='completed')
  if(!hasFinish)issues.push({path:'completion',code:'COMPLETION'})
  // Retry and automated loops must be bounded.
  const retryTransitions=transitions.filter(transition=>transition.kind==='retry')
  const recovery=template.recovery
  const policy=recovery?.retry??recovery?.retryPolicy??template.retry
  let boundedRetry=false
  if(retryTransitions.length||policy!==undefined){
    if(!record(policy)){
      issues.push({path:'recovery.retry',code:'RETRY_BOUND'})
    }else{
      const maxAttempts=policy.maxAttempts??policy.limit
      const maxRetries=policy.maxRetries
      const validAttempts=maxAttempts!==undefined&&Number.isSafeInteger(maxAttempts)&&
        maxAttempts>=1&&maxAttempts<=MAX_RETRIES
      const validRetries=maxRetries!==undefined&&Number.isSafeInteger(maxRetries)&&
        maxRetries>=0&&maxRetries<=MAX_RETRIES
      if(maxAttempts===undefined&&maxRetries===undefined)
        issues.push({path:'recovery.retry',code:'RETRY_BOUND'})
      else if(maxAttempts!==undefined&&!validAttempts)
        issues.push({path:'recovery.retry',code:'RETRY_BOUND'})
      else if(maxRetries!==undefined&&!validRetries)
        issues.push({path:'recovery.retry',code:'RETRY_BOUND'})
      else boundedRetry=true
      for(const [index,transition] of transitions.entries()){
        if(transition.maxAttempts!==undefined&&(!Number.isSafeInteger(transition.maxAttempts)||
          transition.maxAttempts<1||transition.maxAttempts>MAX_RETRIES))
          issues.push({path:`transitions[${index}]`,code:'RETRY_BOUND'})
      }
    }
  }
  const autoEdges=new Map([...declaredNames].map(name=>[name,new Set()]))
  for(const transition of transitions){
    if(!AUTOMATED_EVENTS.has(transition.kind))continue
    const froms=transition.from==='*'
      ?[...declaredNames].filter(name=>!TERMINAL.has(states.get(name)))
      :[transition.from]
    for(const from of froms)autoEdges.get(from)?.add(transition.to)
  }
  const autoColor=new Map()
  const autoCycle=node=>{
    if(autoColor.get(node)===1)return true
    if(autoColor.get(node)===2)return false
    autoColor.set(node,1)
    let found=false
    for(const next of autoEdges.get(node)??[])if(autoCycle(next))found=true
    autoColor.set(node,2)
    return found
  }
  let hasAutoCycle=false
  for(const name of autoEdges.keys())if(autoCycle(name))hasAutoCycle=true
  if(hasAutoCycle&&!(boundedRetry&&retryTransitions.length))
    issues.push({path:'transitions',code:'UNBOUNDED_LOOP'})
  // Editable phases declaration.
  if(template.editablePhases!==undefined){
    if(!Array.isArray(template.editablePhases)||
      template.editablePhases.some(value=>!id(value)||!states.has(value)))
      issues.push({path:'editablePhases',code:'EDITABLE'})
    else for(const name of template.editablePhases){
      if(TERMINAL.has(states.get(name)))issues.push({path:'editablePhases',code:'EDITABLE'})
    }
  }
  // Guards table.
  if(template.guards!==undefined){
    if(!record(template.guards))issues.push({path:'guards',code:'GUARD'})
    else for(const [name,guard] of Object.entries(template.guards))
      validateGuardDefinition(guard,`guards.${name}`,issues)
  }
}

export function validateTemplate(args){
  if(!record(args))fail('SHAPE')
  const {template,catalog,bindings,fixtures}=args
  if(!record(template)||!record(fixtures??{})&&fixtures!==undefined)fail('SHAPE')
  if(fixtures!==undefined&&!record(fixtures))fail('SHAPE')
  const issues=[]
  const issue=(path,code)=>issues.push({path,code})
  scanTemplate(template,'',issues)
  if(!issues.some(item=>item.code==='EXECUTABLE')){
    const encoded=stableCanonical(template)
    if(encoded.length>MAX_TEMPLATE_SIZE)throw Object.assign(new TypeError('LIMIT'),{code:'LIMIT'})
  }
  const catalogEntries=normalizeCatalogEntries(catalog)
  const bindingMap=normalizeBindings(bindings)
  const requiredRefs=[]
  const addRequired=(kind,ref)=>{
    requiredRefs.push({kind,id:ref.id,version:ref.version??null,optional:ref.optional})
  }

  // Identity, version and intent.
  if(!id(template.definitionId))issue('definitionId','DEFINITION')
  if(!id(template.version))issue('version','VERSION')
  const intent=template.intent
  if(!record(intent))issue('intent','INTENT')
  else{
    if(!Array.isArray(intent.terms)||!intent.terms.length||
      intent.terms.some(term=>typeof term!=='string'||!term.trim())||
      new Set(intent.terms).size!==intent.terms.length)issue('intent.terms','INTENT')
    if(intent.negativeTerms!==undefined&&(!Array.isArray(intent.negativeTerms)||
      intent.negativeTerms.some(term=>typeof term!=='string'||!term.trim())))
      issue('intent.negativeTerms','INTENT')
  }
  const examples=parseExamples(template,issues)
  if(record(intent)){
    for(const [index,text] of examples.positive.entries()){
      if(!matchesIntent(intent,text))issue(`examples.positive[${index}]`,'EXAMPLE_MATCH')
    }
    for(const [index,text] of examples.negative.entries()){
      if(matchesIntent(intent,text))issue(`examples.negative[${index}]`,'EXAMPLE_NEGATIVE')
    }
    for(const [index,text] of examples.repeat.entries()){
      if(!matchesIntent(intent,text))issue(`examples.repeat[${index}]`,'REPEAT_EXAMPLE')
    }
  }
  // Reuse and ambiguity policy.
  const reuse=template.reuseRule
  if(!record(reuse)&&typeof reuse!=='string')issue('reuseRule','REUSE_RULE')
  else{
    const reuseObject=typeof reuse==='string'?{mode:reuse}:reuse
    if(!REF_KINDS.has(reuseObject.mode))issue('reuseRule.mode','REUSE_RULE')
    if(reuseObject.allowedFields!==undefined){
      if(!Array.isArray(reuseObject.allowedFields)||
        reuseObject.allowedFields.some(field=>!id(field)))
        issue('reuseRule.allowedFields','REUSE_RULE')
      else for(const field of reuseObject.allowedFields){
        if(isForbiddenInheritKey(field))issue('reuseRule.allowedFields','INHERIT_FORBIDDEN')
      }
    }
    if(reuseObject.requireConfirm!==undefined&&typeof reuseObject.requireConfirm!=='boolean')
      issue('reuseRule.requireConfirm','REUSE_RULE')
  }
  const ambiguity=template.ambiguity??intent?.ambiguity
  if(ambiguity===undefined||
    (typeof ambiguity!=='string'&&!record(ambiguity))||
    (typeof ambiguity==='string'&&!ambiguity.trim())||
    (record(ambiguity)&&(!id(ambiguity.policy))))
    issue('ambiguity','AMBIGUITY')

  // Schema, card, prefill, inherit, actor and participants.
  let properties={}
  if(!record(template.schema)||template.schema.type!=='object'||
    !record(template.schema.properties)){
    issue('schema','SCHEMA')
  }else{
    try{validateSchema(template.schema,{})}catch{issue('schema','SCHEMA')}
    properties=template.schema.properties
  }
  const card=template.card
  if(!record(card)){
    issue('card','CARD')
  }else{
    if(typeof card.title!=='string'||!card.title.trim())issue('card.title','CARD')
    if(card.version===undefined||String(card.version)!==String(template.version))
      issue('card.version','CARD_VERSION')
    if(!Array.isArray(card.fields)||!card.fields.length)issue('card.fields','CARD')
    else for(const [index,field] of card.fields.entries()){
      const name=typeof field==='string'?field:record(field)?field.name:null
      if(!id(name)||!Object.hasOwn(properties,name)){
        issue(`card.fields[${index}]`,'CARD_FIELD');continue
      }
      if(record(field)&&field.type!==undefined&&properties[name].type!==field.type)
        issue(`card.fields[${index}]`,'CARD_FIELD')
    }
  }
  if(template.prefill!==undefined){
    if(!record(template.prefill))issue('prefill','PREFILL')
    else{
      const defaults=record(template.prefill.defaults)
        ?template.prefill.defaults
        :Object.fromEntries(Object.entries(template.prefill).filter(([key])=>key!=='rules'))
      if(template.prefill.rules!==undefined&&!Array.isArray(template.prefill.rules))
        issue('prefill.rules','PREFILL')
      for(const [key,value] of Object.entries(defaults)){
        if(!Object.hasOwn(properties,key)){issue(`prefill.${key}`,'PREFILL');continue}
        try{
          const result=validateSchema({type:'object',properties:{[key]:properties[key]}},{[key]:value})
          if(!result.ok)issue(`prefill.${key}`,'PREFILL')
        }catch{issue(`prefill.${key}`,'PREFILL')}
      }
    }
  }
  if(template.inherit===undefined){
    issue('inherit','INHERIT')
  }else{
    const allowed=Array.isArray(template.inherit)
      ?template.inherit:record(template.inherit)?template.inherit.allowed:null
    if(!Array.isArray(allowed)||allowed.some(field=>!id(field))){
      issue('inherit','INHERIT')
    }else for(const field of allowed){
      if(isForbiddenInheritKey(field))issue(`inherit.allowed.${field}`,'INHERIT_FORBIDDEN')
      else if(!Object.hasOwn(properties,field))issue(`inherit.allowed.${field}`,'INHERIT_FIELD')
    }
  }
  if(template.actor===undefined){
    issue('actor','ACTOR')
  }else if(typeof template.actor==='string'){
    if(!id(template.actor))issue('actor','ACTOR')
  }else if(record(template.actor)){
    if(template.actor.kind!=='virtual'||
      !id(template.actor.actorId??template.actor.id))issue('actor','ACTOR')
  }else issue('actor','ACTOR')
  if(!Array.isArray(template.participants)){
    issue('participants','PARTICIPANTS')
  }else{
    const seenParticipants=new Set()
    for(const [index,participant] of template.participants.entries()){
      const path=`participants[${index}]`
      if(!record(participant)||!id(participant.participantId)||
        !id(participant.channelId)||!VISIBILITIES.has(participant.visibility)){
        issue(path,'PARTICIPANTS');continue
      }
      const key=participant.participantId+':'+participant.channelId
      if(seenParticipants.has(key))issue(path,'PARTICIPANTS')
      seenParticipants.add(key)
    }
  }

  // State machine, completion, retry, guards and DAG.
  validateStatesAndTransitions(template,issues)
  validateGraph(template.graph,issues)

  // Catalog and trusted bindings.
  const dataContractCatalog=catalogEntries.some(entry=>
    ['dataContract','data-contract','contract'].includes(entry.kind))
  const checkRefs=(fieldName,kind,missingCode)=>{
    const raw=template[fieldName]
    if(raw===undefined)return
    if(!Array.isArray(raw)){issue(fieldName,'REFS');return}
    for(const [index,entry] of raw.entries()){
      const path=`${fieldName}[${index}]`
      const ref=parseRefEntry(entry,path,issues)
      if(!ref)continue
      addRequired(kind,ref)
      const matches=catalogMatches(catalogEntries,ref)
      if(!matches.length){
        if(!ref.optional)issue(path,missingCode)
        continue
      }
      if(kind==='tool'){
        const binding=bindingMap.get(ref.id)
        if(!binding&&!ref.optional)issue(path,'MISSING_BINDING')
        const catalogEntry=matches[0]
        for(const [contractField,catalogField] of [['inputContract','inputContract'],
          ['outputContract','outputContract']]){
          const declared=entry[contractField]
          if(declared===undefined)continue
          if(!id(declared)){issue(path,'REF');continue}
          for(const source of [catalogEntry?.[catalogField],binding?.[catalogField]]){
            if(source!==undefined&&source!==declared)issue(path,'CONTRACT_MISMATCH')
          }
        }
        if(entry.effects!==undefined){
          if(!Array.isArray(entry.effects)||entry.effects.some(value=>!id(value)))
            issue(path,'REF')
          else{
            const allowed=Array.isArray(catalogEntry.effects)?catalogEntry.effects:[]
            for(const effect of entry.effects)if(!allowed.includes(effect))issue(path,'EFFECT')
          }
        }
      }
    }
  }
  checkRefs('knowledgeRefs','knowledge','MISSING_KNOWLEDGE')
  checkRefs('tools','tool','MISSING_TOOL')
  checkRefs('elements','element','MISSING_COMPONENT')

  if(template.memoryPolicy!==undefined){
    if(!record(template.memoryPolicy)){
      issue('memoryPolicy','MEMORY_POLICY')
    }else{
      const layers=template.memoryPolicy.layers
      if(layers!==undefined&&(!Array.isArray(layers)||!layers.length||
        layers.some(layer=>!LAYERS.has(layer))))issue('memoryPolicy.layers','MEMORY_POLICY')
      for(const key of ['budget','retentionDays']){
        if(template.memoryPolicy[key]!==undefined&&
          (!Number.isSafeInteger(template.memoryPolicy[key])||template.memoryPolicy[key]<0))
          issue(`memoryPolicy.${key}`,'MEMORY_POLICY')
      }
    }
  }
  if(template.dataRequirements!==undefined){
    if(!Array.isArray(template.dataRequirements))issue('dataRequirements','DATA_REQUIREMENTS')
    else{
      const seen=new Set()
      for(const [index,requirement] of template.dataRequirements.entries()){
        const path=`dataRequirements[${index}]`
        if(!record(requirement)||!id(requirement.id)||seen.has(requirement.id)){
          issue(path,'DATA_REQUIREMENTS');continue
        }
        seen.add(requirement.id)
        const contractRef=parseContractRef(requirement.contractRef)
        if(!contractRef){issue(path+'.contractRef','DATA_REQUIREMENTS');continue}
        const optional=requirement.required===false
        addRequired('data',{...contractRef,optional})
        if(requirement.selectors!==undefined&&!record(requirement.selectors))
          issue(path+'.selectors','DATA_REQUIREMENTS')
        if(requirement.fields!==undefined&&!Array.isArray(requirement.fields))
          issue(path+'.fields','DATA_REQUIREMENTS')
        if(requirement.onGap!==undefined){
          const onGap=requirement.onGap
          if(typeof onGap==='string'){
            if(!GAP_ACTIONS.has(onGap))issue(path+'.onGap','DATA_GAP_POLICY')
          }else if(record(onGap)){
            const action=onGap.action??onGap.kind??'wait'
            if(typeof action!=='string'||!GAP_ACTIONS.has(action))
              issue(path+'.onGap','DATA_GAP_POLICY')
            if(onGap.templateRef!==undefined&&!id(onGap.templateRef))
              issue(path+'.onGap','DATA_GAP_POLICY')
            const depends=onGap.dependsOn??[]
            if(!(typeof depends==='string'&&depends.trim())&&
              (!Array.isArray(depends)||depends.some(value=>typeof value!=='string'||!value.trim())))
              issue(path+'.onGap','DATA_GAP_POLICY')
          }else issue(path+'.onGap','DATA_GAP_POLICY')
        }
        if(dataContractCatalog&&!catalogMatches(catalogEntries,contractRef).length&&!optional)
          issue(path,'MISSING_DATA_CONTRACT')
      }
    }
  }

  // Authorship, exact simulation, release scope and content digest.
  if(!id(template.author))issue('author','AUTHOR')
  if(!id(template.reviewer))issue('reviewer','REVIEWER')
  if(id(template.author)&&id(template.reviewer)&&template.author===template.reviewer)
    issue('reviewer','REVIEWER')
  if(!id(template.simulationRef))issue('simulationRef','SIMULATION')
  const simulationCatalog=catalogEntries.filter(entry=>entry.kind==='simulation')
  if(simulationCatalog.length&&!simulationCatalog.some(entry=>entry.id===template.simulationRef))
    issue('simulationRef','MISSING_SIMULATION')
  if(typeof template.releaseScope==='string'){
    if(!id(template.releaseScope))issue('releaseScope','RELEASE')
  }else if(Array.isArray(template.releaseScope)){
    if(!template.releaseScope.length||template.releaseScope.some(value=>!id(value)))
      issue('releaseScope','RELEASE')
  }else issue('releaseScope','RELEASE')
  if(typeof template.digest!=='string'||!/^[a-f0-9]{64}$/.test(template.digest)){
    issue('digest','DIGEST')
  }else if(!issues.some(item=>item.code==='EXECUTABLE')){
    try{
      if(templateDigest(template)!==template.digest)issue('digest','DIGEST')
    }catch{issue('digest','DIGEST')}
  }

  // Siblings and compound-intent regression fixtures.
  if(fixtures!==undefined){
    const siblings=fixtures.siblings??[]
    if(!Array.isArray(siblings))fail('SHAPE')
    for(const [index,sibling] of siblings.entries()){
      if(!record(sibling))fail('SHAPE')
      if(sibling.definitionId!==undefined&&sibling.definitionId===template.definitionId)continue
      let overlap=false
      for(const text of examples.positive){
        if(siblingMatches(sibling,text)){overlap=true;break}
      }
      if(!overlap)for(const text of siblingPositiveExamples(sibling)){
        if(typeof text==='string'&&matchesIntent(intent,text)){overlap=true;break}
      }
      if(overlap){
        const siblingClarifies=intentIsClarify(sibling,sibling.ambiguity)
        if(!(intentIsClarify(template,ambiguity)&&siblingClarifies))
          issue('intent','ROUTE_CONFLICT')
      }
      void index
    }
    const compound=fixtures.compound??[]
    if(!Array.isArray(compound))fail('SHAPE')
    for(const [caseIndex,testCase] of compound.entries()){
      if(!record(testCase)||typeof testCase.text!=='string'||
        !Array.isArray(testCase.segments)||!testCase.segments.length)fail('SHAPE')
      const texts=testCase.segments.map(segment=>{
        if(!record(segment)||typeof segment.text!=='string'||!segment.text)fail('SHAPE')
        return segment.text
      })
      if(texts.join('')!==testCase.text)issue(`compound[${caseIndex}]`,'COMPOUND_TEXT')
      for(const [segmentIndex,segment] of testCase.segments.entries()){
        const assigned=segment.definitionRef??segment.definition??segment.expected?.definitionRef
        const matched=matchesIntent(intent,segment.text)
        if(assigned===template.definitionId){
          if(!matched)issue(`compound[${caseIndex}].segments[${segmentIndex}]`,'COMPOUND_MISSING')
        }else if(matched){
          issue(`compound[${caseIndex}].segments[${segmentIndex}]`,'COMPOUND_REGRESSION')
        }
        if(assigned&&assigned!==template.definitionId&&segment.text.includes(template.definitionId))
          void 0
      }
    }
    const repeatFixtures=fixtures.repeat??[]
    if(!Array.isArray(repeatFixtures))fail('SHAPE')
    for(const [index,text] of repeatFixtures.entries()){
      if(typeof text!=='string'||!text.trim())fail('SHAPE')
      if(!matchesIntent(intent,text))issue(`repeat[${index}]`,'REPEAT_EXAMPLE')
    }
  }

  // Deduplicate and sort issues deterministically by path then code.
  const unique=[]
  const seenIssues=new Set()
  for(const item of issues){
    const key=item.path+'|'+item.code
    if(seenIssues.has(key))continue
    seenIssues.add(key)
    unique.push({path:item.path,code:item.code})
  }
  unique.sort((a,b)=>a.path.localeCompare(b.path)||a.code.localeCompare(b.code))
  requiredRefs.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id)||
    String(a.version).localeCompare(String(b.version))||Number(a.optional)-Number(b.optional))
  return {valid:unique.length===0,issues:unique,requiredRefs}
}
