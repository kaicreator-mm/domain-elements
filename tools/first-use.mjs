// Build-time data only. Host bindings are described separately from literal arguments.
import {createHash} from 'node:crypto'

export function firstUse(s){
  const text={type:'string',required:true,minLength:1}
  const row={type:'object',properties:{title:text}}
  const nested={type:'object',properties:{items:{type:'array',required:true,items:row}}}
  const sample={title:'demo Inbox'}
  for(const name of ['validateSchema','validateFields']){
    const entry=s['core.fields.'+name]
    entry.exampleArgs=[nested,{items:[sample]}]
    entry.guidance={
      schema:'Put required on each property. Unknown keys are rejected. Do not use a JSON Schema required array.',
      invalidSchema:'throws',
      invalidValue:name==='validateSchema'?'inspect ok and error.code, error.path':'throws'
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
      cycles:'analyzeDag reports cycles and blocked nodes separately. validateDag throws CYCLE.'}
  }
  s['ui.graph.layeredLayout'].exampleArgs=[[['a'],['b']]]
  s['ui.graph.layeredLayout'].guidance={container:'Map',key:'node id',value:['x','y','width','height'],
    duplicates:'Use unique ids. A later position overwrites an earlier one.'}
  const locale=s['core.localization.localization']
  locale.exampleArgs=[{en:{'app.title':'Inbox'}},{locale:'en'}]
  locale.guidance={missing:null,format:'Flat string keys per locale. Dots are literal, not paths.'}

  const scope={host:'local',tenant:'demo',actor:'reader',kind:'notes',target:'inbox'}
  for(const id of ['core.record.sqliteRecords','core.kv.memoryStorage','core.kv.sqliteStorage']){
    const entry=s[id]
    entry.exampleInputs={scope}
    entry.guidance={authorize:'Compare scope by value. The host must return true on each access. Revocation throws DENIED.',
      cleanup:'Caller owns any supplied database.'}
  }
  const records=s['core.record.sqliteRecords']
  records.exampleInputs.schema=row
  records.result.calls.create.exampleArgs=['note',sample]
  records.result.calls.get.exampleArgs=['note']
  records.guidance.version='Pass the latest returned version to update/delete. A stale token throws STALE.'
  const search=s['core.search.sqliteSearch']
  search.exampleInputs={fields:['title']}
  search.guidance={sequence:['refresh','find','close'],access:'Reads recheck authorization. Refresh after mutations.'}
  const dataset=s['core.dataset.importJsonl']
  const utf8=JSON.stringify(sample)+'\n'
  dataset.exampleInputs={options:{schema:row,batchSize:1,source:{path:'sample.jsonl',
    bytes:Buffer.byteLength(utf8),sha256:createHash('sha256').update(utf8).digest('hex')}}}
  dataset.fixture={utf8}
  dataset.guidance={chunks:'Supply an iterable of UTF-8 Uint8Array chunks, including the final newline in this fixture.',
    stage:'Keep batches of {line,value} private. Lines start at 1.',
    commit:'Publish only on commit(receipt) after integrity checks.',
    rollback:'Discard staged data on rollback. Preflight errors can occur before staging.'}
  s['core.document.documentBlocks'].guidance={markdown:'Provide a CommonMark parser. Fenced blocks use code_block.',
    text:'Original source lines including fences, with LF line endings. start and end are one-based inclusive.'}
  for(const id of ['core.graph-store.memoryGraphStore','core.graph-store.sqliteGraphStore','core.storage.borrowedGraphStore'])
    s[id].guidance={transaction:'Call the returned function with synchronous work(read,write). Never retain the callbacks or return a promise.'}
  s['core.task.definition'].keywords=['task lifecycle','define task','start task']
  s['ui.history'].keywords=['merge messages','chat messages']
  s['core.fields.validateSchema'].keywords=['validate schema','nested fields','验证嵌套字段']
  s['core.dag.analyzeDag'].keywords=['analyze dependencies']
  s['core.search.sqliteSearch'].keywords=['search records','SQLite 检索']
}
