import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectV2,resolveLocal,verifyCatalog,recordDigest,capabilityKey} from '@kaicreator/domain-elements-cli'
import queries from '../conformance/query-vectors.json' with {type:'json'}

const actual=inspectV2('python')[0]
const query={...structuredClone(actual),profile:'test@1'}
const key=capabilityKey
const scope={host:'h',tenant:'t',actor:'a',target:'x',authEpoch:'epoch',resourceVersion:'v'}
function fixture(records=[query],enabled=[],effects=['network']){
  const table=new Map(),events=[],environment='node24',suite='e'.repeat(64)
  const locks=records.map(c=>{
    const {id,version}=c.implementations[0]
    return {key:key(c),id,version,record:recordDigest(c),artifact:'a'.repeat(64),allow:effects}
  })
  const topology=recordDigest({locks,enabled})
  const policy={locks,environment,suite,permitted:enabled,mode:'acceptance'}
  const request={root:key(records[0]),language:'js',runtime:'node',enabled,budget:8,scope}
  for(const [i,p] of locks.entries()){
    const {allow,...pin}=p
    table.set(p.key,{validateInput:()=>true,validateOutput:()=>true,level:'artifact-verified',
      proof:{...pin,language:'js',runtime:'node',environment,suite,topology,sdk:records[i].implementations[0].sdk},
      create(){events.push('+'+i);return {run:v=>v,dispose(){events.push('-'+i)}}}})
  }
  const install={table,policy,authorize:()=>true}
  return {table,events,policy,request,install,resolve:()=>resolveLocal(records,request,install)}
}

test('R8-02 duplicate, alias, port and manifest checks',()=>{
  assert.throws(()=>verifyCatalog([query,query]),/DUPLICATE/)
  assert.throws(()=>verifyCatalog([query,{...query,id:'other',aliases:[query.id]}]),/DUPLICATE/)
  assert.throws(()=>verifyCatalog([{...query,module:'untrusted'}]),/FIELDS/)
  const b=structuredClone(query)
  b.profile='v2'
  assert.equal(verifyCatalog([query,b]),true)
  b.inputs[0].schemaDigest='2'.repeat(64)
  assert.throws(()=>verifyCatalog([query,b]),/CONTRACT_DRIFT/)
})
test('R8-05 complete trusted pins even for one candidate',async()=>{
  for(const change of [
    f=>f.policy.locks.pop(),f=>f.table.clear(),f=>f.policy.mode='host',f=>f.policy.suite='b'.repeat(64),
    f=>f.table.get(key(query)).level='source-probed',f=>f.request.runtime='cpython',
    f=>f.policy.locks[0].artifact='f'.repeat(64),f=>f.request.root='bad',
    f=>delete f.table.get(key(query)).validateOutput]){
    const f=fixture()
    change(f)
    assert.throws(f.resolve)
    assert.deepEqual(f.events,[])
  }
  const f=fixture(),resolved=f.resolve()
  f.request.root='other'
  assert.equal(await resolved.invoke(1),1)
  assert.deepEqual(f.events,['+0','-0'])
  assert.ok(Object.isFrozen(resolved.context.scope))
})
test('R8-05 parent-specific edges, cycle, budget, transitive permissions, revocation and disposal',async()=>{
  const [a,b,c]=['a','b','c'].map(id=>({...structuredClone(query),id}))
  const edge=(x,optional=true)=>({name:x.id,target:key(x),port:null,optional})
  a.implementations[0].requires=[edge(b,false),edge(c)]
  b.implementations[0].requires=[edge(c)]
  c.implementations[0].effects=['network']
  const build=()=>fixture([a,b,c],[key(a)+'/c'])
  const f=build()
  let live=true
  f.install.authorize=ctx=>live&&ctx.effects.includes('network')
  const resolved=f.resolve()
  assert.deepEqual(resolved.context.order,[key(b),key(c),key(a)])
  assert.equal(await resolved.invoke('ok'),'ok')
  assert.deepEqual(f.events,['+1','+2','+0','-0','-2','-1'])
  live=false
  await assert.rejects(resolved.invoke(1),/DENIED/)
  assert.throws(()=>fixture([a,b,c],[key(a)+'/c'],[]).resolve(),/EFFECT/)
  const small=build()
  small.request.budget=2
  assert.throws(small.resolve,/BUDGET/)
  const revoke=build()
  revoke.install.authorize=()=>!revoke.events.length
  await assert.rejects(revoke.resolve().invoke(1),/DENIED/)
  assert.deepEqual(revoke.events,['+1','-1'])
  const late=build()
  let current=true
  late.install.authorize=()=>current
  late.table.get(key(a)).create=()=>({run(){current=false;return 1},dispose(){}})
  await assert.rejects(late.resolve().invoke(1),/DENIED/)
  assert.deepEqual(late.events,['+1','+2','-2','-1'])
  assert.throws(()=>fixture([a,b,c],['bad']).resolve(),/OPTION/)
  c.implementations[0].requires=[edge(a,false)]
  assert.throws(build().resolve,/CYCLE/)
})
test('R8-05 dependencies reauthorize at call time and expire on disposal',async()=>{
  const a=structuredClone(query),b={...structuredClone(query),id:'child'}
  a.implementations[0].requires.push({name:'child',target:key(b),optional:false,port:null})
  const f=fixture([a,b])
  let live=true,calls=0,handle
  f.install.authorize=()=>live
  f.table.get(key(b)).create=()=>({run(){calls++},dispose(){}})
  f.table.get(key(a)).create=deps=>({async run(){
    handle=deps.get('child')
    assert.equal(handle.dispose,undefined)
    live=false
    return handle.run(1)
  },dispose(){}})
  await assert.rejects(f.resolve().invoke(1),/DENIED/)
  live=true
  await assert.rejects(handle.run(1),/DISPOSED/)
  assert.equal(calls,0)
})
test('R8-05 integer query contract checks input before activation and result before delivery',async()=>{
  const f=fixture([actual])
  const {expected,...input}=queries[240]
  await assert.rejects(f.resolve().invoke(1))
  assert.deepEqual(f.events,[])
  await assert.rejects(f.resolve().invoke(input),/OUTPUT/)
  f.table.get(key(actual)).create=()=>({run:()=>expected,dispose(){}})
  assert.deepEqual(await f.resolve().invoke(input),expected)
})
