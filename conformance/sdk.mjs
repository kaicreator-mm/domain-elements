// Explicit offline conformance runner. Trust pins come from the installer, not the catalog.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,realpathSync,readdirSync,lstatSync,mkdtempSync,rmSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

const sha=data=>createHash('sha256').update(data).digest('hex')
const name='@kaicreator/domain-harness'
const json=p=>JSON.parse(readFileSync(p,'utf8'))
const vectors=new URL('query-vectors.json',import.meta.url)

function installation(dir){
  const files=[]
  function walk(relative){
    const p=join(dir,relative)
    assert.equal(realpathSync(p),p,'LINK')
    const stat=lstatSync(p)
    if(stat.isDirectory()){
      for(const child of readdirSync(p).sort())if(child!=='.bin')walk(relative+'/'+child)
    }else{
      assert.ok(stat.isFile(),'TYPE')
      files.push([relative,sha(readFileSync(p))])
    }
  }
  for(const file of ['package.json','package-lock.json','node_modules'])walk(file)
  return sha(JSON.stringify(files))
}

export function checkNode(api){
  assert.equal(sha(JSON.stringify(Object.keys(api).sort())),'dfc3da7ca2a3d4d13fa434587a737ef52ea7035fd134008543408ead8220978d','ROOT_API')
  const q=new api.BoundedQueryElement()
  function run({source,predicate,limits}){
    assert.ok(Array.isArray(source)&&source.length<=5&&source.every(Number.isSafeInteger),'SOURCE')
    assert.deepEqual(Object.keys(limits).sort(),['maxReturned','maxVisited'])
    assert.ok(Object.values(limits).every(n=>Number.isInteger(n)&&n>=0&&n<=6),'LIMITS')
    assert.ok(['even','all'].includes(predicate),'PREDICATE')
    return q.select([...source],n=>predicate==='all'||n%2===0,{...limits})
  }
  const results=json(vectors).map(({expected,...input})=>{
    const result=run(input)
    assert.deepEqual(result,expected)
    return result
  })
  assert.equal(results.length,588)
  const limits={maxVisited:1,maxReturned:1}
  for(const k of Object.keys(limits)){
    assert.throws(()=>q.select([1],()=>true,{...limits,[k]:-1}),{message:'DH_STD_QUERY_INVALID_INPUT'})
    assert.throws(()=>run({source:[1],predicate:'all',limits:{...limits,[k]:true}}),/LIMITS/)
  }
  assert.throws(()=>q.select([1],()=>1,limits),{message:'DH_STD_QUERY_INVALID_PREDICATE_RESULT'})
  assert.throws(()=>run({source:[true],predicate:'all',limits}),/SOURCE/)
  assert.throws(()=>run({source:[1],predicate:'other',limits}),/PREDICATE/)
  return {results,negative:7}
}

const probe=`
  import assert from 'node:assert/strict'
  import {pathToFileURL} from 'node:url'
  import {resolve} from 'node:path'
  const name='@kaicreator/domain-harness'
  assert.equal(import.meta.resolve(name),pathToFileURL(resolve('node_modules',name,'dist/index.js')).href)
  const api=await import(name)
  const {checkNode}=await import(process.argv[2])
  console.log(JSON.stringify(checkNode(api)))
`
function verify(args){
  assert.equal(args.length,5,'usage: sdk.mjs CONSUMER TREE_SHA256 SDK_TGZ TGZ_SHA256 PY_WHEEL')
  const [dir,tree,archive,digest,wheel]=args
  const root=realpathSync(dir),install=join(root,'node_modules',name)
  assert.equal(installation(root),tree,'TREE')
  const pkg=json(join(install,'package.json'))
  assert.equal(pkg.name,name)
  assert.equal(pkg.version,'0.11.11')
  assert.equal(pkg.exports['.'].import,'./dist/index.js')
  const bytes=readFileSync(archive)
  assert.equal(sha(bytes),digest,'TS_ARCHIVE')
  const locked=json(join(root,'package-lock.json')).packages['node_modules/'+name]
  assert.equal(locked.version,pkg.version)
  assert.equal(locked.integrity,'sha512-'+createHash('sha512').update(bytes).digest('base64'))
  const python=process.env.DE_SDK_PYTHON
  assert.ok(python&&isAbsolute(python),'DE_SDK_PYTHON')
  const suite=sha(readFileSync(vectors))
  assert.equal(suite,'300039277008e0ee56ab22a1a2e0bb44f3ff63577278189685cb1d0f5a9fc7a1','SUITE')
  const env={...process.env}
  delete env.NODE_OPTIONS
  delete env.NODE_PATH
  const options={encoding:'utf8',timeout:60000,env}
  const results=[0,1].map(mode=>{
    const tmp=mkdtempSync(join(tmpdir(),'de-pycache-'))
    try{
      const args=['-I','-B','-X','pycache_prefix='+tmp,...(mode?['-O']:[]),
        fileURLToPath(new URL('sdk.py',import.meta.url)),realpathSync(wheel),realpathSync(archive),install]
      const py=JSON.parse(execFileSync(python,args,options))
      assert.equal(py.optimized,mode)
      assert.equal(py.negative,7)
      return py
    }finally{rmSync(tmp,{recursive:true,force:true})}
  })
  const node=JSON.parse(execFileSync(process.execPath,['--input-type=module','-',import.meta.url],
    {...options,cwd:root,input:probe}))
  assert.equal(node.negative,7)
  for(const py of results)assert.deepEqual(py.results,node.results)
  assert.equal(installation(root),tree,'CHANGED')
  return {ok:true,version:pkg.version,node:process.version,python:results[0].python,pythonSdk:'0.1.0',
    normalAndOptimized:true,positive:node.results.length,negative:node.negative,
    tree,archive:digest,wheel:sha(readFileSync(wheel)),suite}
}

if(import.meta.main){
  try{
    const args=process.argv.slice(2)
    if(args[0]==='--measure'&&args.length===2)console.log(installation(realpathSync(args[1])))
    else console.log(JSON.stringify(verify(args)))
  }catch(e){
    console.log(JSON.stringify({ok:false,status:'BLOCKED',error:e.message.split('\n')[0]}))
    process.exitCode=1
  }
}
