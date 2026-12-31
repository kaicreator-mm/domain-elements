import {firstUse} from './first-use.mjs'
// Enrich the existing R11 descriptors at catalog build time. These are data,
// never executable bindings. Preserve result.methods for older readers.
export function addCallDetails(signatures,{fields,obj,graph,graphRef}){
  const call=(params,result,exampleArgs,extra)=>({
    parameters:fields(params),result:typeof result==='string'?{type:result}:result,
    ...(exampleArgs?{exampleArgs}:{}),...(extra??{})
  })
  const shapeOf=p=>({type:p.type,...(p.fields?{fields:p.fields}:{}),...(p.variants?{variants:p.variants}:{})})
  function methods(id,calls){
    const current=signatures[id].result
    if(JSON.stringify(Object.keys(calls).sort())!==JSON.stringify(current.methods.toSorted()))
      throw Error('METHOD_DRIFT '+id)
    const result=structuredClone(current)
    result.calls=calls
    signatures[id].result=result
  }
  const id={type:'string',nonBlank:true,maxLength:256}
  const sequence={type:'integer',min:1,safe:true}
  const snapshot={taskId:id,definitionId:id,version:id,nodeId:'string|null',contextVersion:id,basis:'string',revision:'integer'}
  const startInput=obj({id,contextVersion:id,'nodeId?':'string|null','context?':'record','values?':'record'})
  const result=obj({state:'task-state','result?':'domain-value','missing?':'string[]'})
  const review=obj({shown:obj(snapshot),result:'domain-value'})
  const taskExample={id:'i-1',contextVersion:'v1'}
  signatures['core.task.definition'].callbacks={
    checkResult:call({result:'domain-value'},'boolean')
  }
  signatures['core.task.definition'].requiresTrue=['checkResult']
  methods('core.task.definition',{
    start:call({input:startInput},'task-state',[taskExample]),
    snapshot:call({state:'task-state'},obj(snapshot)),
    preview:call({state:'task-state'},review),
    confirm:call({state:'task-state',review},result),
    advance:call({state:'task-state',event:{...obj({...snapshot,kind:'edit|message|accept|cancel',
      'values?':{type:'record',requiredWhen:{kind:'edit'}}}),bindFrom:'snapshot(state)'}},result,undefined,
      {failures:['STALE','CLOSED','ACTION','BUDGET','RESULT','DEFINITION']}),
    follow:call({previous:'task-state',input:startInput},'task-state',undefined,{
      constraints:[{rule:'previous.id != input.id'},{rule:'previous.status !== "draft" || previous.used === previous.maxMessages'}],
      failures:['RELATION','DEFINITION','TASK']
    }),
    fields:call({},'task-field[]')
  })
  methods('core.task.structured',{
    start:call({input:obj({id,'context?':'record','values?':'record'})},'task-state',[{id:'i-1'}]),
    advance:call({state:'task-state',event:{...obj({revision:'integer',kind:'edit|accept',
      'values?':{type:'record',requiredWhen:{kind:'edit'}},
      'taskId?':{...id,sameAs:'state.id'},'proposal?':'string'}),constraints:[
        {when:{kind:'edit'},nonEmpty:['values']},
        {when:{present:'proposal'},rule:'proposal === canonical(values)',code:'PROPOSAL_CHANGED'}
      ]}},result,undefined,{failures:[
        'CLOSED','STALE','BINDING','PROPOSAL_CHANGED','FIELDS','INVALID_FIELD','EMPTY','ACTION','CONSTRAINT','INCOMPLETE'
      ]}),
    fields:call({},'task-field[]')
  })
  const ref={host:'local',scope:'demo',graphId:'g',revision:'1'}
  const cursor=signatures['core.task-dag.runCursor']
  cursor.exampleArgs=[ref,'run-1']
  cursor.result.invoke=call({event:obj({ref:{...graphRef,sameAs:'ref'},runId:{...id,sameAs:'runId'},sequence})},
    {type:'string',enum:cursor.result.returns},[{ref,runId:'run-1',sequence:1}])
  cursor.result.invoke.onGap='reload'
  cursor.result.invoke.failures=['EVENT']
  const conversationId='chat-1'
  const message={v:{type:'integer',enum:[1]},conversationId:{...id,sameAs:'conversationId'},id,senderId:id,
    sequence:{...sequence,greaterThan:'options.after ?? 0'},type:id,payload:'object'}
  const batch={...obj(message,'committed-message[]'),maxItems:5000}
  signatures['ui.history'].exampleArgs=[conversationId]
  signatures['ui.history'].constraints=[{rule:'options.after is a non-negative safe integer',code:'CURSOR'}]
  methods('ui.history',{
    merge:call({batch},{...batch,semantics:'newly-accepted-only'},[[{v:1,conversationId,id:'msg-1',senderId:'u',sequence:1,type:'text',payload:{text:'ok'}}]],{
      constraints:[{rule:'total unique message count <= 5000',code:'WINDOW_FULL'},
        {rule:'duplicate ids must be canonical-equal and sequences must be unique',code:'CONFLICT'}],
      failures:['BATCH','MESSAGE','CONFLICT','WINDOW_FULL']
    }),
    cursor:call({},'integer'),messages:call({},{...batch,semantics:'full-window'})
  })
  const stored=obj({id:'string',version:'string',value:'record'},'stored-record')
  const storedArray={...stored,type:'stored-record[]'}
  methods('core.record.sqliteRecords',{
    create:call({key:id,value:'record'},stored,undefined,{failures:['KEY','SCHEMA','DENIED','DUPLICATE']}),
    update:call({key:id,version:id,value:'record'},stored,undefined,{failures:['KEY','VERSION','SCHEMA','DENIED','STALE']}),
    get:call({key:id},{type:'stored-record|null',variants:[stored,{type:'null'}]},undefined,{failures:['KEY','SCHEMA','DENIED']}),
    delete:call({key:id,version:id},'void',undefined,{failures:['KEY','VERSION','DENIED','STALE']}),
    list:call({'options?':obj({'after?':{type:'integer',min:0,safe:true},'limit?':{type:'integer',min:1,max:100}})},
      obj({items:storedArray,next:'integer|null'}),undefined,{failures:['PAGE','SCHEMA','DENIED']})
  })
  methods('core.search.sqliteSearch',{
    refresh:call({},'integer'),
    find:call({query:id,'options?':obj({'limit?':{type:'integer',min:1,max:100}})},storedArray,['demo'],{
      constraints:[{rule:'query.isWellFormed() && !/[\\0\\r\\n]/.test(query)',code:'QUERY'}],
      failures:['CLOSED','NOT_READY','QUERY','LIMIT','DENIED']
    }),
    close:call({},'void')
  })
  for(const name of ['memoryStorage','sqliteStorage'])methods('core.kv.'+name,{
    get:call({key:id},obj({found:'boolean','value?':{type:'json-value',requiredWhen:{found:true}}})),
    set:call({key:id,value:'json-value'},'void'),delete:call({key:id},'boolean')
  })
  methods('core.config.config',{
    get:call({key:id},obj({source:'user|application|default',value:'string|integer|boolean'})),
    set:call({key:id,value:'string|integer|boolean'},'void'),reset:call({key:id},'boolean')
  })
  const destroy=call({},'void')
  const dirty=call({},'boolean')
  const registry={
    register:call({name:id,version:sequence,mount:'callback'},'element-registry'),
    get:call({name:id,version:sequence},'callback|undefined')
  }
  methods('ui.registry',registry)
  methods('ui.task-dag.registerDagCard',registry)
  methods('ui.messages',{update:call({batch},'boolean'),isDirty:dirty,hasText:dirty,cursor:call({},'integer'),destroy})
  methods('ui.editor',{
    getValue:call({},'string'),setValue:call({value:'string'},'void'),clear:call({},'void'),
    isDirty:dirty,setReadonly:call({value:'boolean'},'void'),focus:call({},'void'),destroy
  })
  methods('ui.form',{readValues:call({},'record'),isDirty:dirty,lock:call({},'void'),destroy})
  methods('ui.form.mountFields',{read:call({},'record'),destroy})
  methods('ui.editor.mountDraftEditor',{update:call({},'void'),destroy})
  methods('ui.lifecycle.controlledMount',{update:call({binding:id,value:'domain-value'},'busy|applied|remount|invalid|disposed'),destroy})
  const collectionModel={...obj({'columns?':'string[]','page?':'page','labels?':'record','local?':'list-options',
    'selection?':'string|null','filteredCount?':{type:'integer',min:0,safe:true},
    'authorizedCount?':{type:'integer',min:0,safe:true},
    'back?':obj({cursor:'string|null',focus:'string|null',scroll:'number'},'position[]')}),constraints:[
      {when:{present:'page'},required:['columns']}
    ]}
  methods('ui.collection.mountCollection',{update:call({model:collectionModel},'applied|disposed',undefined,{failures:['PAGE']}),destroy})
  for(const name of ['ui.graph.mountGraph','ui.task-dag.mountTaskDag']){
    methods(name,{update:call({next:shapeOf(signatures[name].parameters[1])},'void'),
      focus:call({id},'boolean'),fitView:call({},'void'),destroy})
  }
  for(const name of ['ui.graph-editor.mountGraphEditor','ui.task-dag.mountReview'])methods(name,{destroy})
  signatures['ui.graph.layeredLayout'].keywords=['布局']
  const progress=obj({label:{type:'string',minLength:1,maxLength:256},status:'running|completed|cancelled|failed','value?':{type:'number',min:0,max:1}})
  methods('ui.progress.mountProgress',{
    update:call({id,state:progress},'remount|applied|disposed|invalid',['job-1',{label:'Demo',status:'running',value:0}]),
    destroy:call({},'void')
  })
  signatures['ui.progress.mountProgress'].callbacks={
    subscribe:call({id,emit:'callback'},'unsubscribe',undefined,{direction:'host-option'}),
    emit:call({state:progress},'void',undefined,{direction:'subscribe-argument'}),
    cancel:call({id},'host-result',undefined,{direction:'host-option'}),
    onFailure:call({id},'void',undefined,{direction:'host-option'})
  }
  const objectSchema={type:'object-schema',variants:[
    obj({type:{type:'string',enum:['object']},properties:{type:'record',values:'object-schema'},'nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['array']},items:'object-schema','itemKey?':'string',
      'maxItems?':{type:'integer',min:0,safe:true},'minItems?':{type:'integer',min:0,safe:true},
      'unique?':'boolean','nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['number']},'min?':'number','max?':'number','enum?':'number[]','nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['integer']},'min?':'number','max?':'number','enum?':'integer[]','nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['boolean']},'enum?':'boolean[]','nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['string']},'enum?':'string[]',
      'minLength?':{type:'integer',min:0,safe:true},'maxLength?':{type:'integer',min:0,safe:true},
      'nullable?':'boolean','required?':'boolean'}),
    obj({type:{type:'string',enum:['reference']},'enum?':'string[]','nullable?':'boolean','required?':'boolean'})
  ]}
  for(const name of ['core.record.sqliteRecords','core.dataset.importJsonl','agent.model.generate'])
    signatures[name].definitions={'object-schema':objectSchema}
  const fieldSchema={...objectSchema,type:'field-schema'}
  for(const name of ['core.fields.validateFields','core.fields.validateSchema'])
    signatures[name].definitions={'field-schema':fieldSchema,'object-schema':objectSchema}
  signatures['core.dataset.importJsonl'].additionalFailures=['VALUE']
  const graphItem=name=>({type:name,fields:graph.fields.find(f=>f.name===name+'s').fields})
  const graphTypes={
    node:graphItem('node'),edge:graphItem('edge'),
    'node-set':{type:'Set',items:'node-id'},
    'graph-v1':{...graph,constraints:[
      {when:{'edges[].kind':'data'},required:['edges[].from.port','edges[].to.port']},
      {when:{'edges[].kind':['control','reference']},forbidden:['edges[].from.port','edges[].to.port']}
    ]},
    port:obj({id,direction:'in|out',typeRef:id,many:'boolean'}),
    endpoint:obj({node:id,'port?':id})
  }
  for(const name of ['core.graph.graphIndex','core.dag.analyzeDag','core.dag.validateDag',
    'core.task-dag.bindTask','core.graph-change.graphDiff','core.graph-change.applyChanges','core.task-dag.selectionIndex',
    'core.task-dag.projectTasks','ui.graph.mountGraph','ui.task-dag.mountTaskDag',
    'ui.graph-editor.mountGraphEditor','ui.task-dag.mountReview'])signatures[name].definitions=graphTypes
  for(const name of ['core.graph.graphIndex','core.dag.analyzeDag','core.dag.validateDag'])
    signatures[name].additionalFailures=['PORT','EDGE']
  signatures['core.localization.localization'].definitions={
    'locale-dictionaries':{type:'record',values:{type:'record',values:{type:'string'}}}
  }

  const transactionWork={type:'callback',mode:'sync',
    parameters:fields({read:'callback',write:'callback'}),result:{type:'domain-value'}}
  for(const [name,codes] of Object.entries({
    'core.graph-store.memoryGraphStore':['BUSY','TX_CLOSED','ASYNC'],
    'core.graph-store.sqliteGraphStore':['TX_CLOSED','ASYNC','sqlite'],
    'core.storage.borrowedGraphStore':['TX_CLOSED','ASYNC']
  }))signatures[name].result.invoke=call({work:transactionWork},'domain-value',undefined,{failures:codes})
  signatures['core.task-dag.selectionIndex'].result.invoke=call({value:'locator'},'locator',undefined,{
    failures:['PROJECTION','SELECTION','SIDE','SCOPE','TARGET','SHAPE','REF','JSON','LIMIT']
  })
  signatures['core.task.flow'].result.invoke=call({input:'domain-value'},'record',undefined,{mode:'promise'})

  const collection=signatures['ui.collection.mountCollection']
  collection.definitions={
    page:{type:'page',variants:['local','cursor','bounded'].map(kind=>obj({
      kind:{type:'string',const:kind},rows:obj({id},'record[]'),
      ...(kind==='local'?{complete:{type:'boolean',const:true}}:
        kind==='cursor'?{'next?':'string|null','snapshot?':'string|null'}:{'reason?':'string'})
    }))},
    'list-options':obj({'query?':'string','sort?':'string','descending?':'boolean',
      'page?':{type:'integer',min:1},'size?':{type:'integer',min:1,max:200}})
  }
  collection.guidance={columns:'Initial columns required. Updates with a page require columns. An absent or null page clears the host.',
    rows:'Use unique nonblank string ids. Local rows hold scalar values. Sort only by a declared column.'}
  collection.exampleInputs={initial:{columns:['title'],page:{kind:'local',complete:true,rows:[{id:'a',title:'Inbox'}]}}}
  collection.additionalFailures=['PAGE','BAD_LIST','BAD_ROW','BAD_ROWS','BAD_ID']
  collection.result.calls.update.failures=[...collection.additionalFailures]
  cursor.additionalFailures=['REF','SHAPE','JSON','LIMIT']
  cursor.result.invoke.failures.push('JSON','LIMIT')
  signatures['core.document.documentBlocks'].additionalFailures=['OPTIONS','ENUM','RANGE','VALUE','CHUNK','ENCODING','POSITION','JSON']
  firstUse(signatures,{call,obj})
  signatures['core.media.probeMedia'].prerequisites={
    host:'authorized executor',program:'ffprobe',path:'authorized absolute file on executor',
    localBinding:{entry:'@kaicreator/de-executor',symbol:'local',parameter:'host.executor'}
  }
}
