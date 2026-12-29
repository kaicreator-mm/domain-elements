import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Worker} from 'node:worker_threads'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {memoryGraphStore,sqliteGraphStore,graphService} from '@kaicreator/de-core/graph-store'
import {graph,ref,node} from '../examples/task-dag/fixtures.mjs'
const p={schema:'graph.proposal.v1',proposalId:'p',base:ref,basisRef:'b',origin:'chat',
  dialect:'graph.v1',payload:[{op:'addNode',value:node('D')}]}
const opts={authorize:()=>true,basis:()=>'b'}
for(const kind of ['memory','sqlite']){
  function setup(t){
    if(kind==='memory')return memoryGraphStore()
    const db=new DatabaseSync(':memory:')
    t.after(()=>db.close())
    return sqliteGraphStore(db)
  }
  test(kind+' R06 escaped transaction cannot survive rollback',async t=>{
    const tx=setup(t)
    let late
    assert.throws(()=>tx(async(get,put)=>{
      late=put;put('first','x')
      await Promise.resolve()
      put('second','x')
    }),/ASYNC/)
    await new Promise(resolve=>setImmediate(resolve))
    assert.throws(()=>late('escaped','x'),/TX_CLOSED/)
    assert.deepEqual(tx(get=>['first','second','escaped'].map(get)),Array(3).fill(undefined))
  })
  test(kind+' R10 two IDs, one review, one event and immutable history',t=>{
    const tx=setup(t),s=graphService(tx,opts)
    s.initialize('a',graph)
    assert.throws(()=>s.initialize('a',graph),/EXISTS/)
    const first=s.preview('a',p).review.reviewId,other=s.preview('a',p).review.reviewId
    assert.throws(()=>graphService(tx,{...opts,dialect:'v2'}).commit('a',ref,first,'1'),/UNSUPPORTED/)
    assert.throws(()=>s.commit('b',ref,first,'1'),/TARGET/)
    assert.throws(()=>s.commit('a',{...ref,scope:'other'},first,'1'),/TARGET/)
    const r=s.commit('a',ref,first,'1')
    assert.deepEqual(s.commit('a',ref,first,'2'),r)
    assert.deepEqual(s.commit('a',ref,first,'1'),r)
    assert.throws(()=>s.commit('a',ref,other,'2'),/CONFLICT/)
    assert.throws(()=>s.commit('a',ref,other,'3'),/STALE_BASE/)
    assert.equal(s.events('a',ref).length,1)
    assert.deepEqual(s.read('a',ref),graph)
    assert.equal(s.read('a',r.ref).nodes.length,4)
    const limited=graphService(tx,{...opts,authorize:(_,op,x)=>x.revision===ref.revision})
    for(const fn of [()=>limited.head('a',ref),()=>limited.events('a',ref),()=>limited.commit('a',ref,first,'1')])
      assert.throws(fn,/DENIED/)
  })
  test(kind+' basis change, revocation, expiry, rollback after writing head',t=>{
    const tx=setup(t)
    let clock=1,b='b',fail=false
    const s=graphService(fn=>tx((get,put)=>fn(get,(key,value)=>{
      put(key,value)
      if(fail&&JSON.parse(key)[3]==='event')throw Error('fail')
    })),{...opts,basis:()=>b,now:()=>clock,ttl:2})
    s.initialize('a',graph)
    const preview=()=>s.preview('a',p).review.reviewId
    const commit=id=>s.commit('a',ref,id,'request')
    const first=preview()
    b='new';assert.throws(()=>commit(first),/STALE_BASE/);b='b'
    s.revoke('a',ref,first);assert.throws(()=>commit(first),/EXPIRED/)
    const second=preview();clock=3
    assert.throws(()=>commit(second),/EXPIRED/)
    const third=preview()
    fail=true;assert.throws(()=>commit(third),/fail/)
    assert.deepEqual(s.head('a',ref),ref);assert.deepEqual(s.events('a',ref),[])
    fail=false;assert.equal(commit(third).state,'applied')
  })
}
test('SQLite concurrent connections and cold reopen return the same receipt',{timeout:15000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'de-r6-')),path=join(dir,'db.sqlite')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=new DatabaseSync(path),s=graphService(sqliteGraphStore(db),opts)
  s.initialize('a',graph)
  const {review}=s.preview('a',p)
  db.close()
  const flag=new Int32Array(new SharedArrayBuffer(4))
  const url=new URL('../packages/core/graph-store.mjs',import.meta.url).href
  const code=`
    import {DatabaseSync} from 'node:sqlite'
    import {workerData as w,parentPort} from 'node:worker_threads'
    import {graphService,sqliteGraphStore} from '${url}'
    const db=new DatabaseSync(w.path)
    const service=graphService(sqliteGraphStore(db),{authorize:()=>true,basis:()=>'b'})
    parentPort.postMessage('ready')
    Atomics.wait(w.flag,0,0,5000)
    const r=service.commit('a',w.ref,w.review.reviewId,w.id)
    db.close()
    parentPort.postMessage(r)
  `
  let waiting=0
  const [a,b]=await Promise.all(['one','two'].map(id=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL('data:text/javascript,'+encodeURIComponent(code)),{workerData:{id,path,ref,review,flag}})
    w.once('error',reject)
    w.on('message',v=>{
      if(v!=='ready')return resolve(v)
      if(++waiting===2){Atomics.store(flag,0,1);Atomics.notify(flag,0)}
    })
  })))
  assert.deepEqual(a,b)
  const db2=new DatabaseSync(path)
  try{
    const re=graphService(sqliteGraphStore(db2),opts)
    assert.equal(re.events('a',ref).length,1)
    assert.deepEqual(re.commit('a',ref,review.reviewId,'one'),a)
  }finally{db2.close()}
})

import {spawnSync} from 'node:child_process'
test('SQLite crash before event commit leaves no orphan head or claim',t=>{
  const dir=mkdtempSync(join(tmpdir(),'de-crash-')),path=join(dir,'db.sqlite')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=new DatabaseSync(path),s=graphService(sqliteGraphStore(db),opts)
  s.initialize('a',graph)
  const {review}=s.preview('a',p)
  db.close()
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {DatabaseSync} from 'node:sqlite'
    import {sqliteGraphStore,graphService} from '@kaicreator/de-core/graph-store'
    const tx=sqliteGraphStore(new DatabaseSync(process.argv[1]))
    const service=graphService(fn=>tx((get,put)=>fn(get,(k,v)=>{
      put(k,v)
      if(JSON.parse(k)[3]==='event')process.exit(42)
    })),{authorize:()=>true,basis:()=>'b'})
    service.commit('a',JSON.parse(process.argv[2]),process.argv[3],'one')
  `,path,JSON.stringify(ref),review.reviewId])
  assert.equal(child.status,42,String(child.stderr))
  const re=new DatabaseSync(path),port=graphService(sqliteGraphStore(re),opts)
  try{
    assert.deepEqual(port.head('a',ref),ref)
    assert.deepEqual(port.events('a',ref),[])
    assert.equal(port.commit('a',ref,review.reviewId,'one').state,'applied')
    assert.equal(port.events('a',ref).length,1)
  }finally{re.close()}
})

import {defineTask,structuredTask} from '@kaicreator/de-core/task'
import {bindTask} from '@kaicreator/de-core/task-dag'
test('Task Chat result proposes a graph change, independent review applies it, follow opens a fresh instance',()=>{
  const task=defineTask({id:'rename',version:'1',goal:'revise a node label',
    implementation:structuredTask({fields:[{name:'label',type:'string',required:true}],
      output:({label})=>[{op:'replaceNode',value:{...node('A'),label}}]}),
    checkResult:ops=>ops.length===1&&ops[0].value.id==='A'})
  const s=graphService(memoryGraphStore(),opts)
  s.initialize('a',graph)
  const state=task.start({id:'i1',nodeId:'A',contextVersion:'b',context:{revision:ref.revision}})
  const registration={ref,nodeId:'A',instanceId:'i1',externalTaskRef:'plan/A',definition:{id:'rename',version:'1'},
    contextVersion:'b',conversationId:'c',round:1}
  const binding=bindTask(graph,registration,state,structuredClone(registration))
  const edit=task.advance(state,{...task.snapshot(state),kind:'edit',values:{label:'new'}}).state
  const accepted=task.confirm(edit,task.preview(edit))
  const preview=s.preview('a',{...p,payload:accepted.result,base:binding.ref,basisRef:binding.contextVersion})
  assert.deepEqual(s.head('a',ref),ref)
  const receipt=s.commit('a',ref,preview.review.reviewId,'apply')
  assert.equal(s.read('a',receipt.ref).nodes[0].label,'new')
  const next=task.follow(accepted.state,{id:'i2',nodeId:'A',contextVersion:'new',context:{revision:receipt.ref.revision}})
  assert.equal(next.relation.from,'i1')
  assert.throws(()=>bindTask(s.read('a',receipt.ref),registration,next,registration),/BINDING/)
})
