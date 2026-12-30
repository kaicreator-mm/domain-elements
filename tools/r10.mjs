import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {validateDag} from '@kaicreator/de-core/dag'
import {categories,inventory,renderInventory} from './r10-inventory.mjs'
import roadmap from '../docs/r10/roadmap.json' with {type:'json'}

export function validate(plan=roadmap){
  const rows=inventory()
  const ids=new Set(rows.map(r=>r.id))
  const {tasks,scenarios}=plan
  assert.deepEqual(Object.keys(scenarios),['Tally','xLearn','Model','Media','Knowledge'])
  const byId=new Map(tasks.map(t=>[t.id,t]))
  assert.equal(tasks.length,byId.size,'duplicate task')
  for(const t of [...plan.existing,...tasks]){
    assert(t.scope&&/^[DPM-]{5}$/.test(t.coverage)&&/[DPM]/.test(t.coverage),'coverage')
    assert(t.reuse.every(id=>ids.has(id)),'unknown evidence')
    assert(!/[DP]/.test(t.coverage)||t.reuse.length,'missing evidence')
  }
  for(const t of tasks){
    assert(/^[A-Z]+[0-9]{2}$/.test(t.id)&&/^R10\.[4-8]$/.test(t.batch)&&categories.includes(t.category))
    assert(t.gap&&t.backend&&t.accept&&/[MP]/.test(t.coverage))
    assert.equal(new Set(t.deps).size,t.deps.length)
    for(const dep of t.deps)assert(byId.has(dep),'unknown dependency')
  }
  const graph={schema:'graph.v1',ref:{host:'de',scope:'architecture',graphId:'r10',revision:'1'},
    sourceDigest:createHash('sha256').update(JSON.stringify(plan)).digest('hex'),
    nodes:tasks.map(t=>({id:t.id,label:t.scope,ports:[]})),
    edges:tasks.flatMap(t=>t.deps.map(dep=>({id:dep+'-'+t.id,kind:'control',from:{node:dep},to:{node:t.id}})))}
  const {layers}=validateDag(graph)
  for(const t of tasks)for(const dep of t.deps)assert(byId.get(dep).batch<=t.batch,'inverted batch')
  const covered=new Set(['V01'])
  for(const id of layers.flat().reverse())if(covered.has(id))for(const dep of byId.get(id).deps)covered.add(dep)
  assert.equal(covered.size,tasks.length,'disconnected from acceptance')
  return {rows,graph,layers}
}

export function next(done=[],plan=roadmap){
  validate(plan)
  const ids=new Set(done)
  assert.equal(ids.size,done.length,'duplicate PASS')
  for(const id of ids){
    const task=plan.tasks.find(t=>t.id===id)
    assert(task&&task.deps.every(dep=>ids.has(dep)),'invalid PASS chain')
  }
  const ready=plan.tasks.filter(t=>!ids.has(t.id)&&t.deps.every(dep=>ids.has(dep)))
  const batch=ready.map(t=>t.batch).sort()[0]
  return {batch:batch??null,ready:ready.filter(t=>t.batch===batch).map(t=>t.id)}
}

function renderPlan({layers}){
  const {tasks,existing,scenarios}=roadmap
  const table=(...cells)=>'| '+cells.join(' | ')+' |'
  const ordered=tasks.toSorted((a,b)=>a.batch.localeCompare(b.batch))
  return [
    '# 应用覆盖与建设 DAG','','由 [roadmap.json](roadmap.json) 生成。以下为 R10.3 规划时的缺口基线，未宣称已接入任何应用。S01、S02 的当前交付见 [R10.4 验证记录](r104.md)，S03、APP01、U01 见 [R10.5 验证记录](r105.md)，APP02、D01、C01、O01 见 [R10.6 验证记录](r106.md)，I01、D02、C02 见 [R10.7 验证记录](r107.md)，V01 见 [R10.8 组合验收](r108.md)。',
    '','## A08 · 五类参考流程','',
    ...Object.entries(scenarios).map(([name,path])=>'- **'+name+'** '+path),
    '','D 表示当前合同直接覆盖该步骤，P 表示可复用部分能力，M 表示缺该项通用合同，— 表示所选流程不要求。判断针对指定操作，不能推导整个产品已完成。复用线索可在 [入口清单](inventory.md) 查阅。','',
    table('操作',...Object.keys(scenarios),'可复用入口或前置机制'),
    table(...Array(7).fill('---')),
    ...[...existing,...ordered].map(t=>table((t.id?t.id+' ':'')+t.scope,...t.coverage.replaceAll('-','—'),
      t.reuse.join('、')||t.deps?.join('、')||'待选型')),
    '','## A09 · 缺口和优先级','',
    '优先按所选场景中有缺口的数量、可解锁的后继和实装成本排序。R10.4 只做结构校验与作用域存取。配置和记录复用它们，进度单独验证。模型、数据集和媒体放在后面，避免依赖专用产品。覆盖来自场景推演，未测量调用频率。',
    '','身份、访问策略、密钥及模型选择先沿用宿主。跨端同步、缓存、服务管理、通用统计和原生客户端适配等待明确的消费需求，未列入当前建设承诺。','',
    table('批次','节点','缺口场景数','差距','优先复用候选'),
    table('---','---','---','---','---'),
    ...ordered.map(t=>table(t.batch,t.id,(t.coverage.match(/[PM]/g)||[]).length,t.gap,t.backend)),
    '','## A10 · 分批建设与验收','',
    '批次表示建议交付顺序，前驱表示硬依赖。节点均从待实施开始。V01 汇总验证，不新增运行时接口。每批同时核对原 ID、正反例、离线消费及领域边界。','',
    table('节点','主类','范围','前驱','验收条件'),
    table('---','---','---','---','---'),
    ...ordered.map(t=>table(t.id,t.category,t.scope,t.deps.join('、')||'无',t.accept)),
    '','依赖层由现有 core.dag.validateDag 计算。可直接使用 [graph.v1 数据](graph.json) 复核。','',
    ...layers.map((layer,i)=>'- 第 '+(i+1)+' 层　'+layer.join('、')),
    '','运行 npm run --silent r10:ready 获取下一批；在参数中提供所有已经验收的节点，例如 npm run --silent r10:ready -- S01 S02。此命令仅计算，不写入通过状态。',''
  ].join('\n')
}

function main([cmd,...args]){
  const checked=validate()
  if(cmd==='ready')return next(args)
  if(cmd==='find'){
    const q=args.join(' ').trim().toLowerCase()
    assert(q,'query required')
    return checked.rows.filter(row=>[row.id,row.category,row.family,row.why,row.package].some(v=>v.toLowerCase().includes(q)))
  }
  assert(['render','check'].includes(cmd))
  for(const [name,data] of Object.entries({'inventory.md':renderInventory(checked.rows),
    'plan.md':renderPlan(checked),'graph.json':JSON.stringify(checked.graph,null,2)+'\n'})){
    const url=new URL('../docs/r10/'+name,import.meta.url)
    if(cmd==='render')writeFileSync(url,data)
    else assert.equal(readFileSync(url,'utf8'),data,'stale '+name)
  }
  return {entries:checked.rows.length,tasks:checked.graph.nodes.length,edges:checked.graph.edges.length}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify({ok:true,result:main(process.argv.slice(2))}))}
  catch(e){console.log(JSON.stringify({ok:false,error:{message:e.message.slice(0,300)}}));process.exitCode=1}
}
