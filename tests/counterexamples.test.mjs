import test from 'node:test'
import assert from 'node:assert/strict'
import {selectCounterexamples} from '@kaicreator/de-engineering'
import manifest from '../packages/engineering/elements.json' with {type:'json'}

const item=(id,expected=true,observed=false,extra={})=>({row:{id,...extra},expected,observed})

test('category-first selection yields A, C, B and matches the packaged example',()=>{
  const input=[item('A'),item('B'),item('C',false,true)]
  assert.deepEqual(selectCounterexamples(input).map(x=>x.row.id),['A','C','B'])
  assert.deepEqual(selectCounterexamples(manifest[0].example),manifest[0].expected)
})

test('all-correct and empty inputs return empty arrays',()=>{
  assert.deepEqual(selectCounterexamples([]),[])
  assert.deepEqual(selectCounterexamples([item('A',true,true),item('B',false,false)]),[])
})

test('more than three categories are capped at three in original order',()=>{
  const input=[item('A',true,false),item('B',false,true),item('C',true,'NON_BOOLEAN'),item('D',false,'NON_BOOLEAN')]
  assert.deepEqual(selectCounterexamples(input).map(x=>x.row.id),['A','B','C'])
})

test('canonical row key order does not consume a fill slot; missing and false differ',()=>{
  const a=item('A',true,false,{n:1}),b=item('B')
  const reordered={row:{n:1,id:'A'},expected:true,observed:false}
  const input=[a,b,reordered,item('C')]
  assert.deepEqual(selectCounterexamples(input).map(x=>x.row.id),['A','B','C'])
  const missing={row:{flag:false},expected:true,observed:false}
  const present={row:{flag:false,n:1},expected:true,observed:false}
  assert.equal(selectCounterexamples([missing,present]).length,2)
})

test('invalid enums, extra fields, unsafe values and oversized input are rejected without mutation',()=>{
  const frozen=Object.freeze([Object.freeze(item('A'))])
  assert.deepEqual(selectCounterexamples(frozen).map(x=>x.row.id),['A'])
  const bad=[null,42,[item('A',true,'MAYBE')],[{...item('A'),extra:1}],
    [item('A',true,false,{n:Number.MAX_SAFE_INTEGER+1})],Array(4097).fill(item('A'))]
  for(const value of bad)assert.throws(()=>selectCounterexamples(value),/EXPECTED_OBSERVATIONS_ARRAY/)
})
