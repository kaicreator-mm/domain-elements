import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/npm-cli.mjs'

// Direct-entry cumulative gate. Every subprocess has npm_execpath removed so
// this test cannot inherit an npm-only environment and hide FIX01 regressions.
test('fix gate: direct bundle, clean install and installed feedback without npm_execpath',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-fix-gate-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'bundle with spaces');mkdirSync(out)
  const env={...process.env};delete env.npm_execpath
  const run=(args,options={})=>spawnSync(process.execPath,args,{env,encoding:'utf8',...options})
  for(const args of [['tools/bundle.mjs','export',out],['tools/bundle.mjs','verify',out]]){
    const result=run(args)
    assert.equal(result.status,0,result.stderr+result.stdout)
  }
  const names=readFileSync(join(out,'SHA256SUMS'),'utf8').trim().split('\n').map(line=>line.slice(66)).filter(name=>name.endsWith('.tgz'))
  assert.equal(names.length,13)
  const cwd=join(tmp,'consumer');mkdirSync(cwd)
  writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  const install=run([npmCli(),'install',...names.map(name=>join(out,name)),
    '--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd})
  assert.equal(install.status,0,install.stderr+install.stdout)
  const host=run(['--input-type=module','-e',`
    import {local} from '@kaicreator/de-executor/local'
    import {local as disk} from '@kaicreator/de-file/local'
    import {rclone} from '@kaicreator/de-file/rclone'
    import {inspect} from '@kaicreator/domain-elements-cli'
    import assert from 'node:assert/strict'
    assert.equal((await local().check()).status,'completed')
    assert.equal(typeof rclone,'function')
    assert.equal((await disk(process.cwd()).stat('package.json')).type,'file')
    assert.equal(inspect('上传')[0].id,'file.copy')
    assert.equal(inspect().length,110)
    assert.equal(inspect().filter(d=>d.use==='json-sync').length,18)
    import {validateSchema} from '@kaicreator/de-core/fields'
    import {memoryStorage,sqliteStorage} from '@kaicreator/de-core/kv'
    import {DatabaseSync} from 'node:sqlite'
    const db=new DatabaseSync(':memory:')
    const scope={host:'example',tenant:'team',actor:'user',kind:'settings',target:'view'}
    for(const store of [memoryStorage(new Map(),scope,()=>true),sqliteStorage(db,scope,()=>true)]){
      store.set('size',validateSchema({type:'integer',min:1},8).value)
      assert.deepEqual(store.get('size'),{found:true,value:8})
    }
    import {sqliteRecords} from '@kaicreator/de-core/record'
    import {config} from '@kaicreator/de-core/config'
    import {mountProgress} from '@kaicreator/de-ui/progress'
    const records=sqliteRecords(db,scope,()=>true,{type:'object',properties:{}})
    records.create('task',{})
    assert.equal(records.list().items.length,1)
    const prefs=config(memoryStorage(new Map(),scope,()=>true),{auto:{type:'boolean'}},{auto:false})
    assert.equal(prefs.get('auto').value,false)
    assert.equal(typeof mountProgress,'function')
    import {localization} from '@kaicreator/de-core/localization'
    import {sqliteSearch} from '@kaicreator/de-core/search'
    import {documentBlocks} from '@kaicreator/de-core/document'
    import {create,verify} from '@kaicreator/de-artifact'
    assert.equal(localization({en:{key:'ready'}}).lookup('key').text,'ready')
    const docs=sqliteRecords(db,{...scope,target:'docs'},()=>true,{type:'object',properties:{body:{type:'string'}}})
    const input=new TextEncoder().encode('中文资料')
    docs.create('1',{body:(await documentBlocks([input]))[0].text})
    const search=sqliteSearch(docs,['body'])
    search.refresh()
    assert.equal(search.find('中文资料')[0].id,'1')
    search.close()
    const host={endpoint:'mem',endpoints:new Map([['mem',{read:()=>[input]}]])}
    const header={schema:'domain-artifact/v2',direction:'outbox',packageId:'p',handoffId:'h',peer:'app',
      scope:{projectId:'p',versionId:'1'},source:{kind:'file',id:'f',version:'1'}}
    const item=await create(host,{header,files:[{path:'doc.txt'}]})
    assert.equal((await verify(host,item)).verified,true)
    import {generate} from '@kaicreator/de-agent/model'
    import {importJsonl} from '@kaicreator/de-core/dataset'
    import {probeMedia} from '@kaicreator/de-core/media'
    const schema={type:'object',properties:{ok:{type:'boolean',required:true}}}
    const payload=JSON.stringify({ok:true})
    const net={origin:'http://localhost',methods:['POST'],fetch:async()=>new Response(JSON.stringify({
      choices:[{finish_reason:'stop',message:{role:'assistant',content:payload}}]
    }))}
    assert.deepEqual(await generate({model:'offline',net},{prompt:'JSON',schema}),{ok:true})
    const source={path:'x.jsonl',bytes:payload.length,sha256:(await import('node:crypto')).createHash('sha256').update(payload).digest('hex')}
    const result=await importJsonl([Buffer.from(payload)],{source,schema},{stage(){},commit(){},rollback(){}})
    assert.equal(result.rows,1)
    await assert.rejects(probeMedia({},'relative'),{code:'PATH'})
    db.close()
    for(const name of ['artifact','git','net','job']){
      const pkg='@kaicreator/de-'+name
      const mod=await import(pkg)
      for(const entry of inspect().filter(d=>d.package===pkg)){
        assert.equal(typeof mod[entry.symbol],'function')
      }
    }
  `],{cwd})
  assert.equal(host.status,0,host.stderr)
  const bin=join(cwd,'node_modules/@kaicreator/domain-elements-cli/de.mjs')
  const version=JSON.parse(readFileSync(join(cwd,'node_modules/@kaicreator/de-data/package.json'),'utf8')).version
  const record=run([bin,'feedback','record'],{cwd,input:JSON.stringify({id:'data.text.dedup',version,result:'ok',ms:1})})
  assert.equal(record.status,0,record.stdout)
  const stats=run([bin,'feedback','stats'],{cwd})
  assert.equal(stats.status,0,stats.stdout)
  const result=JSON.parse(stats.stdout).result
  assert.deepEqual(result.byVersion[version],{ok:1,reject:0,unconfirmed:0,total:1})
  assert.deepEqual(result.byElement['data.text.dedup'][version],{ok:1,reject:0,unconfirmed:0,total:1})
})
