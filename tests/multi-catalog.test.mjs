import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildCatalog,renderCatalog} from '../tools/catalog.mjs'

const fn=named=>({[named](value){return value}})[named]
const entry=(id,symbol,example)=>({id,symbol,contract:id.startsWith('data.')?'text-lines-v1':'observations-v1',
  capabilities:['synthetic'],origin:{kind:'local',sourceRef:'synthetic@1:manifest#'+id},
  summary:'Synthetic deterministic entry',terms:['synthetic'],avoid:'Production use',example,expected:example})
const sources=()=>{
  const a=entry('data.text.alpha','alpha',['a'])
  const b=entry('engineering.testing.beta','beta',[{row:{n:1},expected:true,observed:true}])
  return {a,b,list:[
    {source:{package:'@test/data',domain:'data',exports:['alpha']},pkg:{name:'@test/data',version:'1.2.3'},elements:[a]},
    {source:{package:'@test/engineering',domain:'engineering',exports:['beta']},pkg:{name:'@test/engineering',version:'9.8.7'},elements:[b]}
  ],bindings:new Map([['data.text.alpha',fn('alpha')],['engineering.testing.beta',fn('beta')]])}
}

test('two in-memory packages render byte-identically under shuffling and keep their own versions',()=>{
  const {a,b,list,bindings}=sources()
  const first=buildCatalog(list,bindings)
  const second=buildCatalog([{...list[1],elements:[b]},{...list[0],elements:[a]}],new Map([...bindings].reverse()))
  assert.equal(first.schema,2)
  assert.deepEqual(second,first)
  assert.equal(first.entries.find(e=>e.id===a.id).version,'1.2.3')
  assert.equal(first.entries.find(e=>e.id===b.id).version,'9.8.7')
  assert.doesNotMatch(JSON.stringify(first),/[A-Za-z]:\\|timestamp|generatedAt/)
})

test('cross-package duplicate, domain mismatch and ghost exports are rejected without touching production catalog',()=>{
  const before=readFileSync('packages/cli/catalog.json','utf8')
  const duplicate=sources()
  duplicate.list[1].source={package:'@test/other-data',domain:'data',exports:['alpha']}
  duplicate.list[1].pkg={name:'@test/other-data',version:'2.0.0'}
  duplicate.list[1].elements=[duplicate.a]
  assert.throws(()=>buildCatalog(duplicate.list,duplicate.bindings),error=>error.code==='DUPLICATE_ID')
  const wrong=sources();wrong.list[0].source.domain='engineering'
  assert.throws(()=>buildCatalog(wrong.list,wrong.bindings),error=>error.code==='PACKAGE_DOMAIN')
  const ghost=sources();ghost.bindings.set('data.text.ghost',fn('ghost'))
  assert.throws(()=>buildCatalog(ghost.list,ghost.bindings),error=>error.code==='WRONG_EXPORT')
  assert.equal(readFileSync('packages/cli/catalog.json','utf8'),before)
})

test('formal metadata is mandatory while draft validation remains compatible',()=>{
  const {list,bindings}=sources()
  delete list[0].elements[0].origin
  assert.throws(()=>buildCatalog(list,bindings),error=>error.code==='INVALID_ORIGIN')
})

test('real catalog is schema 2 and two renders have no drift',()=>{
  assert.equal(renderCatalog(),renderCatalog())
  const generated=JSON.parse(renderCatalog())
  assert.equal(generated.schema,2)
  assert.equal(generated.entries.length,14)
  assert.ok(generated.entries.every(entry=>entry.capabilities.length&&entry.origin.sourceRef))
})
