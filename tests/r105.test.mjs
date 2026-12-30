import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {config} from '@kaicreator/de-core/config'
import {memoryStorage,sqliteStorage} from '@kaicreator/de-core/kv'
import {mountProgress} from '@kaicreator/de-ui/progress'
import {inspect,plan} from '@kaicreator/domain-elements-cli'
const scope={host:'demo',tenant:'team',actor:'a',kind:'records',target:'task'}
const allow=()=>true
const schema={type:'object',properties:{step:{type:'integer',min:1,required:true}}}
function database(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  return db
}
test('S03 stable pages across edits, deletions, and two scopes',t=>{
  const db=database(t)
  for(const target of ['task','学习']){
    const r=sqliteRecords(db,{...scope,target},allow,schema)
    const [a,b,c]=['z','a','课\0'].map(id=>r.create(id,{step:1}))
    assert.throws(()=>r.create('z',{step:2}),{code:'DUPLICATE'})
    assert.throws(()=>r.create('bad',{step:0}),{code:'RANGE'})
    assert.equal(r.get('bad'),null)
    const page=r.list({limit:2})
    assert.deepEqual(page.items,[a,b])
    r.delete('a',b.version)
    r.update('z',a.version,{step:2})
    assert.deepEqual(r.list({after:page.next}),{items:[c],next:null})
    assert.throws(()=>r.list({limit:0}))
  }
})
test('S03 stale writes and ABA rejected, policy checked at use',t=>{
  const db=database(t)
  let granted=true
  const r=sqliteRecords(db,scope,()=>granted,schema)
  const a=r.create('k',{step:1})
  const b=r.update('k',a.version,{step:2})
  assert.throws(()=>r.update('k',a.version,{step:3}),{code:'STALE'})
  assert.throws(()=>r.delete('k',a.version),{code:'STALE'})
  assert.deepEqual(r.get('k'),b)
  r.delete('k',b.version)
  r.create('k',{step:1})
  assert.throws(()=>r.delete('k',a.version),{code:'STALE'})
  granted=false
  for(const op of [()=>r.get('k'),()=>r.list(),()=>r.create('y',{step:1}),()=>r.update('k',a.version,{step:1}),()=>r.delete('k',a.version)])
    assert.throws(op,{code:'DENIED'})
})
test('S03 rejects invalid nested schemas when binding a collection',t=>{
  const db=database(t)
  const invalid={type:'object',properties:{nested:{type:'not-a-type'}}}
  assert.throws(()=>sqliteRecords(db,scope,allow,invalid),{code:'TYPE'})
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all(),[])
})
test('S03 cannot persist a value that changes after validation',t=>{
  const db=database(t),records=sqliteRecords(db,scope,allow,schema)
  let reads=0
  const created=records.create('stable',{get step(){return ++reads<3?1:0}})
  assert.deepEqual(created.value,{step:1})
  assert.deepEqual(records.get('stable').value,{step:1})
  assert.deepEqual(records.list().items[0].value,{step:1})
})
const prefs={lang:{type:'string',enum:['zh','my']},count:{type:'integer',min:1,max:5},audio:{type:'boolean'}}
const defaults={lang:'zh',count:2,audio:true}
for(const mode of ['map','sqlite'])test('APP01 '+mode+' provenance, reset, rejection and isolation',t=>{
  const db=database(t),map=new Map()
  const bind=actor=>{
    const s={...scope,actor,kind:'prefs'}
    return config(mode==='map'?memoryStorage(map,s,allow):sqliteStorage(db,s,allow),prefs,defaults,{count:3})
  }
  const a=bind('a')
  assert.deepEqual(a.get('lang'),{source:'default',value:'zh'})
  a.set('count',5)
  a.set('audio',false)
  assert.deepEqual(bind('a').get('count'),{source:'user',value:5})
  assert.equal(bind('a').get('audio').value,false)
  assert.equal(bind('b').get('count').value,3)
  assert.throws(()=>a.set('count',6))
  assert.throws(()=>a.set('lang','unlisted'))
  assert.throws(()=>a.set('token','unlisted'))
  assert.equal(a.get('count').value,5)
  a.reset('count')
  assert.deepEqual(a.get('count'),{source:'application',value:3})
})
test('APP01 disallow free text and credential fields, validate persisted data',()=>{
  const store=memoryStorage(new Map(),scope,allow)
  for(const name of ['password','apiKey','access_token','secret','pin','passphrase','密码',
    'pwd','passcode','pinCode','pin_number','accessKey','access-key','密碼','pass\u200bword']){
    assert.throws(()=>config(store,{[name]:prefs.lang},{[name]:'zh'}))
  }
  assert.throws(()=>config(store,{x:{type:'string'}},{x:'hi'}))
  assert.throws(()=>config(store,prefs,defaults,{other:true}))
  store.set('lang','bad')
  assert.throws(()=>config(store,prefs,defaults).get('lang'))
})
test('U01 unknown, request vs confirmation, stale subscription, failure and disposal',t=>{
  class Node extends EventTarget{
    children=[]
    append(...items){this.children.push(...items)}
    replaceChildren(...items){this.children=items}
    removeAttribute(k){delete this[k]}
    setAttribute(k,v){this[k]=v}
  }
  const old=globalThis.document
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document})
  globalThis.document={createElement:()=>new Node()}
  const host=new Node(),listeners=[]
  let disposed=0,cancels=0
  const ctl=mountProgress(host,{subscribe:(id,fn)=>{listeners.push(fn);return ()=>disposed++},cancel:()=>cancels++})
  const state={label:'学习',status:'running'}
  ctl.update('lesson',state)
  const [text,bar,button]=host.children[0].children
  assert.equal(bar.value,undefined)
  listeners[0]({...state,value:0})
  assert.equal(bar.value,0)
  button.dispatchEvent(new Event('click'))
  button.dispatchEvent(new Event('click'))
  assert.equal(cancels,1)
  assert.match(text.textContent,/running/)
  listeners[0]({...state,status:'cancelled'})
  assert.match(text.textContent,/cancelled/)
  ctl.update('job',{label:'job',status:'running',value:0.5})
  assert.equal(disposed,1)
  listeners[0](state)
  const current=host.children[0].children[0]
  assert.match(current.textContent,/job/)
  listeners[1]({label:'job',status:'failed'})
  assert.match(current.textContent,/failed/)
  ctl.destroy();ctl.destroy()
  listeners[1](state)
  assert.equal(disposed,2)
  assert.equal(host.children.length,0)
  assert.equal(ctl.update('x',state),'disposed')
})
test('R10.5 discovery keeps execution opt-in',()=>{
  for(const id of ['core.record.sqliteRecords','core.config.config','ui.progress.mountProgress']){
    assert.ok(inspect().some(d=>d.id===id))
    assert.throws(()=>plan([id]))
  }
})

import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('S03 two disk connections, rollback, optimistic collision, reopen and indexed paging',t=>{
  const dir=mkdtempSync(join(tmpdir(),'de 课-')),path=join(dir,'进度.sqlite')
  const connections=[]
  t.after(()=>{
    for(const db of connections)if(db.isOpen)db.close()
    rmSync(dir,{recursive:true,force:true})
  })
  function open(){
    const db=new DatabaseSync(path)
    connections.push(db)
    return sqliteRecords(db,scope,allow,schema)
  }
  const a=open(),b=open()
  connections[0].exec('BEGIN')
  a.create('temp',{step:1})
  connections[0].exec('ROLLBACK')
  assert.equal(a.get('temp'),null)
  const initial=a.create('k',{step:1})
  const current=b.update('k',initial.version,{step:2})
  assert.throws(()=>a.update('k',initial.version,{step:3}),{code:'STALE'})
  const plan=connections[0].prepare('EXPLAIN QUERY PLAN SELECT * FROM de_records_v1 WHERE space=? AND seq>? ORDER BY seq LIMIT ?').all('x',0,10)
  assert.ok(plan.some(row=>row.detail.includes('de_records_page')))
  for(const db of connections)db.close()
  assert.deepEqual(open().get('k'),current)
})

test('APP01 rejected preference inputs never reach storage',()=>{
  let writes=0
  const c=config({set(){writes++}},prefs,defaults)
  for(const [key,value] of [['password','demo'],['count',12],['lang','not-approved'],['audio',{}]])
    assert.throws(()=>c.set(key,value))
  assert.equal(writes,0)
})
