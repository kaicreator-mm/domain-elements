import test from 'node:test'
import assert from 'node:assert/strict'
import {conversationRow,revisionPlan,designerShadow,expandedShadow} from '../examples/r8/host-shadow.mjs'
import {fileDraft} from '../examples/r7/ports.mjs'
import {stagePatch} from '../examples/task-dag/ports.mjs'
import {draftController} from '../packages/core/draft.mjs'
import {collection} from '../packages/ui/collection.mjs'
const identity=Object.fromEntries('host tenant actor kind target authEpoch baseRef schemaRef contextRef'.split(' ').map(k=>[k,k]))
const trap=()=>assert.fail('shadow read attempted write')

test('R8-10 pinned workbench preserves order, independent counters and navigation',()=>{
  const q=collection()
  const query={scope:'t',authEpoch:'1',timeZone:'Asia/Yangon',size:2,sort:'desc',filter:'',snapshot:'s'}
  q.reset(query)
  const first={kind:'cursor',rows:[{id:'C'},{id:'A'}],snapshot:'s',next:'B'}
  q.accept(q.request(),first)
  q.accept(q.request('filteredCount'),3)
  q.accept(q.request('authorizedCount'),9)
  q.position('A',14)
  q.accept(q.request('page','next'),{...first,rows:[{id:'B'}],next:null})
  q.accept(q.request('page','back'),first)
  const {page,focus,scroll,filteredCount,authorizedCount}=q.read()
  assert.deepEqual([page.rows.map(x=>x.id),focus,scroll,filteredCount,authorizedCount],[['C','A'],'A',14,3,9])
  const late=q.request()
  q.reset({...query,authEpoch:'2'})
  assert.equal(q.accept(late,first),false)
  assert.equal(q.read().page,null)
})

test('R8-10 file preview and old rounds cannot send a command',()=>{
  const f={subject:'u',path:'a',baseTree:'t',blob:'b',text:'old',writable:true}
  const draft=fileDraft(identity,f,{draftKey:x=>x.subject+'/'+x.path,preview:(_,current,text)=>{
    if(!current.writable)throw Error('DENIED')
    return {text}
  },write:trap})
  draft.controller.edit('new')
  assert.deepEqual(draft.preview(f,'edit'),{text:'new'})
  for(const changed of [{subject:'u2'},{baseTree:'t2'},{blob:'b2'},{writable:false}])
    assert.throws(()=>draft.preview({...f,...changed},'edit'))
  const target={kind:'TASK',key:'k'}
  for(const round of [1,2]){
    const summary={round,requestId:'r'+round,fromExclusive:round-1,toInclusive:round}
    const request={requestId:summary.requestId,round,conversationId:'c',target}
    const row={summary,request,state:'WAITING'}
    assert.deepEqual(conversationRow('a','c',target,row,()=>true),{thread:'c',round,through:round,state:'WAITING',readonly:true})
    assert.throws(()=>conversationRow('a','c',target,row,()=>false),/DENIED/)
    assert.throws(()=>conversationRow('a','c',target,{...row,state:'NOT_EXECUTED'},()=>true),/REQUEST/)
  }
})

test('R8-10 seven stage patches are previewed only in their source scope',()=>{
  const key={projectId:'p',versionId:'v',phase:'implementation',taskId:'A'}
  const ref={host:'stage',scope:'["p","v","implementation"]',graphId:'DAG',revision:'1'}
  const patches=[{op:'addTask',key:{...key,taskId:'B'},goal:'goal',dependsOn:[key]},
    {op:'remove',key},{op:'reorder',key,before:null},{op:'setDependencies',key,dependsOn:[]},
    {op:'reviseGoal',key,goal:'next'},{op:'splitTask',key,children:[{taskId:'A1',goal:'child'}]},
    {op:'reviewInputs',key,reason:'change',inputs:[{kind:'file',refId:'f',label:'file',digest:'a'.repeat(64),mediaType:'text/plain',origin:'repo'}]}]
  for(const patch of patches){
    const fixed=()=>({ok:true,value:structuredClone(patch)})
    assert.deepEqual(stagePatch(ref,patch,fixed).payload,patch)
    assert.throws(()=>stagePatch({...ref,scope:'other'},patch,fixed),/PATCH/)
  }
})

const proposal={template_id:'x',method_id:'x',preset_id:'x'}
const baseRef={id:'x',revision:3,digest:'d'}
const tabs=['template','method','preset','eval']
const spec=tab=>({identity,tab,storeRevision:3,baseProtocolId:'e',baseRef})
test('R8-11 four revision profiles retain distinct lineage',()=>{
  for(const tab of tabs){
    const actual=revisionPlan({...spec(tab),proposal})
    assert.deepEqual(actual,{id:'x',protocolId:tab==='eval'?'e':null,expectedRevision:3,revision:4,
      parent:tab==='template'?baseRef:null,parentDigest:tab==='method'?'d':null})
    const fork=revisionPlan({...spec(tab),baseRef:null,baseProtocolId:null,proposal})
    assert.equal(fork.expectedRevision,0)
    assert.equal(fork.revision,1)
  }
})
function fixture(tab,validate){
  const binding=spec(tab)
  const c=draftController(identity,JSON.stringify(proposal))
  let writes=0
  const preview=designerShadow(c,{snapshot:()=>binding,authorized:b=>!b.revoked,
    prepare:p=>p,validate,save(){writes++},run:trap,confirm:trap})
  return {preview,binding,c,verify:()=>assert.equal(writes,0)}
}
test('R8-11 host validation flags and digest requirements are tab specific',async()=>{
  for(const tab of tabs){
    const template=tab==='template'
    const result={config_valid:!template,valid:template,protocol_digest:'e',template_digest:'t'}
    const f=fixture(tab,async()=>result)
    assert.equal((await f.preview()).readonly,true)
    result.valid=!template
    result.config_valid=template
    await assert.rejects(f.preview(),/INVALID/)
    if(template||tab==='eval'){
      result.valid=result.config_valid=true
      delete result.protocol_digest
      delete result.template_digest
      await assert.rejects(f.preview(),/INVALID/)
    }
    f.verify()
  }
})
test('R8-11 edits, supersession, withdrawal or project switch invalidate pending validation',async()=>{
  for(const change of ['edit','revoke','project','confirmation','newer']){
    const pending=[]
    const f=fixture('template',()=>new Promise(r=>pending.push(r)))
    const p=f.preview()
    if(change==='edit')f.c.edit('{')
    if(change==='revoke')f.binding.revoked=true
    if(change==='project')f.binding.identity={...identity,target:'other'}
    if(change==='confirmation')f.binding.confirmationGeneration=2
    if(change==='newer'){
      const next=f.preview()
      pending[1]({valid:true,template_digest:'2'})
      await next
    }
    pending[0]({valid:true,template_digest:'1'})
    await assert.rejects(p,/STALE/)
    if(change==='edit')assert.equal(f.c.read().raw,'{')
    f.verify()
  }
})
test('R8-11 expanded cells are read-only, mapped and never authorize a run',()=>{
  const args={source:{host:'templates',scope:'p',graphId:'t',revision:'1'},templateDigest:'d',baseIds:new Set(['train','score']),
    validation:{valid:true,dag_digest:'g',template_digest:'d',training_authorized:false,runnable:false,autostart:false,
      dag:{nodes:[{base_id:'train',id:'a',depends_on:[]},{base_id:'score',id:'b',depends_on:['a']}]}}}
  assert.deepEqual(expandedShadow(args).map(x=>[x.baseId,x.cellId,x.readonly]),[['train','a',true],['score','b',true]])
  assert.throws(()=>expandedShadow({...args,templateDigest:'stale'}))
  assert.throws(()=>expandedShadow({...args,baseIds:new Set(['train'])}))
  args.validation.training_authorized=true
  assert.throws(()=>expandedShadow(args),/AUTHORITY/)
})
