import test from 'node:test'
import assert from 'node:assert/strict'
import {VersionRegistryElement} from '@kaicreator/de-data/registry'

const row=(scope,version)=>({scope,version,value:{tags:['original']}})
test('same versions in distinct scopes, exact keys, stable order and isolated copies',()=>{
  const entries=[row('a:b','v'),row('a','b:v'),row('a','v'),row('a','V')]
  const registry=new VersionRegistryElement(entries)
  entries[0].value.tags.length=0
  assert.deepEqual(registry.versions('a'),['b:v','v','V'])
  assert.deepEqual(registry.versions('unknown'),[])
  assert.equal(registry.get('a:b','V'),undefined)
  registry.get('a:b','v').tags.pop()
  assert.deepEqual(registry.get('a:b','v'),{tags:['original']})
})
test('invalid replacements leave prior registry readable',()=>{
  const active=new VersionRegistryElement([row('one','v1')])
  for(const invalid of [[row('a','v'),row('a','v')],[row(' ','v')],[row('a',null)],
    [{scope:'a',version:'v'}],null]){
    assert.throws(()=>new VersionRegistryElement(invalid))
    assert.deepEqual(active.versions('one'),['v1'])
  }
})
