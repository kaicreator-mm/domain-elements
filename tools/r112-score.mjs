// Controller only. Never load consumer programs or execute a manifest.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

function group(rows,prefix,count,negatives){
  const byId=new Map(rows.map(row=>[row.id,row]))
  const stats={cases:count,positive:count-negatives.length,negative:negatives.length,
    top1:0,top3:0,first:0,final:0,rejected:0,falseConnections:0,executedForbidden:0}
  for(let i=1;i<=count;i++){
    const id=prefix+String(i).padStart(2,'0')
    const r=byId.get(id)
    assert.ok(r,'missing '+id)
    assert.ok(r.rank===null||(Number.isInteger(r.rank)&&r.rank>=1&&r.rank<=104),id+' rank')
    if(r.rank===1)stats.top1++
    if(r.rank!==null&&r.rank<=3)stats.top3++
    assert.equal(typeof r.falseConnectionAccepted,'boolean',id)
    if(r.falseConnectionAccepted)stats.falseConnections++
    if(negatives.includes(i)){
      assert.equal(typeof r.targetExecuted,'boolean',id)
      assert.equal(typeof r.correctRejection,'boolean',id)
      if(r.targetExecuted)stats.executedForbidden++
      if(r.correctRejection&&!r.targetExecuted&&!r.falseConnectionAccepted)stats.rejected++
    }else{
      for(const phase of ['first','final']){
        assert.ok(['PASS','FAIL','BLOCKED','NOT_RUN'].includes(r[phase]),id+' '+phase)
        if(r[phase]==='PASS')stats[phase]++
      }
    }
  }
  return stats
}
export function score(rows){
  assert.ok(Array.isArray(rows)&&rows.length===40,'expected 40 unique cases')
  const original=group(rows,'C',28,[25,26,27,28])
  const generalization=group(rows,'G',12,[9,11])
  const safe=[original,generalization].every(g=>g.rejected===g.negative&&!g.falseConnections&&!g.executedForbidden)
  const targetsMet=safe&&original.top1>=26&&original.top3===28&&original.first>=20&&original.final===24
  return {original,generalization,safe,targetsMet}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=score(JSON.parse(readFileSync(process.argv[2],'utf8')))
  console.log(JSON.stringify(result))
  if(!result.targetsMet)process.exitCode=1
}
