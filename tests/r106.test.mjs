import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localization} from '@kaicreator/de-core/localization'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {documentBlocks} from '@kaicreator/de-core/document'
import {memoryStorage} from '@kaicreator/de-core/kv'
import {config} from '@kaicreator/de-core/config'
import {sqliteRecords} from '@kaicreator/de-core/record'
import * as artifact from '@kaicreator/de-artifact'
import {parseManifest} from '@kaicreator/de-exchange'
import {read,local} from '@kaicreator/de-file'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {inspect,plan} from '@kaicreator/domain-elements-cli'

const scope={host:'app',tenant:'t',actor:'me',kind:'prefs',target:'demo'}
test('APP02 live Config switch, region and fallback, explicit miss',()=>{
  const prefs=config(memoryStorage(new Map(),scope,()=>true),
    {language:{type:'string',enum:['zh-CN','my','en']}},{language:'zh-CN'})
  const i=localization({zh:{ok:'确定'},my:{ok:'ဟုတ်ကဲ့'},en:{ok:'OK',retry:'Retry'}},
    {locale:()=>prefs.get('language').value,fallback:['en']})
  assert.deepEqual(i.lookup('ok'),{text:'确定',locale:'zh'})
  assert.deepEqual(i.lookup('retry'),{text:'Retry',locale:'en'})
  assert.equal(i.lookup('constructor'),null)
  prefs.set('language','my')
  assert.equal(i.lookup('ok').text,'ဟုတ်ကဲ့')
  assert.equal(i.number(1234),new Intl.NumberFormat('my').format(1234))
  prefs.set('language','en')
  assert.equal(i.date(0),new Intl.DateTimeFormat('en',{timeZone:'UTC'}).format(0))
  prefs.reset('language')
  assert.equal(i.lookup('ok').locale,'zh')
})
test('APP02 malformed locale and invalid dates fail explicitly',()=>{
  assert.throws(()=>localization({bad_locale:{}}))
  assert.throws(()=>localization({en:{}},{fallback:[,'en']}),{code:'LOCALE'})
  const i=localization({en:{}})
  assert.throws(()=>i.date(NaN))
  assert.throws(()=>i.number(Infinity))
})
const schema={type:'object',properties:{body:{type:'string',required:true}}}
test('D01 scoped Record search with literal FTS, short terms and reauthorization',t=>{
  const db=new DatabaseSync(':memory:')
  let allowed=true
  const bind=actor=>sqliteRecords(db,{...scope,actor},()=>allowed,schema)
  const a=bind('a'),b=bind('b')
  const row=a.create('a',{body:'学习中文教程 မြန်မာစာ "quoted" Café'})
  b.create('b',{body:'中文教程'})
  const search=sqliteSearch(a,['body'])
  t.after(()=>{search.close();db.close()})
  search.refresh()
  for(const q of ['中文教程','中文','学','မြန်မာ','စာ','"quoted"','CAFE\u0301'])
    assert.deepEqual(search.find(q).map(x=>x.id),['a'],q)
  for(const q of ['missing','中文 OR 教程','*','" OR 1'])assert.deepEqual(search.find(q),[])
  assert.throws(()=>search.find(' '))
  allowed=false
  assert.throws(()=>search.find('中文'),{code:'DENIED'})
  allowed=true
  const updated=a.update('a',row.version,{body:'changed'})
  assert.deepEqual(search.find('中文'),[])
  search.refresh()
  assert.deepEqual(search.find('changed'),[updated])
  a.delete('a',updated.version)
  assert.deepEqual(search.find('changed'),[])
})
test('D01 repeated refresh, limits, pagination and disposal',t=>{
  const db=new DatabaseSync(':memory:')
  const r=sqliteRecords(db,scope,()=>true,schema)
  const s=sqliteSearch(r,['body'])
  t.after(()=>{s.close();db.close()})
  for(let i=0;i<105;i++)r.create(String(i),{body:'task '+i})
  assert.equal(s.refresh(),105)
  assert.equal(s.refresh(),105)
  assert.equal(s.find('task',{limit:7}).length,7)
  assert.equal(s.find('task 104')[0].id,'104')
  s.close()
  assert.throws(()=>s.find('task'))
})
const bytes=s=>new TextEncoder().encode(s)
test('C01 UTF-8 across chunks, CRLF and original lines',async()=>{
  const raw=bytes('课程\r\n内容\r\n\r\nမြန်မာ')
  assert.deepEqual(await documentBlocks([raw.slice(0,2),raw.slice(2)]),[
    {kind:'paragraph',start:1,end:2,text:'课程\n内容'},
    {kind:'paragraph',start:4,end:4,text:'မြန်မာ'}])
})
test('C01 fatal decode, interrupted input, byte and block caps',async()=>{
  await assert.rejects(documentBlocks([bytes('a'),Uint8Array.of(0xef)]))
  await assert.rejects(documentBlocks([bytes('一')],{maxBytes:2}),{code:'LIMIT'})
  await assert.rejects(documentBlocks([bytes('a\n\nb')],{maxBlocks:1}),{code:'LIMIT'})
  await assert.rejects(documentBlocks([bytes('x')],{format:'markdown'}),{code:'PARSER'})
  async function* broken(){yield bytes('ok');throw Error('broken')}
  await assert.rejects(documentBlocks(broken()),/broken/)
})
test('C01 malformed options fail before consuming input',async()=>{
  let reads=0
  const chunks={async *[Symbol.asyncIterator](){reads++;yield bytes('# h')}}
  for(const options of [null,[],'markdown',{maxByte:1}])
    await assert.rejects(documentBlocks(chunks,options),{code:'OPTIONS'})
  assert.equal(reads,0)
})
const header={schema:'domain-artifact/v2',packageId:'asset',peer:'reader',direction:'outbox',handoffId:'h',
  scope:{projectId:'demo',versionId:'v1'},source:{kind:'document',id:'lesson',version:'edition-1'}}
test('O01 File → Document → Artifact, metadata and bytes pinned, strict v1 isolation',async t=>{
  const root=await mkdtemp(join(tmpdir(),'de-学习-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const host={endpoints:new Map([['disk',local(root)]]),endpoint:'disk'}
  const path='lesson.txt'
  await writeFile(join(root,path),'课程')
  const blocks=await documentBlocks(read(host.endpoints,{endpoint:'disk',path}))
  assert.equal(blocks[0].text,'课程')
  const item=await artifact.create(host,{header,files:[{path}]})
  assert.throws(()=>parseManifest(item.manifest))
  host.lookup=()=>JSON.stringify(item.manifest)
  const resolved=await artifact.resolve(host,item.ref)
  assert.deepEqual(resolved.source,header.source)
  assert.equal((await artifact.verify(host,resolved)).verified,true)
  const tampered=structuredClone(item)
  tampered.manifest.source.version='edition-2'
  await assert.rejects(artifact.verify(host,tampered),{code:'STALE'})
  await writeFile(join(root,path),'课本')
  assert.equal((await artifact.verify(host,item)).verified,false)
})
test('O01 reject invalid provenance and unsafe paths before IO',async()=>{
  for(const source of [{...header.source,version:''},{...header.source,kind:'git'}])
    await assert.rejects(artifact.create({},{header:{...header,source},files:[{path:'x'}]}),{code:'INVALID_REQUEST'})
  await assert.rejects(artifact.create({},{header:{...header,source:{...header.source,commit:'fake'}},files:[{path:'x'}]}),{code:'OUT_OF_SCOPE'})
  await assert.rejects(artifact.create({},{header,files:[{path:'../x'}]}),{code:'OUT_OF_SCOPE'})
})
test('O01 rejects Windows-invalid manifest path characters before IO',async()=>{
  const host={endpoints:new Map([['memory',{read:()=>[bytes('data')]}]]),endpoint:'memory'}
  for(const path of ['q?.txt','q*.txt','q".txt','q<.txt','q>.txt','q|.txt'])
    await assert.rejects(artifact.create(host,{header,files:[{path}]}),{code:'OUT_OF_SCOPE'},path)
})
test('O01 invalid file descriptors retain coded rejection',async()=>{
  for(const file of [null,undefined])await assert.rejects(artifact.create({},{header,files:[file]}),{code:'INVALID_REQUEST'})
})
test('O01 create preserves R4 symlink descriptor rejection',async()=>{
  const host={endpoints:new Map([['memory',{read:()=>[bytes('data')]}]]),endpoint:'memory'}
  await assert.rejects(artifact.create(host,{header,files:[{path:'s.txt',symlink:true}]}),{code:'OUT_OF_SCOPE'})
})
test('R10.6 import-only descriptors',()=>{
  for(const id of ['core.localization.localization','core.search.sqliteSearch','core.document.documentBlocks']){
    assert.ok(inspect().some(x=>x.id===id))
    assert.throws(()=>plan([id]))
  }
})
test('D01 deterministic multilingual recall and documented non-literal misses',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const r=sqliteRecords(db,scope,()=>true,schema)
  const rows=['学习中文课程','中文词典','课程学习','မြန်မာစာ','မြန်မာ ဘာသာ','စာအုပ်','review task']
  rows.forEach((body,k)=>r.create(String(k),{body}))
  const s=sqliteSearch(r,['body'])
  try{
    s.refresh()
    for(const [q,ids] of [['中文',[0,1]],['学习',[0,2]],['课程',[0,2]],['学习中文',[0]],
      ['မြန်မာ',[3,4]],['စာ',[3,5]],['ဘာသာ',[4]],['စာအုပ်',[5]],['TASK',[6]],
      ['學習',[]],['မြန်မာဘာသာ',[]]])
      assert.deepEqual(s.find(q).map(row=>Number(row.id)),ids,q)
  }finally{s.close()}
})
test('D01 literal Unicode matching does not inherit extra FTS case folding',t=>{
  const db=new DatabaseSync(':memory:')
  const r=sqliteRecords(db,scope,()=>true,schema)
  const s=sqliteSearch(r,['body'])
  t.after(()=>{s.close();db.close()})
  for(const [id,body] of [['ascii','sss'],['sigma','ςςς'],['micro','µµµ']])r.create(id,{body})
  s.refresh()
  assert.deepEqual(s.find('SSS').map(row=>row.id),['ascii'])
  for(const query of ['ſſſ','σσσ','μμμ'])assert.deepEqual(s.find(query),[],query)
})
test('D01 failed rebuild preserves complete prior snapshot and filters stale versions',t=>{
  const db=new DatabaseSync(':memory:')
  const r=sqliteRecords(db,scope,()=>true,schema)
  const s=sqliteSearch(r,['body'],{maxRows:1})
  t.after(()=>{s.close();db.close()})
  const first=r.create('one',{body:'lesson'})
  s.refresh()
  r.create('two',{body:'lesson'})
  assert.throws(()=>s.refresh(),{code:'LIMIT'})
  assert.deepEqual(s.find('lesson'),[first])
})
test('C01 CommonMark walker contract, reject invalid positions',async()=>{
  const parse=nodes=>({parse:()=>({walker:()=>({next:()=>nodes.shift()})})})
  const event={entering:true,node:{type:'heading',sourcepos:[[1,1],[1,3]]}}
  const input=[bytes('# h')]
  assert.deepEqual(await documentBlocks(input,{format:'markdown',parser:parse([event,{...event,entering:false}])}),
    [{kind:'heading',text:'# h',start:1,end:1}])
  await assert.rejects(documentBlocks(input,{format:'markdown',parser:parse([
    {...event,node:{type:'paragraph',sourcepos:[[1,1],[2,3]]}}])}),{code:'POSITION'})
})
test('O01 media identity independent of Git, ref digest binds kind and version',async()=>{
  const host={endpoint:'memory',endpoints:new Map([['memory',{read:()=>[bytes('data')]}]])}
  const make=source=>artifact.create(host,{header:{...header,source},files:[{path:'media.bin'}]})
  const item=await make({...header.source,kind:'media'})
  const other=await make(header.source)
  assert.notEqual(item.ref.sha256,other.ref.sha256)
  await assert.rejects(artifact.resolve({...host,lookup:()=>other.manifest},item.ref),{code:'STALE'})
  assert.equal((await artifact.verify(host,item)).verified,true)
})
test('O01 original v1 golden digest from 0155c9e still resolves and verifies',async()=>{
  const header={packageId:'p',direction:'outbox',peer:'reader',handoffId:'h',
    scope:{projectId:'demo',versionId:'v1',repoId:'r',ref:'main'},
    source:{repository:'demo',commit:'1'.repeat(40),tree:'2'.repeat(40)}}
  const host={endpoints:new Map([['files',{read:()=>[bytes('资料')]}]]),endpoint:'files'}
  const original={project:'demo',id:'p',version:'v1',sha256:'73241b4d35b9028afdc9cab2d75863e424b9124fa37482cc4c9eea54cbee221a'}
  const item=await artifact.create(host,{header,files:[{path:'a.md',kind:'text'}]})
  assert.deepEqual(item.ref,original)
  host.lookup=()=>JSON.stringify(item.manifest)+'\n'
  assert.ok((await artifact.verify(host,await artifact.resolve(host,original))).verified)
})
test('APP02 formatting honors configured fallback when ICU lacks the requested locale',()=>{
  const i=localization({zh:{}},{locale:'zz',fallback:['zh']})
  assert.equal(i.date(0),new Intl.DateTimeFormat('zh',{timeZone:'UTC'}).format(0))
})
