import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {
  manifest,
  artifactManifest,
  buildManifest,
  verifyManifest,
  parseManifest,
  serializeManifest,
  verifyManifestHash,
  MANIFEST_ERRORS,
  DEFAULT_MANIFEST_LIMITS
} from '../packages/exchange/manifest.mjs'

const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const sha256Hex = bytes => createHash('sha256').update(bytes).digest('hex')

const WIRE_HEADER = {
  schema: 'agent-exchange/v1',
  packageId: 'pkg-001',
  direction: 'outbox',
  peer: 'gemini',
  handoffId: 'h-001',
  replyTo: null,
  scope: {projectId: 'p1', versionId: 'v1', repoId: 'r1', ref: 'feature/a'},
  source: {
    repository: 'example/demo',
    commit: '1111111111111111111111111111111111111111',
    tree: '2222222222222222222222222222222222222222'
  }
}

const WIRE_EXAMPLE = {
  schema: 'agent-exchange/v1',
  packageId: 'pkg-001',
  direction: 'outbox',
  peer: 'gemini',
  handoffId: 'h-001',
  replyTo: null,
  scope: {projectId: 'p1', versionId: 'v1', repoId: 'r1', ref: 'feature/a'},
  source: {
    repository: 'example/demo',
    commit: '1111111111111111111111111111111111111111',
    tree: '2222222222222222222222222222222222222222'
  },
  files: [{path: 'payload.txt', kind: 'text', bytes: 3, sha256: ABC_SHA256}]
}

const clone = value => structuredClone(value)
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value) && !ArrayBuffer.isView(value)) {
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
  assert.equal(error.message, MANIFEST_ERRORS[code].message, 'message must be static catalog text')
  return true
})

const buildWire = (extraFiles = []) => buildManifest({
  header: WIRE_HEADER,
  files: [{path: 'payload.txt', kind: 'text', data: 'abc'}, ...extraFiles]
})

test('module API surface and pure Node crypto usage only', async () => {
  assert.equal(typeof manifest, 'function')
  assert.equal(manifest.name, 'manifest')
  assert.equal(typeof artifactManifest, 'function')
  assert.equal(artifactManifest({operation: 'build', header: WIRE_HEADER, files: []}).manifestSha256,
    buildManifest({header: WIRE_HEADER, files: []}).manifestSha256)
  const {readFileSync} = await import('node:fs')
  const src = readFileSync(new URL('../packages/exchange/manifest.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /from ['"]node:(fs|child_process|http|https|net|tls|dgram)['"]/)
  assert.doesNotMatch(src, /createHash\(\s*['"]md5['"]/i)
  assert.doesNotMatch(src, /md5/i, 'source must not even implement MD5 logic')
})

test('build matches exact WIRE minimal example with LF canonical bytes and independent sha256', () => {
  const res = manifest({operation: 'build', header: WIRE_HEADER, files: [{path: 'payload.txt', kind: 'text', data: 'abc'}]})
  assert.deepEqual(res.manifest, WIRE_EXAMPLE)
  assert.equal(res.json, JSON.stringify(WIRE_EXAMPLE) + '\n')
  assert.ok(!res.json.startsWith('\uFEFF'))
  assert.ok(!res.json.includes('\r'))
  assert.equal(res.json.indexOf('\n'), res.json.length - 1, 'exactly one trailing LF and none inside')
  const independent = createHash('sha256').update(Buffer.from(res.json, 'utf8')).digest('hex')
  assert.equal(res.manifestSha256, independent)
  assert.equal(res.byteLength, Buffer.byteLength(res.json, 'utf8'))
  assert.equal(res.fileCount, 1)
  assert.equal(res.totalBytes, 3)
})

test('verify on WIRE canonical bytes returns verified report and supports strict mode', () => {
  const built = buildWire()
  const input = {
    operation: 'verify',
    manifest: built.json,
    expectedManifestHash: built.manifestSha256,
    files: [{path: 'payload.txt', kind: 'text', data: Buffer.from('abc')}]
  }
  const res = verifyManifest(input)
  assert.deepEqual(res, {
    verified: true,
    verifiedFrom: 'bytes',
    manifestSha256: built.manifestSha256,
    manifestHashMatched: true,
    headerMismatch: false,
    controlFiles: [],
    missing: [],
    unexpected: [],
    mismatch: []
  })
  const viaMain = manifest({...input, strict: true})
  assert.deepEqual(viaMain, res)
  assert.deepEqual(verifyManifest({...input, manifest: Buffer.from(built.json, 'utf8')}), res)
  // Parsing already-parsed manifest object still works and uses canonical bytes digest.
  const fromObj = verifyManifest({manifest: built.manifest, files: [{path: 'payload.txt', data: 'abc'}]})
  assert.equal(fromObj.verified, true)
  assert.equal(fromObj.manifestSha256, built.manifestSha256)
  assert.equal(fromObj.manifestHashMatched, null)
  assert.equal(fromObj.verifiedFrom, 'bytes')
})

test('files sort by UTF-8 bytes (not JS UTF-16 code units) with fixed key order', () => {
  const paths = ['payload.txt', 'a.txt', 'B.txt', 'é.txt', '中文.txt', '日本語.txt', '😀.txt', '.hidden']
  const files = paths.map((p, i) => ({path: p, kind: i % 2 ? 'text' : 'binary', data: `c${i}`}))
  const a = buildManifest({header: WIRE_HEADER, files})
  const expectedOrder = ['.hidden', 'B.txt', 'a.txt', 'payload.txt', 'é.txt', '中文.txt', '日本語.txt', '😀.txt']
  const independent = [...paths].sort((x, y) => Buffer.compare(Buffer.from(x, 'utf8'), Buffer.from(y, 'utf8')))
  assert.deepEqual(expectedOrder, independent)
  assert.deepEqual(a.manifest.files.map(f => f.path), independent)
  for (const f of a.manifest.files) {
    assert.deepEqual(Object.keys(f), ['path', 'kind', 'bytes', 'sha256'])
  }
  assert.deepEqual(Object.keys(a.manifest), [
    'schema', 'packageId', 'direction', 'peer', 'handoffId', 'replyTo', 'scope', 'source', 'files'
  ])
  assert.deepEqual(Object.keys(a.manifest.scope), ['projectId', 'versionId', 'repoId', 'ref'])
  assert.deepEqual(Object.keys(a.manifest.source), ['repository', 'commit', 'tree'])
  // BMP U+E000 (EE 80 80) sorts before astral U+1F600 (F0 9F 98 80) in UTF-8 bytes,
  // whereas JS default sort (UTF-16 code units D83D < E000) puts the emoji first.
  const pair = ['😀.txt', '\uE000.txt']
  assert.deepEqual([...pair].sort(), ['😀.txt', '\uE000.txt'])
  const pairBuilt = buildManifest({header: WIRE_HEADER, files: pair.map(p => ({path: p, data: 'x'}))})
  assert.deepEqual(pairBuilt.manifest.files.map(f => f.path), ['\uE000.txt', '😀.txt'])
})

test('same input in any file order or key insertion order produces identical json and sha256', () => {
  const files = [
    {path: 'b.txt', kind: 'text', data: 'second'},
    {path: '中文 一.txt', kind: 'text', data: '中文内容'},
    {path: 'a.txt', kind: 'text', data: 'first'},
    {path: 'empty', kind: 'binary', data: ''}
  ]
  const base = buildManifest({header: WIRE_HEADER, files})
  const permutations = [
    files,
    [...files].reverse(),
    [files[2], files[0], files[3], files[1]],
    [files[1], files[3], files[0], files[2]]
  ]
  for (const perm of permutations) {
    const header = {
      source: {...WIRE_HEADER.source, tree: WIRE_HEADER.source.tree, commit: WIRE_HEADER.source.commit},
      scope: {...WIRE_HEADER.scope},
      replyTo: null,
      handoffId: 'h-001',
      peer: 'gemini',
      direction: 'outbox',
      packageId: 'pkg-001',
      schema: 'agent-exchange/v1'
    }
    const res = buildManifest({files: perm, header})
    assert.equal(res.json, base.json)
    assert.equal(res.manifestSha256, base.manifestSha256)
    assert.deepEqual(res.manifest, base.manifest)
  }
  assert.equal(Object.isFrozen(DEFAULT_MANIFEST_LIMITS), true)
  assert.deepEqual({...DEFAULT_MANIFEST_LIMITS}, {
    maxFiles: 100, maxFileBytes: 104857600, maxTotalBytes: 104857600, maxManifestBytes: 1048576
  })
})

test('pure functions do not mutate frozen inputs', () => {
  const input = deepFreeze({
    operation: 'build',
    header: clone(WIRE_HEADER),
    files: [{path: 'b.txt', data: Buffer.from('b'), kind: 'text'}, {path: 'a.txt', data: Buffer.from('a'), kind: 'text'}]
  })
  const res = buildManifest(input)
  assert.deepEqual(res.manifest.files.map(f => f.path), ['a.txt', 'b.txt'])
  assert.equal(input.files[0].path, 'b.txt')
})

test('empty files and zero-file packages are valid and verifiable', () => {
  const res = buildManifest({header: WIRE_HEADER, files: [{path: 'empty.txt', kind: 'text', data: ''}, {path: 'zero.bin', data: Buffer.alloc(0)}]})
  assert.deepEqual(res.manifest.files, [
    {path: 'empty.txt', kind: 'text', bytes: 0, sha256: EMPTY_SHA256},
    {path: 'zero.bin', kind: 'binary', bytes: 0, sha256: EMPTY_SHA256}
  ])
  const v = verifyManifest({
    manifest: res.json,
    files: [{path: 'empty.txt', data: Buffer.alloc(0), kind: 'text'}, {path: 'zero.bin', data: new Uint8Array(0), kind: 'binary'}],
    expectedManifestHash: res.manifestSha256
  })
  assert.equal(v.verified, true)
  assert.equal(v.mismatch.length, 0)
  assert.equal(v.missing.length, 0)
  const emptyPkg = buildManifest({header: WIRE_HEADER, files: []})
  assert.equal(emptyPkg.fileCount, 0)
  assert.equal(emptyPkg.totalBytes, 0)
  assert.equal(verifyManifest({manifest: emptyPkg.json, files: [], strict: true}).verified, true)
})

test('modifying one byte with identical length is caught by SHA-256 (report and strict reject)', () => {
  const built = buildWire()
  const tampered = Buffer.from('abd') // same 3 bytes, one byte different
  const report = verifyManifest({manifest: built.manifest, files: [{path: 'payload.txt', kind: 'text', data: tampered}]})
  assert.equal(report.verified, false)
  assert.deepEqual(report.missing, [])
  assert.deepEqual(report.unexpected, [])
  assert.deepEqual(report.mismatch, [{
    path: 'payload.txt',
    expectedBytes: 3,
    actualBytes: 3,
    expectedSha256: ABC_SHA256,
    actualSha256: sha256Hex(tampered)
  }])
  throwsCode(() => verifyManifest({
    manifest: built.manifest, strict: true, files: [{path: 'payload.txt', kind: 'text', data: tampered}]
  }), 'INTEGRITY')
  throwsCode(() => manifest({
    operation: 'verify', manifest: built.manifest, strict: true, files: [{path: 'payload.txt', data: tampered}]
  }), 'INTEGRITY')
})

test('missing files reported sorted and rejected in strict mode with PARTIAL', () => {
  const built = buildManifest({
    header: WIRE_HEADER,
    files: [{path: 'a.txt', data: 'a'}, {path: 'z.txt', data: 'z'}, {path: '中.txt', data: 'z'}]
  })
  const report = verifyManifest({manifest: built.json, files: [{path: 'z.txt', data: 'z'}]})
  assert.equal(report.verified, false)
  assert.deepEqual(report.missing, ['a.txt', '中.txt'])
  assert.deepEqual(report.unexpected, [])
  throwsCode(() => verifyManifest({manifest: built.json, files: [], strict: true}), 'PARTIAL')
  // Completely empty files input on verify also lists all payloads as missing rather than throwing non-strict.
  assert.deepEqual(verifyManifest({manifest: built.json, files: []}).missing, ['a.txt', 'z.txt', '中.txt'])
})

test('extra files reported in unexpected and rejected in strict mode; control files never self-reference', () => {
  const built = buildWire()
  const files = [
    {path: 'payload.txt', data: 'abc'},
    {path: 'extra-b.txt', data: 'x'},
    {path: 'extra-a.txt', data: 'y'}
  ]
  const report = verifyManifest({manifest: built.json, files})
  assert.equal(report.verified, false)
  assert.deepEqual(report.unexpected, ['extra-a.txt', 'extra-b.txt'])
  throwsCode(() => verifyManifest({manifest: built.json, files, strict: true}), 'OUT_OF_SCOPE')

  // Control files manifest.json / READY.json outside manifest do not participate in payload diff.
  const withControl = verifyManifest({
    manifest: built.json,
    files: [...files.slice(0, 1), {path: 'manifest.json', data: built.json}, {path: 'READY.json', data: '{}'}],
    expectedManifestHash: built.manifestSha256
  })
  assert.equal(withControl.verified, true)
  assert.deepEqual(withControl.unexpected, [])
  assert.deepEqual(withControl.controlFiles, ['READY.json', 'manifest.json'])

  // Manifest itself must never list control files (self-reference forbidden).
  for (const name of ['manifest.json', 'READY.json', 'MANIFEST.JSON', 'ready.json']) {
    throwsCode(() => buildManifest({header: WIRE_HEADER, files: [{path: name, data: '{}'}]}), 'OUT_OF_SCOPE')
    const badManifest = clone(WIRE_EXAMPLE)
    badManifest.files = [{path: name, kind: 'text', bytes: 2, sha256: sha256Hex('{}')}]
    throwsCode(() => parseManifest(badManifest), 'OUT_OF_SCOPE')
  }
})

test('size or kind mismatch in verify produces mismatch entries and strict INTEGRITY', () => {
  const built = buildWire()
  const wrongSize = verifyManifest({manifest: built.json, files: [{path: 'payload.txt', bytes: 4, sha256: sha256Hex('abcd')}]})
  assert.equal(wrongSize.verified, false)
  assert.equal(wrongSize.verifiedFrom, 'descriptors')
  assert.equal(wrongSize.mismatch.length, 1)
  assert.equal(wrongSize.mismatch[0].expectedBytes, 3)
  assert.equal(wrongSize.mismatch[0].actualBytes, 4)

  const wrongKind = verifyManifest({manifest: built.json, files: [{path: 'payload.txt', kind: 'binary', data: 'abc'}]})
  assert.equal(wrongKind.verified, false)
  assert.equal(wrongKind.mismatch.length, 1)

  const upperCaseManifestSha = clone(built.manifest)
  upperCaseManifestSha.files[0].sha256 = ABC_SHA256.toUpperCase()
  assert.equal(verifyManifest({manifest: upperCaseManifestSha, files: [{path: 'payload.txt', bytes: 3, sha256: ABC_SHA256}]}).verified, true)
})

test('descriptor fields contradicting injected bytes are rejected with INTEGRITY; MD5 never accepted', () => {
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a.txt', data: 'abc', sha256: '0'.repeat(64)}]
  }), 'INTEGRITY')
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a.txt', data: 'abc', bytes: 4}]
  }), 'INTEGRITY')
  throwsCode(() => verifyManifest({
    manifest: buildWire().json, files: [{path: 'payload.txt', data: 'abc', sha256: 'f'.repeat(64)}]
  }), 'INTEGRITY')
  // Descriptor mode: MD5 hex (32 chars) in sha256 position must be rejected.
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a.txt', bytes: 3, sha256: '900150983cd24fb0d6963f7d28e17f72'}]
  }), 'INVALID_REQUEST')
  // md5 field is never a valid input key.
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a.txt', bytes: 3, md5: '900150983cd24fb0d6963f7d28e17f72'}]
  }), 'OUT_OF_SCOPE')
})

test('optional expectedManifestHash is checked against actual manifest bytes, independently', () => {
  const built = buildWire()
  const pretty = JSON.stringify(built.manifest, null, 2) + '\n'
  // Semantically identical and normalizes to same manifest, but different on-disk bytes -> different external hash.
  assert.deepEqual(parseManifest(pretty), built.manifest)
  const prettyHash = sha256Hex(Buffer.from(pretty, 'utf8'))
  assert.notEqual(prettyHash, built.manifestSha256)
  assert.equal(verifyManifestHash(pretty, prettyHash), true)
  assert.equal(verifyManifestHash(pretty, built.manifestSha256), false)
  assert.equal(verifyManifestHash(Buffer.from(built.json, 'utf8'), built.manifestSha256.toUpperCase()), true)

  const payloadFiles = [{path: 'payload.txt', data: 'abc'}]
  const ok = verifyManifest({manifest: pretty, expectedManifestHash: prettyHash, files: payloadFiles})
  assert.equal(ok.verified, true)
  assert.equal(ok.manifestHashMatched, true)
  const bad = verifyManifest({manifest: built.json, expectedManifestHash: prettyHash, files: payloadFiles})
  assert.equal(bad.verified, false)
  assert.equal(bad.manifestHashMatched, false)
  assert.deepEqual(bad.missing, [])
  throwsCode(() => verifyManifest({
    manifest: built.json, expectedManifestHash: prettyHash, files: payloadFiles, strict: true
  }), 'INTEGRITY')
  // MD5-length or malformed expectedManifestHash is rejected up front, never hashed via MD5.
  throwsCode(() => verifyManifest({manifest: built.json, expectedManifestHash: '900150983cd24fb0d6963f7d28e17f72', files: payloadFiles}), 'INVALID_REQUEST')
  throwsCode(() => verifyManifest({manifest: built.json, expectedManifestHash: 'zz', files: payloadFiles}), 'INVALID_REQUEST')
  throwsCode(() => verifyManifestHash(built.json, 'bad'), 'INVALID_REQUEST')
})

test('optional header precondition on verify detects changed scope/source with STALE in strict mode', () => {
  const built = buildWire()
  const files = [{path: 'payload.txt', data: 'abc'}]
  assert.equal(verifyManifest({manifest: built.json, header: clone(WIRE_HEADER), files}).verified, true)
  const changed = clone(WIRE_HEADER)
  changed.scope.ref = 'feature/other'
  const rep = verifyManifest({manifest: built.json, header: changed, files})
  assert.equal(rep.verified, false)
  assert.equal(rep.headerMismatch, true)
  throwsCode(() => verifyManifest({manifest: built.json, header: changed, files, strict: true}), 'STALE')
})

test('header schema validation: required fields, fixed keys, schema id, direction, git hashes', () => {
  throwsCode(() => buildManifest({header: null, files: []}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({files: []}), 'INVALID_REQUEST')
  const badHeaders = [
    {...WIRE_HEADER, schema: 'agent-exchange/v2'},
    {...WIRE_HEADER, direction: 'sideways'},
    {...WIRE_HEADER, packageId: ''},
    {...WIRE_HEADER, packageId: '../pkg'},
    {...WIRE_HEADER, packageId: 'pkg space'},
    {...WIRE_HEADER, peer: ''},
    {...WIRE_HEADER, replyTo: 123},
    {...WIRE_HEADER, scope: {...WIRE_HEADER.scope, projectId: ''}},
    {...WIRE_HEADER, scope: {...WIRE_HEADER.scope, ref: 'a\nb'}},
    {...WIRE_HEADER, source: {...WIRE_HEADER.source, commit: 'abc'}},
    {...WIRE_HEADER, source: {...WIRE_HEADER.source, commit: 'z'.repeat(40)}}
  ]
  for (const header of badHeaders) throwsCode(() => buildManifest({header, files: []}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: {...WIRE_HEADER, scope: {...WIRE_HEADER.scope, extra: 'x'}}, files: []}), 'OUT_OF_SCOPE')
  for (const missingKey of ['packageId', 'direction', 'peer', 'handoffId', 'scope', 'source']) {
    const h = clone(WIRE_HEADER)
    delete h[missingKey]
    throwsCode(() => buildManifest({header: h, files: []}), 'INVALID_REQUEST')
  }
  // schema and replyTo default on build but must be explicit on parse.
  const {schema, replyTo, ...minimalHeader} = WIRE_HEADER
  const built = buildManifest({header: minimalHeader, files: []})
  assert.equal(built.manifest.schema, 'agent-exchange/v1')
  assert.equal(built.manifest.replyTo, null)
  assert.deepEqual(parseManifest(built.manifest), built.manifest)
  throwsCode(() => parseManifest({schema: 'agent-exchange/v1', packageId: 'pkg-001', direction: 'outbox', peer: 'gemini', handoffId: 'h-001', scope: WIRE_HEADER.scope, source: WIRE_HEADER.source, files: []}), 'INVALID_REQUEST')
  assert.throws(() => parseManifest({...built.manifest, extra: 1}), e => e.code === 'OUT_OF_SCOPE')
  assert.throws(() => parseManifest({...built.manifest, schema: 'other/v1'}), e => e.code === 'INVALID_REQUEST')
})

test('duplicate, case-fold and NFC-colliding paths rejected with CONFLICT everywhere', () => {
  const two = (p1, p2) => [{path: p1, data: 'a'}, {path: p2, data: 'b'}]
  for (const [p1, p2] of [
    ['a.txt', 'a.txt'],
    ['Readme.md', 'readme.md'],
    ['README.MD', 'readme.md'],
    ['é.txt', 'é.txt'],
    ['dir/File.txt', 'dir/file.txt']
  ]) {
    throwsCode(() => buildManifest({header: WIRE_HEADER, files: two(p1, p2)}), 'CONFLICT')
    throwsCode(() => verifyManifest({manifest: buildWire().json, files: two(p1, p2)}), 'CONFLICT')
  }
  // Duplicate inside manifest object / raw JSON.
  const dupManifest = clone(WIRE_EXAMPLE)
  dupManifest.files = [
    {path: 'same.txt', kind: 'text', bytes: 1, sha256: ABC_SHA256},
    {path: 'same.txt', kind: 'text', bytes: 1, sha256: ABC_SHA256}
  ]
  throwsCode(() => parseManifest(dupManifest), 'CONFLICT')
  throwsCode(() => verifyManifest({manifest: dupManifest, files: [{path: 'same.txt', data: 'x'}]}), 'CONFLICT')
})

test('path traversal, absolute, drive letters, backslash and Windows-invalid names rejected', () => {
  const badPaths = [
    '../secret', 'a/../b', '..', '.', './a', 'a/./b', '..\\secret', 'a\\b', 'sub\\file.txt',
    '/abs', '/root', '//server/share', 'C:/evil', 'c:x', 'C:\\evil', 'dir:C',
    'a//b', 'a/', '/a', 'CON', 'con.txt', 'PRN', 'AUX.dat', 'NUL', 'nul.txt',
    'COM1', 'com9.log', 'LPT1', 'lpt1.txt', 'CLOCK$', 'CONIN$', 'CONOUT$',
    'q?.txt', 'q*.txt', 'q".txt', 'q<.txt', 'q>.txt', 'q|.txt',
    'trail.', 'trail ', 'dir./x', 'dir /x', ' lead', 'file.txt\t', 'bad\nname', 'bad\0name',
    '', 'x'.repeat(256), `${'a/'.repeat(40)}b`
  ]
  for (const path of badPaths) {
    throwsCode(() => buildManifest({header: WIRE_HEADER, files: [{path, data: 'x'}]}), 'OUT_OF_SCOPE')
    throwsCode(() => verifyManifest({manifest: buildWire().json, files: [{path, data: 'x'}]}), 'OUT_OF_SCOPE')
    const m = clone(WIRE_EXAMPLE)
    m.files = [{path, kind: 'text', bytes: 1, sha256: sha256Hex('x')}]
    throwsCode(() => parseManifest(m), 'OUT_OF_SCOPE')
  }
  // Segment length and path length boundaries: long total path within 1024 works; spaces & CJK inside work.
  const okPath = '文件夹 一/子目录 二/文件 名 final.md'
  assert.doesNotThrow(() => buildManifest({header: WIRE_HEADER, files: [{path: okPath, data: 'ok'}]}))
})

test('symlink, junction, directory or reparse descriptors are rejected with OUT_OF_SCOPE', () => {
  const badItems = [
    {path: 's.txt', data: 'x', symlink: true},
    {path: 's.txt', data: 'x', isSymlink: true},
    {path: 's.txt', data: 'x', reparsePoint: true},
    {path: 's.txt', data: 'x', type: 'symlink'},
    {path: 's.txt', data: 'x', type: 'junction'},
    {path: 's.txt', data: 'x', type: 'dir'},
    {path: 's.txt', data: 'x', type: 'file', symlink: true}
  ]
  for (const item of badItems) {
    throwsCode(() => buildManifest({header: WIRE_HEADER, files: [item]}), 'OUT_OF_SCOPE')
    throwsCode(() => verifyManifest({manifest: buildWire().json, files: [item]}), 'OUT_OF_SCOPE')
  }
  // Unknown extra descriptor keys also rejected (no free metadata injection).
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [{path: 'a.txt', data: 'x', mode: 511}]}), 'OUT_OF_SCOPE')
  // Explicit type:'file' and symlink:false are fine.
  assert.doesNotThrow(() => buildManifest({header: WIRE_HEADER, files: [{path: 'a.txt', data: 'x', type: 'file', symlink: false}]}))
})

test('file count, per-file bytes, total bytes and manifest byte limits reject with LIMIT', () => {
  // Defaults: 100 files per package -> 101 rejected, 100 allowed (small bytes).
  const makeFiles = n => Array.from({length: n}, (_, i) => ({path: `f${String(i).padStart(3, '0')}.txt`, data: 'x'}))
  assert.equal(buildManifest({header: WIRE_HEADER, files: makeFiles(100)}).fileCount, 100)
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: makeFiles(101)}), 'LIMIT')

  throwsCode(() => buildManifest({header: WIRE_HEADER, files: makeFiles(3), limits: {maxFiles: 2}}), 'LIMIT')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [{path: 'a', data: 'abcd'}], limits: {maxFileBytes: 3}}), 'LIMIT')
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a', data: 'ab'}, {path: 'b', data: 'cd'}], limits: {maxTotalBytes: 3}
  }), 'LIMIT')
  // Descriptor mode also enforces declared byte limits without holding big buffers.
  throwsCode(() => buildManifest({
    header: WIRE_HEADER, files: [{path: 'a', bytes: 200, sha256: ABC_SHA256}], limits: {maxFileBytes: 100}
  }), 'LIMIT')
  // Manifest declared total size over limit rejected on parse and verify.
  const heavyManifest = clone(WIRE_EXAMPLE)
  heavyManifest.files = [{path: 'big.bin', kind: 'binary', bytes: 5000, sha256: ABC_SHA256}]
  throwsCode(() => parseManifest(heavyManifest, {limits: {maxFileBytes: 1000}}), 'LIMIT')
  throwsCode(() => verifyManifest({
    manifest: heavyManifest, files: [{path: 'big.bin', bytes: 5000, sha256: ABC_SHA256}], limits: {maxFileBytes: 1000}
  }), 'LIMIT')
  // Manifest JSON byte cap (both string and raw bytes).
  const built = buildWire()
  throwsCode(() => parseManifest(built.json, {limits: {maxManifestBytes: 256}}), 'LIMIT')
  // Deep nesting JSON bounded by depth limit.
  const deep = '['.repeat(80) + '1' + ']'.repeat(80)
  throwsCode(() => parseManifest(deep), 'LIMIT')
  // Invalid limit values (out of range / non-integer) also LIMIT; unknown limit key INVALID_REQUEST.
  for (const bad of [{maxFiles: 0}, {maxFiles: 1.5}, {maxFiles: 10001}, {maxTotalBytes: 0}, {maxManifestBytes: 10}]) {
    throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], limits: bad}), 'LIMIT')
  }
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], limits: {unknown: 1}}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], limits: null}), 'INVALID_REQUEST')
})

test('manifest parse rejects malformed JSON, BOM, bad UTF-8, NaN, lone surrogates and wrong types', () => {
  for (const raw of [
    '', '{', '{"schema":', '{"a":1,}', '[1,]', '{"a":NaN}', '{"bytes":Infinity}', '{"a":1} trailing',
    'nul', '{"a":01}', '{"a":"\\ud800"}', '{"a":"\udc00"}'
  ]) {
    throwsCode(() => parseManifest(raw), 'PARTIAL')
  }
  throwsCode(() => parseManifest('﻿' + JSON.stringify(WIRE_EXAMPLE)), 'PARTIAL')
  throwsCode(() => parseManifest(Buffer.from([0xEF, 0xBB, 0xBF, 0x7B, 0x7D])), 'PARTIAL')
  throwsCode(() => parseManifest(Buffer.from([0x7B, 0xFF, 0x7D])), 'PARTIAL')
  // Valid JSON but not a manifest object.
  for (const raw of ['[]', 'null', 'true', '123', '"str"', '{}']) {
    assert.throws(() => parseManifest(raw), e => e.code === 'INVALID_REQUEST' || e.code === 'PARTIAL')
  }
  // Manifest entry field validation: bytes must be non-negative safe integer, sha256 exact 64 hex, kind token, exact keys.
  const withFile = patch => {
    const m = clone(WIRE_EXAMPLE)
    m.files = [{path: 'payload.txt', kind: 'text', bytes: 3, sha256: ABC_SHA256, ...patch}]
    return m
  }
  for (const patch of [{bytes: -1}, {bytes: 1.5}, {bytes: '3'}, {sha256: 'abc'}, {sha256: '900150983cd24fb0d6963f7d28e17f72'}, {kind: ''}, {kind: 'Text'}, {kind: 1}, {path: 42}]) {
    throwsCode(() => parseManifest(withFile(patch)), 'INVALID_REQUEST')
  }
  const missingBytes = clone(WIRE_EXAMPLE)
  delete missingBytes.files[0].bytes
  throwsCode(() => parseManifest(missingBytes), 'INVALID_REQUEST')
  throwsCode(() => parseManifest(withFile({extra: true})), 'OUT_OF_SCOPE')
  throwsCode(() => parseManifest('{"schema":"agent-exchange/v1","schema":"agent-exchange/v1"}'), 'PARTIAL')
  throwsCode(() => parseManifest('{"files":[{"path":"a","path":"b"}]}'), 'PARTIAL')
})

test('prototype pollution keys rejected on JSON and object inputs without polluting prototypes', () => {
  assert.equal({}.polluted, undefined)
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const json = `{"${key}":{"polluted":true},"schema":"agent-exchange/v1"}`
    throwsCode(() => parseManifest(json), 'OUT_OF_SCOPE')
    assert.equal({}.polluted, undefined)
    const nested = `{"scope":{"${key}":1}}`
    throwsCode(() => parseManifest(nested), 'OUT_OF_SCOPE')
    const viaObj = JSON.parse(`{"${key}":{"polluted":true}}`)
    throwsCode(() => buildManifest({header: viaObj, files: []}), 'OUT_OF_SCOPE')
  }
  const protoKeyFile = JSON.parse('{"path":"a.txt","kind":"text","bytes":1,"sha256":"' + ABC_SHA256 + '","__proto__":{"x":1}}')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [protoKeyFile]}), 'OUT_OF_SCOPE')
  // Object with custom prototype is not a plain object.
  const customProto = Object.assign(Object.create({evil: 1}), WIRE_HEADER)
  throwsCode(() => buildManifest({header: customProto, files: []}), 'INVALID_REQUEST')
  // Null-prototype plain record with valid keys is accepted and normalized to ordinary objects.
  const nullProtoHeader = Object.assign(Object.create(null), clone(WIRE_HEADER))
  const built = buildManifest({header: nullProtoHeader, files: []})
  assert.equal(Object.getPrototypeOf(built.manifest), Object.prototype)
  assert.deepEqual(parseManifest(built.manifest), built.manifest)
})

test('serializeManifest is canonical, stable and parse roundtrip is lossless', () => {
  const built = buildWire([{path: 'dir/中文 文件.txt', kind: 'text', data: '内容'}, {path: 'empty.bin', data: Buffer.alloc(0)}])
  assert.equal(serializeManifest(built.manifest), built.json)
  const reparsed = parseManifest(built.json)
  assert.deepEqual(reparsed, built.manifest)
  assert.equal(serializeManifest(reparsed), built.json)
  assert.equal(parseManifest(serializeManifest(reparsed)).files.length, 3)
  // Lone surrogate string values in programmatic objects rejected cleanly.
  throwsCode(() => parseManifest({...built.manifest, packageId: '\ud800'}), 'INVALID_REQUEST')
})

test('request envelope validation: unknown keys, bad operation, non-array files, strict flag type', () => {
  for (const op of ['plan', 'parse', 'hash', 'BUILD', '', 1, null]) {
    const code = typeof op === 'string' ? 'OUT_OF_SCOPE' : 'INVALID_REQUEST'
    throwsCode(() => manifest({operation: op, header: WIRE_HEADER, files: []}), code)
  }
  throwsCode(() => manifest(null), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], flags: ['x']}), 'OUT_OF_SCOPE')
  throwsCode(() => verifyManifest({manifest: '{}', files: 'not-array'}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: 'not-array'}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], strict: true}), 'INVALID_REQUEST')
  throwsCode(() => verifyManifest({manifest: buildWire().json, files: [], strict: 'yes'}), 'INVALID_REQUEST')
  throwsCode(() => buildManifest({header: WIRE_HEADER, files: [], manifest: '{}'}), 'INVALID_REQUEST')
  throwsCode(() => verifyManifest({manifest: buildWire().json, files: [], header: 'not-object'}), 'INVALID_REQUEST')
})
