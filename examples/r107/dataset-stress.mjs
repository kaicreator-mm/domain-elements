// Explicit Windows Dataset validation: 100000-row synthetic JSONL streamed to
// disk, read through Artifact v2 + File.read, staged in a private SQLite
// transaction with dual connections and cross-process readback.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, createWriteStream} from 'node:fs'
import {mkdir, rm, stat, unlink, writeFile} from 'node:fs/promises'
import {join, resolve as resolvePath} from 'node:path'
import {performance} from 'node:perf_hooks'
import {DatabaseSync} from 'node:sqlite'
import {pipeline} from 'node:stream/promises'
import {create as createArtifact, resolve as resolveArtifact} from '@kaicreator/de-artifact'
import {local, read} from '@kaicreator/de-file'
import {importJsonl} from '@kaicreator/de-core/dataset'

const DEFAULT_ROOT = 'D:\\xDev\\_tmp\\de-t107-validation-k3\\dataset-stress-work'
const SCHEMA = {
  type: 'object',
  properties: {
    id: {type: 'integer', required: true, min: 0},
    lang: {type: 'string', required: true, enum: ['zh', 'my', 'en']},
    text: {type: 'string', required: true, minLength: 1, maxLength: 200}
  }
}
const LANGS = ['zh', 'my', 'en']
const CHILD_QUERY = `
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync(process.env.DE_STRESS_DB,{readOnly:true});
db.exec('PRAGMA busy_timeout=5000');
const importId=process.env.DE_STRESS_IMPORT;
const agg=db.prepare('SELECT count(*) AS n, sum(id) AS sumId, min(id) AS minId, max(id) AS maxId FROM rows WHERE import_id=?').get(importId);
const first=db.prepare('SELECT line,id,lang,text FROM rows WHERE import_id=? ORDER BY seq ASC LIMIT 1').get(importId) ?? null;
const last=db.prepare('SELECT line,id,lang,text FROM rows WHERE import_id=? ORDER BY seq DESC LIMIT 1').get(importId) ?? null;
db.close();
process.stdout.write(JSON.stringify({n:agg.n,sumId:agg.sumId,minId:agg.minId,maxId:agg.maxId,first,last}));
`

let workDir = ''
const cleanupCounts = {
  sqliteCases: 0,
  sqliteDirsRemoved: 0,
  fileUnlinksAfterSuccess: 0,
  fileUnlinksAfterFailure: 0
}

function syntheticRow(i) {
  return {id: i, lang: LANGS[i % 3], text: `中文-${i} / မြန်မာ-${i} / English-${i}`}
}
function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}
function bytesSource(data, path = 'samples.jsonl') {
  return {path, bytes: data.byteLength, sha256: sha256(data)}
}
function* chunked(data, size) {
  if (!data.byteLength) return
  for (let offset = 0; offset < data.byteLength; offset += size) {
    yield data.subarray(offset, Math.min(offset + size, data.byteLength))
  }
}
function safeClose(db) {
  try {
    if (db.isOpen) db.close()
  } catch {}
}
function forceGc() {
  if (typeof global.gc === 'function') {
    global.gc()
    global.gc()
  }
}
const nextTick = () => new Promise(resolve => setImmediate(resolve))

async function expectError(promise, expected = {}) {
  let error
  try {
    await promise
  } catch (caught) {
    error = caught
  }
  assert.ok(error, 'expected promise to reject')
  if (expected.instance) assert.ok(error instanceof expected.instance, `expected ${expected.instance.name}`)
  if (expected.code !== undefined) assert.equal(error.code, expected.code)
  if (expected.line !== undefined) assert.equal(error.line, expected.line)
  if (expected.message !== undefined) assert.equal(error.message, expected.message)
  return error
}
async function withTimeout(promise, ms, label) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

function parseRootArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--root') {
      assert.ok(argv[i + 1], '--root requires a path')
      return argv[i + 1]
    }
    if (arg.startsWith('--root=')) return arg.slice('--root='.length)
    if (!arg.startsWith('-')) return arg
  }
  return null
}
async function prepareWorkRoot() {
  const requestedArg = parseRootArg(process.argv.slice(2))
  const defaultRoot = resolvePath(DEFAULT_ROOT)
  if (!requestedArg) {
    await rm(defaultRoot, {recursive: true, force: true, maxRetries: 10, retryDelay: 50})
    await mkdir(defaultRoot, {recursive: true})
    return {workDir: defaultRoot, requestedRoot: null, ownedRoot: true, defaultRoot}
  }
  const requestedRoot = resolvePath(requestedArg)
  let alreadyExists = false
  try {
    const info = await stat(requestedRoot)
    if (!info.isDirectory()) throw new Error(`root is not a directory: ${requestedRoot}`)
    alreadyExists = true
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (!alreadyExists) {
    await mkdir(requestedRoot, {recursive: true})
    return {workDir: requestedRoot, requestedRoot, ownedRoot: true, defaultRoot}
  }
  // A caller-owned directory is never deleted; work happens in a fresh child.
  const child = join(requestedRoot, `dataset-stress-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
  await mkdir(child)
  return {workDir: child, requestedRoot, ownedRoot: false, defaultRoot}
}
async function removeWorkRoot(info) {
  await rm(info.workDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100})
  assert.equal(existsSync(info.workDir), false, 'work directory still exists after cleanup')
  let rootPreserved = false
  if (!info.ownedRoot) {
    assert.equal(existsSync(info.requestedRoot), true, 'caller-owned root must be preserved')
    rootPreserved = true
  }
  return {
    workDir: info.workDir,
    requestedRoot: info.requestedRoot,
    defaultRoot: info.defaultRoot,
    ownedRoot: info.ownedRoot,
    rootPreserved,
    removed: true
  }
}

function childQuery(dbFile, importId) {
  const result = spawnSync(process.execPath, ['-e', CHILD_QUERY], {
    encoding: 'utf8',
    timeout: 15000,
    env: {...process.env, DE_STRESS_DB: dbFile, DE_STRESS_IMPORT: importId}
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`cross-process readback failed (${result.status}): ${result.stderr || result.stdout}`)
  }
  return JSON.parse(result.stdout.trim())
}

function memorySink(hooks = {}) {
  const state = {
    batches: 0,
    batchSizes: [],
    batchLines: [],
    staged: [],
    stagedRows: 0,
    commitCalls: 0,
    rollbackCalls: 0,
    committed: false,
    reverted: false,
    commitReceipt: null,
    published: null
  }
  const sink = {
    async stage(batch) {
      state.batches++
      state.stagedRows += batch.length
      state.batchSizes.push(batch.length)
      state.batchLines.push(batch.map(item => item.line))
      for (const {line, value} of batch) state.staged.push({line, value: structuredClone(value)})
      if (hooks.stage) await hooks.stage(batch, state)
    },
    async commit(receipt) {
      state.commitCalls++
      if (hooks.commit) await hooks.commit(receipt, state)
      state.committed = true
      state.commitReceipt = receipt
      state.published = state.staged.map(item => ({line: item.line, value: structuredClone(item.value)}))
    },
    async rollback() {
      state.rollbackCalls++
      if (hooks.rollback) await hooks.rollback(state)
      state.reverted = true
      state.published = null
    }
  }
  return {sink, state}
}

async function sqliteCase(name, fn) {
  cleanupCounts.sqliteCases++
  const dir = join(workDir, 'cases', name)
  await mkdir(dir, {recursive: true})
  const dbFile = join(dir, 'import.db')
  const db = new DatabaseSync(dbFile)
  db.exec('PRAGMA busy_timeout = 5000')
  // WAL keeps a reader connection able to inspect committed state while the
  // writer stages a large uncommitted transaction.
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(`CREATE TABLE rows (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id TEXT NOT NULL,
    line INTEGER NOT NULL,
    id INTEGER NOT NULL,
    lang TEXT NOT NULL,
    text TEXT NOT NULL
  )`)
  const reader = new DatabaseSync(dbFile, {readOnly: true})
  reader.exec('PRAGMA busy_timeout = 5000')
  const api = {
    name,
    dir,
    dbFile,
    db,
    reader,
    insert: db.prepare('INSERT INTO rows(import_id,line,id,lang,text) VALUES(?,?,?,?,?)'),
    count(importId) {
      return importId === undefined
        ? reader.prepare('SELECT count(*) AS n FROM rows').get().n
        : reader.prepare('SELECT count(*) AS n FROM rows WHERE import_id=?').get(importId).n
    },
    writerCount(importId) {
      return importId === undefined
        ? db.prepare('SELECT count(*) AS n FROM rows').get().n
        : db.prepare('SELECT count(*) AS n FROM rows WHERE import_id=?').get(importId).n
    }
  }
  try {
    return await fn(api)
  } finally {
    try {
      if (db.isOpen && db.isTransaction) db.exec('ROLLBACK')
    } catch {}
    safeClose(reader)
    safeClose(db)
    await rm(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 100})
    assert.equal(existsSync(dir), false, `sqlite case cleanup failed: ${name}`)
    cleanupCounts.sqliteDirsRemoved++
  }
}

async function withTx(api, fn) {
  api.db.exec('BEGIN IMMEDIATE')
  try {
    return await fn()
  } finally {
    if (api.db.isOpen && api.db.isTransaction) api.db.exec('ROLLBACK')
  }
}

function sqliteSink(api, {importId = 'main', hooks = {}} = {}) {
  const state = {
    batches: 0,
    stagedRows: 0,
    commitCalls: 0,
    rollbackCalls: 0,
    committed: false,
    reverted: false,
    receipt: null
  }
  const sink = {
    async stage(batch) {
      state.batches++
      state.stagedRows += batch.length
      for (const {line, value} of batch) {
        api.insert.run(importId, line, value.id, value.lang, value.text)
      }
      if (hooks.stage) await hooks.stage(batch, state, api)
    },
    async commit(receipt) {
      state.commitCalls++
      state.receipt = receipt
      if (hooks.commit) await hooks.commit(receipt, state, api)
      api.db.exec('COMMIT')
      state.committed = true
    },
    async rollback() {
      state.rollbackCalls++
      if (hooks.rollback) await hooks.rollback(state, api)
      if (api.db.isOpen && api.db.isTransaction) api.db.exec('ROLLBACK')
      state.reverted = true
    }
  }
  return {sink, state}
}

async function writeSyntheticJsonl(origin, rows, stats, onWrite) {
  const hash = createHash('sha256')
  const target = 65536
  async function* source() {
    let buffer = ''
    let bufferBytes = 0
    for (let i = 0; i < rows; i++) {
      const line = JSON.stringify(syntheticRow(i)) + '\n'
      buffer += line
      bufferBytes += Buffer.byteLength(line)
      if (bufferBytes >= target) {
        const chunk = Buffer.from(buffer)
        buffer = ''
        bufferBytes = 0
        stats.writes++
        stats.bytes += chunk.byteLength
        stats.maxWriteBytes = Math.max(stats.maxWriteBytes, chunk.byteLength)
        hash.update(chunk)
        onWrite?.()
        yield chunk
      }
    }
    if (buffer) {
      const chunk = Buffer.from(buffer)
      stats.writes++
      stats.bytes += chunk.byteLength
      stats.maxWriteBytes = Math.max(stats.maxWriteBytes, chunk.byteLength)
      hash.update(chunk)
      onWrite?.()
      yield chunk
    }
  }
  await pipeline(source(), createWriteStream(origin))
  stats.sha256 = hash.digest('hex')
  stats.targetBytes = target
}

function instrumentChunks(chunks, stats, onChunk) {
  return (async function* () {
    for await (const chunk of chunks) {
      assert.ok(chunk instanceof Uint8Array, 'File.read must yield bytes')
      const size = chunk.byteLength
      stats.chunks++
      stats.totalBytes += size
      if (size > stats.maxChunkBytes) stats.maxChunkBytes = size
      if (size < stats.minChunkBytes) stats.minChunkBytes = size
      onChunk?.(size)
      yield chunk
    }
  })()
}

async function runMainStress() {
  return await sqliteCase('stress', async api => {
    const store = join(api.dir, 'store')
    await mkdir(store)
    const path = 'stress.jsonl'
    const origin = join(store, path)
    const memory = {
      rssBaselineBytes: process.memoryUsage().rss,
      rssPeakBytes: process.memoryUsage().rss,
      gcAvailable: typeof global.gc === 'function',
      gcBaselineHeapUsedBytes: null,
      gcAfterHeapUsedBytes: null,
      gcRetainedHeapBytes: null,
      gcBaselineRssBytes: null,
      gcAfterRssBytes: null,
      gcRetainedRssBytes: null
    }
    const sampleRss = () => {
      const rss = process.memoryUsage().rss
      if (rss > memory.rssPeakBytes) memory.rssPeakBytes = rss
    }
    const writeStats = {writes: 0, maxWriteBytes: 0, bytes: 0, targetBytes: 65536, sha256: null}
    await writeSyntheticJsonl(origin, 100000, writeStats, sampleRss)
    sampleRss()
    const fileInfo = await stat(origin)
    assert.equal(fileInfo.size, writeStats.bytes)
    assert.ok(writeStats.writes > 10)
    assert.ok(writeStats.maxWriteBytes < writeStats.bytes / 4)
    assert.ok(writeStats.maxWriteBytes <= 2 * 65536 + 1024)

    const host = {endpoint: 'disk', endpoints: new Map([['disk', local(store)]])}
    const header = {
      schema: 'domain-artifact/v2',
      direction: 'outbox',
      packageId: 'stress',
      peer: 'app',
      handoffId: 'h',
      scope: {projectId: 'demo', versionId: '1'},
      source: {kind: 'dataset', id: 'stress', version: '1'}
    }
    const {ref, manifest} = await createArtifact(host, {header, files: [{path, kind: 'dataset'}]})
    const resolved = await resolveArtifact({...host, lookup: () => manifest}, ref)
    const source = resolved.manifest.files.find(file => file.path === path)
    assert.ok(source)
    assert.equal(source.path, path)
    assert.equal(source.bytes, writeStats.bytes)
    assert.equal(source.sha256, writeStats.sha256)
    sampleRss()

    forceGc()
    await nextTick()
    forceGc()
    memory.gcBaselineHeapUsedBytes = process.memoryUsage().heapUsed
    memory.gcBaselineRssBytes = process.memoryUsage().rss

    const readStats = {chunks: 0, totalBytes: 0, maxChunkBytes: 0, minChunkBytes: Infinity}
    const input = instrumentChunks(
      read(host.endpoints, {endpoint: 'disk', path}),
      readStats,
      () => sampleRss()
    )
    let readerZeroChecks = 0
    let crossDuringStage = null
    const crossStageBatch = 10
    const {sink, state} = sqliteSink(api, {
      importId: 'stress',
      hooks: {
        stage(batch, current) {
          sampleRss()
          assert.equal(api.count(), 0, `reader saw uncommitted rows after batch ${current.batches}`)
          readerZeroChecks++
          assert.equal(api.writerCount(), current.stagedRows, `writer count mismatch after batch ${current.batches}`)
          if (current.batches === crossStageBatch) {
            assert.equal(current.stagedRows, 10000)
            crossDuringStage = childQuery(api.dbFile, 'stress')
            assert.equal(crossDuringStage.n, 0, 'cross-process reader saw uncommitted rows')
          }
        }
      }
    })

    api.db.exec('BEGIN IMMEDIATE')
    const started = performance.now()
    let receipt
    try {
      receipt = await importJsonl(input, {source, schema: SCHEMA, batchSize: 1000}, sink)
    } finally {
      if (api.db.isOpen && api.db.isTransaction) api.db.exec('ROLLBACK')
    }
    const ms = performance.now() - started
    assert.ok(receipt && Object.isFrozen(receipt))
    assert.deepEqual(receipt, {path, bytes: source.bytes, sha256: source.sha256, rows: 100000})
    assert.equal(state.batches, 100)
    assert.equal(state.stagedRows, 100000)
    assert.equal(state.commitCalls, 1)
    assert.equal(state.rollbackCalls, 0)
    assert.equal(state.committed, true)
    assert.equal(api.count('stress'), 100000)
    assert.equal(api.writerCount('stress'), 100000)
    assert.equal(readerZeroChecks, 100)
    assert.ok(crossDuringStage)
    assert.equal(crossDuringStage.n, 0)

    assert.equal(readStats.totalBytes, source.bytes)
    assert.ok(readStats.chunks > 1)
    assert.ok(readStats.maxChunkBytes > 0)
    assert.ok(readStats.minChunkBytes !== Infinity)
    assert.ok(readStats.maxChunkBytes < source.bytes / 4)
    assert.ok(readStats.maxChunkBytes <= 1024 * 1024)
    assert.equal(readStats.maxChunkBytes < source.bytes, true)

    sampleRss()
    forceGc()
    await nextTick()
    forceGc()
    memory.gcAfterHeapUsedBytes = process.memoryUsage().heapUsed
    memory.gcAfterRssBytes = process.memoryUsage().rss
    memory.gcRetainedHeapBytes = memory.gcAfterHeapUsedBytes - memory.gcBaselineHeapUsedBytes
    memory.gcRetainedRssBytes = memory.gcAfterRssBytes - memory.gcBaselineRssBytes
    if (memory.gcAvailable) {
      assert.ok(memory.gcRetainedHeapBytes < source.bytes, `retained heap too large: ${memory.gcRetainedHeapBytes}`)
    }

    safeClose(api.reader)
    safeClose(api.db)
    let reopenRowsVerified = 0
    const reopened = new DatabaseSync(api.dbFile, {readOnly: true})
    try {
      reopened.exec('PRAGMA busy_timeout = 5000')
      assert.equal(reopened.prepare('SELECT count(*) AS n FROM rows WHERE import_id=?').get('stress').n, 100000)
      const statement = reopened.prepare('SELECT line,id,lang,text FROM rows WHERE import_id=? ORDER BY seq')
      for (const row of statement.iterate('stress')) {
        const expected = syntheticRow(reopenRowsVerified)
        assert.equal(row.line, reopenRowsVerified + 1)
        assert.equal(row.id, expected.id)
        assert.equal(row.lang, expected.lang)
        assert.equal(row.text, expected.text)
        reopenRowsVerified++
      }
      assert.equal(reopenRowsVerified, 100000)
    } finally {
      safeClose(reopened)
    }

    const crossAfterCommit = childQuery(api.dbFile, 'stress')
    assert.equal(crossAfterCommit.n, 100000)
    assert.equal(crossAfterCommit.sumId, 4999950000)
    assert.equal(crossAfterCommit.minId, 0)
    assert.equal(crossAfterCommit.maxId, 99999)
    const firstExpected = syntheticRow(0)
    const lastExpected = syntheticRow(99999)
    assert.deepEqual(
      {line: crossAfterCommit.first.line, id: crossAfterCommit.first.id, lang: crossAfterCommit.first.lang, text: crossAfterCommit.first.text},
      {line: 1, ...firstExpected}
    )
    assert.deepEqual(
      {line: crossAfterCommit.last.line, id: crossAfterCommit.last.id, lang: crossAfterCommit.last.lang, text: crossAfterCommit.last.text},
      {line: 100000, ...lastExpected}
    )

    const rowsPerSecond = 100000 / (ms / 1000)
    return {
      receipt: {path: receipt.path, sha256: receipt.sha256, bytes: receipt.bytes, rows: receipt.rows},
      rows: receipt.rows,
      bytes: receipt.bytes,
      batches: state.batches,
      ms: Number(ms.toFixed(2)),
      rowsPerSecond: Number(rowsPerSecond.toFixed(1)),
      maxChunkBytes: readStats.maxChunkBytes,
      readStats,
      writeStats,
      memory,
      sqlite: {
        uncommittedVisible: false,
        commitVisible: true,
        readerZeroChecks,
        crossProcessDuringStage: {
          atBatch: crossStageBatch,
          stagedRowsAtCheck: 10000,
          visibleRows: crossDuringStage.n
        },
        crossProcessAfterCommit: {
          n: crossAfterCommit.n,
          sumId: crossAfterCommit.sumId,
          minId: crossAfterCommit.minId,
          maxId: crossAfterCommit.maxId,
          firstLine: crossAfterCommit.first.line,
          lastLine: crossAfterCommit.last.line
        },
        reopenRowsVerified,
        orderVerified: true
      }
    }
  })
}

const FIXTURE_VALUES = [
  {id: 1, lang: 'zh', text: '中文-မြန်မာ-English'},
  {id: 2, lang: 'my', text: 'မြန်မာ / 中文 / English'},
  {id: 3, lang: 'en', text: 'English / 中文 / မြန်မာ'}
]
const FIXTURE_BYTES = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from(JSON.stringify(FIXTURE_VALUES[0]) + '\r\n'),
  Buffer.from(JSON.stringify(FIXTURE_VALUES[1]) + '\n'),
  Buffer.from(JSON.stringify(FIXTURE_VALUES[2]))
])

async function runChunkMatrix() {
  const sizes = [1, 2, 3, 4, 5, 7, 8, 16, 31, 64, 127, 257, 1024, 4096, FIXTURE_BYTES.byteLength, FIXTURE_BYTES.byteLength + 100]
  const source = bytesSource(FIXTURE_BYTES, 'fixture.jsonl')
  for (const size of sizes) {
    const {sink, state} = memorySink()
    const receipt = await importJsonl(chunked(FIXTURE_BYTES, size), {source, schema: SCHEMA, batchSize: 2}, sink)
    assert.equal(receipt.rows, 3)
    assert.equal(receipt.bytes, FIXTURE_BYTES.byteLength)
    assert.equal(receipt.sha256, source.sha256)
    assert.equal(receipt.path, source.path)
    assert.ok(Object.isFrozen(receipt))
    assert.equal(state.commitCalls, 1)
    assert.equal(state.rollbackCalls, 0)
    assert.deepEqual(state.batchSizes, [2, 1])
    assert.deepEqual(state.published.map(item => item.line), [1, 2, 3])
    assert.deepEqual(state.published.map(item => item.value), FIXTURE_VALUES)
  }
  const {sink, state} = memorySink()
  await expectError(importJsonl(['not-bytes'], {source: bytesSource(Buffer.from('x')), schema: SCHEMA}, sink), {code: 'CHUNK'})
  assert.equal(state.commitCalls, 0)
  assert.equal(state.rollbackCalls, 1)
  assert.equal(state.published, null)
  return {
    sizes,
    singleByte: true,
    bomLfCrlfNoTrailingNewline: true,
    chunkTypeRejected: true
  }
}

async function runInputErrors() {
  const validLine = JSON.stringify({id: 1, lang: 'zh', text: '中文'})
  const validLine2 = JSON.stringify({id: 2, lang: 'my', text: 'မြန်မာ'})
  const cases = [
    {name: 'invalid-json-line2', bytes: Buffer.from(validLine + '\n{"id":2'), code: 'INVALID_JSON', line: 2},
    {name: 'invalid-json-line3', bytes: Buffer.from(validLine + '\n' + validLine2 + '\n{"id":3'), code: 'INVALID_JSON', line: 3},
    {name: 'duplicate-key-line1', bytes: Buffer.from('{"id":1,"id":2,"lang":"zh","text":"a"}'), code: 'DUPLICATE_FIELD', line: 1},
    {name: 'escaped-duplicate-key-line1', bytes: Buffer.from('{"id":1,"lang":"zh","text":"a","te\\u0078t":"b"}'), code: 'DUPLICATE_FIELD', line: 1},
    {name: 'escaped-duplicate-key-line2', bytes: Buffer.from(validLine + '\n{"id":2,"lang":"zh","text":"a","\\u0069d":3}'), code: 'DUPLICATE_FIELD', line: 2},
    {name: 'required-line2', bytes: Buffer.from(validLine + '\n{"id":2,"lang":"zh"}'), code: 'REQUIRED', line: 2},
    {name: 'required-line3', bytes: Buffer.from(validLine + '\n' + validLine2 + '\n{"id":3,"lang":"zh"}'), code: 'REQUIRED', line: 3},
    {name: 'unknown-field-line2', bytes: Buffer.from(validLine + '\n{"id":2,"lang":"zh","text":"a","extra":1}'), code: 'UNKNOWN_FIELD', line: 2},
    {name: 'value-line2', bytes: Buffer.from(validLine + '\n{"id":"2","lang":"zh","text":"a"}'), code: 'VALUE', line: 2},
    {name: 'enum-line2', bytes: Buffer.from(validLine + '\n{"id":2,"lang":"fr","text":"a"}'), code: 'ENUM', line: 2},
    {name: 'length-line2', bytes: Buffer.from(validLine + '\n{"id":2,"lang":"zh","text":""}'), code: 'LENGTH', line: 2},
    {name: 'bad-utf8-line2', bytes: Buffer.concat([Buffer.from(validLine + '\n'), Buffer.from([0xff, 0x0a])]), code: 'ENCODING', line: 2},
    {name: 'truncated-multibyte-eof', bytes: Buffer.concat([Buffer.from('{"id":2,"lang":"zh","text":"'), Buffer.from([0xe4, 0xb8])]), code: 'ENCODING', line: 1},
    {name: 'blank-line2', bytes: Buffer.from(validLine + '\n\n' + validLine2), code: 'EMPTY_LINE', line: 2},
    {name: 'whitespace-line2', bytes: Buffer.from(validLine + '\n \t\r\n' + validLine2), code: 'EMPTY_LINE', line: 2},
    {name: 'leading-blank-line1', bytes: Buffer.from('\n' + validLine), code: 'EMPTY_LINE', line: 1},
    {name: 'bom-only-line1', bytes: Buffer.from([0xef, 0xbb, 0xbf]), code: 'EMPTY_LINE', line: 1},
    {name: 'bom-second-line', bytes: Buffer.concat([Buffer.from(validLine + '\n'), Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(validLine2)]), code: 'INVALID_JSON', line: 2}
  ]
  for (const item of cases) {
    const {sink, state} = memorySink()
    const source = bytesSource(item.bytes, `${item.name}.jsonl`)
    await expectError(importJsonl([item.bytes], {source, schema: SCHEMA, batchSize: 1}, sink), {code: item.code, line: item.line})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.published, null)
    assert.equal(state.reverted, true)
  }
  const splitBad = Buffer.concat([Buffer.from(validLine + '\n'), Buffer.from([0xff, 0xfe, 0x0a])])
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl(chunked(splitBad, 2), {source: bytesSource(splitBad), schema: SCHEMA, batchSize: 1}, sink), {code: 'ENCODING', line: 2})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  const truncated = Buffer.concat([Buffer.from('{"id":2,"lang":"zh","text":"'), Buffer.from([0xe4, 0xb8])])
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl(chunked(truncated, 1), {source: bytesSource(truncated), schema: SCHEMA, batchSize: 1}, sink), {code: 'ENCODING', line: 1})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  const empty = Buffer.alloc(0)
  const emptySource = bytesSource(empty, 'empty.jsonl')
  for (const input of [[], [new Uint8Array(0)], chunked(empty, 1)]) {
    const {sink, state} = memorySink()
    await expectError(importJsonl(input, {source: emptySource, schema: SCHEMA}, sink), {code: 'EMPTY_DATASET'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.published, null)
  }
  const names = new Set(cases.map(item => item.name))
  return {
    cases: cases.map(item => ({name: item.name, code: item.code, line: item.line})),
    emptyDataset: true,
    emptyAndBlankLines: true,
    badUtf8: true,
    badUtf8SplitChunks: true,
    truncatedMultibyte: true,
    truncatedMultibyteSingleByteChunks: true,
    invalidJson: true,
    duplicateKeys: true,
    escapedDuplicateKeys: true,
    schemaLineNumbers: {
      requiredLine2: names.has('required-line2'),
      requiredLine3: names.has('required-line3'),
      unknownFieldLine2: names.has('unknown-field-line2'),
      valueLine2: names.has('value-line2'),
      enumLine2: names.has('enum-line2'),
      lengthLine2: names.has('length-line2')
    }
  }
}

async function runLimitsAndSource() {
  const baseRows = [
    {id: 1, lang: 'zh', text: '中文'},
    {id: 2, lang: 'my', text: 'မြန်မာ'},
    {id: 3, lang: 'en', text: 'English'}
  ]
  const base = Buffer.from(baseRows.map(row => JSON.stringify(row)).join('\n'))
  const baseSource = bytesSource(base)
  const rejectedOptions = []
  async function rejectOption(label, options, code = 'LIMIT') {
    const {sink, state} = memorySink()
    await expectError(importJsonl([base], {source: baseSource, schema: SCHEMA, ...options}, sink), {code})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.published, null)
    rejectedOptions.push(label)
  }
  for (const [label, options] of [
    ['batchSize=0', {batchSize: 0}],
    ['batchSize=-1', {batchSize: -1}],
    ['batchSize=1.5', {batchSize: 1.5}],
    ['batchSize=4097', {batchSize: 4097}],
    ['maxRows=0', {maxRows: 0}],
    ['maxRows=-1', {maxRows: -1}],
    ['maxRows=1.5', {maxRows: 1.5}],
    ['maxLineBytes=0', {maxLineBytes: 0}],
    ['maxLineBytes=-1', {maxLineBytes: -1}],
    ['maxLineBytes=1.5', {maxLineBytes: 1.5}],
    ['maxLineBytes=4194305', {maxLineBytes: 4194305}],
    ['maxBytes=0', {maxBytes: 0}],
    ['maxBytes=-1', {maxBytes: -1}],
    ['maxBytes=1.5', {maxBytes: 1.5}]
  ]) {
    await rejectOption(label, options)
  }

  const defaultBatchRows = Array.from({length: 130}, (_, i) => JSON.stringify({id: i, lang: 'en', text: `row-${i}`})).join('\n')
  const defaultBatchBytes = Buffer.from(defaultBatchRows)
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([defaultBatchBytes], {source: bytesSource(defaultBatchBytes), schema: SCHEMA}, sink)
    assert.equal(receipt.rows, 130)
    assert.deepEqual(state.batchSizes, [128, 2])
  }
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([base], {source: baseSource, schema: SCHEMA, batchSize: 1}, sink)
    assert.equal(receipt.rows, 3)
    assert.deepEqual(state.batchSizes, [1, 1, 1])
  }
  const batchBoundaryRows = Array.from({length: 4097}, (_, i) => JSON.stringify({id: i, lang: 'en', text: `b-${i}`})).join('\n')
  const batchBoundaryBytes = Buffer.from(batchBoundaryRows)
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([batchBoundaryBytes], {source: bytesSource(batchBoundaryBytes), schema: SCHEMA, batchSize: 4096}, sink)
    assert.equal(receipt.rows, 4097)
    assert.deepEqual(state.batchSizes, [4096, 1])
  }
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([base], {source: baseSource, schema: SCHEMA, maxRows: 3}, sink)
    assert.equal(receipt.rows, 3)
    assert.equal(state.committed, true)
  }
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl([base], {source: baseSource, schema: SCHEMA, batchSize: 1, maxRows: 2}, sink), {code: 'LIMIT', line: 3})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.deepEqual(state.staged.map(item => item.line), [1, 2])
  }

  const oneLine = Buffer.from(JSON.stringify({id: 1, lang: 'en', text: 'x'}))
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([oneLine], {source: bytesSource(oneLine), schema: SCHEMA, maxLineBytes: oneLine.byteLength}, sink)
    assert.equal(receipt.rows, 1)
    assert.equal(state.committed, true)
  }
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl([oneLine], {source: bytesSource(oneLine), schema: SCHEMA, maxLineBytes: oneLine.byteLength - 1}, sink), {code: 'LIMIT', line: 1})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  const crlf = Buffer.concat([oneLine, Buffer.from('\r\n')])
  {
    const {sink} = memorySink()
    await expectError(importJsonl([crlf], {source: bytesSource(crlf), schema: SCHEMA, maxLineBytes: oneLine.byteLength}, sink), {code: 'LIMIT', line: 1})
  }
  {
    const {sink} = memorySink()
    const receipt = await importJsonl([crlf], {source: bytesSource(crlf), schema: SCHEMA, maxLineBytes: oneLine.byteLength + 1}, sink)
    assert.equal(receipt.rows, 1)
  }
  const bomLine = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), oneLine])
  {
    const {sink} = memorySink()
    await expectError(importJsonl([bomLine], {source: bytesSource(bomLine), schema: SCHEMA, maxLineBytes: oneLine.byteLength}, sink), {code: 'LIMIT', line: 1})
  }
  {
    const {sink} = memorySink()
    const receipt = await importJsonl([bomLine], {source: bytesSource(bomLine), schema: SCHEMA, maxLineBytes: bomLine.byteLength}, sink)
    assert.equal(receipt.rows, 1)
  }
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([base], {source: baseSource, schema: SCHEMA, maxLineBytes: 4194304}, sink)
    assert.equal(receipt.rows, 3)
    assert.equal(state.committed, true)
  }
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([base], {source: baseSource, schema: SCHEMA, maxBytes: base.byteLength}, sink)
    assert.equal(receipt.rows, 3)
    assert.equal(state.committed, true)
  }
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl([base], {source: baseSource, schema: SCHEMA, maxBytes: base.byteLength - 1}, sink), {code: 'LIMIT'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.published, null)
  }
  {
    const {sink, state} = memorySink()
    const shortSource = {...baseSource, bytes: 10}
    await expectError(importJsonl([base], {source: shortSource, schema: SCHEMA, maxBytes: 12}, sink), {code: 'LIMIT'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  {
    const {sink, state} = memorySink()
    const shortSource = {...baseSource, bytes: 10}
    await expectError(importJsonl(chunked(base, 5), {source: shortSource, schema: SCHEMA, maxBytes: 12}, sink), {code: 'LIMIT'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  {
    const {sink, state} = memorySink()
    const shortSource = {...baseSource, bytes: base.byteLength - 1}
    await expectError(importJsonl([base], {source: shortSource, schema: SCHEMA}, sink), {code: 'INTEGRITY'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  {
    const {sink, state} = memorySink()
    const longSource = {...baseSource, bytes: base.byteLength + 1}
    await expectError(importJsonl([base], {source: longSource, schema: SCHEMA}, sink), {code: 'INTEGRITY'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
  }
  {
    const {sink, state} = memorySink()
    const badShaSource = {...baseSource, sha256: '0'.repeat(64)}
    await expectError(importJsonl([base], {source: badShaSource, schema: SCHEMA, batchSize: 1}, sink), {code: 'INTEGRITY'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.deepEqual(state.staged.map(item => item.line), [1, 2, 3])
  }
  {
    const {sink, state} = memorySink()
    await expectError(importJsonl([base], {source: baseSource, schema: SCHEMA, extra: 1}, sink), {code: 'SHAPE'})
    assert.equal(state.commitCalls, 0)
    rejectedOptions.push('unknown-option')
  }

  const rejectedSources = []
  for (const [label, source] of [
    ['empty-path', {...baseSource, path: ''}],
    ['blank-path', {...baseSource, path: '   '}],
    ['non-string-path', {...baseSource, path: 1}],
    ['negative-bytes', {...baseSource, bytes: -1}],
    ['float-bytes', {...baseSource, bytes: 1.5}],
    ['string-bytes', {...baseSource, bytes: String(base.byteLength)}],
    ['uppercase-sha', {...baseSource, sha256: baseSource.sha256.toUpperCase()}],
    ['short-sha', {...baseSource, sha256: 'abc'}],
    ['nonhex-sha', {...baseSource, sha256: 'z'.repeat(64)}]
  ]) {
    const {sink, state} = memorySink()
    await expectError(importJsonl([base], {source, schema: SCHEMA}, sink), {code: 'SOURCE'})
    assert.equal(state.commitCalls, 0)
    assert.equal(state.published, null)
    rejectedSources.push(label)
  }

  const padLine = Buffer.from(JSON.stringify({id: 1, lang: 'en', text: 'x'}).padEnd(1048576, ' '))
  assert.equal(padLine.byteLength, 1048576)
  const earlyData = Buffer.concat([padLine, Buffer.from('\n'), padLine, Buffer.from('\n'), padLine, Buffer.from('\n'), padLine, Buffer.from('\n'), padLine])
  {
    const {sink, state} = memorySink()
    const receipt = await importJsonl([earlyData], {source: bytesSource(earlyData), schema: SCHEMA, batchSize: 128, maxLineBytes: 1048576}, sink)
    assert.equal(receipt.rows, 5)
    assert.deepEqual(state.batchSizes, [4, 1])
  }

  return {
    rejectedOptions,
    rejectedSources,
    defaultBatch128: [128, 2],
    batchSize1: [1, 1, 1],
    batchSize4096: [4096, 1],
    maxRowsExactAccepted: true,
    maxRowsOverRejected: {code: 'LIMIT', line: 3},
    maxLineBytesExactAccepted: true,
    maxLineBytesOverRejected: {code: 'LIMIT', line: 1},
    maxLineBytesCountsCrlf: true,
    maxLineBytesCountsBom: true,
    maxLineBytesHardCapAccepted: 4194304,
    maxBytesExactAccepted: true,
    maxBytesPrecheckRejected: true,
    maxBytesStreamingRejected: true,
    bytesSmallerRejected: {code: 'INTEGRITY'},
    bytesLargerRejected: {code: 'INTEGRITY'},
    shaMismatchRejected: {code: 'INTEGRITY', stagedBeforeRollback: 3},
    early4MiBFlush: [4, 1]
  }
}

async function runInterruption() {
  const base = Buffer.from([
    JSON.stringify({id: 1, lang: 'zh', text: '中文'}),
    JSON.stringify({id: 2, lang: 'my', text: 'မြန်မာ'}),
    JSON.stringify({id: 3, lang: 'en', text: 'English'})
  ].join('\n'))
  const source = bytesSource(base)

  const pre = memorySink()
  await expectError(importJsonl([base], {source, schema: SCHEMA, batchSize: 1}, pre.sink, AbortSignal.abort()), {code: 'CANCELLED'})
  assert.equal(pre.state.batches, 0)
  assert.equal(pre.state.commitCalls, 0)
  assert.equal(pre.state.rollbackCalls, 1)

  const ctl = new AbortController()
  async function* aborting() {
    yield base.subarray(0, 20)
    ctl.abort()
  }
  const mid = memorySink()
  await expectError(importJsonl(aborting(), {source, schema: SCHEMA, batchSize: 1}, mid.sink, ctl.signal), {code: 'CANCELLED'})
  assert.equal(mid.state.commitCalls, 0)
  assert.equal(mid.state.rollbackCalls, 1)
  assert.equal(mid.state.published, null)

  const commitCtl = new AbortController()
  const commitSink = memorySink({
    commit() {
      commitCtl.abort()
    }
  })
  const receipt = await importJsonl(chunked(base, 5), {source, schema: SCHEMA, batchSize: 1}, commitSink.sink, commitCtl.signal)
  assert.equal(receipt.rows, 3)
  assert.equal(commitSink.state.commitCalls, 1)
  assert.equal(commitSink.state.committed, true)
  assert.equal(commitSink.state.rollbackCalls, 0)
  assert.equal(commitCtl.signal.aborted, true)
  return {
    preAborted: true,
    midstreamAbort: true,
    commitReturnsReceiptWhenAbortedDuringCommit: true
  }
}

async function runSqliteFailureCases() {
  const baseRows = [
    {id: 1, lang: 'zh', text: '中文-မြန်မာ-English'},
    {id: 2, lang: 'my', text: 'မြန်မာ-中文-English'},
    {id: 3, lang: 'en', text: 'English-中文-မြန်မာ'},
    {id: 4, lang: 'zh', text: '中文-4-မြန်မာ-English-4'}
  ]
  const base = Buffer.from(baseRows.map(row => JSON.stringify(row)).join('\n'))
  const baseSource = bytesSource(base)

  const stageFailure = await sqliteCase('stage-failure', async api => {
    const store = join(api.dir, 'store')
    await mkdir(store)
    const path = 'fail.jsonl'
    const origin = join(store, path)
    await writeFile(origin, base)
    const endpoints = new Map([['disk', local(store)]])
    let readerChecks = 0
    const {sink, state} = sqliteSink(api, {
      importId: 'stage-fail',
      hooks: {
        stage(batch, current) {
          assert.equal(api.count(), 0)
          readerChecks++
          if (current.batches === 2) throw new Error('stage-fail')
        }
      }
    })
    await expectError(
      withTx(api, () => importJsonl(read(endpoints, {endpoint: 'disk', path}), {source: bytesSource(base, path), schema: SCHEMA, batchSize: 1}, sink)),
      {message: 'stage-fail'}
    )
    assert.equal(state.batches, 2)
    assert.equal(state.stagedRows, 2)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.reverted, true)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    assert.equal(api.db.isTransaction, false)
    const fresh = new DatabaseSync(api.dbFile, {readOnly: true})
    try {
      assert.equal(fresh.prepare('SELECT count(*) AS n FROM rows').get().n, 0)
    } finally {
      safeClose(fresh)
    }
    await unlink(origin)
    assert.equal(existsSync(origin), false)
    cleanupCounts.fileUnlinksAfterFailure++
    return {batches: state.batches, rollbackCalls: state.rollbackCalls, readerChecks, readerRows: 0, writerRows: 0, reopenedRows: 0, fileUnlinked: true}
  })

  const commitFailure = await sqliteCase('commit-failure', async api => {
    let readerChecks = 0
    const {sink, state} = sqliteSink(api, {
      importId: 'commit-fail',
      hooks: {
        stage() {
          assert.equal(api.count(), 0)
          readerChecks++
        },
        commit() {
          throw new Error('commit-fail')
        }
      }
    })
    await expectError(
      withTx(api, () => importJsonl(chunked(base, 7), {source: baseSource, schema: SCHEMA, batchSize: 1}, sink)),
      {message: 'commit-fail'}
    )
    assert.equal(state.batches, 4)
    assert.equal(state.commitCalls, 1)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.committed, false)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    assert.equal(api.db.isTransaction, false)
    const fresh = new DatabaseSync(api.dbFile, {readOnly: true})
    try {
      assert.equal(fresh.prepare('SELECT count(*) AS n FROM rows').get().n, 0)
    } finally {
      safeClose(fresh)
    }
    return {batches: state.batches, commitCalls: state.commitCalls, rollbackCalls: state.rollbackCalls, readerChecks, rowsAfterFailure: 0, reopenedRows: 0}
  })

  const rollbackFailure = await sqliteCase('rollback-failure', async api => {
    const {sink, state} = sqliteSink(api, {
      importId: 'rollback-fail',
      hooks: {
        stage(batch, current) {
          assert.equal(api.count(), 0)
          if (current.batches === 2) throw new Error('stage-boom')
        },
        rollback() {
          throw new Error('rollback-boom')
        }
      }
    })
    api.db.exec('BEGIN IMMEDIATE')
    let error
    try {
      await importJsonl([base], {source: baseSource, schema: SCHEMA, batchSize: 1}, sink)
    } catch (caught) {
      error = caught
    }
    assert.ok(error instanceof AggregateError)
    assert.equal(error.message, 'ROLLBACK_FAILED')
    assert.equal(error.errors.length, 2)
    assert.equal(error.errors[0].message, 'stage-boom')
    assert.equal(error.errors[1].message, 'rollback-boom')
    assert.equal(state.batches, 2)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(api.db.isTransaction, true)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 2)
    api.db.exec('ROLLBACK')
    assert.equal(api.db.isTransaction, false)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    return {
      aggregateError: true,
      errors: error.errors.map(item => item.message),
      rollbackCalls: state.rollbackCalls,
      hostRollbackRequired: true,
      uncommittedVisible: 0,
      rowsAfterHostRollback: 0
    }
  })

  const producerInterruption = await sqliteCase('interrupt', async api => {
    const line1 = Buffer.from(JSON.stringify({id: 1, lang: 'zh', text: '中文'}) + '\n')
    const {sink, state} = sqliteSink(api, {importId: 'interrupt'})
    async function* producer() {
      yield line1
      throw new Error('producer-boom')
    }
    await expectError(
      withTx(api, () => importJsonl(producer(), {source: bytesSource(line1), schema: SCHEMA, batchSize: 1}, sink)),
      {message: 'producer-boom'}
    )
    assert.equal(state.batches, 1)
    assert.equal(state.stagedRows, 1)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.reverted, true)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    assert.equal(api.db.isTransaction, false)
    return {batches: state.batches, stagedBeforeFailure: 1, rollbackCalls: state.rollbackCalls, rowsAfterFailure: 0}
  })

  const stalledNextCancellation = await sqliteCase('stalled-next', async api => {
    const line1 = Buffer.from(JSON.stringify({id: 1, lang: 'zh', text: '中文'}) + '\n')
    const ctl = new AbortController()
    let nextCalls = 0
    let closed = false
    let notify
    let resolveClosed
    const stalledReady = new Promise(resolve => {
      notify = resolve
    })
    const closedPromise = new Promise(resolve => {
      resolveClosed = resolve
    })
    const stalled = {
      [Symbol.asyncIterator]() {
        return this
      },
      next() {
        nextCalls++
        if (nextCalls === 1) return Promise.resolve({value: line1, done: false})
        notify()
        return new Promise(() => {})
      },
      return() {
        closed = true
        resolveClosed(true)
        return {done: true, value: undefined}
      }
    }
    const {sink, state} = sqliteSink(api, {importId: 'stalled'})
    api.db.exec('BEGIN IMMEDIATE')
    const pending = importJsonl(stalled, {source: bytesSource(line1), schema: SCHEMA, batchSize: 1}, sink, ctl.signal)
    try {
      await withTimeout(stalledReady, 1000, 'stalled source did not reach pending next')
      assert.equal(state.batches, 1)
      assert.equal(api.count(), 0)
      assert.equal(api.writerCount(), 1)
      ctl.abort()
      await withTimeout(expectError(pending, {code: 'CANCELLED'}), 1000, 'cancel did not settle')
      await withTimeout(closedPromise, 1000, 'stalled iterator was not cleaned up')
    } finally {
      if (api.db.isOpen && api.db.isTransaction) api.db.exec('ROLLBACK')
    }
    assert.equal(closed, true)
    assert.equal(nextCalls, 2)
    assert.equal(state.batches, 1)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.reverted, true)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    assert.equal(api.db.isTransaction, false)
    return {stalledNext: true, returnCalled: true, rollbackCalls: state.rollbackCalls, batchedBeforeCancel: 1, rowsAfterRollback: 0}
  })

  return {stageFailure, commitFailure, rollbackFailure, producerInterruption, stalledNextCancellation}
}

async function runSameLengthTamper() {
  return await sqliteCase('same-length-tamper', async api => {
    const store = join(api.dir, 'store')
    await mkdir(store)
    const path = 'tamper.jsonl'
    const origin = join(store, path)
    const rows = [
      {id: 1, lang: 'zh', text: '中文样本-မြန်မာ-English'},
      {id: 2, lang: 'my', text: 'မြန်မာနမူနာ-中文-English'},
      {id: 3, lang: 'en', text: 'English-中文-မြန်မာ'}
    ]
    const original = Buffer.from(rows.map(row => JSON.stringify(row)).join('\n'))
    await writeFile(origin, original)
    const host = {endpoint: 'disk', endpoints: new Map([['disk', local(store)]])}
    const header = {
      schema: 'domain-artifact/v2',
      direction: 'outbox',
      packageId: 'tamper',
      peer: 'app',
      handoffId: 'h',
      scope: {projectId: 'demo', versionId: '1'},
      source: {kind: 'dataset', id: 'tamper', version: '1'}
    }
    const {ref, manifest} = await createArtifact(host, {header, files: [{path, kind: 'dataset'}]})
    const resolved = await resolveArtifact({...host, lookup: () => manifest}, ref)
    const source = resolved.manifest.files.find(file => file.path === path)
    assert.ok(source)
    assert.equal(source.path, path)
    assert.equal(source.bytes, original.byteLength)
    assert.equal(source.sha256, sha256(original))
    const tamperedText = original.toString('utf8').replace('English', 'Englizh')
    assert.notEqual(tamperedText, original.toString('utf8'))
    const tampered = Buffer.from(tamperedText, 'utf8')
    assert.equal(tampered.byteLength, original.byteLength, 'same-length tamper must keep bytes')
    assert.notEqual(sha256(tampered), source.sha256, 'tampered sha must differ')
    await writeFile(origin, tampered)
    const {sink, state} = sqliteSink(api, {importId: 'tamper'})
    await expectError(
      withTx(api, () => importJsonl(read(host.endpoints, {endpoint: 'disk', path}), {source, schema: SCHEMA, batchSize: 1}, sink)),
      {code: 'INTEGRITY'}
    )
    assert.equal(state.batches, 3)
    assert.equal(state.stagedRows, 3)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    assert.equal(state.reverted, true)
    assert.equal(api.count(), 0)
    assert.equal(api.writerCount(), 0)
    assert.equal(api.db.isTransaction, false)
    const fresh = new DatabaseSync(api.dbFile, {readOnly: true})
    try {
      assert.equal(fresh.prepare('SELECT count(*) AS n FROM rows').get().n, 0)
    } finally {
      safeClose(fresh)
    }
    await unlink(origin)
    assert.equal(existsSync(origin), false)
    cleanupCounts.fileUnlinksAfterFailure++
    return {
      sameLength: true,
      bytes: original.byteLength,
      shaChanged: true,
      stagedBeforeRollback: state.stagedRows,
      batches: state.batches,
      commitCalls: state.commitCalls,
      rollbackCalls: state.rollbackCalls,
      reopenedRows: 0,
      fileUnlinked: true
    }
  })
}

async function runDuplicates() {
  return await sqliteCase('duplicates', async api => {
    const dupRow = {id: 7, lang: 'zh', text: '重复样本-မြန်မာ-English'}
    const other = {id: 8, lang: 'en', text: 'unique-中文-မြန်မာ'}
    const bytes = Buffer.from([dupRow, dupRow, other].map(row => JSON.stringify(row)).join('\n'))
    const source = bytesSource(bytes, 'duplicates.jsonl')
    const receipts = []
    for (let run = 0; run < 2; run++) {
      const {sink, state} = sqliteSink(api, {importId: 'dup'})
      const receipt = await withTx(api, () => importJsonl([bytes], {source, schema: SCHEMA, batchSize: 2}, sink))
      assert.equal(receipt.rows, 3)
      assert.equal(state.batches, 2)
      assert.equal(state.stagedRows, 3)
      receipts.push({...receipt})
    }
    assert.deepEqual(receipts[0], receipts[1])
    assert.equal(api.count('dup'), 6)
    const rows = api.reader.prepare('SELECT line,id,lang,text FROM rows WHERE import_id=? ORDER BY seq').all('dup')
    assert.equal(rows.length, 6)
    const expected = [dupRow, dupRow, other, dupRow, dupRow, other]
    const expectedLines = [1, 2, 3, 1, 2, 3]
    for (let i = 0; i < 6; i++) {
      assert.equal(rows[i].line, expectedLines[i])
      assert.equal(rows[i].id, expected[i].id)
      assert.equal(rows[i].lang, expected[i].lang)
      assert.equal(rows[i].text, expected[i].text)
    }
    return {
      imports: 2,
      rowsPerImport: 3,
      totalRows: 6,
      duplicateSamplesPreserved: true,
      identicalReceipts: true,
      order: rows.map(row => ({line: row.line, id: row.id}))
    }
  })
}

async function runDiskEdges() {
  const ioRoot = join(workDir, 'io-edges')
  await mkdir(ioRoot, {recursive: true})
  const endpoints = new Map([['disk', local(ioRoot)]])
  async function withDiskFile(name, bytes, fn) {
    const file = join(ioRoot, name)
    await writeFile(file, bytes)
    let ok = true
    try {
      return await fn(file)
    } catch (error) {
      ok = false
      throw error
    } finally {
      await unlink(file)
      assert.equal(existsSync(file), false, `file handle cleanup failed: ${name}`)
      if (ok) cleanupCounts.fileUnlinksAfterSuccess++
      else cleanupCounts.fileUnlinksAfterFailure++
    }
  }
  const mixed = await withDiskFile('mixed.jsonl', FIXTURE_BYTES, async () => {
    const source = bytesSource(FIXTURE_BYTES, 'mixed.jsonl')
    const {sink, state} = memorySink()
    const receipt = await importJsonl(read(endpoints, {endpoint: 'disk', path: 'mixed.jsonl'}), {source, schema: SCHEMA, batchSize: 2}, sink)
    assert.equal(receipt.rows, 3)
    assert.equal(receipt.bytes, FIXTURE_BYTES.byteLength)
    assert.equal(receipt.sha256, source.sha256)
    assert.deepEqual(state.published.map(item => item.value), FIXTURE_VALUES)
    return {rows: receipt.rows, bytes: receipt.bytes, sha256Matches: true}
  })
  const emptyFile = await withDiskFile('empty.jsonl', Buffer.alloc(0), async () => {
    const {sink, state} = memorySink()
    await expectError(
      importJsonl(read(endpoints, {endpoint: 'disk', path: 'empty.jsonl'}), {source: bytesSource(Buffer.alloc(0), 'empty.jsonl'), schema: SCHEMA}, sink),
      {code: 'EMPTY_DATASET'}
    )
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    return {code: 'EMPTY_DATASET', unlinked: true}
  })
  const validLine = JSON.stringify({id: 1, lang: 'zh', text: '中文'})
  const tail = Array.from({length: 3000}, (_, i) => JSON.stringify({id: i + 2, lang: 'en', text: `tail-${i}-English`})).join('\n')
  const badBytes = Buffer.concat([Buffer.from(validLine + '\n{"broken":\n'), Buffer.from(tail)])
  assert.ok(badBytes.byteLength > 65536)
  const earlyAbort = await withDiskFile('bad.jsonl', badBytes, async () => {
    const source = bytesSource(badBytes, 'bad.jsonl')
    const {sink, state} = memorySink()
    await expectError(
      importJsonl(read(endpoints, {endpoint: 'disk', path: 'bad.jsonl'}), {source, schema: SCHEMA, batchSize: 1}, sink),
      {code: 'INVALID_JSON', line: 2}
    )
    assert.equal(state.batches, 1)
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    return {fileBytes: badBytes.byteLength, code: 'INVALID_JSON', line: 2, unlinkedAfterAbort: true}
  })
  const bomOnly = await withDiskFile('bom-only.jsonl', Buffer.from([0xef, 0xbb, 0xbf]), async () => {
    const {sink, state} = memorySink()
    await expectError(
      importJsonl(read(endpoints, {endpoint: 'disk', path: 'bom-only.jsonl'}), {source: bytesSource(Buffer.from([0xef, 0xbb, 0xbf]), 'bom-only.jsonl'), schema: SCHEMA}, sink),
      {code: 'EMPTY_LINE', line: 1}
    )
    assert.equal(state.commitCalls, 0)
    assert.equal(state.rollbackCalls, 1)
    return {code: 'EMPTY_LINE', line: 1, unlinked: true}
  })
  return {mixed, emptyFile, earlyAbort, bomOnly, allFilesUnlinked: true}
}

async function runSuite() {
  const stress = await runMainStress()
  assert.equal(existsSync(join(workDir, 'cases', 'stress')), false)
  const chunks = await runChunkMatrix()
  const input = await runInputErrors()
  const limits = await runLimitsAndSource()
  const interruption = await runInterruption()
  const failures = await runSqliteFailureCases()
  const tamper = await runSameLengthTamper()
  const duplicates = await runDuplicates()
  const disk = await runDiskEdges()
  assert.equal(cleanupCounts.sqliteCases, cleanupCounts.sqliteDirsRemoved)

  const readStats = stress.readStats
  const writeStats = stress.writeStats
  const memory = stress.memory
  const chunkInstrumentation = {
    source: 'File.read() over createReadStream on Windows disk',
    read: {
      chunks: readStats.chunks,
      totalBytes: readStats.totalBytes,
      maxChunkBytes: readStats.maxChunkBytes,
      minChunkBytes: readStats.minChunkBytes,
      averageChunkBytes: Number((readStats.totalBytes / readStats.chunks).toFixed(2)),
      maxChunkFractionOfFile: Number((readStats.maxChunkBytes / stress.bytes).toFixed(6)),
      wholeFileBuffered: readStats.maxChunkBytes >= stress.bytes
    },
    write: {
      writes: writeStats.writes,
      maxWriteBytes: writeStats.maxWriteBytes,
      targetBytes: writeStats.targetBytes,
      wholeFileJoined: writeStats.maxWriteBytes >= stress.bytes
    }
  }
  const handleCleanup = {
    sqliteCases: cleanupCounts.sqliteCases,
    sqliteDirsRemoved: cleanupCounts.sqliteDirsRemoved,
    fileUnlinksAfterSuccess: cleanupCounts.fileUnlinksAfterSuccess,
    fileUnlinksAfterFailure: cleanupCounts.fileUnlinksAfterFailure,
    stressCaseRemoved: true,
    allRemoved: cleanupCounts.sqliteCases === cleanupCounts.sqliteDirsRemoved
  }
  return {
    ok: true,
    node: process.version,
    platform: process.platform,
    sqliteVersion: process.versions.sqlite,
    gcExposed: typeof global.gc === 'function',
    bytes: stress.bytes,
    rows: stress.rows,
    batches: stress.batches,
    ms: stress.ms,
    rowsPerSecond: stress.rowsPerSecond,
    maxChunkBytes: stress.maxChunkBytes,
    rssPeakBytes: memory.rssPeakBytes,
    rssPeakMiB: Number((memory.rssPeakBytes / 1048576).toFixed(2)),
    gcRetainedDeltaBytes: memory.gcRetainedHeapBytes,
    chunkInstrumentation,
    stress: {
      receipt: stress.receipt,
      batchSize: 1000,
      batches: stress.batches,
      ms: stress.ms,
      rowsPerSecond: stress.rowsPerSecond,
      maxChunkBytes: stress.maxChunkBytes,
      rssPeakBytes: memory.rssPeakBytes,
      memory,
      sqlite: stress.sqlite
    },
    coverage: {
      chunkSizes: chunks.sizes,
      singleByte: chunks.singleByte,
      bomLfCrlfNoTrailingNewline: chunks.bomLfCrlfNoTrailingNewline,
      chunkTypeRejected: chunks.chunkTypeRejected,
      emptyDataset: input.emptyDataset,
      emptyAndBlankLines: input.emptyAndBlankLines,
      badUtf8: input.badUtf8,
      badUtf8SplitChunks: input.badUtf8SplitChunks,
      truncatedMultibyte: input.truncatedMultibyte,
      truncatedMultibyteSingleByteChunks: input.truncatedMultibyteSingleByteChunks,
      invalidJson: input.invalidJson,
      duplicateKeys: input.duplicateKeys,
      escapedDuplicateKeys: input.escapedDuplicateKeys,
      schemaLineNumbers: input.schemaLineNumbers,
      inputCases: input.cases,
      sourceProvenance: {
        artifactV2Resolved: true,
        receiptPath: stress.receipt.path,
        receiptBytes: stress.receipt.bytes,
        receiptSha256: stress.receipt.sha256,
        receiptPathMatches: stress.receipt.path === 'stress.jsonl',
        receiptBytesMatch: stress.receipt.bytes === stress.bytes,
        invalidSourcesRejected: limits.rejectedSources,
        bytesMismatchRejected: true,
        shaMismatchRejected: true
      },
      limits,
      interruption: {...interruption, ...failures.producerInterruption, ...failures.stalledNextCancellation},
      sqliteFailures: {
        stageFailure: failures.stageFailure,
        commitFailure: failures.commitFailure,
        rollbackFailure: failures.rollbackFailure
      },
      sameLengthTamper: tamper,
      duplicateImportAndSamples: duplicates,
      fileIoEdges: disk,
      handleCleanup
    },
    cleanup: {
      ...cleanupCounts,
      stressCaseRemoved: true
    }
  }
}

async function main() {
  const rootInfo = await prepareWorkRoot()
  workDir = rootInfo.workDir
  let summary
  let failure
  let cleanupInfo
  let cleanupError
  try {
    summary = await runSuite()
  } catch (error) {
    failure = error
  } finally {
    try {
      cleanupInfo = await removeWorkRoot(rootInfo)
    } catch (error) {
      cleanupError = error
    }
  }
  if (failure && cleanupError) throw new AggregateError([failure, cleanupError], 'CLEANUP_FAILED')
  if (failure) throw failure
  if (cleanupError) throw cleanupError
  summary.cleanup = {...summary.cleanup, ...cleanupInfo}
  console.log(JSON.stringify(summary))
}

await main()
