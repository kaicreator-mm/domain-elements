// Run with the Host's commonmark installation. No package is fetched here.
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {local,read} from '@kaicreator/de-file'
import {create,verify,resolve as resolveArtifact} from '@kaicreator/de-artifact'
import {documentBlocks} from '@kaicreator/de-core/document'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {localization} from '@kaicreator/de-core/localization'

const {Parser}=createRequire(resolve(process.argv[2]??'.','package.json'))('commonmark')
const parser=new Parser()
const root=await mkdtemp(join(tmpdir(),'de 资料-'))
const path='课程.md'
const db=new DatabaseSync(':memory:')
let index
try{
  const host={endpoint:'disk',endpoints:new Map([['disk',local(root)]])}
  const text='# 第一课\r\n\r\n学习中文。\nမြန်မာစာ\n\n- AB\n- CD\n\n~~~js\nreturn 1\n~~~\n'
  await writeFile(join(root,path),text)
  const stream=()=>read(host.endpoints,{endpoint:host.endpoint,path})
  const options={format:'markdown',parser}
  const blocks=await documentBlocks(stream(),options)
  assert.deepEqual(blocks.map(b=>[b.kind,b.start,b.end]),[
    ['heading',1,1],['paragraph',3,4],['paragraph',6,6],['paragraph',7,7],['code_block',9,11]])
  await assert.rejects(documentBlocks(stream(),{...options,maxBlocks:4}),{code:'LIMIT'})
  const scope={host:'app',tenant:'demo',actor:'reader',kind:'blocks',target:'lesson'}
  const records=sqliteRecords(db,scope,()=>true,{type:'object',properties:{text:{type:'string'},line:{type:'integer'}}})
  for(const {text,start} of blocks)records.create(String(start),{text,line:start})
  index=sqliteSearch(records,['text'])
  index.refresh()
  for(const query of ['中文','မြန်မာစာ'])assert.equal(index.find(query)[0].value.line,3)
  const header={schema:'domain-artifact/v2',packageId:'lesson',direction:'outbox',peer:'reader',handoffId:'h',
    scope:{projectId:'demo',versionId:'1'},source:{kind:'document',id:path,version:'1'}}
  const item=await create(host,{header,files:[{path}]})
  const consumer={...host,lookup:()=>JSON.stringify(item.manifest)}
  const artifact=await resolveArtifact(consumer,item.ref)
  assert.equal((await verify(consumer,artifact)).verified,true)
  const i=localization({zh:{ok:'已验证'}},{locale:'zh-CN'})
  console.log(JSON.stringify({ok:true,blocks:blocks.length,matchedLine:3,status:i.lookup('ok').text}))
}finally{
  index?.close()
  db.close()
  await rm(root,{recursive:true,force:true})
}
