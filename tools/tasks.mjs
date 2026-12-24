import tasks from '../docs/tasks.json' with {type:'json'}
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const ancestors=new Map()
const owners=new Map()
for(const task of tasks) {
  const {id,deps,title,goal,scope,check}=task
  assert(/^DE\d\d$/.test(id) && !ancestors.has(id) && title && goal && check && scope.length)
  assert.equal(new Set(deps).size,deps.length)
  const prior=new Set()
  for(const dep of deps) {
    assert(ancestors.has(dep),'missing dependency, cycle or non-topological order: '+dep)
    prior.add(dep)
    for(const parent of ancestors.get(dep)) prior.add(parent)
  }
  for(const file of scope) {
    assert(!owners.has(file)||prior.has(owners.get(file)),'parallel write conflict: '+file)
    owners.set(file,id)
  }
  ancestors.set(id,prior)
}
const edges=tasks.flatMap(t=>t.deps.map(d=>'  '+d+' --> '+t.id))
const fence=String.fromCharCode(96).repeat(3)
const doc=['# v0.1.0 · 本地实现 DAG','','由 docs/tasks.json 生成。执行说明见 [LOCAL_AGENT.md](LOCAL_AGENT.md)。','',
  fence+'mermaid','flowchart TD',...tasks.map(t=>'  '+t.id+'["'+t.id+' '+t.title+'"]'),...edges,fence,'',
  ...tasks.flatMap(t=>['## '+t.id+' '+t.title,'','依赖 '+(t.deps.join(', ')||'无'),'',t.goal,'',
  '可改文件 '+t.scope.map(s=>'\x60'+s+'\x60').join('、'),'','    '+t.check,''])].join('\n')
const path=new URL('../docs/TASK_DAG.md',import.meta.url)
const [cmd,...args]=process.argv.slice(2)
if(cmd==='render') writeFileSync(path,doc)
else if(cmd==='check') assert.equal(readFileSync(path,'utf8'),doc,'npm run dag')
else if(cmd==='ready') {
  const done=new Set(args)
  for(const id of done) {
    assert(ancestors.has(id),'unknown task '+id)
    for(const dep of ancestors.get(id)) assert(done.has(dep),'missing completed dependency '+dep)
  }
  console.log(JSON.stringify(tasks.filter(t=>!done.has(t.id)&&t.deps.every(d=>done.has(d))).map(t=>t.id)))
} else throw Error('ready [DE01 ...] | render | check')
