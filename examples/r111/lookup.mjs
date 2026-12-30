// Short-query regression set only. It is visible to the implementer.
import {discover} from '@kaicreator/domain-elements-cli'
const cases=[
  ['记录','core.record.sqliteRecords'],['检索','core.search.sqliteSearch'],
  ['schema','core.fields.validateSchema'],['偏好','core.config.config'],
  ['history','core.storage.scopedHistory'],['文档','core.document.documentBlocks'],
  ['jsonl','core.dataset.importJsonl'],['媒体','core.media.probeMedia'],
  ['本地化','core.localization.localization'],['dag','core.dag.analyzeDag'],
  ['布局','ui.graph.layeredLayout'],['进度','ui.progress.mountProgress'],
  ['生成','agent.model.generate'],['processor','core.task.processor'],
  ['合并','ui.history'],['batch','data.batch.distinctBatches'],
  ['字段','ui.form.mountFields'],['verify','file.verify'],
  ['作业','job.submit'],['键值存储','core.kv.sqliteStorage']
]
const results=cases.map(([query,id])=>{
  const index=discover(query).findIndex(d=>d.id===id)
  return {query,id,rank:index<0?null:index+1}
})
const hits=n=>results.filter(r=>r.rank!==null&&r.rank<=n).length
console.log(JSON.stringify({total:results.length,top1:hits(1),top3:hits(3),found:hits(Infinity),results}))
