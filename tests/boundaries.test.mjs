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

test('interleaved groups choose the earliest completing right endpoint, not the first eligible group',()=>{
  const rows=[[1,'A'],[1,'B'],[2,'B'],[2,'A']].map(([n,g])=>({row:{n,g},accept:n===2}))
  assert.deepEqual(selectBoundaries(rows),[{field:'n',left:rows[1],right:rows[2]}])
})

test('the left endpoint is the earliest valid opposite row and tail contradictions are checked first',()=>{
  const rows=[decision({n:0,g:'A'},false),decision({n:1,g:'A'},false),decision({n:2,g:'A'},true)]
  assert.deepEqual(selectBoundaries(rows),[{field:'n',left:rows[0],right:rows[2]}])
  assert.throws(()=>selectBoundaries([...rows,decision({n:0,g:'A'},true)]),/CONTRADICTORY_DECISION/)
})

test('optimized selection matches naive enumeration on every accept mask of an interleaved four-row table',()=>{
  const naive=(rows,field)=>{
    for(let right=0;right<rows.length;right++)for(let left=0;left<right;left++){
      const a=rows[left],b=rows[right]
      if(a.accept!==b.accept&&!Object.is(a.row[field],b.row[field])&&
        Object.keys(a.row).every(key=>key===field||Object.is(a.row[key],b.row[key])))return {field,left:a,right:b}
    }
  }
  const base=[[1,'A'],[1,'B'],[2,'B'],[2,'A']]
  for(let mask=0;mask<16;mask++){
    const rows=base.map(([n,g],index)=>({row:{n,g},accept:Boolean(mask&(1<<index))}))
    for(const field of ['g','n']){
      const expected=naive(rows,field)
      assert.deepEqual(selectBoundaries(rows).filter(pair=>pair.field===field),expected?[expected]:[],`mask=${mask}, field=${field}`)
    }
  }
})
