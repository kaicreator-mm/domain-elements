import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {bindings} from '../packages/cli/bindings.mjs'
import {validate} from '../packages/data/index.mjs'
import pkg from '../packages/data/package.json' with {type:'json'}
import cli from '../packages/cli/package.json' with {type:'json'}
import elements from '../packages/data/elements.json' with {type:'json'}

assert.equal(cli.dependencies[pkg.name], pkg.version)
const ids = new Set()
const text = {type:'array',items:{type:'string'},maxItems:50000}
const entries = elements.map(item => {
  assert.match(item.id,/^data\.text\.[a-z]+$/)
  assert(!ids.has(item.id), 'duplicate id')
  ids.add(item.id)
  const fn = bindings.get(item.id)
  assert.equal(typeof fn,'function')
  assert.equal(fn.name,item.symbol)
  assert(Array.isArray(item.terms) && item.terms.length)
  for (const s of [item.summary,item.avoid,...item.terms]) assert(typeof s==='string' && s.trim())
  assert.deepEqual(fn(validate(item.example)), validate(item.expected))
  return {...item, package:pkg.name, version:pkg.version, input:text, output:text,
    runtime:'node>=24', effects:[], maturity:'experimental', skill:pkg.name+'/SKILL.md'}
}).sort((a,b)=>a.id<b.id?-1:1)
assert.deepEqual(ids,new Set(bindings.keys()))
const path = new URL('../packages/cli/catalog.json',import.meta.url)
const bytes = JSON.stringify({schema:1,entries},null,2)+'\n'
if (process.argv.includes('--check')) assert.equal(readFileSync(path,'utf8'),bytes,'stale catalog: npm run catalog')
else writeFileSync(path,bytes)
