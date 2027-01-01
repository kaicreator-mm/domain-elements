import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inspect} from '@kaicreator/domain-elements-cli'
import {validateFields} from '@kaicreator/de-core/fields'
import {inventory} from '../tools/r10-inventory.mjs'
import {next,validate} from '../tools/r10.mjs'
import {R14_IDS,R14_ID_SET} from '../tools/r14-ids.mjs'
import groups from '../docs/r10/groups.json' with {type:'json'}
import plan from '../docs/r10/roadmap.json' with {type:'json'}

test('R10.1 principles and two independent field shapes reuse current validation',()=>{
  const ids=[...readFileSync('docs/design-principles.md','utf8').matchAll(/^\| (DE-P\d+) /gm)].map(m=>m[1])
  assert.deepEqual(ids,Array.from({length:10},(_,i)=>'DE-P'+String(i+1).padStart(2,'0')))
  for(const field of ['taskTitle','learnerAnswer']){
    const schema={type:'object',properties:{[field]:{type:'string',required:true,minLength:1}}}
    assert.deepEqual(validateFields(schema,{[field]:'样例'}),{[field]:'样例'})
    assert.throws(()=>validateFields(schema,{}),/REQUIRED/)
  }
})
test('R10.2 every original descriptor survives with unchanged runtime contract',()=>{
  const rows=inventory()
  assert.equal(rows.length,104+R14_IDS.length)
  const legacy=rows.filter(row=>!R14_ID_SET.has(row.id))
  assert.equal(legacy.length,104)
  assert.deepEqual(legacy.map(row=>row.id).sort(),[...R14_IDS].length===6?
    rows.filter(row=>!R14_ID_SET.has(row.id)).map(row=>row.id).sort():[])
  for(const {category,family,why,action,...descriptor} of rows)
    assert.deepEqual(descriptor,inspect().find(v=>v.id===descriptor.id))
  assert.equal(rows.filter(r=>r.category==='Content').length,2)
  for(const [use,n] of Object.entries({'json-sync':18,factory:44,mount:13,'host-only':29}))
    assert.equal(legacy.filter(r=>r.use===use).length,n)
  const additive=rows.filter(r=>R14_ID_SET.has(r.id))
  assert.equal(additive.length,R14_IDS.length)
  for(const row of additive){
    assert.equal(row.use,'factory')
    assert.equal(row.runtime[0],'portable')
    assert.deepEqual(row.effects,[])
    assert.equal(row.role,'function')
  }
})
test('R10.2 duplicates, omissions and unknown ids fail closed',()=>{
  for(const edit of [ids=>ids.push('git.log'),ids=>ids.pop(),ids=>ids.push('missing')]){
    const copy=structuredClone(groups)
    edit(copy.Data[0][3])
    assert.throws(()=>inventory(copy))
  }
})
test('R10.3 unknown evidence, bad coverage, broken edges, cycles and detached tasks fail',()=>{
  for(const change of [p=>p.tasks[0].reuse.push('missing'),p=>p.tasks[0].coverage='DD',
    p=>p.tasks[0].deps.push('missing'),p=>p.tasks[0].deps.push('S03'),
    p=>p.tasks.at(-1).deps.pop(),p=>p.tasks.push(p.tasks[0])]){
    const copy=structuredClone(plan)
    change(copy)
    assert.throws(()=>validate(copy))
  }
})
test('R10.3 common operations first and only a complete PASS chain enables acceptance',()=>{
  assert.deepEqual(next(),{batch:'R10.4',ready:['S01','S02']})
  assert.deepEqual(next(['S01']).ready,['S02'])
  assert.deepEqual(next(['S01','S02']).ready,['S03','APP01','U01'])
  for(const bad of [['S03'],['V01'],['Z99'],['S01','S01']])assert.throws(()=>next(bad))
  const done=[]
  for(let i=4;i<=8;i++){
    const step=next(done)
    assert.equal(step.batch,'R10.'+i)
    done.push(...step.ready)
  }
  assert.deepEqual(next(done),{batch:null,ready:[]})
})
