// Local controller only. Compare verbatim queries separately from best ranks
// collected after reformulation. No generated program is executed here.
import {score} from './r112-score.mjs'
import {discover,inspect} from '@kaicreator/domain-elements-cli'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [pairsFile,...rounds]=process.argv.slice(2)
assert.ok(pairsFile&&rounds.length>=2,'supply C01-C28 pairs and at least two independent round summaries')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const pairs=read(pairsFile)
assert.equal(pairs.length,28)
const ids=new Set(inspect().map(x=>x.id))
const ranks=pairs.map(([query,id])=>{
  assert.ok(ids.has(id)&&typeof query==='string'&&query.trim())
  if(query.length>256)return null
  return discover(query).findIndex(entry=>entry.id===id)+1||null
})
const groups=rounds.map(path=>score(read(path)))
const first=groups.map(x=>x.original.first)
const result={
  verbatim:{top1:ranks.filter(n=>n===1).length,top3:ranks.filter(n=>n&&n<=3).length,
    found:ranks.filter(Boolean).length,overLimit:pairs.filter(([q])=>q.length>256).length,ranks},
  rounds:groups,originalFirstRange:[Math.min(...first),Math.max(...first)],
  allRoundTargets:groups.every(g=>g.targetsMet),allGeneralizationFinal:groups.every(g=>g.generalization.final===10)
}
console.log(JSON.stringify(result))
if(!result.allRoundTargets||!result.allGeneralizationFinal)process.exitCode=1
