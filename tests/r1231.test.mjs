import test from 'node:test'
import assert from 'node:assert/strict'
import {chatPage} from '@kaicreator/de-ui'
import {mountCollection} from '@kaicreator/de-ui/collection'
import {selectModel} from '@kaicreator/de-agent'
import {contract,run,inspect,plan} from '@kaicreator/domain-elements-cli'
import {localization} from '@kaicreator/de-core/localization'
import {documentBlocks} from '@kaicreator/de-core/document'
import {runCursor} from '@kaicreator/de-core/task-dag'

test('C16 empty query is explicit, direct projection strips private message fields',()=>{
  const id='ui.chat.page',m={id:'m',text:'ok',role:'user'}
  for(const x of [null,{messages:[]},{messages:[],query:'',extra:true}]){
    assert.throws(()=>chatPage(x),{code:'BAD_MESSAGE'})
    assert.throws(()=>run([id],x),{code:'CONTRACT_INPUT'})
  }
  const input={messages:[{...m,private:true}],query:''}
  assert.deepEqual(chatPage(input),{visible:[m],total:1})
  assert.throws(()=>run([id],input),{code:'CONTRACT_INPUT'})
})
test('C24 strict profile and policy boundaries even when disabled',()=>{
  const id='agent.llm.route',p=contract(id).usage.example
  assert.deepEqual(selectModel(p),run([id],p))
  for(const mode of ['off','inherit','pin']){
    for(const [bad,code] of [[null,'BAD_POLICY'],[{...p,mode,endpoint:'unused'},'BAD_POLICY'],
      [{...p,mode,profiles:[{...p.profiles[0],apiKey:'unused'}]},'BAD_PROFILE']]){
      assert.throws(()=>selectModel(bad),{code})
      assert.throws(()=>run([id],bad),{code:'CONTRACT_INPUT'})
    }
  }
})
test('C19 validate before clearing the host, including initial and all page kinds',()=>{
  let writes=0
  const host={replaceChildren(){writes++},append(){writes++}}
  for(const x of [null,{}, {columns:[]},{columns:['x','x']}])
    assert.throws(()=>mountCollection(host,x),{code:'PAGE'})
  assert.equal(writes,0)
  const widget=mountCollection(host,{columns:['title']})
  const before=writes
  for(const kind of ['local','bounded','cursor']){
    const page={kind,complete:true,rows:[]}
    for(const x of [{page},{page,columns:[,]},{columns:['x'],page:{kind,rows:null}}])
      assert.throws(()=>widget.update(x),{code:'PAGE'})
  }
  assert.equal(writes,before)
  widget.destroy()
  assert.equal(widget.update(null),'disposed')
})
test('R12.3.1 stable error codes and callable metadata',async()=>{
  assert.throws(()=>localization({'bad_tag':{}}),{code:'LOCALE'})
  await assert.rejects(documentBlocks([Uint8Array.of(0xc3)]),{code:'ENCODING'})
  await assert.rejects(documentBlocks([Uint8Array.of(0xff)]),{code:'ENCODING'})
  const cursor=runCursor(...contract('core.task-dag.runCursor').signature.exampleArgs)
  assert.throws(()=>cursor(null),{code:'EVENT'})
  const sig=id=>contract(id).signature
  for(const key of ['node','edge','node-set'])assert.ok(sig('core.graph.graphIndex').definitions[key])
  for(const name of ['matches','settle'])assert.ok(sig('core.draft.draftController').result.calls[name].failures.includes('IDENTITY'))
  for(const name of ['page','list-options'])assert.ok(sig('ui.collection.mountCollection').definitions[name])
  for(const d of inspect()){
    const {usage}=contract(d.id)
    assert.equal(usage.invocation.cli,d.use==='json-sync')
    if(!usage.invocation.cli)assert.throws(()=>plan([d.id]),{code:'UNKNOWN_ELEMENT'})
    if(d.use==='host-only')assert.equal(usage.invocation.host,true)
  }
})
