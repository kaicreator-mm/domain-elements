import assert from 'node:assert/strict'
import test from 'node:test'
import {spawnSync} from 'node:child_process'
import tasks from '../docs/tasks.json' with {type:'json'}
const ready=(...ids)=>spawnSync(process.execPath,['tools/tasks.mjs','ready',...ids],{encoding:'utf8'})
test('independent work proceeds when SDK is blocked',()=>{
  assert.deepEqual(JSON.parse(ready().stdout),['DE01','DE02','DE03','DE04'])
  const other=tasks.map(t=>t.id).filter(id=>!['DE03','DE10'].includes(id))
  assert.deepEqual(JSON.parse(ready(...other).stdout),['DE03'])
  assert.deepEqual(JSON.parse(ready(...other,'DE03').stdout),['DE10'])
  assert.deepEqual(JSON.parse(ready(...other,'DE03','DE10').stdout),[])
  for(const bad of ['DE10','DE99']) assert.notEqual(ready(bad).status,0)
})
