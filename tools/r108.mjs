import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {inspect} from '@kaicreator/domain-elements-cli'
import {inventory} from './r10-inventory.mjs'
import {exportBundle,verifyBundle,npmCli} from './bundle.mjs'
import {audit,marker,section} from '../examples/r108/audit.mjs'

const expected=inventory().map(({category,family,action,why,...row})=>row)
if(process.argv[2]==='render'){
  const rows=inspect()
  for(const pkg of new Set(rows.map(d=>d.package))){
    const file=new URL('SKILL.md',import.meta.resolve(pkg))
    const intro=readFileSync(file,'utf8').split(marker)[0].trimEnd()
    writeFileSync(file,intro+'\n\n'+section(rows.filter(d=>d.package===pkg)))
  }
}else if(['accept','accept111','accept112','accept12','accept1231'].includes(process.argv[2])){
  const cwd=mkdtempSync(join(tmpdir(),'de-v01-'))
  const run=args=>execFileSync(process.execPath,args,{cwd,stdio:'inherit'})
  try{
    exportBundle(cwd)
    const {files}=verifyBundle(cwd)
    assert.equal(files.length,13)
    writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
    run([npmCli(),'install','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',join(cwd,'cache'),...files.map(f=>join(cwd,f))])
    for(const name of ['audit.mjs','consumer.mjs'])
      copyFileSync(new URL('../examples/r108/'+name,import.meta.url),join(cwd,name))
    writeFileSync(join(cwd,'expected.json'),JSON.stringify(expected))
    run(['consumer.mjs'])
    if(process.argv[2]!=='accept'){
      for(const [source,name] of [['tests/r111.test.mjs','r111.test.mjs'],['examples/r111/offline.mjs','offline.mjs']]){
        copyFileSync(new URL('../'+source,import.meta.url),join(cwd,name))
        run(name.endsWith('.test.mjs')?['--test',name]:[name])
      }
    }
    if(['accept112','accept12','accept1231'].includes(process.argv[2])){
      copyFileSync(new URL('../tests/r112.test.mjs',import.meta.url),join(cwd,'r112.test.mjs'))
      run(['--test','r112.test.mjs'])
    }
    if(['accept12','accept1231'].includes(process.argv[2])){
      mkdirSync(join(cwd,'tests'))
      mkdirSync(join(cwd,'examples','r12'),{recursive:true})
      for(const path of ['tests/r12.test.mjs','examples/r12/queries.json','examples/r12/lookup.mjs'])
        copyFileSync(new URL('../'+path,import.meta.url),join(cwd,path))
      run(['--test','tests/r12.test.mjs'])
      run(['examples/r12/lookup.mjs'])
    }
    if(process.argv[2]==='accept1231'){
      for(const path of ['tests/r1231.test.mjs','examples/r1231/consumer.mjs']){
        const name=path.split('/').pop()
        copyFileSync(new URL('../'+path,import.meta.url),join(cwd,name))
        run(name.endsWith('.test.mjs')?['--test',name]:[name])
      }
    }
  }finally{rmSync(cwd,{recursive:true,force:true})}
}else{
  console.log(await audit(expected))
}
