import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {resolveNpmCli,npmCli} from '../tools/npm-cli.mjs'

const virtual = (files,links = {}) => ({
  exists: path => files.has(path),
  realpath: path => links[path] ?? path
})

test('validates npm_execpath and falls through when it is unusable',()=>{
  const good = join('tooling','npm-cli.js')
  assert.equal(resolveNpmCli({env:{npm_execpath:good},...virtual(new Set([good]))}),good)
  const adjacent = join('node','node_modules','npm','bin','npm-cli.js')
  assert.equal(resolveNpmCli({env:{npm_execpath:'missing'},execPath:join('node','node.exe'),
    ...virtual(new Set([adjacent]))}),adjacent)
})

test('resolves the Unix ../lib layout after the Node-adjacent layout',()=>{
  const unix = join('/usr','bin','..','lib','node_modules','npm','bin','npm-cli.js')
  assert.equal(resolveNpmCli({env:{},execPath:'/usr/bin/node',platform:'linux',
    ...virtual(new Set([unix]))}),unix)
})

test('resolves a real npm-cli.js through PATH, including spaces',()=>{
  const shim = join('/opt/My Tools/bin','npm')
  const actual = join('/opt/My Tools/lib/node_modules/npm/bin','npm-cli.js')
  assert.equal(resolveNpmCli({env:{PATH:'/empty'+requireDelimiter()+'/opt/My Tools/bin'},
    execPath:'/nowhere/node',platform:'linux',...virtual(new Set([shim,actual]),{[shim]:actual})}),actual)
})
function requireDelimiter(){return ':'}

test('rejects non-npm shims and reports NPM_MISSING without installing',()=>{
  for(const env of [{},{PATH:''},{npm_execpath:'not-npm.js'}])
    assert.throws(()=>resolveNpmCli({env,execPath:'/missing/node',platform:'linux',
      ...virtual(new Set())}),error=>error.code==='NPM_MISSING')
  assert.throws(()=>resolveNpmCli({env:{PATH:'/bin'},execPath:'/missing/node',platform:'linux',
    ...virtual(new Set(['/bin/npm']))}),error=>error.code==='NPM_MISSING')
})

test('real export and verify work without npm_execpath in a spaced directory',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'de npm '));t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const out=join(tmp,'bundle output');mkdirSync(out)
  const env={...process.env};delete env.npm_execpath
  const run=args=>spawnSync(process.execPath,args,{env,encoding:'utf8'})
  const exported=run(['tools/bundle.mjs','export',out])
  assert.equal(exported.status,0,exported.stderr+exported.stdout)
  const verified=run(['tools/bundle.mjs','verify',out])
  assert.equal(verified.status,0,verified.stderr+verified.stdout)
  assert.equal(JSON.parse(verified.stdout).result.files.length,13)
  assert.match(readFileSync(join(out,'SHA256SUMS'),'utf8'),/^[0-9a-f]{64}  /)
  assert.equal(typeof npmCli(),'string')
})
