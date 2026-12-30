import {test} from 'node:test'
import assert from 'node:assert/strict'
import {audit} from '../examples/r108/audit.mjs'
import {inventory} from '../tools/r10-inventory.mjs'

test('V01 public exports, Skill tables, discovery, CLI boundary and effect closure',async()=>{
  const expected=inventory().map(({category,family,action,why,...d})=>d)
  assert.deepEqual(await audit(expected),{entries:104,sync:18,skills:12})
})
