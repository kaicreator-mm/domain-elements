import test from 'node:test'
import assert from 'node:assert/strict'
import {selectBoundaries} from '@kaicreator/de-engineering'
import manifest from '../packages/engineering/elements.json' with {type:'json'}

const decision=(row,accept)=>({row,accept})

test('n 1/2/3 example returns exactly the n 1 to 2 pair, including frozen input',()=>{
  const input=manifest[1].example.map(item=>Object.freeze({...item,row:Object.freeze(item.row)}))
  Object.freeze(input)
  const output=selectBoundaries(input)
  assert.deepEqual(output,manifest[1].expected)
  assert.equal(output.length,1)
  assert.equal(output[0].field,'n')
  assert.notDeepEqual(output[0].left.row.n,output[0].right.row.n)
  assert.equal(output[0].left.row.active,output[0].right.row.active)
})

test('empty, duplicate-only and no-flip tables return empty',()=>{
  assert.deepEqual(selectBoundaries([]),[])
  assert.deepEqual(selectBoundaries([decision({n:1},true),decision({n:1},true),decision({n:2},true)]),[])
})

test('multiple columns produce only the first pair per field in field-name order',()=>{
  const input=[decision({a:0,b:0},false),decision({a:1,b:0},true),decision({a:0,b:1},true)]
  assert.deepEqual(selectBoundaries(input).map(pair=>pair.field),['a','b'])
  const [a,b]=selectBoundaries(input)
  assert.deepEqual([a.left.row.a,a.right.row.a],[0,1])
  assert.deepEqual([b.left.row.b,b.right.row.b],[0,1])
})

test('contradictory rows are rejected even with different key order',()=>{
  assert.throws(()=>selectBoundaries([decision({n:1,active:true},false),decision({active:true,n:1},true)]),
    /CONTRADICTORY_DECISION/)
})

test('missing columns, nested values, bad records and 4097 rows are rejected',()=>{
  const bad=[null,42,[decision({n:1},true),decision({n:2,active:true},false)],
    [decision({n:{value:1}},true)],[{row:{n:1},accept:'yes'}],Array(4097).fill(decision({n:1},true))]
  for(const input of bad)assert.throws(()=>selectBoundaries(input),/EXPECTED_DECISIONS_ARRAY/)
  assert.deepEqual(selectBoundaries(Array(4096).fill(decision({n:1},true))),[])
})
