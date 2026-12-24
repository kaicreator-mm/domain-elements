// Resolve the real npm CLI JavaScript entry without relying on npm_execpath.
// npm shims are not passed to a shell: only a verified npm-cli.js is returned.
import {realpathSync,statSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'

export function reject(code) { throw Object.assign(new Error(code),{code}) }

export function resolveNpmCli({
  env = process.env,
  execPath = process.execPath,
  platform = process.platform,
  exists = path => { try { return statSync(path).isFile() } catch { return false } },
  realpath = path => realpathSync(path)
} = {}) {
  const candidates = []
  if (env.npm_execpath) candidates.push(env.npm_execpath)
  const nodeDir = dirname(execPath)
  candidates.push(join(nodeDir,'node_modules','npm','bin','npm-cli.js'))
  if (platform !== 'win32')
    candidates.push(join(nodeDir,'..','lib','node_modules','npm','bin','npm-cli.js'))
  const pathValue = env.PATH ?? env.Path ?? env.path ?? ''
  for (const dir of pathValue.split(platform === 'win32' ? ';' : ':').filter(Boolean)) {
    candidates.push(join(dir,'npm-cli.js'))
    candidates.push(join(dir,'npm'))
  }
  const seen = new Set()
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue
    seen.add(candidate)
    try {
      if (!exists(candidate)) continue
      const actual = realpath(candidate)
      if (basename(actual) === 'npm-cli.js' && exists(actual)) return actual
    } catch { /* Try the next verified location. */ }
  }
  reject('NPM_MISSING')
}

export const npmCli = () => resolveNpmCli()
