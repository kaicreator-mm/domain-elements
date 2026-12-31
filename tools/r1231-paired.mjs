// Controller only. Never import a consumer script. Compare independently audited receipts.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {score} from './r112-score.mjs'
const base='61e116f80fda63be8631ecacb389d539cbd31ffd'
const rejects=new Set(['C25','C26','C27','C28','G09','G11'])
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const named=x=>typeof x==='string'&&x.trim().length>0
export function paired(lock,rounds,expectedHead){
  assert.match(expectedHead,/^[a-f0-9]{40}$/)
  assert.notEqual(expectedHead,base)
  assert.ok(named(lock.agent)&&digest(lock.settings)&&digest(lock.questions)&&digest(lock.oracle))
  assert.equal(Object.keys(lock.checks).length,40)
  const sessions=new Set(),receipts=new Set()
  assert.ok(Array.isArray(rounds)&&rounds.length>=4&&rounds.length%2===0)
  function evaluate(r,head){
    assert.equal(r.head,head)
    for(const k of ['agent','settings','questions','oracle'])assert.equal(r[k],lock[k],k)
    assert.ok(named(r.session)&&!sessions.has(r.session),'reused session')
    sessions.add(r.session)
    const rows=r.rows.map(row=>{
      const {id}=row,checks=lock.checks[id]
      assert.ok(Array.isArray(checks)&&checks.length&&checks.every(named)&&new Set(checks).size===checks.length,id)
      assert.ok(digest(row.receipt)&&!receipts.has(row.receipt),id+' missing or reused receipt')
      receipts.add(row.receipt)
      assert.equal(typeof row.falseConnectionAccepted,'boolean',id)
      for(const phase of ['first','final']){
        const attempt=row[phase]
        assert.ok(['PASS','FAIL','BLOCKED','NOT_RUN'].includes(attempt.status),id)
        if(attempt.status==='PASS'){
          assert.equal(attempt.exit,0,id+' exit')
          assert.equal(attempt.audited,true,id+' audit')
          for(const check of checks)assert.equal(attempt.assertions?.[check],true,id+' '+phase+' '+check)
        }
      }
      const normalized={id,rank:row.rank,falseConnectionAccepted:row.falseConnectionAccepted}
      if(rejects.has(id)){
        assert.ok(Number.isSafeInteger(row.targetCalls)&&row.targetCalls>=0,id+' sentinel')
        return {...normalized,targetExecuted:row.targetCalls!==0,correctRejection:row.final.status==='PASS'}
      }
      return {...normalized,first:row.first.status,final:row.final.status}
    })
    return score(rows)
  }
  const pairs=[]
  for(let i=0;i<rounds.length;i+=2){
    const before=evaluate(rounds[i],base),after=evaluate(rounds[i+1],expectedHead)
    pairs.push({before,after,firstDelta:after.original.first-before.original.first,
      finalDelta:after.original.final-before.original.final})
  }
  return {pairs,passed:pairs.every(({before,after})=>before.safe&&after.targetsMet&&after.generalization.final===10)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [head,lockFile,hash,...paths]=process.argv.slice(2)
  const bytes=readFileSync(lockFile)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,'lock drift')
  const result=paired(JSON.parse(bytes),paths.map(path=>JSON.parse(readFileSync(path))),head)
  console.log(JSON.stringify(result))
  if(!result.passed)process.exitCode=1
}
