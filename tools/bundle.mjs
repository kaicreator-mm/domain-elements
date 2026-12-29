// Offline suite exporter/verifier. v2 describes three packages and their closed
// dependency set; the original two-package v1 verifier remains for FIX05 rollback.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {isDeepStrictEqual} from 'node:util'
import rootPkg from '../package.json' with {type:'json'}
import cliPkg from '../packages/cli/package.json' with {type:'json'}
import {npmCli} from './npm-cli.mjs'
import {PACKAGE_SOURCES,HOST_SOURCES} from './packages.mjs'
export {npmCli}

export function reject(code) { throw Object.assign(new Error(code),{code}) }
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const NPM_FLAGS = ['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']
const LEGACY_PREFIXES = ['kaicreator-de-data-','kaicreator-domain-elements-cli-']
const SUITE_SOURCES = [...PACKAGE_SOURCES,...HOST_SOURCES,{directory:'cli',package:cliPkg.name}]
const EXPECTED_PACKAGES = new Set(SUITE_SOURCES.map(source=>source.package))
const pkgUrl = (directory,file) => new URL(`../packages/${directory}/${file}`,import.meta.url)
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')

function tarManifest(path) {
  let tar
  try { tar=gunzipSync(readFileSync(path)) } catch { reject('PACKAGE_METADATA') }
  for (let off=0;off+512<=tar.length;) {
    const block=tar.subarray(off,off+512)
    if (block.every(byte=>byte===0)) break
    const nul=block.subarray(0,100).indexOf(0)
    const name=block.subarray(0,nul<0?100:nul).toString()
    const size=parseInt(block.subarray(124,136).toString().replace(/[^0-7]/g,''),8)||0
    if (name==='package/package.json') {
      try { return JSON.parse(tar.subarray(off+512,off+512+size).toString()) }
      catch { reject('PACKAGE_METADATA') }
    }
    off+=512+Math.ceil(size/512)*512
  }
  reject('PACKAGE_METADATA')
}

export function exportBundle(outDir) {
  if (!existsSync(outDir)||!statSync(outDir).isDirectory()) reject('DIR_MISSING')
  if (readdirSync(outDir).length) reject('NOT_EMPTY')
  const packages=[]
  for (const source of SUITE_SOURCES) {
    const pkg=JSON.parse(readFileSync(pkgUrl(source.directory,'package.json'),'utf8'))
    if (pkg.name!==source.package) reject('PACKAGE_NAME')
    const [tarball]=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',
      fileURLToPath(pkgUrl(source.directory,'')),'--json','--pack-destination',resolve(outDir),...NPM_FLAGS],{encoding:'utf8'}))
    if (!tarball?.filename||!SAFE_NAME.test(tarball.filename)) reject('MISSING_PACKAGE')
    packages.push({name:pkg.name,version:pkg.version,file:tarball.filename,dependencies:pkg.dependencies??{}})
  }
  const manifest={format:2,suiteVersion:rootPkg.version,packages}
  writeFileSync(join(outDir,'packages.json'),JSON.stringify(manifest,null,2)+'\n')
  writeFileSync(join(outDir,'VERSION'),rootPkg.version+'\n')
  const covered=['packages.json','VERSION',...packages.map(pkg=>pkg.file)]
  writeFileSync(join(outDir,'SHA256SUMS'),covered.map(file=>`${hash(join(outDir,file))}  ${file}\n`).join(''))
  return {dir:resolve(outDir),version:rootPkg.version,format:2,files:packages.map(pkg=>pkg.file)}
}

function readSums(dir) {
  if (!existsSync(join(dir,'SHA256SUMS'))) reject('MISSING_SUMS')
  const sums=new Map()
  for (const line of readFileSync(join(dir,'SHA256SUMS'),'utf8').split('\n').filter(Boolean)) {
    const match=/^([0-9a-f]{64})  (\S+)$/.exec(line)
    if (!match) reject('MALFORMED_SUMS')
    const [,digest,file]=match
    if (!SAFE_NAME.test(file)||file.includes('..')) reject('PATH_ESCAPE')
    if (sums.has(file)) reject('DUPLICATE_PACKAGE')
    sums.set(file,digest)
  }
  return sums
}

function verifyV1(dir) {
  const sums=readSums(dir)
  if (!existsSync(join(dir,'VERSION'))) reject('MISSING_VERSION')
  const version=readFileSync(join(dir,'VERSION'),'utf8').trim()
  if (sums.size!==2) reject('MISSING_PACKAGE')
  const expectedNames=new Set(['@kaicreator/de-data','@kaicreator/domain-elements-cli'])
  const packages=new Map()
  for (const [file,digest] of sums) {
    if (!LEGACY_PREFIXES.some(prefix=>file.startsWith(prefix)&&file.endsWith('.tgz'))) reject('MISSING_PACKAGE')
    const path=join(dir,file)
    if (!existsSync(path)) reject('MISSING_PACKAGE')
    if (hash(path)!==digest) reject('CHECKSUM_MISMATCH')
    const actual=tarManifest(path)
    if (!expectedNames.has(actual.name)) reject('INVALID_LEGACY')
    if (packages.has(actual.name)) reject('DUPLICATE_PACKAGE')
    if (actual.version!==version) reject('VERSION_MISMATCH')
    const expectedFile=actual.name==='@kaicreator/de-data'
      ? `kaicreator-de-data-${version}.tgz` : `kaicreator-domain-elements-cli-${version}.tgz`
    if (file!==expectedFile) reject('PACKAGE_METADATA')
    packages.set(actual.name,{...actual,file})
  }
  for (const name of expectedNames) if (!packages.has(name)) reject('MISSING_PACKAGE')
  for (const file of readdirSync(dir).filter(file=>file.endsWith('.tgz')))
    if (!sums.has(file)) reject('EXTRA_PACKAGE')
  for (const pkg of packages.values())
    for (const [dep,expectedVersion] of Object.entries(pkg.dependencies??{})) {
      const target=packages.get(dep)
      if (!target||target.version!==expectedVersion) reject('DEPENDENCY_NOT_CLOSED')
    }
  return {dir:resolve(dir),version,format:1,files:[...packages.values()].map(pkg=>pkg.file).sort()}
}

function verifyV2(dir) {
  if (!existsSync(join(dir,'VERSION'))) reject('MISSING_VERSION')
  const sums=readSums(dir)
  for (const [file,digest] of sums) {
    if (!existsSync(join(dir,file))) reject('MISSING_PACKAGE')
    if (hash(join(dir,file))!==digest) reject('CHECKSUM_MISMATCH')
  }
  let manifest
  try { manifest=JSON.parse(readFileSync(join(dir,'packages.json'),'utf8')) } catch { reject('PACKAGE_METADATA') }
  if (manifest.format!==2||!Array.isArray(manifest.packages)) reject('PACKAGE_METADATA')
  const expectedNames=manifest.suiteVersion==='0.1.0-alpha.2'
    ? new Set(['@kaicreator/de-data','@kaicreator/de-engineering','@kaicreator/domain-elements-cli'])
    : EXPECTED_PACKAGES
  if (readFileSync(join(dir,'VERSION'),'utf8').trim()!==manifest.suiteVersion) reject('VERSION_MISMATCH')
  const names=new Set(),files=new Set()
  for (const pkg of manifest.packages) {
    if (!pkg||typeof pkg.name!=='string'||typeof pkg.version!=='string'||!SAFE_NAME.test(pkg.file??'')) reject('PACKAGE_METADATA')
    if (names.has(pkg.name)||files.has(pkg.file)) reject('DUPLICATE_PACKAGE')
    names.add(pkg.name);files.add(pkg.file)
    if (!expectedNames.has(pkg.name)) reject('EXTRA_PACKAGE')
    const actual=tarManifest(join(dir,pkg.file))
    if (actual.name!==pkg.name||actual.version!==pkg.version) reject('PACKAGE_METADATA')
    if (!isDeepStrictEqual(actual.dependencies??{},pkg.dependencies??{})) reject('DEPENDENCY_NOT_CLOSED')
  }
  for (const name of expectedNames) if (!names.has(name)) reject('MISSING_PACKAGE')
  for (const file of readdirSync(dir).filter(file=>file.endsWith('.tgz'))) if (!files.has(file)) reject('EXTRA_PACKAGE')
  const expectedSums=new Set(['packages.json','VERSION',...files])
  if (sums.size!==expectedSums.size||[...sums.keys()].some(file=>!expectedSums.has(file))) reject('EXTRA_PACKAGE')
  for (const pkg of manifest.packages)
    for (const [dep,version] of Object.entries(pkg.dependencies??{})) {
      const target=manifest.packages.find(candidate=>candidate.name===dep)
      if (!target||target.version!==version) reject('DEPENDENCY_NOT_CLOSED')
    }
  return {dir:resolve(dir),version:manifest.suiteVersion,format:2,files:[...files].sort()}
}

export function verifyBundle(dir) {
  if (!existsSync(dir)||!statSync(dir).isDirectory()) reject('DIR_MISSING')
  return existsSync(join(dir,'packages.json')) ? verifyV2(dir) : verifyV1(dir)
}

const [cmd,dir] = process.argv.slice(2)
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (cmd==='export') console.log(JSON.stringify({ok:true,result:exportBundle(dir)}))
    else if (cmd==='verify') console.log(JSON.stringify({ok:true,result:verifyBundle(dir)}))
    else reject('USAGE')
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code??'INTERNAL'}}))
    process.exitCode=error.code&&error.code!=='INTERNAL'?2:1
  }
}
