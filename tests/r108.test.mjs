import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {audit} from '../examples/r108/audit.mjs'
import {inventory} from '../tools/r10-inventory.mjs'

test('V01 public exports, Skill tables, discovery, CLI boundary and effect closure',async()=>{
  const expected=inventory().map(({category,family,action,why,...d})=>d)
  assert.deepEqual(await audit(expected),{entries:110,sync:18,skills:12})
})

test('V01 SQLite cleanup preserves a reopen failure instead of closing twice',()=>{
  const source=readFileSync(new URL('../examples/r108/consumer.mjs',import.meta.url),'utf8')
  const match=source.match(/finally\{([^}]*db\.close\(\))\}/)
  assert.ok(match,'consumer database finally block')
  const cleanup=new Function('db',match[1])
  const db=new DatabaseSync(':memory:')
  db.close()
  assert.doesNotThrow(()=>cleanup(db))
})
