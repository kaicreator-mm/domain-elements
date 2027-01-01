import test from 'node:test'
import assert from 'node:assert/strict'
import {planRoutes} from '../packages/core/router.mjs'
import {segmentMessage} from '../examples/r14/segment.mjs'
import {DOMAINS,journeyCases,routerInput} from '../examples/r14/fixtures.mjs'

function compile(fixture,{model,messageId='m-'+fixture.name,text=fixture.text}={}){
  const parts=segmentMessage({
    v:1,messageId,origin:'router-chat',text,currentId:fixture.currentId,
    visible:fixture.visible,definitions:fixture.definitions,
    rules:DOMAINS[fixture.domain].rules,...(model===undefined?{}:{model})
  })
  return {parts,messageId}
}
function route(fixture,options={}){
  const {parts,messageId}=compile(fixture,options)
  return planRoutes(routerInput({text:options.text??fixture.text},{
    origin:'router-chat',messageId,currentId:fixture.currentId,visible:fixture.visible,
    definitions:fixture.definitions,parts
  }))
}

test('RED142 M01 a full-text model update cannot swallow three rule intents',()=>{
  const fixture=journeyCases.A
  const control=route(fixture)
  assert.deepEqual(control.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(control.rows.map(row=>row.target),['plan','ride',undefined])

  const model=({text})=>[{op:'update',span:[0,text.length]}]
  const plan=route(fixture,{model,messageId:'m-red142-m01'})
  assert.deepEqual(plan.rows.map(row=>row.decision),['PASS_THROUGH','UPDATE_EXISTING','NEW_TASK'])
  assert.deepEqual(plan.rows.map(row=>row.target),['plan','ride',undefined])
  assert.equal(plan.rows[2].definitionRef,'print')
})
