import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import groups from '../docs/r10/groups.json' with {type:'json'}
import {R14_IDS} from './r14-ids.mjs'

export const categories='Infrastructure Data Content Intelligence Logic Application Interaction Operation Integration'.split(' ')
export function inventory(mapping=groups){
  const raw=readFileSync(new URL('../packages/cli/index.json',import.meta.url))
  const {signatures,...current}=JSON.parse(raw)
  const r14=new Set(R14_IDS)
  // R14 adds six additive descriptors/signatures. Historical hashes are
  // checked on the legacy 104-entry projection only, while current callers
  // receive the refined ports, signatures and all additive entries.
  assert.equal(Object.keys(signatures).length,61+R14_IDS.length)
  assert.equal(Object.keys(signatures).filter(id=>!r14.has(id)).length,61)
  for(const id of R14_IDS)assert.ok(Object.hasOwn(signatures,id),id)
  const legacyDescriptors=current.descriptors.filter(d=>!r14.has(d.id))
  // Undo only R11 metadata changes for the pinned historical fingerprints.
  // Current callers receive the refined ports, signatures and direct effects.
  const previouslyOverdeclared=new Set(['core.fields.validateFields','core.fields.interactionReply',
    'ui.collection.collection','engineering.evaluation.sampleEvidence'])
  const index={...current,descriptors:legacyDescriptors.map(d=>{
    if(!Object.hasOwn(signatures,d.id))return d
    const sig=signatures[d.id]
    assert.deepEqual(d.inputs,[{id:d.id+'.args',revision:sig.revision}])
    assert.deepEqual(d.outputs,[{id:sig.result.type,revision:sig.revision}])
    if(previouslyOverdeclared.has(d.id))assert.deepEqual(d.effects,[])
    return {...d,inputs:[],outputs:[],...(previouslyOverdeclared.has(d.id)?{effects:['host-callback']}:{})}
  })}
  assert.equal(createHash('sha256').update(JSON.stringify(index)+'\n').digest('hex'),'419eb31fb82f5896a89b81662b01eb755fa0d4deca979caa9f0ac7a355062b17','R10 index drift')
  const r107=new Set(['agent.model.generate','core.dataset.importJsonl','core.media.probeMedia'])
  const prev={...index,descriptors:index.descriptors.filter(d=>!r107.has(d.id))}
  assert.equal(createHash('sha256').update(JSON.stringify(prev)+'\n').digest('hex'),'34a1117a85378702366374e789ed3d28a7f281afbf8d3c5b5b5fc8bac5ff8de8','R10.6 index drift')
  const r106=new Set([...r107,'core.localization.localization','core.search.sqliteSearch','core.document.documentBlocks'])
  const r105={...index,descriptors:index.descriptors.filter(d=>!r106.has(d.id))}
  assert.equal(createHash('sha256').update(JSON.stringify(r105)+'\n').digest('hex'),'c0b27673e7d1ce48930614a82d483429d9b82f796972e30c54d9d82822529145','R10.5 index drift')
  const delta=new Set([...r106,'core.record.sqliteRecords','core.config.config','ui.progress.mountProgress'])
  const prior={...index,descriptors:index.descriptors.filter(d=>!delta.has(d.id))}
  assert.equal(createHash('sha256').update(JSON.stringify(prior)+'\n').digest('hex'),'5c6e525ae1c96a2e523b0d3f90be54ea17ef835238bc495e5fad83307095c833','R10.4 index drift')
  const added=new Set([...delta,'core.fields.validateSchema','core.kv.memoryStorage','core.kv.sqliteStorage'])
  const baseline={...index,descriptors:index.descriptors.filter(d=>!added.has(d.id))}
  assert.equal(createHash('sha256').update(JSON.stringify(baseline)+'\n').digest('hex'),'24348b1c19ca13c21e359c6a2b9e87eca983bb6fcde5432811d4cb48432678a2','R9.1 index drift')
  const {descriptors}=current
  const records=new Map(descriptors.map(d=>[d.id,d]))
  assert.equal(descriptors.filter(d=>!r14.has(d.id)).length,92+added.size)
  assert.equal(descriptors.length,92+added.size+R14_IDS.length)
  assert.equal(descriptors.filter(d=>r14.has(d.id)).length,R14_IDS.length)
  assert.equal(records.size,descriptors.length)
  assert.deepEqual(Object.keys(mapping).sort(),[...categories].sort())
  const rows=[]
  for(const category of categories){
    for(const [family,action,why,ids] of mapping[category]){
      assert(/^[A-Z][A-Za-z]+$/.test(family)&&why.trim()&&ids.length)
      assert(['keep','derive','generalize','migrate'].includes(action))
      for(const id of ids){
        assert(records.has(id),'unknown or duplicate: '+id)
        rows.push({...records.get(id),category,family,action,why})
        records.delete(id)
      }
    }
  }
  assert.equal(records.size,0,'unclassified: '+[...records.keys()].join(', '))
  return rows
}

export function renderInventory(rows){
  const lines=['# R10 · '+rows.length+' 项入口逐项归类','','来源为 [groups.json](groups.json) 与 当前 CLI 索引（R9.1 原有 92 项保持不变）。执行 npm run r10:render 更新。动作是后续建议，所有 ID 现阶段兼容。','','| 主类 | 入口数 | 逻辑域 |','|---|---:|---|']
  for(const category of categories){
    const items=rows.filter(r=>r.category===category)
    lines.push('| '+category+' | '+items.length+' | '+([...new Set(items.map(r=>r.family))].join('、')||'尚无独立入口')+' |')
  }
  for(const category of categories){
    lines.push('','## '+category,'')
    if(!rows.some(r=>r.category===category))lines.push('文件传输和界面展示不能证明具备文档解析、图片或音视频处理能力。')
    for(const [family,action,why,ids] of groups[category]){
      lines.push('### '+family+' · '+action,'',why,'','| 现有 ID | 使用形式 | 导入路径 | 导出符号 |','|---|---|---|---|')
      for(const id of ids){
        const d=rows.find(row=>row.id===id)
        lines.push('| '+[id,d.use,d.package+d.subpath.slice(1),d.symbol].map(s=>'`'+s+'`').join(' | ')+' |')
      }
      lines.push('')
    }
  }
  return lines.join('\n').trimEnd()+'\n'
}
