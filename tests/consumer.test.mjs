import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {npmCli} from '../tools/bundle.mjs'
test('clean offline consumers: core only, then CLI plus core',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de-test-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const npm=(cwd,...args)=>execFileSync(process.execPath,[npmCli(),...args,
    '--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd,encoding:'utf8'})
  const files=['data','engineering','agent','core','ui','exchange','cli'].map(name=>JSON.parse(npm(tmp,'pack',resolve('packages',name),'--json'))[0].filename)
  for(const name of ['core','agent']) {
    const cwd=join(tmp,name)
    mkdirSync(cwd)
    writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
    npm(cwd,'install',...files.slice(0,name==='core'?1:7).map(file=>join(tmp,file)))
    const node=(args,input='')=>JSON.parse(execFileSync(process.execPath,args,{cwd,input,encoding:'utf8'}))
    if(name==='core') {
      assert.deepEqual(node(['--input-type=module','-e',
        'import {deduplicate} from "@kaicreator/de-data"; console.log(JSON.stringify(deduplicate(["A","A"])))']),['A'])
    } else {
      assert.equal(node(['--input-type=module','-e',`
        import {generate} from '@kaicreator/de-agent/model'
        try{await generate({model:'offline'},{prompt:'JSON',schema:{type:'object',properties:{}}})}
        catch(error){console.log(JSON.stringify(error.code))}
      `]),'NET_UNAVAILABLE')
      const bin='node_modules/@kaicreator/domain-elements-cli/de.mjs'
      const id=node([bin,'search','去重']).result[0].id
      assert.equal(node([bin,'describe',id]).result.symbol,'deduplicate')
      assert.deepEqual(node([bin,'run',id],'["a","a"]'),{ok:true,result:['a']})
      assert.equal(node([bin,'verify']).result.length,18)
    }
  }
})
