import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {validateFields,validateSchema} from '@kaicreator/de-core/fields'
import {memoryStorage,sqliteStorage} from '@kaicreator/de-core/kv'
import {inspect,plan} from '@kaicreator/domain-elements-cli'

const scope={host:'app',tenant:'team',actor:'user',kind:'progress',target:'book'}
const allow=()=>true
const denied={code:'DENIED'}
const schema={type:'object',properties:{rows:{type:'array',required:true,minItems:1,
  items:{type:'object',properties:{score:{type:'integer',required:true,min:0,max:100}}}}}}
test('S01 nested task and exercise errors match legacy codes without mutating inputs',()=>{
  for(const field of ['tasks','练习']){
    const rule={type:'object',properties:{[field]:schema.properties.rows}}
    const value={[field]:[{score:50}]}
    const result=validateSchema(rule,value)
    assert.deepEqual(result,{ok:true,value:validateFields(rule,value)})
    result.value[field][0].score=0
    assert.equal(value[field][0].score,50)
    for(const [row,code,key] of [[{},'REQUIRED','score'],[{score:101},'RANGE','score'],
      [{score:'1'},'VALUE','score'],[{'a/b~':1},'UNKNOWN_FIELD','a/b~']]){
      const input={[field]:[{score:1},row]}
      assert.deepEqual(validateSchema(rule,input),{ok:false,error:{code,path:[field,1,key]}})
      assert.throws(()=>validateFields(rule,input),{code})
    }
  }
})
test('S01 validates and returns the same stable snapshot for accessor inputs',()=>{
  const rule={type:'object',properties:{step:{type:'integer',min:1,required:true}}}
  const changing=()=>{let reads=0;return {get step(){return ++reads<3?1:0}}}
  assert.deepEqual(validateFields(rule,changing()),{step:1})
  assert.deepEqual(validateSchema(rule,changing()),{ok:true,value:{step:1}})
})
test('S01 root, collection, keyed item and schema definition failures',()=>{
  assert.deepEqual(validateSchema(schema,false).error,{code:'OBJECT',path:[]})
  assert.deepEqual(validateSchema(schema,{rows:[]}).error,{code:'ARRAY',path:['rows']})
  const keyed={type:'array',itemKey:'key',items:{type:'object',properties:{key:{type:'string'},n:{type:'integer'}}}}
  assert.deepEqual(validateSchema(keyed,[{key:'x',n:null}]).error,{code:'VALUE',path:[0,'n']})
  assert.deepEqual(validateSchema(keyed,[{key:'x'},{key:'x'}]).error,{code:'ITEM_ID',path:[1,'key']})
  assert.throws(()=>validateSchema({type:'wrong'},{}),{code:'TYPE'})
})
for(const adapter of ['Map','SQLite']){
  function setup(t){
    if(adapter==='Map'){
      const map=new Map()
      return (s=scope,auth=allow)=>memoryStorage(map,s,auth)
    }
    const db=new DatabaseSync(':memory:')
    t.after(()=>db.close())
    return (s=scope,auth=allow)=>sqliteStorage(db,s,auth)
  }
  test('S02 '+adapter+' roundtrip, snapshots, missing, null, replacement and deletion',t=>{
    const bind=setup(t),store=bind(),key="缅甸'\0文"
    assert.deepEqual(store.get(key),{found:false})
    const data={steps:[1,true,'中文']}
    store.set(key,data)
    data.steps.push(null)
    const read=bind().get(key)
    assert.deepEqual(read,{found:true,value:{steps:[1,true,'中文']}})
    read.value.steps.length=0
    assert.equal(store.get(key).value.steps.length,3)
    for(const invalid of [undefined,NaN,1n,{x:undefined},new Date()])assert.throws(()=>store.set(key,invalid))
    assert.equal(store.get(key).value.steps.length,3)
    store.set(key,null)
    assert.deepEqual(store.get(key),{found:true,value:null})
    assert.equal(store.delete(key),true)
    assert.equal(store.delete(key),false)
    assert.throws(()=>store.get(' '),{code:'KEY'})
  })
  test('S02 '+adapter+' immutable scope, all dimensions isolated, revoke and fail closed',t=>{
    const bind=setup(t),s={...scope},calls=[]
    let grant=true
    const a=bind(s,(identity,key,op)=>{
      assert.deepEqual(identity,scope)
      calls.push([key,op])
      return grant
    })
    s.actor='changed'
    a.set('k',7)
    for(const field of Object.keys(scope)){
      const b=bind({...scope,[field]:'other'})
      assert.deepEqual(b.get('k'),{found:false})
      b.set('k',8)
      assert.equal(a.get('k').value,7)
    }
    grant=false
    assert.throws(()=>a.get('k'),denied)
    assert.throws(()=>a.set('k',0),denied)
    assert.throws(()=>a.delete('k'),denied)
    assert.deepEqual(calls.slice(-3),[['k','get'],['k','set'],['k','delete']])
    assert.equal(bind().get('k').value,7)
    assert.throws(()=>bind(scope,()=>Promise.resolve(true)).get('k'),denied)
    assert.throws(()=>bind({...scope,actor:''}),{code:'SCOPE'})
    assert.throws(()=>bind(scope,null),denied)
  })
}
test('S02 disk reopen, host transaction rollback and schema to storage composition',t=>{
  const root=mkdtempSync(join(tmpdir(),'de-kv-'))
  const path=join(root,'学习.db')
  let db
  t.after(()=>{
    if(db?.isOpen)db.close()
    rmSync(root,{recursive:true,force:true})
  })
  db=new DatabaseSync(path)
  const storage=sqliteStorage(db,scope,allow)
  const input={rows:[{score:99}]}
  storage.set('lesson',validateSchema(schema,input).value)
  db.exec('BEGIN')
  storage.delete('lesson')
  db.exec('ROLLBACK')
  db.close()
  db=new DatabaseSync(path)
  assert.deepEqual(sqliteStorage(db,scope,allow).get('lesson'),{found:true,value:input})
})
test('S01/S02 discoverable, no added CLI execution authority',()=>{
  for(const name of ['core.fields.validateSchema','core.kv.memoryStorage','core.kv.sqliteStorage']){
    const d=inspect().find(x=>x.id===name)
    assert.deepEqual(d.runtime,[name.includes('sqlite')?'node':'portable'])
    assert.deepEqual(d.effects,name.includes('kv')?['storage','host-callback']:[])
    assert.throws(()=>plan([name]))
  }
})
test('S02 denied calls have no DDL effects and rollback of first use recovers',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const store=sqliteStorage(db,scope,(_,key)=>key==='ok')
  assert.throws(()=>store.get('secret'),denied)
  const tables=()=>db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
  assert.deepEqual(tables(),[])
  db.exec('BEGIN')
  store.set('ok',1)
  db.exec('ROLLBACK')
  assert.deepEqual(tables(),[])
  assert.deepEqual(store.get('ok'),{found:false})
  store.set('ok',2)
  assert.equal(store.get('ok').value,2)
})
test('S01 JSON limits apply to the exact snapshot returned by a changing getter',()=>{
  const rule={type:'object',properties:{steps:{type:'array',minItems:1,items:{type:'integer',min:1}}}}
  for(const validate of [validateFields,validateSchema]){
    let reads=0
    const input={get steps(){return ++reads===1?[1]:Array(1)}}
    assert.throws(()=>validate(rule,input),{code:'LIMIT'})
  }
})
