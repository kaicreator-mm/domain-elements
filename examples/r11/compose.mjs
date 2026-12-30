// Static bindings. Only the host supplies handles and authorization callbacks.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {connect,inspect} from '@kaicreator/domain-elements-cli'
import {memoryStorage,sqliteStorage} from '@kaicreator/de-core/kv'
import {config} from '@kaicreator/de-core/config'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {memoryHistory,sqliteHistory} from '@kaicreator/de-core/history'
import {scopedHistory} from '@kaicreator/de-core/storage'
import {graphService,memoryGraphStore,sqliteGraphStore} from '@kaicreator/de-core/graph-store'
import {graphIndex} from '@kaicreator/de-core/graph'
import {applyChanges} from '@kaicreator/de-core/graph-change'
import {analyzeDag,validateDag} from '@kaicreator/de-core/dag'
import {layeredLayout} from '@kaicreator/de-ui/graph'
import {defineTask,structuredTask,taskProcessor} from '@kaicreator/de-core/task'
import {local,read,write,hash} from '@kaicreator/de-file'
import {documentBlocks} from '@kaicreator/de-core/document'
import {importJsonl} from '@kaicreator/de-core/dataset'

const verified=[]
function bind(from,to,path,value){
  const {candidates}=connect(from,to)
  assert.equal(candidates.length,1)
  const [edge]=candidates
  assert.equal(edge.path,path)
  assert.ok(edge.runtime.includes('node'))
  verified.push(edge)
  return edge.project===null?value:value[edge.project]
}
const db=new DatabaseSync(':memory:')
const root=mkdtempSync(join(tmpdir(),'de-r11-'))
const scope={host:'local',tenant:'demo',actor:'a',kind:'demo',target:'demo'}
const allow=()=>true
const schema={type:'object',properties:{title:{type:'string',required:true}}}
try{
  for(const [id,store] of [['memoryStorage',memoryStorage(new Map(),scope,allow)],['sqliteStorage',sqliteStorage(db,scope,allow)]]){
    const prefs=config(bind('core.kv.'+id,'core.config.config','storage',store),{dark:{type:'boolean'}},{dark:false})
    prefs.set('dark',true)
    assert.equal(prefs.get('dark').value,true)
  }
  const records=sqliteRecords(db,scope,allow,schema)
  records.create('a',{title:'test'})
  const search=sqliteSearch(bind('core.record.sqliteRecords','core.search.sqliteSearch','records',records),['title'])
  try{search.refresh();assert.equal(search.find('test')[0].id,'a')}finally{search.close()}
  for(const [id,store] of [['memory',memoryHistory()],['sqlite',sqliteHistory(db)]]){
    const inbox=scopedHistory(bind('core.history.'+id,'core.storage.scopedHistory','storage',store),scope,allow)
    inbox.append({v:1,id:'m',conversationId:'c',senderId:'a',type:'text',payload:{text:'ok'}})
    assert.equal(inbox.list('c')[0].payload.text,'ok')
  }
  const graph={schema:'graph.v1',ref:{host:'local',scope:'s',graphId:'g',revision:'1'},sourceDigest:'d',nodes:[],edges:[]}
  const changed=applyChanges(graph,[{op:'addNode',value:{id:'a',label:'A',ports:[]}}])
  for(const [id,tx] of [['memoryGraphStore',memoryGraphStore()],['sqliteGraphStore',sqliteGraphStore(db)]]){
    const service=graphService(bind('core.graph-store.'+id,'core.graph-store.graphService','transaction',tx),
      {authorize:allow,basis:()=> 'baseline'})
    const ref=service.initialize('a',changed)
    assert.deepEqual(service.read('a',ref),changed)
  }
  const changes='core.graph-change.applyChanges'
  const analysis=analyzeDag(bind(changes,'core.dag.analyzeDag','graph',changed))
  const checked=validateDag(bind(changes,'core.dag.validateDag','graph',changed))
  assert.deepEqual(analysis,checked)
  assert.deepEqual(analyzeDag(bind('core.graph.graphIndex','core.dag.analyzeDag','graph',graphIndex(changed))),analysis)
  assert.ok(layeredLayout(bind('core.dag.validateDag','ui.graph.layeredLayout','layers',checked)).has('a'))
  const task=structuredTask({fields:[{name:'title',type:'string'}]})
  const def=defineTask({id:'t',version:'1',goal:'demo',checkResult:allow,
    implementation:bind('core.task.structured','core.task.definition','options.implementation',task)})
  assert.equal(def.start({id:'i',contextVersion:'1'}).status,'draft')
  const processor=taskProcessor(bind('core.task.structured','core.task.processor','task',task))
  assert.equal(processor.process(task.start({id:'i'}),{id:'m',type:'text',v:1,conversationId:'c',payload:{text:'ok'}},
    {actor:'a',taskId:'i',conversationId:'c',revision:0}).request.kind,'interpret')
  const endpoints=new Map([['disk',local(root)]])
  const ref={endpoint:'disk',path:'sample.jsonl'}
  const data=Buffer.from('{"title":"example"}\n')
  await write(endpoints,{...ref,data})
  const blocks=await documentBlocks(bind('file.read','core.document.documentBlocks','chunks',read(endpoints,ref)))
  assert.equal(blocks[0].text,data.toString().trim())
  const source={path:ref.path,sha256:await hash(endpoints,ref),bytes:data.length}
  let count=0
  const receipt=await importJsonl(bind('file.read','core.dataset.importJsonl','chunks',read(endpoints,ref)),
    {source,schema},{stage(batch){count+=batch.length},commit(){},rollback(){count=0}})
  assert.equal(receipt.rows,1)
  assert.equal(count,1)
  const expected=inspect().flatMap(d=>connect(d.id).candidates).filter(c=>c.runtime.includes('node'))
  assert.deepEqual(new Set(verified),new Set(expected))
  console.log(JSON.stringify({ok:true,result:{nodeRoutes:verified.length}}))
}finally{db.close();rmSync(root,{recursive:true,force:true})}
