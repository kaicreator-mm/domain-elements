// Read-only by default. Only "render" regenerates the two derived documents.
import tasks from './tasks.json' with {type:'json'}
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
const graph=new Map(), owners=new Map(), waves=[], edges=[]
for(const task of tasks){
  const {id,deps,scope,title,steps,accept,check,phase,priority,read}=task
  assert(/^(FIX0[1-5]|R2(0[1-9]|1[0-2]))$/.test(id)&&!graph.has(id),id)
  assert(phase===(id.startsWith('FIX')?'FIX':'R2')&&title&&/^P[012]$/.test(priority))
  for(const xs of [scope,read,steps,accept,check]) assert(xs.length && xs.every(x=>typeof x==='string'&&x.trim()),id)
  assert(new Set(deps).size===deps.length)
  const ancestors=new Set()
  let wave=0
  for(const dep of deps){
    const parent=graph.get(dep)
    assert(parent,'missing parent, cycle or bad order '+dep)
    ancestors.add(dep)
    for(const a of parent.ancestors) ancestors.add(a)
    wave=Math.max(wave,parent.wave+1)
    edges.push([dep,id])
  }
  if(phase==='R2') assert(ancestors.has('FIX05'),id+' bypasses repairs')
  for(const file of scope){
    assert(!file.startsWith('/')&&!file.includes('..')&&!file.includes('*'))
    const owner=owners.get(file)
    assert(!owner||ancestors.has(owner),'parallel conflict '+file+' '+owner+' '+id)
    owners.set(file,id)
  }
  graph.set(id,{task,ancestors,wave})
  ;(waves[wave]??=[]).push(id)
}
assert.equal(graph.size,17)
assert.equal(graph.get('R212').ancestors.size,16)
const tick=String.fromCharCode(96)
const span=x=>tick+x+tick
const list=xs=>xs.map(span).join('、')
const l3=['# 实施任务 L3','','由 tasks.json 生成。共用完成规则见 [执行提示](LOCAL_AGENT.md)，合同和验收边界见 [设计](DESIGN.md)。只需用 show 读取当前节点。','',
  ...tasks.flatMap(t=>['## '+t.id+' · '+t.title,'',t.priority+' · 依赖 '+(t.deps.join('、')||'无'),'',
  '**先读** '+list(t.read),'','**允许改动** '+list(t.scope),'','### 实施','',
  ...t.steps.map((x,i)=>(i+1)+'. '+x),'','### 完成条件','',...t.accept.map(x=>'- '+x),'','### 定向验证','',
  ...t.check.map(x=>'    '+x),''])].join('\n')
const dag=['# v0.1.0 · 修复与 R2 任务图','',
  graph.size+' 个节点，'+edges.length+' 条直接依赖，'+waves.length+' 个最早执行批次。批次表示可并行性，实际按直接依赖领取。优先级不覆盖依赖。','',
  '[设计](DESIGN.md) · [L3](L3.md) · [执行提示](LOCAL_AGENT.md) · [机器源](tasks.json)','',
  '~~~mermaid','flowchart TD',...tasks.map(t=>'  '+t.id+'["'+t.id+' '+t.title+'"]'),...edges.map(([a,b])=>'  '+a+' --> '+b),'~~~','',
  '| 批次 | 可执行节点 |','|---|---|',...waves.map((w,i)=>'| '+(i+1)+' | '+w.join('、')+' |'),'',
  'FIX05 是修复证据节点，R205 是多包合流点，R212 是累计验收。R211 若受真实 SDK 环境阻塞，其他已完成节点保留。',''].join('\n')
const [cmd='check',...args]=process.argv.slice(2)
const print=x=>console.log(JSON.stringify(x))
if(cmd==='render'||cmd==='check'){
  for(const [file,body] of [['DAG.md',dag],['L3.md',l3]]){
    const path=new URL(file,import.meta.url)
    if(cmd==='render') writeFileSync(path,body)
    else assert.equal(readFileSync(path,'utf8').replaceAll('\r\n','\n'),body,'stale '+file)
  }
  print({nodes:graph.size,edges:edges.length,waves})
}else if(cmd==='show'){
  assert(args.length===1&&graph.has(args[0]))
  print(graph.get(args[0]).task)
}else if(cmd==='ready'){
  const done=new Set(args)
  for(const id of done){
    assert(graph.has(id),'unknown '+id)
    for(const a of graph.get(id).ancestors) assert(done.has(a),'missing '+a)
  }
  print(tasks.filter(t=>!done.has(t.id)&&t.deps.every(d=>done.has(d))).map(t=>t.id))
}else throw Error('check | show ID | ready [completed IDs...] | render')
