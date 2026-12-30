// Synthetic JSONL → Artifact → File → private SQLite transaction → publication.
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {create,resolve} from '@kaicreator/de-artifact'
import {local,read} from '@kaicreator/de-file'
import {importJsonl} from '@kaicreator/de-core/dataset'

const root=await mkdtemp(join(tmpdir(),'de 批次-'))
const file=join(root,'import.db')
const db=new DatabaseSync(file)
const reader=new DatabaseSync(file,{readOnly:true})
try{
  db.exec('CREATE TABLE samples(line INTEGER PRIMARY KEY, label TEXT NOT NULL)')
  const insert=db.prepare('INSERT INTO samples VALUES(?,?)')
  const count=()=>reader.prepare('SELECT count(*) AS n FROM samples').get().n
  const path='lesson.jsonl'
  const origin=join(root,path)
  const rows=Array.from({length:10000},(_,i)=>JSON.stringify({label:'中文 မြန်မာ '+i})).join('\n')
  await writeFile(origin,rows)
  const host={endpoint:'disk',endpoints:new Map([['disk',local(root)]])}
  const header={schema:'domain-artifact/v2',direction:'outbox',packageId:'lessons',peer:'app',handoffId:'h',
    scope:{projectId:'demo',versionId:'1'},source:{kind:'dataset',id:'lesson',version:'1'}}
  const {ref,manifest}=await create(host,{header,files:[{path,kind:'dataset'}]})
  const item=await resolve({...host,lookup:()=>manifest},ref)
  const source=item.manifest.files.find(f=>f.path===path)
  const schema={type:'object',properties:{label:{type:'string',required:true}}}
  let batches=0
  async function run(){
    batches=0
    db.exec('BEGIN')
    try{
      return await importJsonl(read(host.endpoints,{endpoint:'disk',path}),{source,schema,batchSize:100},{
        stage(batch){
          for(const {line,value} of batch)insert.run(line,value.label)
          assert.equal(count(),0)
          batches++
        },
        commit(){db.exec('COMMIT')},
        rollback(){db.exec('ROLLBACK')}
      })
    }finally{if(db.isTransaction)db.exec('ROLLBACK')}
  }
  await writeFile(origin,rows.replace('中文','汉语'))
  await assert.rejects(run(),{code:'INTEGRITY'})
  assert.equal(count(),0)
  await writeFile(origin,rows)
  const receipt=await run()
  assert.equal(count(),10000)
  assert.equal(batches,100)
  console.log(JSON.stringify({ok:true,receipt,batches,rollback:true}))
}finally{
  reader.close()
  db.close()
  await rm(root,{recursive:true,force:true})
}
