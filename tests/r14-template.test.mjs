import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateTemplate,templateDigest} from '../packages/core/task-template.mjs'
import {guardTransition} from '../packages/core/task-policy.mjs'
import {T0} from '../examples/r14/fixtures.mjs'

const schema={type:'object',properties:{
  copies:{type:'integer',required:true,min:1,max:100},
  paper:{type:'string',required:true}
}}
const CATALOG=[
  {id:'ui.form',version:1,kind:'ui',effects:[]},
  {id:'print-tool',version:'1',kind:'tool',effects:['process'],
    inputContract:'job-v1',outputContract:'job-result-v1'},
  {id:'print-guide',version:'1',kind:'knowledge'},
  {id:'paper',version:'1',kind:'dataContract'},
  {id:'sim-1',version:'1',kind:'simulation'}
]
const BINDINGS=[{
  id:'print-tool',purpose:'打印作业',inputContract:'job-v1',outputContract:'job-result-v1',
  environment:'local'
}]
const templateBody=()=>({
  definitionId:'print',version:'1.0.0',
  intent:{terms:['打印','材料'],negativeTerms:['不要打印','打印预览']},
  examples:{
    positive:['帮我打印两份材料。','再帮我打印一份材料。'],
    negative:['不要打印。','打印预览在哪？'],
    repeat:['再帮我打印一份材料。']
  },
  reuseRule:{mode:'follow',allowedFields:['copies','paper'],requireConfirm:true},
  ambiguity:'clarify',
  schema:structuredClone(schema),
  card:{title:'打印材料',version:'1.0.0',fields:[
    {name:'copies',type:'integer',label:'份数'},
    {name:'paper',type:'string',label:'纸张'}
  ]},
  prefill:{defaults:{copies:1,paper:'a4'}},
  inherit:{allowed:['copies','paper']},
  actor:{kind:'virtual',id:'print-bot'},
  participants:[{participantId:'requester',channelId:'im',visibility:'private'}],
  initial:'active',
  states:{
    active:'active',waitingUser:'waitingUser',waitingExternal:'waitingExternal',
    waitingPrerequisite:'waitingPrerequisite',failedRecoverable:'failedRecoverable',
    completed:'completed',cancelled:'cancelled'
  },
  transitions:[
    {from:'active',kind:'ask',to:'waitingUser'},
    {from:'waitingUser',kind:'userConfirmed',to:'active'},
    {from:'waitingUser',kind:'timeout',to:'failedRecoverable'},
    {from:'active',kind:'dispatchAcknowledged',to:'waitingExternal'},
    {from:'waitingExternal',kind:'externalReceipt',to:'active'},
    {from:'waitingExternal',kind:'timeout',to:'failedRecoverable'},
    {from:'active',kind:'blocked',to:'waitingPrerequisite'},
    {from:'waitingPrerequisite',kind:'prerequisitesSatisfied',to:'active'},
    {from:'waitingPrerequisite',kind:'timeout',to:'failedRecoverable'},
    {from:'active',kind:'finish',to:'completed'},
    {from:'active',kind:'recoverableError',to:'failedRecoverable'},
    {from:'failedRecoverable',kind:'retry',to:'active'},
    {from:'active',kind:'edit',to:'active'},
    {from:'*',kind:'cancel',to:'cancelled'}
  ],
  editablePhases:['active'],
  guards:{receipt:{type:'requiresEvidence',refs:['ext_receipt']}},
  completion:{requiredEvidence:['print_receipt']},
  recovery:{retry:{maxAttempts:3}},
  graph:{nodes:[
    {id:'prepare',dependsOn:[]},
    {id:'print',dependsOn:['prepare']},
    {id:'verify',dependsOn:['print']}
  ]},
  knowledgeRefs:[{id:'print-guide',version:'1'}],
  tools:[{id:'print-tool',version:'1',inputContract:'job-v1',outputContract:'job-result-v1',
    effects:['process']}],
  elements:[{id:'ui.form',version:1}],
  memoryPolicy:{layers:['task','daily'],budget:2048},
  dataRequirements:[{
    id:'paper-stock',contractRef:'paper@1',selectors:{},fields:['count'],required:true,
    onGap:{action:'collect',templateRef:'collect-paper'}
  }],
  author:'alice',reviewer:'bob',simulationRef:'sim-1',releaseScope:'city'
})
function signed(overrides={}){
  const template={...templateBody(),...overrides}
  template.digest=templateDigest(template)
  return template
}
const check=(template,{catalog=CATALOG,bindings=BINDINGS,fixtures}={})=>
  validateTemplate({template,catalog,bindings,fixtures})
const codes=result=>result.issues.map(issue=>issue.code)
const has=(result,code)=>codes(result).includes(code)

test('D09 valid template passes, exposes required refs and matches guardTransition contracts',()=>{
  const template=signed()
  const frozen=structuredClone(template)
  const result=check(template,{fixtures:{
    siblings:[],
    compound:[{
      text:'帮我打印两份材料。同时创建一个审核任务。',
      segments:[
        {text:'帮我打印两份材料。',definitionRef:'print'},
        {text:'同时创建一个审核任务。',definitionRef:'review'}
      ]
    }],
    repeat:['再帮我打印一份材料。']
  }})
  assert.equal(result.valid,true,result.issues)
  assert.deepEqual(result.issues,[])
  assert.deepEqual(template,frozen)
  assert.deepEqual(check(template),result)
  assert.deepEqual(result.requiredRefs,[
    {kind:'data',id:'paper',version:'1',optional:false},
    {kind:'element',id:'ui.form',version:1,optional:false},
    {kind:'knowledge',id:'print-guide',version:'1',optional:false},
    {kind:'tool',id:'print-tool',version:'1',optional:false}
  ])
  // The validated template works directly with the lifecycle guard.
  const instance={taskId:'t-1',revision:0,phase:'active',state:'active'}
  const ask=guardTransition({instance,event:{kind:'ask',taskId:'t-1',expectedRevision:0},
    template,now:T0})
  assert.equal(ask.allowed,true)
  const finish=guardTransition({
    instance,event:{kind:'finish',taskId:'t-1',expectedRevision:0,
      evidenceRefs:['print_receipt']},template,now:T0
  })
  assert.equal(finish.allowed,true)
  assert.equal(finish.nextPhase,'completed')
  assert.equal(templateDigest(template),template.digest)
})

test('D09 synthetic LLM candidate, human revision, validation, simulation, publish, instantiate and rollback',()=>{
  // Synthetic LLM candidate (plain data; no real model call).
  const candidate=structuredClone(templateBody())
  candidate.graph={nodes:[{id:'a',dependsOn:['b']},{id:'b',dependsOn:['a']}]}
  candidate.recovery={retry:{}}
  candidate.elements=[{id:'ui.form',version:1},{id:'ui.missing',version:1}]
  candidate.author='author-1'
  candidate.reviewer='author-1'
  candidate.digest=templateDigest(candidate)
  const rejected=check(candidate)
  assert.equal(rejected.valid,false)
  for(const code of ['GRAPH_CYCLE','RETRY_BOUND','MISSING_COMPONENT','REVIEWER'])
    assert.ok(has(rejected,code),code)
  // Human fixes the candidate; exact content gets a new digest and passes.
  const revised=structuredClone(templateBody())
  revised.author='author-1'
  revised.reviewer='reviewer-1'
  revised.simulationRef='sim-1'
  const v1=signed(revised)
  assert.equal(check(v1).valid,true)
  // Isolated simulation: publish is a Host pointer operation and never runs code.
  const registry={versions:new Map(),newPointer:null,instances:new Map()}
  const publish=template=>{
    const result=check(template)
    if(!result.valid)throw Error('INVALID_TEMPLATE')
    registry.versions.set(template.version,structuredClone(template))
    registry.newPointer=template.version
    return result
  }
  publish(v1)
  assert.equal(registry.newPointer,'1.0.0')
  const instantiate=id=>{
    const template=registry.versions.get(registry.newPointer)
    const instance={taskId:id,definitionRef:{definitionId:template.definitionId,
      version:template.version},templateDigest:template.digest}
    registry.instances.set(id,instance)
    return instance
  }
  const first=instantiate('task-1')
  assert.equal(first.definitionRef.version,'1.0.0')
  // New revision requires its own digest; reusing old digest is rejected.
  const draftV2=structuredClone(templateBody())
  draftV2.version='2.0.0'
  draftV2.card.version='2.0.0'
  draftV2.card.title='打印材料 v2'
  draftV2.digest=v1.digest
  const drift=check(draftV2)
  assert.ok(has(drift,'DIGEST'))
  const v2=signed(draftV2)
  publish(v2)
  const second=instantiate('task-2')
  assert.equal(second.definitionRef.version,'2.0.0')
  assert.equal(registry.instances.get('task-1').definitionRef.version,'1.0.0')
  // Rollback only changes the new-instance pointer; in-flight stays on v2.
  registry.newPointer='1.0.0'
  const third=instantiate('task-3')
  assert.equal(third.definitionRef.version,'1.0.0')
  assert.equal(registry.instances.get('task-2').definitionRef.version,'2.0.0')
  assert.equal(JSON.stringify(v1).includes('function'),false)
})

test('D09 state machine rejects duplicate/unreachable/waiting/terminal/retry violations',()=>{
  const noInitial=signed()
  delete noInitial.initial
  noInitial.digest=templateDigest(noInitial)
  assert.ok(has(check(noInitial),'INITIAL'))
  assert.ok(has(check(signed({initial:'waitingUser'})),'INITIAL'))
  assert.ok(has(check(signed({initial:'missing'})),'INITIAL'))
  const unreachable=templateBody()
  unreachable.states={...unreachable.states,orphan:'active'}
  assert.ok(has(check(signed(unreachable)),'UNREACHABLE'))
  const noExit=templateBody()
  noExit.transitions=noExit.transitions.filter(entry=>
    !(entry.from==='waitingUser'&&entry.kind==='userConfirmed'))
  const noExitResult=check(signed(noExit))
  assert.ok(has(noExitResult,'WAITING_EXIT'))
  const noTimeout=templateBody()
  noTimeout.transitions=noTimeout.transitions.filter(entry=>
    !(entry.from==='waitingPrerequisite'&&entry.kind==='timeout'))
  assert.ok(has(check(signed(noTimeout)),'WAITING_TIMEOUT'))
  const terminalWrite=templateBody()
  terminalWrite.transitions=[...terminalWrite.transitions,
    {from:'completed',kind:'edit',to:'completed'}]
  assert.ok(has(check(signed(terminalWrite)),'TERMINAL_WRITE'))
  const terminalVia=templateBody()
  terminalVia.transitions=[...terminalVia.transitions,
    {from:'active',kind:'finish',to:'cancelled'}]
  assert.ok(has(check(signed(terminalVia)),'PHASE'))
  const noFinish=templateBody()
  noFinish.transitions=noFinish.transitions.filter(entry=>entry.kind!=='finish')
  assert.ok(has(check(signed(noFinish)),'COMPLETION'))
  const noEvidence=templateBody()
  noEvidence.completion={requiredEvidence:[]}
  assert.ok(has(check(signed(noEvidence)),'COMPLETION'))
  const duplicate=templateBody()
  duplicate.transitions=[...duplicate.transitions,{from:'active',kind:'ask',to:'waitingUser'}]
  assert.ok(has(check(signed(duplicate)),'TRANSITION_DUPLICATE'))
  const badCustom=templateBody()
  badCustom.transitions=[...badCustom.transitions,{from:'active',kind:'customEvent',to:'completed'}]
  assert.ok(has(check(signed(badCustom)),'PHASE'))
  const editTerminal=templateBody()
  editTerminal.editablePhases=['completed']
  assert.ok(has(check(signed(editTerminal)),'EDITABLE'))
  const duplicateEdit=templateBody()
  duplicateEdit.transitions=[...duplicateEdit.transitions,{from:'waitingUser',kind:'edit',to:'waitingUser'}]
  const duplicateEditResult=check(signed(duplicateEdit))
  assert.equal(duplicateEditResult.valid,true)
  // Retry bounds and automated loops.
  const noRecovery=signed()
  delete noRecovery.recovery
  noRecovery.digest=templateDigest(noRecovery)
  const noRecoveryResult=check(noRecovery)
  assert.ok(has(noRecoveryResult,'RETRY_BOUND'))
  assert.ok(has(noRecoveryResult,'UNBOUNDED_LOOP'))
  for(const bad of [{maxAttempts:0},{maxAttempts:'3'},{maxAttempts:101},{maxRetries:-1},{}]){
    const broken=templateBody()
    broken.recovery={retry:bad}
    assert.ok(has(check(signed(broken)),'RETRY_BOUND'),JSON.stringify(bad))
  }
  const goodBound=templateBody()
  goodBound.recovery={retry:{maxRetries:2}}
  assert.equal(check(signed(goodBound)).valid,true)
  // Guard references.
  const missingGuard=templateBody()
  missingGuard.transitions=missingGuard.transitions.map(entry=>
    entry.from==='waitingExternal'&&entry.kind==='externalReceipt'
      ?{...entry,guard:'missingGuard'}:entry)
  assert.ok(has(check(signed(missingGuard)),'UNKNOWN_GUARD'))
  const badGuardType=templateBody()
  badGuardType.guards={...badGuardType.guards,bad:{type:'execute-command'}}
  assert.ok(has(check(signed(badGuardType)),'GUARD'))
  const badStateMap=templateBody()
  badStateMap.states={...badStateMap.states,active:'bogus'}
  assert.ok(has(check(signed(badStateMap)),'STATES'))
  const badTransitions=templateBody()
  badTransitions.transitions=[{from:'active',kind:'ask'}]
  assert.ok(has(check(signed(badTransitions)),'TRANSITIONS'))
})

test('D09 N16 DAG cycles, missing refs, component/tool/knowledge/contract/effect checks',()=>{
  assert.ok(has(check(signed({graph:{nodes:[{id:'a',dependsOn:['b']},{id:'b',dependsOn:['a']}]}})),'GRAPH_CYCLE'))
  assert.ok(has(check(signed({graph:{nodes:[{id:'a',dependsOn:['missing']}]}})),'GRAPH_DANGLING'))
  assert.ok(has(check(signed({graph:{nodes:[{id:'a'},{id:'a'}]}})),'GRAPH_NODE'))
  assert.ok(has(check(signed({graph:{nodes:[{id:'a'}],edges:[{from:'a',to:'missing'}]}})),'GRAPH_DANGLING'))
  assert.ok(has(check(signed({graph:{schema:'graph.v1',ref:{host:'de',scope:'city',
    graphId:'g',revision:'1'},sourceDigest:'d',nodes:[{id:'a',label:'a',ports:[]},
    {id:'b',label:'b',ports:[]}],edges:[{id:'ab',kind:'control',from:{node:'a'},to:{node:'b'}},
    {id:'ba',kind:'control',from:{node:'b'},to:{node:'a'}}]}})),'GRAPH_CYCLE'))
  const missingComponent=check(signed({elements:[{id:'ui.missing',version:1}]}))
  assert.ok(has(missingComponent,'MISSING_COMPONENT'))
  assert.equal(missingComponent.valid,false)
  const optionalMissing=check(signed({
    elements:[{id:'ui.form',version:1},{id:'ui.missing',version:1,optional:true}]
  }))
  assert.equal(optionalMissing.valid,true,optionalMissing.issues)
  assert.ok(optionalMissing.requiredRefs.some(ref=>ref.id==='ui.missing'&&ref.optional===true))
  assert.ok(has(check(signed({tools:[{id:'print-tool',version:'1'}]}),{bindings:[]}),'MISSING_BINDING'))
  assert.ok(has(check(signed({tools:[{id:'print-missing',version:'1'}]})),'MISSING_TOOL'))
  assert.ok(has(check(signed({knowledgeRefs:[{id:'unknown-guide',version:'1'}]})),'MISSING_KNOWLEDGE'))
  assert.ok(has(check(signed({tools:[{id:'print-tool',version:'1',inputContract:'other-v1'}]})),
    'CONTRACT_MISMATCH'))
  assert.ok(has(check(signed({tools:[{id:'print-tool',version:'1',effects:['network']}]})),'EFFECT'))
  assert.ok(has(check(signed({dataRequirements:[{id:'missing-data',contractRef:'missing@1',
    fields:['x'],onGap:'wait'}]})),'MISSING_DATA_CONTRACT'))
  assert.ok(has(check(signed({dataRequirements:[{id:'bad-gap',contractRef:'paper@1',
    fields:['x'],onGap:{action:'fetch',templateRef:'x'}}]})),'DATA_GAP_POLICY'))
  assert.ok(has(check(signed({memoryPolicy:{layers:['bogus']}})),'MEMORY_POLICY'))
  assert.ok(has(check(signed({simulationRef:'sim-missing'})),'MISSING_SIMULATION'))
})

test('D09 schema/card/prefill/inherit/actor/participants and forbidden code fields',()=>{
  assert.ok(has(check(signed({schema:{type:'bogus'}})),'SCHEMA'))
  assert.ok(has(check(signed({card:{title:'x',version:'1.0.0',fields:[{name:'missing'}]}})),
    'CARD_FIELD'))
  assert.ok(has(check(signed({card:{title:'x',version:'9.9.9',fields:[{name:'copies'}]}})),
    'CARD_VERSION'))
  assert.ok(has(check(signed({prefill:{defaults:{copies:'two'}}})),'PREFILL'))
  assert.ok(has(check(signed({prefill:{defaults:{unknown:1}}})),'PREFILL'))
  assert.ok(has(check(signed({inherit:{allowed:['copies','token']}})),'INHERIT_FORBIDDEN'))
  assert.ok(has(check(signed({inherit:{allowed:['notAField']}})),'INHERIT_FIELD'))
  assert.ok(has(check(signed({actor:{kind:'human',id:'person'}})),'ACTOR'))
  assert.ok(has(check(signed({participants:[{participantId:'p',channelId:'c',visibility:'secret'}]})),
    'PARTICIPANTS'))
  assert.ok(has(check(signed({participants:[{participantId:'p'},{participantId:'p'}]})),
    'PARTICIPANTS'))
  assert.ok(has(check(signed({reuseRule:{mode:'follow',allowedFields:['outboundPermission']}})),
    'INHERIT_FORBIDDEN'))
  assert.ok(has(check(signed({releaseScope:[]})),'RELEASE'))
  assert.ok(has(check(signed({author:'alice',reviewer:'alice'})),'REVIEWER'))
  const noDigest=structuredClone(templateBody())
  assert.ok(has(check(noDigest),'DIGEST'))
  const wrongDigest=signed()
  wrongDigest.card.title='changed without digest update'
  assert.ok(has(check(wrongDigest),'DIGEST'))
  // Executable values and command/path/credential fields are rejected without execution.
  let called=false
  const executable=signed()
  executable.tools=[{id:'print-tool',version:'1',run:()=>{called=true}}]
  const executableResult=check(executable)
  assert.equal(called,false)
  assert.ok(has(executableResult,'EXECUTABLE'))
  assert.equal(executableResult.valid,false)
  for(const field of [{command:'rm -rf /'},{argv:['x']},{path:'/etc/passwd'},
    {token:'secret-value'},{credential:{password:'p'}},{endpoint:'https://example.invalid'}]){
    const dangerous=templateBody()
    dangerous.tools=[{id:'print-tool',version:'1',...field}]
    dangerous.digest=templateDigest(dangerous)
    const result=check(dangerous)
    assert.ok(has(result,'FORBIDDEN_FIELD'),JSON.stringify(field))
    assert.equal(result.valid,false)
  }
  // A field literally named "path" inside the object schema is data, not a command.
  const fieldNamedPath=templateBody()
  fieldNamedPath.schema={type:'object',properties:{
    ...schema.properties,path:{type:'string'}
  }}
  fieldNamedPath.card.fields.push({name:'path',type:'string'})
  assert.equal(check(signed(fieldNamedPath)).valid,true)
})

test('D09 route conflicts, compound intent regressions and shape/limits',()=>{
  const template=signed()
  const siblingOverlap={
    definitionId:'print-copy',intent:{terms:['打印','材料'],negativeTerms:['不要打印']},
    ambiguity:'clarify',examples:{positive:['帮我打印两份材料。'],negative:['不要打印。']}
  }
  const conflict=check(signed({ambiguity:'ask'}),{fixtures:{siblings:[siblingOverlap]}})
  assert.ok(has(conflict,'ROUTE_CONFLICT'))
  const clarified=check(template,{fixtures:{siblings:[siblingOverlap]}})
  assert.equal(clarified.valid,true,clarified.issues)
  const siblingNoClarify=check(template,{fixtures:{siblings:[{...siblingOverlap,ambiguity:undefined}]}})
  assert.ok(has(siblingNoClarify,'ROUTE_CONFLICT'))
  const regression=check(template,{fixtures:{compound:[{
    text:'帮我打印两份材料。同时创建一个审核任务。',
    segments:[
      {text:'帮我打印两份材料。',definitionRef:'print'},
      {text:'同时帮我打印并创建一个审核任务。',definitionRef:'review'}
    ]
  }]}})
  assert.ok(has(regression,'COMPOUND_REGRESSION'))
  const missingMatch=check(template,{fixtures:{compound:[{
    text:'帮我打印两份材料。',
    segments:[{text:'帮我打印两份材料。',definitionRef:'print'}]
  }]}})
  assert.equal(missingMatch.valid,true,missingMatch.issues)
  const missingAssigned=check(template,{fixtures:{compound:[{
    text:'创建一个审核任务。',
    segments:[{text:'创建一个审核任务。',definitionRef:'print'}]
  }]}})
  assert.ok(has(missingAssigned,'COMPOUND_MISSING'))
  const textMismatch=check(template,{fixtures:{compound:[{
    text:'abc',
    segments:[{text:'a',definitionRef:'print'},{text:'c',definitionRef:'other'}]
  }]}})
  assert.ok(has(textMismatch,'COMPOUND_TEXT'))
  const repeatBad=check(template,{fixtures:{repeat:['打印预览在哪？']}})
  assert.ok(has(repeatBad,'REPEAT_EXAMPLE'))
  assert.throws(()=>validateTemplate(null),{code:'SHAPE'})
  assert.throws(()=>validateTemplate({template:null,catalog:[],bindings:[]}),{code:'SHAPE'})
  assert.throws(()=>validateTemplate({template:signed(),catalog:42,bindings:[]}),{code:'SHAPE'})
  assert.throws(()=>validateTemplate({template:signed(),catalog:[],bindings:[],
    fixtures:42}),{code:'SHAPE'})
  assert.throws(()=>validateTemplate({template:signed(),catalog:[],bindings:[],
    fixtures:{compound:[null]}}),{code:'SHAPE'})
  const huge=templateBody()
  huge.card.title='x'.repeat(270000)
  huge.digest='0'.repeat(64)
  assert.throws(()=>validateTemplate({template:huge,catalog:CATALOG,bindings:BINDINGS}),
    {code:'LIMIT'})
  // Core task-template must not depend on the data package.
  const source=readFileSync(new URL('../packages/core/task-template.mjs',import.meta.url),'utf8')
  for(const forbidden of ['@kaicreator/de-data','../data/','child_process','eval(','import('])
    assert.ok(!source.includes(forbidden),forbidden)
})
