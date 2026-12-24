import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,appendFileSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {stats,record} from '../packages/cli/feedback.mjs'

const entry=(id,version,result,code)=>({id,version,result,ms:1,...(code?{code}:{})})
const fixture=t=>{const tmp=mkdtempSync(join(tmpdir(),'de-feedback-summary-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  return join(tmp,'feedback.jsonl')}

test('thresholds: unconfirmed never enters the confirmed denominator',t=>{
  const file=fixture(t)
  const rows=[]
  for(let i=0;i<5;i++)rows.push(entry('data.text.dedup','0.1.0-alpha.2','unconfirmed'))
  rows.push(entry('data.text.dedup','0.1.0-alpha.2','reject','EXPECTED_TEXT_ARRAY'))
  rows.push(entry('data.text.dedup','0.1.0-alpha.2','reject','EXPECTED_TEXT_ARRAY'))
  writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n')
  const [suggestion]=stats({file}).suggestions
  assert.equal(suggestion.confirmed,2)
  assert.equal(suggestion.unconfirmed,5)
  assert.equal(suggestion.action,'insufficient')
  assert.deepEqual(suggestion.rejectCodes,{EXPECTED_TEXT_ARRAY:2})
})

test('three confirmed with two same-code rejects is review; otherwise observe, independently by id and version',t=>{
  const file=fixture(t);const rows=[]
  rows.push(entry('data.text.dedup','0.1.0-alpha.2','ok'))
  rows.push(entry('data.text.dedup','0.1.0-alpha.2','reject','EXPECTED_TEXT_ARRAY'))
  rows.push(entry('data.text.dedup','0.1.0-alpha.2','reject','EXPECTED_TEXT_ARRAY'))
  rows.push(entry('data.pairs.dedup','0.1.0-alpha.2','ok'))
  rows.push(entry('data.pairs.dedup','0.1.0-alpha.2','ok'))
  rows.push(entry('data.pairs.dedup','0.1.0-alpha.2','reject','EXPECTED_PAIRS_ARRAY'))
  rows.push(entry('data.text.dedup','0.1.0-alpha.1','ok'))
  writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n')
  const result=stats({file})
  assert.equal(result.suggestions.find(s=>s.id==='data.text.dedup'&&s.version==='0.1.0-alpha.2').action,'review')
  assert.equal(result.suggestions.find(s=>s.id==='data.pairs.dedup').action,'observe')
  assert.equal(result.suggestions.find(s=>s.version==='0.1.0-alpha.1').action,'insufficient')
  assert.equal(result.byVersion['0.1.0-alpha.2'].total,6)
  assert.equal(result.byVersion['0.1.0-alpha.1'].total,1)
  assert.ok(!('maturity' in result))
})

test('empty and legacy logs keep old fields; malformed lines reject without writes',t=>{
  const file=fixture(t)
  assert.deepEqual(stats({file}),{byVersion:{},byElement:{},suggestions:[]})
  assert.equal(existsSync(file),false)
  appendFileSync(file,JSON.stringify(entry('engineering.testing.boundaries','0.1.0-alpha.1','ok'))+'\n')
  const legacy=stats({file})
  assert.equal(legacy.byElement['engineering.testing.boundaries']['0.1.0-alpha.1'].ok,1)
  appendFileSync(file,'not-json\n')
  assert.throws(()=>stats({file}),error=>error.code==='MALFORMED_RECORD')
  assert.match(readFileSync(file,'utf8'),/not-json/)
})

test('removed ids remain readable in history but cannot be newly recorded; malformed ids still fail',t=>{
  const file=fixture(t)
  const old=entry('data.text.trimmed','0.1.0-alpha.3','ok')
  const current=entry('data.text.nonempty','0.1.0-alpha.2','ok')
  writeFileSync(file,[old,current].map(row=>JSON.stringify(row)).join('\n')+'\n')
  const before=readFileSync(file,'utf8')
  const result=stats({file})
  assert.equal(result.byElement['data.text.trimmed']['0.1.0-alpha.3'].ok,1)
  assert.equal(result.byElement['data.text.nonempty']['0.1.0-alpha.2'].ok,1)
  assert.throws(()=>record(old,{file}),error=>error.code==='UNKNOWN_ELEMENT')
  assert.equal(readFileSync(file,'utf8'),before)
  appendFileSync(file,JSON.stringify(entry('Not An ID','0.1.0-alpha.1','ok'))+'\n')
  assert.throws(()=>stats({file}),error=>error.code==='UNKNOWN_ELEMENT')
})
