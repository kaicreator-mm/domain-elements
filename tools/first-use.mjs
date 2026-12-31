// Build-time data only. Host bindings are described separately from literal arguments.
import {createHash} from 'node:crypto'

export function firstUse(s,{call,obj}){
  const text={type:'string',required:true,minLength:1}
  const row={type:'object',properties:{title:text}}
  const nested={type:'object',properties:{items:{type:'array',required:true,items:row}}}
  const sample={title:'demo Inbox'}
  const append=(entry,key,values)=>{entry[key]=[...new Set([...(entry[key]??[]),...values])]}
  const validationFailures=['TYPE','SHAPE','FIELD','ITEM_ID','ENUM','OBJECT','UNKNOWN_FIELD','REQUIRED','RANGE','LENGTH','VALUE','FIELD_LIMIT','ARRAY','JSON','LIMIT']
  for(const name of ['validateSchema','validateFields']){
    const entry=s['core.fields.'+name]
    append(entry,'additionalFailures',validationFailures)
    entry.exampleArgs=[nested,{items:[sample]}]
    entry.guidance={
      schema:'Put required on each property. Unknown keys are rejected. Do not use a JSON Schema required array.',
      invalidSchema:'throws',
      invalidValue:name==='validateSchema'?'inspect ok and error.code, error.path':'throws',
      path:'validateSchema error.path contains string property keys and integer array indices. validateFields throws coded errors without this result path.',
      validation:'Value mismatches keep concrete codes such as LENGTH, ENUM, RANGE, VALUE and UNKNOWN_FIELD; invalid schemas throw separately. Array shape and uniqueness errors point to the array property.'
    }
  }
  const draft=s['core.draft.draftController']
  draft.exampleArgs=[{host:'local',tenant:'demo',actor:'reader',kind:'notes',target:'one',
    authEpoch:'1',baseRef:'b',schemaRef:'s',contextRef:'c'},'{}']
  draft.guidance={failureField:'message',invalidEdit:'Inspect read().error. Failed parsing returns INVALID.',
    begin:'Edit first. Pass an unused request, current identity and the latest epoch.',
    settle:'After applied, rebase onto a new controller. Destroy releases pending requests.'}
  const graph={schema:'graph.v1',ref:{host:'local',scope:'demo',graphId:'flow',revision:'1'},sourceDigest:'v1',
    nodes:['a','b'].map((id,i)=>({id,label:id,ports:[{id:'p',direction:i?'in':'out',typeRef:'text',many:false}]})),
    edges:[{id:'ab',kind:'data',from:{node:'a',port:'p'},to:{node:'b',port:'p'}}]}
  for(const id of ['core.graph.graphIndex','core.dag.analyzeDag','core.dag.validateDag']){
    s[id].exampleArgs=[graph]
    s[id].guidance={data:'out to in with matching typeRef',reference:'excluded from dependency order',
      cycles:'cycles[].members contains cycle members; blocked contains only non-cycle nodes downstream of a cycle. validateDag throws CYCLE.'}
  }
  s['core.graph-change.graphDiff'].guidance={
    direct:'Changed node ids, destinations of changed non-reference edges and nodes affected by reordering.',
    potential:'Downstream nodes reached through data edges.',
    recheck:'Downstream nodes reached through control edges.',
    errors:'Read the concrete validator error.code, for example JSON, LIMIT or SCHEMA; do not assume one umbrella SHAPE error.'}
  s['ui.graph.layeredLayout'].exampleArgs=[[['a'],['b']]]
  s['ui.graph.layeredLayout'].guidance={container:'Map',key:'node id',value:'Object {x,y,width,height} with finite numbers for each node.',
    duplicates:'Use unique ids. A later position overwrites an earlier one.'}
  const locale=s['core.localization.localization']
  locale.exampleArgs=[{en:{'app.title':'Inbox'}},{locale:'en'}]
  locale.guidance={missing:null,lookup:'Returns {text,locale} on a hit and null when no locale has the key.',
    nested:'Nested message objects throw MESSAGE.',format:'Flat string keys per locale. Dots are literal, not paths.'}

  const scope={host:'local',tenant:'demo',actor:'reader',kind:'notes',target:'inbox'}
  for(const id of ['core.record.sqliteRecords','core.kv.memoryStorage','core.kv.sqliteStorage']){
    const entry=s[id]
    entry.exampleInputs={scope}
    entry.guidance={authorize:'Compare scope by value. The host must return true on each access. Revocation throws DENIED.',
      cleanup:'Caller owns any supplied database.'}
  }
  const records=s['core.record.sqliteRecords']
  records.keywords=['local records','本地记录','versioned records']
  records.exampleInputs.schema=row
  for(const method of ['create','update','get','list'])append(records.result.calls[method],'additionalFailures',validationFailures)
  records.result.calls.create.exampleArgs=['note',sample]
  records.result.calls.get.exampleArgs=['note']
  records.guidance.version='Pass the latest returned version to update/delete. A stale token throws STALE.'
  records.guidance.validation='Value validation propagates concrete field errors such as LENGTH, ENUM, RANGE and UNKNOWN_FIELD; do not replace them with SCHEMA.'
  const search=s['core.search.sqliteSearch']
  search.exampleInputs={fields:['title']}
  search.guidance={sequence:['refresh','find','close'],access:'Reads recheck authorization. Refresh after mutations.'}
  const dataset=s['core.dataset.importJsonl']
  append(dataset,'additionalFailures',validationFailures)
  const utf8=JSON.stringify(sample)+'\n'
  dataset.exampleInputs={options:{schema:row,batchSize:1,source:{path:'sample.jsonl',
    bytes:Buffer.byteLength(utf8),sha256:createHash('sha256').update(utf8).digest('hex')}}}
  dataset.fixture={utf8}
  dataset.guidance={chunks:'Supply an iterable of UTF-8 Uint8Array chunks, including the final newline in this fixture.',
    stage:'Keep batches of {line,value} private. Lines start at 1.',
    commit:'Publish only on commit(receipt) after integrity checks.',
    rollback:'Discard staged data on rollback. Preflight errors can occur before staging.',
    validation:'Row validation preserves concrete codes such as LENGTH, ENUM, RANGE and VALUE; a row validation error also exposes error.line.'}
  const config=s['core.config.config']
  append(config,'additionalFailures',['VALUE','LENGTH','RANGE','ENUM','SCHEMA','DEFAULT'])
  config.guidance={validation:'Preference validation preserves concrete codes: closed string enums throw ENUM and bounded numbers throw RANGE. LENGTH is conditional on string length constraints.'}
  s['data.batch.distinctBatches'].guidance={maxRows:'Exceeding maxRows throws a plain Error with message LIMIT and no error.code.'}
  s['core.document.documentBlocks'].guidance={markdown:'Provide a CommonMark parser. Fenced blocks use code_block.',
    text:'Original source lines including fences, with LF line endings. start and end are one-based inclusive.'}
  for(const id of ['core.graph-store.memoryGraphStore','core.graph-store.sqliteGraphStore','core.storage.borrowedGraphStore'])
    s[id].guidance={transaction:'Call the returned function with synchronous work(read,write). Never retain the callbacks or return a promise.'}
  append(s['core.fields.validateFields'],'additionalFailures',['SCHEMA'])
  const diagnostic=s['core.fields.validateSchema']
  diagnostic.definitions.segment={type:'segment',variants:[{type:'string'},{type:'integer',min:0}]}
  diagnostic.result.variants.forEach((variant,i)=>Object.assign(variant.fields[0],{const:i===0,valueType:'boolean'}))
  append(dataset,'additionalFailures',['SCHEMA','SINK','CHUNK','ENCODING','EMPTY_LINE','EMPTY_DATASET','INVALID_JSON','DUPLICATE_FIELD'])
  dataset.errorFields={line:{type:'integer',min:1,when:'row decoding, parsing or validation'}}
  search.result.calls.refresh.failures=['TEXT','DENIED','CLOSED','LIMIT']
  s['data.batch.distinctBatches'].failureFields={CONFIG:'message',LIMIT:'message'}
  s['core.kv.memoryStorage'].guidance.cleanup='Host owns the Map. Reopening with the same scope retains data. No close method.'
  for(const name of ['core.graph.graphIndex','core.graph-change.graphDiff','core.dag.analyzeDag','core.dag.validateDag'])
    append(s[name],'additionalFailures',['SCHEMA','JSON','LIMIT','SHAPE','REF','NODE','DUPLICATE_NODE','PORT',
      'EDGE','DUPLICATE_EDGE','DANGLING','CARDINALITY','TYPE'])
  const graphResult=s['core.graph.graphIndex'].result
  graphResult.methods=["walk","subgraph"]
  graphResult.maps={nodes:{key:'node-id',value:'node'},edges:{key:'edge-id',value:'edge'},
    up:{key:'node-id',value:'Set<node-id>'},down:{key:'node-id',value:'Set<node-id>'}}
  graphResult.calls={
    walk:call({ids:'node-id[]','direction?':'up|down'},'node-id[]',[['a']],{failures:['NODE']}),
    subgraph:call({ids:'node-id[]'},obj({ref:'graph-ref',complete:'false',nodes:'node[]',edges:'edge[]'}),[['a']],{failures:['NODE']})
  }
  const identity=draft.parameters[0].type
  const current={type:identity,fields:draft.parameters[0].fields}
  const state=obj({raw:'string',parsed:'unknown',validated:'unknown',applied:'unknown',error:'string|null|undefined',
    dirty:'boolean',rebase:'boolean',epoch:'integer',pending:'string[]'},'draft-state')
  draft.result.calls={
    read:call({},state,undefined,{failures:['DISPOSED']}),
    edit:call({value:'string'},state,['{}'],{failures:['LIMIT','DISPOSED']}),
    matches:call({current,version:'integer'},'boolean'),
    begin:call({request:'string',current,version:'integer'},'domain-value',undefined,{failures:['STALE','IDENTITY','DISPOSED']}),
    settle:call({request:'string',current,state:'applied|rejected'},'boolean'),
    destroy:call({},'void')
  }
  draft.result.calls.matches.failures=['IDENTITY']
  draft.result.calls.settle.failures=['DISPOSED','IDENTITY']
  graphResult.maps.up.definition=graphResult.maps.down.definition='node-set'
  const layout=s['ui.graph.layeredLayout']
  layout.additionalFailures=['invalid-options']
  layout.constraints=[{rule:'dense arrays, nonblank ids of at most 256 UTF-16 units',code:'invalid-layers'},
    {rule:'positive finite width and height, finite gap >= 0, right or down direction, finite coordinates',code:'invalid-options'}]
  s['core.task.definition'].keywords=['task lifecycle','define task','start task']
  s['ui.history'].keywords=['merge messages','chat messages']
  s['core.fields.validateSchema'].keywords=['validate schema','nested fields','验证嵌套字段']
  s['core.dag.analyzeDag'].keywords=['analyze dependencies']
  s['core.search.sqliteSearch'].keywords=['search records','SQLite 检索']
}
