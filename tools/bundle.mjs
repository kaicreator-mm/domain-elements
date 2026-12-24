// Offline distribution bundler based on the tests/consumer.test.mjs npm pack flow.
// Exports the two packages plus VERSION and SHA256SUMS into a caller-provided
// empty directory. Never publishes, never overwrites, never touches the network.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import dataPkg from '../packages/data/package.json' with {type:'json'}
import cliPkg from '../packages/cli/package.json' with {type:'json'}

export function reject(code) { throw Object.assign(new Error(code),{code}) }
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const NPM_FLAGS = ['--offline','--ignore-scripts','--no-audit','--no-fund','--loglevel=error']
const PREFIXES = ['kaicreator-de-data-','kaicreator-domain-elements-cli-']

const pkgDir = name => fileURLToPath(new URL(`../packages/${name}`,import.meta.url))
export const npmCli = () => {
  if (process.env.npm_execpath) return process.env.npm_execpath
  const fallback = join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js')
  if (existsSync(fallback)) return fallback
  reject('NPM_MISSING')
}

export function exportBundle(outDir) {
  if (!existsSync(outDir) || !statSync(outDir).isDirectory()) reject('DIR_MISSING')
  if (readdirSync(outDir).length) reject('NOT_EMPTY')
  const version = dataPkg.version
  if (cliPkg.dependencies[dataPkg.name] !== version) reject('VERSION_DRIFT')
  const files = ['data','cli'].map(name => {
    const [tarball] = JSON.parse(execFileSync(process.execPath,[npmCli(),'pack',pkgDir(name),
      '--json','--pack-destination',resolve(outDir),...NPM_FLAGS],{encoding:'utf8'}))
    return tarball?.filename
  })
  const expected = files.map((file,i) => file === `${PREFIXES[i]}${version}.tgz`)
  if (expected.some(ok => !ok)) reject('MISSING_PACKAGE')
  writeFileSync(join(outDir,'VERSION'),version+'\n')
  writeFileSync(join(outDir,'SHA256SUMS'),files.map(file =>
    `${createHash('sha256').update(readFileSync(join(outDir,file))).digest('hex')}  ${file}\n`).join(''))
  return {dir:resolve(outDir),version,files}
}

export function verifyBundle(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) reject('DIR_MISSING')
  if (!existsSync(join(dir,'SHA256SUMS'))) reject('MISSING_SUMS')
  if (!existsSync(join(dir,'VERSION'))) reject('MISSING_VERSION')
  const version = readFileSync(join(dir,'VERSION'),'utf8').trim()
  const seen = new Set()
  for (const line of readFileSync(join(dir,'SHA256SUMS'),'utf8').split('\n').filter(Boolean)) {
    const m = /^([0-9a-f]{64})  (\S+)$/.exec(line)
    if (!m) reject('MALFORMED_SUMS')
    const [,hash,file] = m
    if (!SAFE_NAME.test(file) || file.includes('..')) reject('PATH_ESCAPE')
    if (!PREFIXES.some(p => file.startsWith(p) && file.endsWith('.tgz'))) reject('MISSING_PACKAGE')
    const path = join(dir,file)
    if (!existsSync(path)) reject('MISSING_PACKAGE')
    if (createHash('sha256').update(readFileSync(path)).digest('hex') !== hash) reject('CHECKSUM_MISMATCH')
    if (!file.endsWith(`-${version}.tgz`)) reject('VERSION_MISMATCH')
    seen.add(file)
  }
  const complete = PREFIXES.every(p => [...seen].some(f => f.startsWith(p)))
  if (!complete || seen.size !== 2) reject('MISSING_PACKAGE')
  return {dir:resolve(dir),version,files:[...seen].sort()}
}

const [cmd,dir] = process.argv.slice(2)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (cmd === 'export') console.log(JSON.stringify({ok:true,result:exportBundle(dir)}))
    else if (cmd === 'verify') console.log(JSON.stringify({ok:true,result:verifyBundle(dir)}))
    else reject('USAGE')
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code ?? 'INTERNAL'}}))
    process.exitCode = error.code && error.code !== 'INTERNAL' ? 2 : 1
  }
}
