import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,symlinkSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {rclone,planRclone,parseRcloneResult,executeRclone,ERROR_CATALOG,DEFAULT_LIMITS} from '../packages/exchange/index.mjs'
import * as subpathExports from '../packages/exchange/rclone.mjs'
import pkg from '../packages/exchange/package.json' with {type:'json'}
import elements from '../packages/exchange/elements.json' with {type:'json'}

const MD5_EMPTY = 'd41d8cd98f00b204e9800998ecf8427e'
const MD5_ABC = '900150983cd24fb0d6963f7d28e17f72'
const SHA1_ABC = 'a9993e364706816aba3e25717850c26c9cd0d89d'
const SHA256_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

const HOST = {
  executable: 'C:\\rclone bin\\rclone.exe',
  remotes: {exchange: 'drive:AgentExchange', rootOnly: 'drive:'},
  staging: {
    inbox: {root: 'C:\\staging dir\\收件箱', readOnly: true},
    work: {root: 'C:\\staging dir\\work', readOnly: false},
    posixWork: {root: '/srv/staging out/work', readOnly: false},
    posixRo: {root: '/srv/staging out/ro', readOnly: true}
  }
}

const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

const throwsCode = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, `expected ${code}, got ${error.code ?? error.message}`)
  assert.equal(typeof error.retryable, 'boolean')
  assert.equal(typeof error.next, 'string')
  assert.ok(error.next.length > 0)
  assert.equal(error.message, ERROR_CATALOG[code].message, 'message must be static catalog text')
  return true
})

const entryOf = (overrides = {}) => ({
  ID: 'id-1',
  IsDir: false,
  Name: 'payload.txt',
  Path: 'payload.txt',
  Size: 3,
  ModTime: '2026-01-02T03:04:05Z',
  ...overrides
})

test('package metadata, exports and elements.json roundtrip without runtime deps', () => {
  assert.equal(pkg.name, '@kaicreator/de-exchange')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.engines.node, '>=24')
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0)
  assert.ok(!pkg.peerDependencies || !Object.hasOwn(pkg.peerDependencies, '@kaicreator/domain-harness'))
  assert.equal(typeof rclone, 'function')
  assert.equal(rclone.name, 'rclone')
  assert.equal(subpathExports.rclone, rclone)
  assert.equal(Array.isArray(elements), true)
  const item = elements.find(e => e.id === 'storage.rclone')
  assert.ok(item)
  assert.equal(item.id, 'storage.rclone')
  assert.equal(item.symbol, 'rclone')
  assert.ok(item.summary.trim() && item.avoid.trim() && item.terms.length > 0)
  assert.ok(item.capabilities.length > 0 && item.origin.sourceRef.includes('storage.rclone'))
  assert.match(item.avoid, /sync|delete|purge/i)
  assert.deepEqual(rclone(item.example), item.expected)
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(item.expected)))
})

test('DEFAULT_LIMITS and ERROR_CATALOG are frozen and cover required wire codes', () => {
  assert.equal(Object.isFrozen(DEFAULT_LIMITS), true)
  assert.deepEqual({...DEFAULT_LIMITS}, {maxBytes: 104857600, maxEntries: 100, maxStdoutBytes: 4194304})
  assert.equal(Object.isFrozen(ERROR_CATALOG), true)
  for (const code of ['UNCONFIGURED','DENIED','OUT_OF_SCOPE','LIMIT','PARTIAL','STALE','CONFLICT','INTEGRITY','TIMEOUT','UNKNOWN_REMOTE']) {
    assert.ok(Object.hasOwn(ERROR_CATALOG, code), code)
    assert.equal(typeof ERROR_CATALOG[code].retryable, 'boolean')
    assert.equal(typeof ERROR_CATALOG[code].next, 'string')
    assert.ok(!ERROR_CATALOG[code].message.includes('\\'))
  }
})

test('probe plan builds bounded read-only lsjson --stat argv with defaults', () => {
  const plan = rclone({operation: 'probe', remoteKey: 'exchange', relativePath: ''}, HOST)
  assert.deepEqual(plan, {
    operation: 'probe',
    executable: 'C:\\rclone bin\\rclone.exe',
    argv: ['lsjson', '--stat', '--hash', '--', 'drive:AgentExchange'],
    shell: false,
    timeoutMs: 30000,
    maxStdoutBytes: 4194304,
    maxStderrBytes: 65536,
    limits: {maxBytes: 104857600, maxEntries: 100, maxStdoutBytes: 4194304},
    remote: 'drive:AgentExchange',
    local: null,
    stagingRoot: null
  })
  const sub = planRclone({operation: 'probe', remoteKey: 'exchange', relativePath: 'inbox/包 一'}, HOST)
  assert.deepEqual(sub.argv, ['lsjson', '--stat', '--hash', '--', 'drive:AgentExchange/inbox/包 一'])
  const rootRemote = planRclone({operation: 'probe', remoteKey: 'rootOnly'}, HOST)
  assert.deepEqual(rootRemote.argv, ['lsjson', '--stat', '--hash', '--', 'drive:'])
})

test('list plan builds non-recursive lsjson argv and -- terminator before paths', () => {
  const plan = planRclone({operation: 'list', remoteKey: 'exchange', relativePath: 'inbox', timeoutMs: 5000}, HOST)
  assert.deepEqual(plan.argv, ['lsjson', '--hash', '--', 'drive:AgentExchange/inbox'])
  for (const forbidden of ['-R', '--recursive', '--fast-list', '--ignore-existing']) assert.ok(!plan.argv.includes(forbidden))
  assert.equal(plan.shell, false)
  assert.equal(plan.timeoutMs, 5000)
  const leadingDash = planRclone({operation: 'list', remoteKey: 'exchange', relativePath: '-notes'}, HOST)
  assert.deepEqual(leadingDash.argv, ['lsjson', '--hash', '--', 'drive:AgentExchange/-notes'])
  assert.equal(leadingDash.argv[leadingDash.argv.indexOf('--') + 1], 'drive:AgentExchange/-notes')
})

test('pull and put plans use copyto --ignore-existing with max-transfer and safe local paths', () => {
  const pull = planRclone({
    operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/文件 名.txt', stagingKey: 'work',
    timeoutMs: 8000, limits: {maxBytes: 2048}
  }, HOST)
  assert.deepEqual(pull.argv, [
    'copyto', '--ignore-existing', '--max-transfer', '2048', '--',
    'drive:AgentExchange/inbox/文件 名.txt', 'C:\\staging dir\\work\\inbox\\文件 名.txt'
  ])
  assert.equal(pull.local, 'C:\\staging dir\\work\\inbox\\文件 名.txt')
  assert.equal(pull.stagingRoot, 'C:\\staging dir\\work')
  assert.deepEqual(pull.limits, {maxBytes: 2048, maxEntries: 100, maxStdoutBytes: 4194304})

  const posixPull = planRclone({
    operation: 'pull', remoteKey: 'exchange', relativePath: 'a b/c.txt', stagingKey: 'posixWork'
  }, HOST)
  assert.equal(posixPull.local, '/srv/staging out/work/a b/c.txt')
  assert.deepEqual(posixPull.argv, [
    'copyto', '--ignore-existing', '--max-transfer', '104857600', '--', 'drive:AgentExchange/a b/c.txt', '/srv/staging out/work/a b/c.txt'
  ])

  // Read-only staging may be READ for put (upload source), just never written.
  const putRo = planRclone({
    operation: 'put', remoteKey: 'exchange', relativePath: 'outbox/p.txt', stagingKey: 'inbox'
  }, HOST)
  assert.deepEqual(putRo.argv, [
    'copyto', '--ignore-existing', '--max-transfer', '104857600', '--',
    'C:\\staging dir\\收件箱\\outbox\\p.txt', 'drive:AgentExchange/outbox/p.txt'
  ])
})

test('pure functions never mutate frozen inputs and return fresh plans', () => {
  const req = deepFreeze({operation: 'list', remoteKey: 'exchange', relativePath: 'inbox', limits: {maxEntries: 5}})
  const host = deepFreeze(structuredClone(HOST))
  const a = rclone(req, host)
  const b = rclone(req, host)
  assert.deepEqual(a, b)
  assert.notEqual(a.argv, b.argv)
  a.argv.push('mutated')
  assert.equal(rclone(req, host).argv.length, 4)
})

test('planRclone rejects outcome and parseRcloneResult rejects embedded outcome', () => {
  throwsCode(() => planRclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0}}, {exitCode: 0, stdout: '[]'}, HOST), 'INVALID_REQUEST')
})

test('forbidden operations and arbitrary flags/keys are rejected', () => {
  for (const op of ['sync', 'bisync', 'delete', 'purge', 'move', 'copy', 'lsf', 'cat', 'mkdir', 'rmdir', 'PULL', '']) {
    throwsCode(() => rclone({operation: op, remoteKey: 'exchange'}, HOST), 'OUT_OF_SCOPE')
  }
  for (const bad of [null, undefined, 42, {}]) {
    throwsCode(() => rclone(bad, HOST), 'INVALID_REQUEST')
  }
  for (const extra of [
    {flags: ['--delete-during']}, {args: ['sync']}, {extraArgs: ['-R']}, {command: 'rclone purge'},
    {shell: true}, {cwd: '/tmp'}, {env: {X: '1'}}, {unknown: 1}
  ]) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', ...extra}, HOST), 'OUT_OF_SCOPE')
  }
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', stagingKey: 'work'}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'probe', remoteKey: 'exchange', stagingKey: 'work'}, HOST), 'INVALID_REQUEST')
})

test('remoteKey and relativePath reject traversal, absolute, drive, control and reserved names', () => {
  for (const remoteKey of [
    'drive:AgentExchange', 'drive:', '/abs', 'C:\\x', 'c:x', '../x', 'a/b', 'a\\b', '__proto__',
    'constructor', 'prototype', 'bad key', 'bad\nkey', '-lead', '', 'x'.repeat(64)
  ]) {
    throwsCode(() => rclone({operation: 'list', remoteKey}, HOST), 'OUT_OF_SCOPE')
  }
  // Prototype chain properties must not resolve as configured remotes.
  throwsCode(() => rclone({operation: 'list', remoteKey: 'toString'}, {executable: HOST.executable, remotes: {}}), 'UNCONFIGURED')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'missingRemote'}, HOST), 'UNCONFIGURED')

  const badPaths = [
    '/abs', 'C:/x', 'c:x', 'C:\\x', '..\\x', '../secret', 'a/../../b', './a', 'a/./b', '.',
    'sub\\file', 'a//b', 'a/', '/a', 'NUL', 'con', 'CON.txt', 'com1.log', 'LPT9', 'lpt1.txt', 'AUX.dat',
    'CLOCK$', 'CONIN$', 'file.txt ', 'dir /f', 'file.', 'dir./f', 'bad\0name', 'bad\nname', 'a\tb',
    'a?b', 'a*b', 'a<b', 'a>b', 'a"b', 'a|b',
    'a\u007f' + 'b', 'a\u2028b', ' lead', 'lead ', 'x'.repeat(256)
  ]
  for (const relativePath of badPaths) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', relativePath}, HOST), 'OUT_OF_SCOPE')
  }
  for (const relativePath of [undefined, '', null, 42]) {
    throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath, stagingKey: 'work'}, HOST), 'INVALID_REQUEST')
  }
  throwsCode(() => rclone({operation: 'put', remoteKey: 'exchange', stagingKey: 'inbox'}, HOST), 'INVALID_REQUEST')
})

test('executable must be Host absolute binary, never shell script wrapper or relative lookup', () => {
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange'}), 'UNCONFIGURED')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange'}, {...HOST, executable: ''}), 'UNCONFIGURED')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange'}, {...HOST, executable: null}), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange'}, {...HOST, executable: 123}), 'INVALID_REQUEST')
  for (const executable of [
    'rclone', './rclone', 'C:rclone.exe', '../rclone', '/usr/bin/../bin/rclone', 'C:\\a\\.\\rclone.exe',
    '\\\\?\\C:\\rclone.exe', '\\\\.\\pipe\\x', '//server/share/rclone', '/usr/bin/rclone\n',
    'C:\\tools\\rclone.cmd', 'C:\\tools\\rclone.bat', '/usr/local/bin/rclone.ps1', '/usr/bin/rclone.com',
    'C:\\tools\\rclone.lnk', '\\\\server\\share'
  ]) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange'}, {...HOST, executable}), 'OUT_OF_SCOPE')
  }
  assert.doesNotThrow(() => rclone({operation: 'list', remoteKey: 'exchange', executable: '/usr/local/bin/rclone', remotes: {exchange: 'drive:x'}}))
  assert.doesNotThrow(() => rclone({operation: 'list', remoteKey: 'exchange', executable: 'D:/tools/rclone.exe', remotes: {exchange: 'drive:x'}}))
})

test('host remote target specs and staging roots are strictly validated', () => {
  for (const target of ['noColon', ':root', '-r:x', 'drive:/abs', 'drive:\\abs', 'drive:a//b', 'drive:a/', 'drive:../x', 'drive:./x', 'drive:a\\b', 'drive:a\0b']) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'r'}, {executable: HOST.executable, remotes: {r: target}}), 'OUT_OF_SCOPE')
  }
  for (const root of ['relative/staging', 'C:staging', 'C:\\a\\..\\b', '\\\\?\\C:\\staging', '/a/../b']) {
    throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 's'}, {
      ...HOST, staging: {s: {root}}
    }), 'OUT_OF_SCOPE')
  }
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'missing'}, HOST), 'UNCONFIGURED')
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 's'}, {
    ...HOST, staging: {s: {root: '/tmp/s', readOnly: 'yes'}}
  }), 'INVALID_REQUEST')
})

test('UNC staging roots preserve server and share components', () => {
  const root = '\\\\server\\share\\dir\\sub'
  const plan = planRclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a/b.txt', stagingKey: 'unc'}, {
    ...HOST, staging: {unc: root}
  })
  assert.equal(plan.stagingRoot, root)
  assert.equal(plan.local, root + '\\a\\b.txt')
})

test('one-character remote aliases are rejected as Windows drive ambiguity', () => {
  throwsCode(() => planRclone({operation: 'list', remoteKey: 'exchange'}, {
    ...HOST, remotes: {exchange: 'a:'}
  }), 'OUT_OF_SCOPE')
})

test('read-only staging blocks pull with DENIED before any runner invocation', async () => {
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'inbox'}, HOST), 'DENIED')
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'posixRo'}, HOST), 'DENIED')
  let calls = 0
  const res = await executeRclone(
    {operation: 'pull', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'inbox'},
    HOST,
    {runner: async () => { calls++; return {exitCode: 0, stdout: '', stderr: '' } }}
  )
  assert.deepEqual(res, {
    ok: false,
    error: {code: 'DENIED', retryable: ERROR_CATALOG.DENIED.retryable, next: ERROR_CATALOG.DENIED.next}
  })
  assert.equal(calls, 0)
})

test('timeoutMs and size/count/output limits enforce bounds with LIMIT', () => {
  for (const timeoutMs of [0, -1, 1.5, '1000', NaN, 600001, null]) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', timeoutMs}, HOST), 'LIMIT')
  }
  const badLimits = [
    {maxBytes: 0}, {maxBytes: -1}, {maxBytes: 1.2}, {maxBytes: 17179869184 + 1},
    {maxEntries: 0}, {maxEntries: 10001}, {maxStdoutBytes: 10}, {maxStdoutBytes: 16777216 + 1}
  ]
  for (const limits of badLimits) {
    throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', limits}, HOST), 'LIMIT')
  }
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', limits: {maxBytes: 10, extra: 1}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', limits: null}, HOST), 'INVALID_REQUEST')
})

test('expect metadata and sha256 constraints are validated per operation', () => {
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', expect: {size: 3}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'put', remoteKey: 'exchange', relativePath: 'a', stagingKey: 'work', expect: {size: 3}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a', stagingKey: 'work', expect: {sha256: 'abc'}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a', stagingKey: 'work', expect: {md5: MD5_ABC}}, HOST), 'INVALID_REQUEST')
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'a', stagingKey: 'work', limits: {maxBytes: 10}, expect: {size: 11}}, HOST), 'LIMIT')
  assert.doesNotThrow(() => rclone({
    operation: 'pull', remoteKey: 'exchange', relativePath: 'a', stagingKey: 'work', expect: {sha256: SHA256_ABC.toUpperCase(), size: 3}
  }, HOST))
})

test('probe parses lsjson --stat single object with exact fields and canonical hashes', () => {
  const stdout = JSON.stringify(entryOf({
    Hashes: {'SHA-1': SHA1_ABC.toUpperCase(), MD5: MD5_ABC.toUpperCase(), sha256: SHA256_ABC},
    Name: '文件 一.txt',
    Path: '文件 一.txt'
  }))
  const res = rclone({operation: 'probe', remoteKey: 'exchange', relativePath: '文件 一.txt', outcome: {exitCode: 0, stdout, stderr: ''}}, HOST)
  assert.deepEqual(res, {
    operation: 'probe',
    entry: {
      id: 'id-1',
      name: '文件 一.txt',
      type: 'file',
      size: 3,
      modTime: '2026-01-02T03:04:05Z',
      hashes: {md5: MD5_ABC, sha1: SHA1_ABC, sha256: SHA256_ABC},
      weakIdentity: false
    }
  })
  const root = rclone({operation: 'probe', remoteKey: 'rootOnly', outcome: {
    exitCode: 0, stdout: JSON.stringify({IsDir: true, Name: '', Path: '', Size: -1}), stderr: ''
  }}, HOST)
  assert.equal(root.entry.type, 'dir')
  assert.equal(root.entry.id, null)
  assert.equal(root.entry.weakIdentity, true)
  assert.deepEqual(root.entry.hashes, {})
})

test('list parses entries without fabricating missing hash, id, size or modTime', () => {
  const items = [
    {Name: 'only-md5.txt', IsDir: false, Size: 10, ModTime: '2026-03-01T00:00:00Z', Hashes: {MD5: MD5_ABC}},
    {ID: 'abc-2', Name: 'folder', IsDir: true, Size: -1, Hashes: {sha256: SHA256_ABC, unknownhash: 'zz'}}
  ]
  const res = rclone({operation: 'list', remoteKey: 'exchange', relativePath: '', outcome: {exitCode: 0, stdout: JSON.stringify(items), stderr: 'noise'}}, HOST)
  assert.equal(res.operation, 'list')
  assert.equal(res.total, 2)
  assert.equal(res.truncated, false)
  assert.deepEqual(res.entries, [
    {
      id: null, name: 'only-md5.txt', type: 'file', size: 10, modTime: '2026-03-01T00:00:00Z',
      hashes: {md5: MD5_ABC}, weakIdentity: true
    },
    {
      id: 'abc-2', name: 'folder', type: 'dir', size: -1, modTime: null,
      hashes: {sha256: SHA256_ABC}, weakIdentity: false
    }
  ])
  assert.equal(res.entries[0].hashes.sha256, undefined)
  assert.notEqual(res.entries[0].hashes.md5, SHA256_ABC)
  assert.deepEqual(rclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: '[]'}}, HOST), {
    operation: 'list', entries: [], total: 0, truncated: false
  })
})

test('list marks truncation explicitly at maxEntries and still reports metadata of large files', () => {
  const items = Array.from({length: 5}, (_, i) => entryOf({ID: `id-${i}`, Name: `f${i}.txt`, Size: 999999999}))
  const res = rclone({operation: 'list', remoteKey: 'exchange', limits: {maxEntries: 3}, outcome: {exitCode: 0, stdout: JSON.stringify(items)}}, HOST)
  assert.equal(res.entries.length, 3)
  assert.deepEqual(res.entries.map(e => e.name), ['f0.txt', 'f1.txt', 'f2.txt'])
  assert.equal(res.total, 5)
  assert.equal(res.truncated, true)
  assert.equal(res.entries[0].size, 999999999)
})

test('list rejects duplicates, case-fold collisions, NFC collisions and duplicate IDs with CONFLICT', () => {
  const listWith = arr => ({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: JSON.stringify(arr)}})
  throwsCode(() => rclone(listWith([entryOf({ID: '1', Name: 'a.txt'}), entryOf({ID: '2', Name: 'a.txt'})]), HOST), 'CONFLICT')
  throwsCode(() => rclone(listWith([entryOf({ID: '1', Name: 'Readme.md'}), entryOf({ID: '2', Name: 'README.md'})]), HOST), 'CONFLICT')
  throwsCode(() => rclone(listWith([entryOf({ID: '1', Name: 'é.txt'}), entryOf({ID: '2', Name: 'é.txt'})]), HOST), 'CONFLICT')
  throwsCode(() => rclone(listWith([entryOf({ID: 'dup', Name: 'a.txt'}), entryOf({ID: 'dup', Name: 'b.txt'})]), HOST), 'CONFLICT')
})

test('list/probe reject unsafe entry names and malformed entry shapes without leaking them', () => {
  const parseList = arr => rclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: JSON.stringify(arr)}}, HOST)
  for (const Name of ['..', '.', 'sub/evil', 'sub\\evil', 'CON.txt', 'bad\nname', 'trail. ', 'trail.']) {
    assert.throws(() => parseList([entryOf({Name, Path: Name})]), error => {
      assert.equal(error.code, 'OUT_OF_SCOPE')
      assert.ok(!error.message.includes(Name))
      return true
    })
  }
  const partialItems = [
    {IsDir: false, Size: 3},
    entryOf({IsDir: 'no'}),
    entryOf({Size: -1}),
    entryOf({Size: 1.5}),
    entryOf({Size: '3'}),
    entryOf({ModTime: 'not-a-date'}),
    entryOf({ID: 123}),
    entryOf({Hashes: ['md5']}),
    null
  ]
  for (const bad of partialItems) throwsCode(() => parseList([bad]), 'PARTIAL')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: '{}'}}, HOST), 'PARTIAL')
  throwsCode(() => rclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: '{"a":1,}'}}, HOST), 'PARTIAL')
  throwsCode(() => rclone({operation: 'probe', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: '[]'}}, HOST), 'PARTIAL')
  throwsCode(() => rclone({operation: 'probe', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: '[1]'}}, HOST), 'PARTIAL')
  throwsCode(() => parseList([entryOf({Hashes: {MD5: 'not-hex'}})]), 'INTEGRITY')
  throwsCode(() => parseList([entryOf({Hashes: {sha256: MD5_ABC}})]), 'INTEGRITY')
  assert.throws(() => parseList([entryOf({Name: 'BAD_SECRET_NAME\n'})]), error => !JSON.stringify(error).includes('BAD_SECRET_NAME'))
})

test('pull and put transfer receipts never fabricate bytes or claim verification', () => {
  const put = rclone({operation: 'put', remoteKey: 'exchange', relativePath: 'outbox/p.txt', stagingKey: 'inbox', outcome: {exitCode: 0, stdout: '', stderr: ''}}, HOST)
  assert.deepEqual(put, {
    operation: 'put',
    transfer: {relativePath: 'outbox/p.txt', completed: true, hashChecked: false}
  })
  const pullBytes = rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/a.txt', stagingKey: 'work', outcome: {exitCode: 0, stdout: '', bytes: 12}}, HOST)
  assert.deepEqual(pullBytes, {
    operation: 'pull',
    transfer: {relativePath: 'inbox/a.txt', completed: true, hashChecked: false, bytes: 12}
  })
  throwsCode(() => rclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/a.txt', stagingKey: 'work', limits: {maxBytes: 10}, outcome: {exitCode: 0, bytes: 11}}, HOST), 'LIMIT')
})

test('expect on probe/pull maps metadata drift to STALE and digest mismatch to INTEGRITY', () => {
  const probeOut = entry => ({exitCode: 0, stdout: JSON.stringify(entry)})
  const expectBase = {operation: 'probe', remoteKey: 'exchange', relativePath: 'payload.txt'}
  assert.deepEqual(rclone({...expectBase, expect: {id: 'id-1', size: 3, sha256: SHA256_ABC}, outcome: probeOut(entryOf({Hashes: {SHA256: SHA256_ABC}}))}, HOST).entry.hashes.sha256, SHA256_ABC)
  throwsCode(() => rclone({...expectBase, expect: {id: 'other'}, outcome: probeOut(entryOf())}, HOST), 'STALE')
  throwsCode(() => rclone({...expectBase, expect: {size: 4}, outcome: probeOut(entryOf())}, HOST), 'STALE')
  throwsCode(() => rclone({...expectBase, expect: {modTime: '2026-01-01T00:00:00Z'}, outcome: probeOut(entryOf())}, HOST), 'STALE')
  // MD5 must never satisfy an expected SHA-256.
  throwsCode(() => rclone({...expectBase, expect: {sha256: SHA256_ABC}, outcome: probeOut(entryOf({Hashes: {MD5: MD5_ABC}}))}, HOST), 'INTEGRITY')
  throwsCode(() => rclone({...expectBase, expect: {sha256: SHA256_ABC}, outcome: probeOut(entryOf({Hashes: {sha256: SHA1_ABC + SHA1_ABC.slice(0, 24)}}))}, HOST), 'INTEGRITY')

  const pullBase = {operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/a.txt', stagingKey: 'work'}
  const ok = rclone({...pullBase, expect: {sha256: SHA256_ABC, size: 3}, outcome: {exitCode: 0, bytes: 3, sha256: SHA256_ABC.toUpperCase()}}, HOST)
  assert.deepEqual(ok, {
    operation: 'pull',
    transfer: {relativePath: 'inbox/a.txt', completed: true, hashChecked: true, bytes: 3, sha256: SHA256_ABC}
  })
  throwsCode(() => rclone({...pullBase, expect: {size: 3}, outcome: {exitCode: 0, bytes: 4}}, HOST), 'STALE')
  throwsCode(() => rclone({...pullBase, expect: {sha256: SHA256_ABC}, outcome: {exitCode: 0, sha256: MD5_ABC + MD5_ABC}}, HOST), 'INTEGRITY')
  throwsCode(() => rclone({...pullBase, expect: {sha256: SHA256_ABC}, outcome: {exitCode: 0}}, HOST), 'INTEGRITY')
})

test('outcome exit codes, timeout, abort, spawn failures and stderr classify to stable codes', () => {
  const base = {operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/a.txt', stagingKey: 'work'}
  const codeOf = outcome => {
    try { rclone({...base, outcome}, HOST); return null } catch (e) { return e.code }
  }
  assert.equal(codeOf({aborted: true, exitCode: 1, stderr: 'C:\\secret\\token path'}), 'CANCELLED')
  assert.equal(codeOf({timedOut: true, exitCode: null, stderr: 'partial'}), 'TIMEOUT')
  assert.equal(codeOf({spawnCode: 'ENOENT'}), 'UNCONFIGURED')
  assert.equal(codeOf({spawnCode: 'EACCES'}), 'DENIED')
  assert.equal(codeOf({exitCode: 1, stderr: ''}), 'UNCONFIGURED')
  assert.equal(codeOf({exitCode: 3, stderr: ''}), 'NOT_FOUND')
  assert.equal(codeOf({exitCode: 4, stderr: ''}), 'NOT_FOUND')
  assert.equal(codeOf({exitCode: 5, stderr: ''}), 'UNKNOWN_REMOTE')
  assert.equal(codeOf({exitCode: 8, stderr: ''}), 'LIMIT')
  assert.equal(codeOf({exitCode: 9, stderr: ''}), 'PARTIAL')
  assert.equal(codeOf({exitCode: 10, stderr: ''}), 'TIMEOUT')
  assert.equal(codeOf({exitCode: 11, stderr: ''}), 'LIMIT')
  assert.equal(codeOf({exitCode: 7, stderr: ''}), 'UNKNOWN_REMOTE')
  assert.equal(codeOf({exitCode: 2, stderr: 'open C:\\private\\dir\\secret.txt: permission denied'}), 'DENIED')
  assert.equal(codeOf({exitCode: 2, stderr: 'didn\'t find section in config file: "myPrivateRemote"'}), 'UNCONFIGURED')
  assert.equal(codeOf({exitCode: 2, stderr: 'cannot update immutable file on dest'}), 'CONFLICT')
  assert.equal(codeOf({exitCode: 2, stderr: 'corrupted on transfer: md5 hashes differ'}), 'INTEGRITY')
  assert.equal(codeOf({exitCode: 2, stderr: 'dial tcp 10.1.2.3:443: connect: connection refused'}), 'UNKNOWN_REMOTE')

  throwsCode(() => rclone({...base, limits: {maxStdoutBytes: 1024}, outcome: {exitCode: 0, stdout: 'x'.repeat(2048)}}, HOST), 'LIMIT')
})

test('errors never expose raw stderr, absolute paths, tokens or unexpected exception text', () => {
  const sensitive = 'SENSITIVE_TOKEN_9f8e7d6c'
  const pathLeak = 'C:\\Users\\SecretUser\\private-repo'
  const req = {operation: 'pull', remoteKey: 'exchange', relativePath: 'inbox/a.txt', stagingKey: 'work'}
  assert.throws(() => rclone({...req, outcome: {exitCode: 2, stderr: `permission denied at ${pathLeak} token=${sensitive}`}}, HOST), error => {
    const s = JSON.stringify({message: error.message, code: error.code, next: error.next, retryable: error.retryable})
    return !s.includes(sensitive) && !s.includes('SecretUser') && !s.includes('private-repo')
  })
  const sentinel = `${pathLeak} ${sensitive}`
  for (const item of [
    {Name: `${sentinel}\n`},
    {Name: 'x', Hashes: {MD5: sensitive}}
  ]) {
    assert.throws(() => rclone({operation: 'list', remoteKey: 'exchange', outcome: {exitCode: 0, stdout: JSON.stringify([item])}}, HOST), error => {
      return !JSON.stringify(error).includes(sensitive) && !error.message.includes('SecretUser')
    })
  }
  assert.throws(() => rclone({...req, relativePath: `${sentinel}\n`}, HOST), error => !error.message.includes(sensitive))
})

test('parseRcloneResult standalone validates outcome types and request identically', () => {
  const req = {operation: 'list', remoteKey: 'exchange', relativePath: ''}
  assert.deepEqual(parseRcloneResult(req, {exitCode: 0, stdout: '[]', stderr: ''}, HOST), {
    operation: 'list', entries: [], total: 0, truncated: false
  })
  throwsCode(() => parseRcloneResult(req, null, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult(req, {exitCode: '0', stdout: '[]'}, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult(req, {exitCode: 0, stdout: 123}, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult(req, {exitCode: null, stdout: '[]'}, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult(req, {exitCode: 0, stdout: '[]', extra: 1}, HOST), 'INVALID_REQUEST')
  throwsCode(() => parseRcloneResult({operation: 'sync', remoteKey: 'exchange'}, {exitCode: 0}, HOST), 'OUT_OF_SCOPE')
})

test('executeRclone with fake runner preserves spaces, Chinese, Windows argv and shell=false', async () => {
  const host = {
    executable: 'C:\\Program Files (x86)\\工具箱\\rclone.exe',
    remotes: {exchange: 'drive:团队 空间/AgentExchange'},
    staging: {dl: {root: 'D:\\下载 暂存\\收件 箱', readOnly: false}}
  }
  const seen = []
  const fakeRunner = async (executable, argv, opts) => {
    seen.push({executable, argv, opts})
    return {
      exitCode: 0,
      stdout: JSON.stringify([{ID: 'drv-1', Name: '中文 文件.txt', IsDir: false, Size: 42, ModTime: '2026-05-06T07:08:09Z', Hashes: {MD5: MD5_ABC}}]),
      stderr: ''
    }
  }
  const res = await executeRclone({operation: 'list', remoteKey: 'exchange', relativePath: '目录 甲/中文 子目录'}, host, {runner: fakeRunner})
  assert.equal(res.ok, true)
  assert.equal(res.result.entries[0].name, '中文 文件.txt')
  assert.equal(res.result.entries[0].hashes.md5, MD5_ABC)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].executable, 'C:\\Program Files (x86)\\工具箱\\rclone.exe')
  assert.deepEqual(seen[0].argv, ['lsjson', '--hash', '--', 'drive:团队 空间/AgentExchange/目录 甲/中文 子目录'])
  assert.equal(seen[0].opts.shell, false)
  assert.ok(seen[0].opts.signal instanceof AbortSignal)

  const pullSeen = []
  const pullRes = await executeRclone(
    {operation: 'pull', remoteKey: 'exchange', relativePath: '目录 甲/文件 名.txt', stagingKey: 'dl', limits: {maxBytes: 500}},
    host,
    {runner: async (executable, argv, opts) => {
      pullSeen.push({executable, argv, opts})
      return {exitCode: 0, stdout: '', stderr: ''}
    }}
  )
  assert.equal(pullRes.ok, true)
  assert.deepEqual(pullSeen[0].argv, [
    'copyto', '--ignore-existing', '--max-transfer', '500', '--',
    'drive:团队 空间/AgentExchange/目录 甲/文件 名.txt', 'D:\\下载 暂存\\收件 箱\\目录 甲\\文件 名.txt'
  ])
  assert.equal(pullSeen[0].opts.shell, false)
  assert.equal(pullRes.result.transfer.hashChecked, false)
})

test('executeRclone handles fake runner exit/stderr/stdout-limit classification with redaction', async () => {
  const cases = [
    [{exitCode: 8, stdout: '', stderr: 'Exiting due to transfer limit'}, 'LIMIT'],
    [{exitCode: 10, stdout: '', stderr: ''}, 'TIMEOUT'],
    [{exitCode: 2, stdout: '', stderr: 'permission denied: C:\\secret\\dir token=abc123'}, 'DENIED'],
    [{exitCode: 0, stdout: '{bad json', stderr: ''}, 'PARTIAL'],
    [{exitCode: 0, stdout: ' '.repeat(2048), stderr: ''}, 'LIMIT'],
    [{exitCode: 4, stdout: '', stderr: 'file not found: drive:secret-name'}, 'NOT_FOUND']
  ]
  for (const [outcome, code] of cases) {
    const req = code === 'LIMIT' && outcome.exitCode === 0
      ? {operation: 'list', remoteKey: 'exchange', limits: {maxStdoutBytes: 1024}}
      : {operation: 'list', remoteKey: 'exchange'}
    const res = await executeRclone(req, HOST, {runner: async () => outcome})
    assert.equal(res.ok, false, code)
    assert.equal(res.error.code, code)
    assert.equal(typeof res.error.retryable, 'boolean')
    assert.equal(typeof res.error.next, 'string')
    assert.deepEqual(Object.keys(res.error).sort(), ['code', 'next', 'retryable'])
    assert.ok(!JSON.stringify(res).includes('secret'))
    assert.ok(!JSON.stringify(res).includes('abc123'))
  }
})

test('executeRclone handles pre-aborted signal, mid-flight AbortSignal and timeout independently', async () => {
  // Pre-aborted caller signal: runner must not be called.
  const pre = new AbortController()
  pre.abort()
  let preCalls = 0
  const preRes = await executeRclone({operation: 'list', remoteKey: 'exchange'}, HOST, {
    signal: pre.signal,
    runner: async () => { preCalls++; return {exitCode: 0, stdout: '[]'} }
  })
  assert.equal(preRes.ok, false)
  assert.equal(preRes.error.code, 'CANCELLED')
  assert.equal(preCalls, 0)

  // Mid-flight caller abort: runner sees AbortSignal aborted and CANCELLED is returned.
  const caller = new AbortController()
  let observedSignalAborted = false
  let runnerCalls = 0
  const midPromise = executeRclone({operation: 'put', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'inbox'}, HOST, {
    signal: caller.signal,
    runner: (executable, argv, opts) => new Promise(resolveRun => {
      runnerCalls++
      opts.signal.addEventListener('abort', () => {
        observedSignalAborted = opts.signal.aborted
        resolveRun({exitCode: null, aborted: true, stdout: '', stderr: 'partial secret stderr'})
      }, {once: true})
    })
  })
  setTimeout(() => caller.abort(), 15)
  const midRes = await midPromise
  assert.equal(midRes.ok, false)
  assert.equal(midRes.error.code, 'CANCELLED')
  assert.equal(observedSignalAborted, true)
  assert.equal(runnerCalls, 1, 'no cleanup or extra command may run after cancel')
  assert.ok(!JSON.stringify(midRes).includes('partial secret stderr'))

  // Hard timeout must fire even if fake runner never settles and ignores signal.
  const start = Date.now()
  let timeoutSignal = null
  const hangRes = await executeRclone({operation: 'list', remoteKey: 'exchange', timeoutMs: 30}, HOST, {
    runner: (executable, argv, opts) => {
      timeoutSignal = opts.signal
      return new Promise(() => {})
    }
  })
  assert.ok(Date.now() - start < 2000)
  assert.equal(hangRes.ok, false)
  assert.equal(hangRes.error.code, 'TIMEOUT')
  assert.equal(timeoutSignal.aborted, true)

  // Timeout-induced AbortError from cooperative runner must classify as TIMEOUT, not CANCELLED.
  const coopRes = await executeRclone({operation: 'list', remoteKey: 'exchange', timeoutMs: 25}, HOST, {
    runner: (executable, argv, opts) => new Promise((resolveRun, rejectRun) => {
      opts.signal.addEventListener('abort', () => {
        const err = new Error('aborted'); err.name = 'AbortError'; rejectRun(err)
      }, {once: true})
    })
  })
  assert.equal(coopRes.ok, false)
  assert.equal(coopRes.error.code, 'TIMEOUT')
})

test('executeRclone waits briefly for cooperative runner settlement after timeout', async () => {
  let settled = false
  const res = await executeRclone({operation: 'list', remoteKey: 'exchange', timeoutMs: 20}, HOST, {
    runner: (executable, argv, opts) => new Promise(resolveRun => {
      opts.signal.addEventListener('abort', () => {
        setTimeout(() => {
          settled = true
          resolveRun({exitCode: null, timedOut: true, stdout: '', stderr: ''})
        }, 50)
      }, {once: true})
    })
  })
  assert.equal(res.ok, false)
  assert.equal(res.error.code, 'TIMEOUT')
  assert.equal(settled, true, 'staging cleanup must not race a cooperative child exit')
})

test('executeRclone classifies thrown runner errors and malformed runner return without leaking', async () => {
  const enoent = await executeRclone({operation: 'list', remoteKey: 'exchange'}, HOST, {
    runner: async () => { throw Object.assign(new Error('spawn C:\\missing\\rclone.exe ENOENT'), {code: 'ENOENT'}) }
  })
  assert.equal(enoent.ok, false)
  assert.equal(enoent.error.code, 'UNCONFIGURED')
  assert.ok(!JSON.stringify(enoent).includes('missing'))

  const boom = await executeRclone({operation: 'list', remoteKey: 'exchange'}, HOST, {
    runner: async () => { throw new Error('boom secret-token C:\\private') }
  })
  assert.equal(boom.ok, false)
  assert.equal(boom.error.code, 'UNKNOWN_REMOTE')
  assert.ok(!JSON.stringify(boom).includes('secret-token'))
  assert.ok(!JSON.stringify(boom).includes('private'))

  const badReturn = await executeRclone({operation: 'list', remoteKey: 'exchange'}, HOST, {runner: async () => 'not-an-outcome'})
  assert.equal(badReturn.ok, false)
  assert.equal(badReturn.error.code, 'UNKNOWN_REMOTE')

  // Only one runner call for successful put; never auto-clean remote on failure or cancel.
  let calls = 0
  const putFail = await executeRclone({operation: 'put', remoteKey: 'exchange', relativePath: 'a.txt', stagingKey: 'inbox'}, HOST, {
    runner: async () => { calls++; return {exitCode: 2, stderr: 'connection refused'} }
  })
  assert.equal(putFail.ok, false)
  assert.equal(putFail.error.code, 'UNKNOWN_REMOTE')
  assert.equal(calls, 1)
})

test('default runner (no injected runner) maps missing rclone binary to UNCONFIGURED without affecting imports', async () => {
  const missing = join(tmpdir(), `missing-rclone-${process.pid}-${Date.now()}`, process.platform === 'win32' ? 'rclone.exe' : 'rclone')
  const res = await executeRclone({operation: 'probe', remoteKey: 'exchange'}, {...HOST, executable: missing}, {})
  assert.equal(res.ok, false)
  assert.equal(res.error.code, 'UNCONFIGURED')
})

test('default runner local preflight rejects symlink/reparse, non-file source and existing pull target', async t => {
  const tmp = mkdtempSync(join(tmpdir(), 'de-e01-preflight-'))
  t.after(() => rmSync(tmp, {recursive: true, force: true}))
  const root = join(tmp, 'staging')
  mkdirSync(join(root, 'sub'), {recursive: true})
  const outside = join(tmp, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'secret.txt'), 'outside-bytes')
  writeFileSync(join(root, 'sub', 'real.txt'), 'abc')

  let linkOk = true
  try { symlinkSync(outside, join(root, 'linkdir'), process.platform === 'win32' ? 'junction' : 'dir') }
  catch { linkOk = false }

  const host = {executable: process.execPath, remotes: {exchange: 'drive:AgentExchange'}, staging: {s: {root}}}

  // Existing pull target must not be overwritten even before invoking any binary.
  const existing = await executeRclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'sub/real.txt', stagingKey: 's'}, host, {})
  assert.equal(existing.ok, false)
  assert.equal(existing.error.code, 'CONFLICT')

  // Missing local source for put is NOT_FOUND without executing rclone.
  const missingSrc = await executeRclone({operation: 'put', remoteKey: 'exchange', relativePath: 'sub/nope.txt', stagingKey: 's'}, host, {})
  assert.equal(missingSrc.ok, false)
  assert.equal(missingSrc.error.code, 'NOT_FOUND')

  if (linkOk) {
    const throughLinkPut = await executeRclone({operation: 'put', remoteKey: 'exchange', relativePath: 'linkdir/secret.txt', stagingKey: 's'}, host, {})
    assert.equal(throughLinkPut.ok, false)
    assert.equal(throughLinkPut.error.code, 'OUT_OF_SCOPE')
    const throughLinkPull = await executeRclone({operation: 'pull', remoteKey: 'exchange', relativePath: 'linkdir/new.txt', stagingKey: 's'}, host, {})
    assert.equal(throughLinkPull.ok, false)
    assert.equal(throughLinkPull.error.code, 'OUT_OF_SCOPE')
  }
})

test('CLI search, describe, verify and catalog/task gates work without rclone and without E04 catalog edits', () => {
  const cli = (args, input) => spawnSync(process.execPath, ['packages/cli/de.mjs', ...args], {input, encoding: 'utf8'})
  const s = cli(['search', 'rclone'])
  assert.equal(s.status, 0, s.stderr)
  assert.equal(s.stdout.trim().split('\n').length, 1, 'stdout must be one JSON envelope')
  const parsed = JSON.parse(s.stdout)
  assert.equal(parsed.ok, true)
  assert.ok(Array.isArray(parsed.result))

  const known = cli(['search', '去重'])
  assert.equal(known.status, 0)
  assert.equal(JSON.parse(known.stdout).result[0].id, 'data.text.dedup')

  const verify = cli(['verify'])
  assert.equal(verify.status, 0, verify.stderr)
  assert.equal(JSON.parse(verify.stdout).ok, true)

  const catalogCheck = spawnSync(process.execPath, ['tools/catalog.mjs', '--check'], {encoding: 'utf8'})
  assert.equal(catalogCheck.status, 0, catalogCheck.stderr)
  const tasksCheck = spawnSync(process.execPath, ['tools/tasks.mjs', 'check'], {encoding: 'utf8'})
  assert.equal(tasksCheck.status, 0, tasksCheck.stderr)
})
