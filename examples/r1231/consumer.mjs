// Trusted static imports only. Run this example in an isolated local process.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {contract,connect,run} from '@kaicreator/domain-elements-cli'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {documentBlocks} from '@kaicreator/de-core/document'

const route=contract('agent.llm.route')
assert.ok(route.usage.invocation.cli)
assert.deepEqual(run([route.id],route.usage.example),route.usage.expected)
const r=contract('core.record.sqliteRecords'),s=contract('core.search.sqliteSearch')
assert.equal(connect(r.id,s.id).candidates[0].path,'records')
const db=new DatabaseSync(':memory:')
let search
try{
  const {scope,schema}=r.signature.exampleInputs
  let granted=true
  const records=sqliteRecords(db,scope,(actual,key,op)=>granted&&key===null&&
    ['create','get','list'].includes(op)&&Object.keys(scope).every(k=>scope[k]===actual[k]),schema)
  const row=records.create(...r.signature.result.calls.create.exampleArgs)
  search=sqliteSearch(records,s.signature.exampleInputs.fields)
  search.refresh()
  const query=s.signature.result.calls.find.exampleArgs
  assert.deepEqual(search.find(...query),[row])
  granted=false
  assert.throws(()=>search.find(...query),{code:'DENIED'})
}finally{search?.close();db.close()}
const chunks=[new TextEncoder().encode('Example')]
assert.equal((await documentBlocks(chunks))[0].text,'Example')
console.log(JSON.stringify({ok:true,flows:3}))
