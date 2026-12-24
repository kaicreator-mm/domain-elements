import test from 'node:test'
import assert from 'node:assert/strict'
import {describe,search,run} from '../packages/cli/registry.mjs'
import {chatPage,listPage,dagPage} from '@kaicreator/de-ui'
import {selectModel,fitHistory,parseReply} from '@kaicreator/de-agent'
import {canonicalRowJson,reconcileDraft} from '@kaicreator/de-core'
import inv from '../docs/r3/inventory.json' with {type:'json'}
import catalog from '../packages/cli/catalog.json' with {type:'json'}

test('R3 inventory and ten exact Tally references',()=>{
  const files=new Map(inv.files.map(f=>[f.path,f]))
  assert.equal(files.size,273)
  assert.equal(inv.elements.length,26)
  for(const f of files.values())assert.match(f.sha,/^[0-9a-f]{40}$/)
  for(const e of inv.elements)assert.ok(files.get(e.path).exports.includes(e.symbol))
  const prefix=inv.source+'@'+inv.commit+':'
  const linked=catalog.entries.filter(e=>e.origin?.sourceRef?.startsWith(prefix))
  assert.equal(linked.length,10)
  for(const e of linked)assert.ok(files.has(e.origin.sourceRef.slice(prefix.length).split('#')[0]),e.id)
})
test('agent discovers actual browser exports and offline policy',async()=>{
  for(const [q,id] of Object.entries({'Chat 对话页面':'ui.chat.page','Task DAG页面':'ui.dag.page','列表页面':'ui.list.page','模型路由':'agent.llm.route'})){
    assert.equal(search(q)[0].id,id)
    const {browser,example,expected}=describe(id)
    if(id.startsWith('ui.'))assert.equal(typeof (await import(browser.entry))[browser.symbol],'function')
    assert.deepEqual(run([id],example),expected)
  }
})
test('chat projects only display fields and rejects repeated ids',()=>{
  const m={id:'a',text:'<b>Hi</b>',role:'user',internal:1}
  assert.deepEqual(chatPage({messages:[m],query:'hi'}).visible,[{id:'a',text:m.text,role:'user'}])
  assert.throws(()=>chatPage({messages:[m,m]}),/BAD_ID/)
  assert.throws(()=>chatPage({messages:[{...m,role:'unknown'}]}),/BAD_MESSAGE/)
})
const task=(id,dependsOn=[],status='pending')=>({id,label:id,status,dependsOn})
test('DAG fan-in with failed ancestor and inconsistent downstream done',()=>{
  const graph=[task('A',[],'failed'),task('B',['A'],'done'),task('C',['A','B']),task('D')]
  assert.deepEqual(dagPage(graph),{layers:[['A','D'],['B'],['C']],ready:['D'],blocked:['B','C']})
})
test('DAG rejects missing, repeated and cyclic edges',()=>{
  assert.throws(()=>dagPage([task('a',['b'])]),/MISSING_DEPENDENCY/)
  assert.throws(()=>dagPage([task('a',['b','b'])]),/BAD_TASK/)
  assert.throws(()=>dagPage([task('a',['b']),task('b',['a'])]),/CYCLE/)
})
test('list limits search and result fields and clamps pages without mutating input',()=>{
  const rows=[{id:'a',x:11,other:'hidden'},{id:'b',x:2}]
  const q={rows,columns:['x'],size:1,sort:'x'}
  assert.deepEqual(listPage(q).visible,[{id:'b',x:2}])
  assert.equal(listPage({...q,page:22}).page,2)
  assert.equal(listPage({...q,query:'hidden'}).total,0)
  assert.equal(rows[0].id,'a')
  assert.throws(()=>listPage({...q,columns:['__proto__']}),/BAD_LIST/)
  assert.throws(()=>listPage({...q,rows:[{id:'b',x:{}}]}),/BAD_ROW/)
})
test('pin cannot silently fall back and off is terminal',()=>{
  const p={id:'local',limit:100,enabled:true,tools:true,approved:true,available:true}
  const q={profiles:[p],mode:'pin',pin:'other',inputTokens:100,tools:true}
  assert.equal(selectModel(q).reason,'PIN_UNAVAILABLE')
  assert.equal(selectModel({...q,mode:'off'}).reason,'OFF')
  assert.equal(selectModel({...q,pin:p.id}).id,p.id)
  for(const key of ['available','approved','enabled','tools'])
    assert.equal(selectModel({...q,mode:'inherit',profiles:[{...p,[key]:false}]}).reason,'NO_MATCH')
  assert.equal(selectModel({...q,inputTokens:101,pin:p.id}).id,'')
})
test('history uses contiguous whole turns and respects overhead',()=>{
  const turns=[1,8,3].map(cost=>({user:'q',assistant:'a',cost}))
  assert.deepEqual(fitHistory({turns,budget:6,reserved:2}),{turns:turns.slice(-1),used:5,dropped:2})
  assert.throws(()=>fitHistory({turns,budget:0,reserved:1}),/INSUFFICIENT/)
})
test('reply enforces exact keys, fences and duplicate field rejection',()=>{
  const parse=raw=>parseReply({raw,fields:['a']})
  assert.deepEqual(parse('```json\n{"a":"ok"}\n```'),{a:'ok'})
  assert.throws(()=>parse('{"a":"1","a":"2"}'),/DUPLICATE_FIELD/)
  assert.throws(()=>parse('{"a":"1","b":"2"}'),/WRONG_FIELDS/)
  assert.throws(()=>parse('hello'),/INVALID_JSON/)
})
test('draft preserves text, prunes retired keys and rejects ambiguous schema',()=>{
  const draft={text:'abc',form:{a:'1',b:'2'},fields:['b'],revision:2}
  assert.deepEqual(reconcileDraft(draft),{text:'abc',form:{b:'2'},pruned:['a'],revision:2})
  assert.throws(()=>reconcileDraft({...draft,fields:['b','b']}),/INVALID_DRAFT/)
})
test('flat row stable serialization rejects nested values',()=>{
  assert.equal(canonicalRowJson({z:1,a:false}),'{"a":false,"z":1}')
  assert.throws(()=>canonicalRowJson({a:[]}),/INVALID_ROW/)
})
