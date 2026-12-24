// Run explicitly from repository root: node --test docs/r2-review/regression.mjs
// These acceptance probes intentionally fail against the uncorrected R2.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,copyFileSync,readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {exportBundle,verifyBundle} from '../../tools/bundle.mjs'
import {selectBoundaries} from '../../packages/engineering/index.mjs'
import {stats,record} from '../../packages/cli/feedback.mjs'
const temporary=t=>{
  const dir=mkdtempSync(join(tmpdir(),'de-review-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('D01 incomplete v2 cannot be accepted as a legacy bundle',t=>{
  const dir=temporary(t),out=join(dir,'partial')
  const bundle=exportBundle(dir)
  mkdirSync(out)
  const files=bundle.files.filter(f=>/kaicreator-(de-data|domain-elements-cli)-/.test(f))
  assert.equal(files.length,2)
  for(const file of [...files,'VERSION']) copyFileSync(join(dir,file),join(out,file))
  const digest=file=>createHash('sha256').update(readFileSync(join(out,file))).digest('hex')
  writeFileSync(join(out,'SHA256SUMS'),files.map(file=>digest(file)+'  '+file+'\n').join(''))
  assert.throws(()=>verifyBundle(out),e=>['MISSING_PACKAGE','DEPENDENCY_NOT_CLOSED','INVALID_LEGACY','VERSION_MISMATCH','MISSING_MANIFEST'].includes(e.code))
})
test('D02 first flip follows the earliest completing observation',()=>{
  const rows=[[1,'A'],[1,'B'],[2,'B'],[2,'A']].map(([n,g])=>({row:{n,g},accept:n===2}))
  assert.deepEqual(selectBoundaries(rows),[{field:'n',left:rows[1],right:rows[2]}])
})
test('D03 stats survive a removed derived id while new records remain strict',t=>{
  const file=join(temporary(t),'feedback.jsonl')
  const old={id:'data.text.trimmed',version:'0.1.0-alpha.3',result:'ok',ms:1}
  const current={...old,id:'data.text.nonempty',version:'0.1.0-alpha.2'}
  writeFileSync(file,[old,current].map(x=>JSON.stringify(x)).join('\n')+'\n')
  const before=readFileSync(file,'utf8')
  const report=stats({file})
  assert.equal(report.byElement[current.id][current.version].ok,1)
  assert.equal(report.byElement[old.id][old.version].ok,1)
  assert.throws(()=>record(old,{file}),e=>e.code==='UNKNOWN_ELEMENT')
  assert.equal(readFileSync(file,'utf8'),before)
})
test('D04 conflicting decisions return an actionable domain error',()=>{
  const input=JSON.stringify([true,false].map(accept=>({row:{n:1},accept})))
  const p=spawnSync(process.execPath,['packages/cli/de.mjs','run','engineering.testing.boundaries'],{input,encoding:'utf8'})
  const out=JSON.parse(p.stdout)
  assert.equal(out.ok,false)
  assert.equal(out.error.code,'CONTRADICTORY_DECISION')
  assert.equal(p.status,2)
})
