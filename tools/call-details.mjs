// Enrich the existing R11 descriptors at catalog build time. These are data,
// never executable bindings. Preserve result.methods for older readers.
export function addCallDetails(signatures,{fields,obj,graphRef}){
  const call=(params,result,exampleArgs)=>({
    parameters:fields(params),result:typeof result==='string'?{type:result}:result,
    ...(exampleArgs?{exampleArgs}:{})
  })
  function methods(id,calls){
    const {result}=signatures[id]
    if(JSON.stringify(Object.keys(calls).sort())!==JSON.stringify(result.methods.toSorted()))
      throw Error('METHOD_DRIFT '+id)
    result.calls=calls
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
      'values?':{type:'record',requiredWhen:{kind:'edit'}}}),bindFrom:'snapshot(state)'}},result),
    follow:call({previous:'task-state',input:startInput},'task-state'),
    fields:call({},'task-field[]')
  })
  methods('core.task.structured',{
    start:call({input:obj({id,'context?':'record','values?':'record'})},'task-state',[{id:'i-1'}]),
    advance:call({state:'task-state',event:obj({revision:'integer',kind:'edit|accept',
      'values?':{type:'record',requiredWhen:{kind:'edit'}}})},result),
    fields:call({},'task-field[]')
  })
  const ref={host:'local',scope:'demo',graphId:'g',revision:'1'}
  const cursor=signatures['core.task-dag.runCursor']
  cursor.exampleArgs=[ref,'run-1']
  cursor.result.invoke=call({event:obj({ref:{...graphRef,sameAs:'ref'},runId:{...id,sameAs:'runId'},sequence})},
    {type:'string',enum:cursor.result.returns},[{ref,runId:'run-1',sequence:1}])
  cursor.result.invoke.onGap='reload'
  const conversationId='chat-1'
  const message={v:{type:'integer',enum:[1]},conversationId:{...id,sameAs:'conversationId'},id,senderId:id,
    sequence:{...sequence,greaterThan:'options.after ?? 0'},type:id,payload:'object'}
  const batch={...obj(message,'committed-message[]'),maxItems:5000}
  signatures['ui.history'].exampleArgs=[conversationId]
  methods('ui.history',{
    merge:call({batch},batch,[[{v:1,conversationId,id:'msg-1',senderId:'u',sequence:1,type:'text',payload:{text:'ok'}}]]),
    cursor:call({},'integer'),messages:call({},batch)
  })
  const stored=obj({id:'string',version:'string',value:'record'},'stored-record')
  methods('core.record.sqliteRecords',{
    create:call({key:id,value:'record'},stored),update:call({key:id,version:id,value:'record'},stored),
    get:call({key:id},'stored-record|null'),delete:call({key:id,version:id},'void'),
    list:call({'options?':obj({'after?':'integer','limit?':{type:'integer',min:1,max:100}})},obj({items:'stored-record[]',next:'integer|null'}))
  })
  methods('core.search.sqliteSearch',{
    refresh:call({},'integer'),find:call({query:id,'options?':obj({'limit?':{type:'integer',min:1,max:100}})},'stored-record[]',['demo']),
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
  methods('ui.collection.mountCollection',{update:call({model:signatures['ui.collection.mountCollection'].parameters[1].type},'applied|disposed'),destroy})
  for(const name of ['ui.graph.mountGraph','ui.task-dag.mountTaskDag']){
    methods(name,{update:call({next:signatures[name].parameters[1].type},'void'),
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
    subscribe:call({id,emit:'callback'},'unsubscribe'),emit:call({state:progress},'void'),cancel:call({id},'host-result'),onFailure:call({id},'void')
  }
  signatures['core.media.probeMedia'].prerequisites={
    host:'authorized executor',program:'ffprobe',path:'authorized absolute file on executor',
    localBinding:{entry:'@kaicreator/de-executor',symbol:'local',parameter:'host.executor'}
  }
}
