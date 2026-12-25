import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {
  exchange,
  reduceExchange,
  EXCHANGE_STATES,
  EXCHANGE_EVENT_TYPES,
  EXCHANGE_ERRORS
} from '../packages/exchange/exchange.mjs'
import {buildManifest, verifyManifest} from '../packages/exchange/manifest.mjs'
import {executeRclone} from '../packages/exchange/rclone.mjs'

const sha256Hex = data => createHash('sha256').update(data).digest('hex')

const makeIdentity = (overrides = {}) => ({
  tenant: 'tenant-1',
  principal: 'principal-1',
  scope: {projectId: 'proj-1', versionId: 'ver-1', repoId: 'repo-1', ref: 'feature/a'},
  mappingVersion: 'map-1',
  direction: 'outbox',
  peer: 'gemini',
  packageId: 'pkg-001',
  ...overrides
})

const PAYLOADS = [
  {path: 'a.txt', text: 'alpha'},
  {path: '中 文.txt', text: '中文内容 bytes'},
  {path: 'sub/b.bin', text: 'binary-ish'}
]

const makePackage = (payloads = PAYLOADS, idOverride = {}) => {
  const identity = makeIdentity(idOverride)
  const header = {
    schema: 'agent-exchange/v1',
    packageId: identity.packageId,
    direction: identity.direction,
    peer: identity.peer,
    handoffId: 'h-001',
    replyTo: null,
    scope: identity.scope,
    source: {
      repository: 'example/demo',
      commit: '1'.repeat(40),
      tree: '2'.repeat(40)
    }
  }
  const built = buildManifest({
    header,
    files: payloads.map(p => ({path: p.path, kind: 'text', data: p.text}))
  })
  const files = built.manifest.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256}))
  return {identity, built, files, manifestSha256: built.manifestSha256}
}

const clone = v => structuredClone(v)
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

const throwsCode = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, `expected ${code}, got ${error.code ?? error.message}`)
  assert.equal(error.message, EXCHANGE_ERRORS[code].message, 'message must be static catalog text')
  assert.equal(typeof error.retryable, 'boolean')
  assert.equal(typeof error.next, 'string')
  return true
})

const call = (state, event, extra = {}) => exchange({
  state,
  event,
  identity: extra.identity,
  ...(extra.attempt !== undefined ? {attempt: extra.attempt} : {})
})

// Asserts uniform reducer output invariants and returns result.
const checkStep = res => {
  assert.ok(res && typeof res === 'object')
  assert.deepEqual(res.newState, res.nextState)
  assert.equal(res.status, res.nextState.status)
  assert.ok(Array.isArray(res.effects))
  assert.ok(res.effects.length <= 1, `single-step reducer must emit at most one effect, got ${res.effects.length}`)
  if (res.effects.length === 1) {
    assert.deepEqual(res.effect, res.effects[0])
    assert.equal(typeof res.effect.type, 'string')
    assert.equal(typeof res.effect.idempotencyKey, 'string')
  } else {
    assert.equal(res.effect, null)
  }
  assert.equal(typeof res.retryable, 'boolean')
  assert.equal(typeof res.reason, 'string')
  assert.doesNotThrow(() => JSON.stringify(res))
  return res
}

const drive = (initialState, events, identity, extra = {}) => {
  let state = initialState
  const trace = []
  const effects = []
  for (const event of events) {
    const res = checkStep(exchange({state, event, identity, ...extra}))
    trace.push({event: event.type, from: state.status ?? state, to: res.nextState.status, reason: res.reason, effect: res.effect?.type ?? null})
    if (res.effect) effects.push(res.effect)
    state = res.nextState
  }
  return {state, trace, effects}
}

const inboxIdentity = makeIdentity({direction: 'inbox'})
const outIdentity = makeIdentity({direction: 'outbox'})

test('API surface, pure module imports, constants and state/event catalogs', async () => {
  assert.equal(typeof exchange, 'function')
  assert.equal(exchange.name, 'exchange')
  assert.equal(typeof reduceExchange, 'function')
  assert.deepEqual(reduceExchange({state: 'DRAFT', event: {type: 'approve'}, identity: outIdentity}),
    exchange({state: 'DRAFT', event: {type: 'approve'}, identity: outIdentity}))
  for (const s of ['DRAFT','APPROVED','UPLOADING','VERIFYING','READY','WAITING_REPLY','DISCOVERED','STAGED','CHECKED','PREVIEWED','APPLIED',
    'PARTIAL','RETRYABLE','CONFLICT','REJECTED','UNKNOWN_REMOTE','CANCELLED']) {
    assert.ok(EXCHANGE_STATES.includes(s), s)
  }
  assert.ok(Object.isFrozen(EXCHANGE_STATES) && Object.isFrozen(EXCHANGE_EVENT_TYPES) && Object.isFrozen(EXCHANGE_ERRORS))
  const {readFileSync} = await import('node:fs')
  const src = readFileSync(new URL('../packages/exchange/exchange.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /from ['"]node:(fs|child_process|http|https|net|tls|dgram)['"]/)
  assert.doesNotMatch(src, /Date\.now|Math\.random/)
})

test('outbox happy chain DRAFT→APPROVED→UPLOADING→VERIFYING→READY→WAITING_REPLY with READY written last', () => {
  const pkg = makePackage()
  let state = {status: 'DRAFT', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const visited = [state.status]
  const effectTypes = []

  const run = event => {
    const res = checkStep(exchange({state, event, identity: outIdentity}))
    state = res.nextState
    visited.push(state.status)
    if (res.effect) effectTypes.push(res.effect.type)
    return res
  }

  run({type: 'approve', requestId: 'req-approve'})
  run({type: 'start-upload', requestId: 'req-start-up'})
  run({type: 'uploaded', requestId: 'req-up-done'})
  // Finish with full real E02 verified report.
  const remoteFiles = pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256, data: PAYLOADS.find(p => p.path === f.path).text}))
  const report = verifyManifest({manifest: pkg.built.json, files: remoteFiles})
  assert.equal(report.verified, true)
  const rReady = run({type: 'readback-verified', requestId: 'req-rb2', report, manifestSha256: pkg.manifestSha256})
  assert.equal(rReady.nextState.status, 'READY')
  assert.equal(rReady.effect.type, 'write-ready')
  assert.equal(rReady.effect.control, 'READY.json')
  assert.equal(rReady.effect.manifestSha256, pkg.manifestSha256)
  assert.equal(rReady.effect.packageId, 'pkg-001')

  const rWrote = run({type: 'ready-written', requestId: 'req-rw'})
  assert.equal(rWrote.effect.type, 'readback-ready')
  const rDone = run({type: 'ready-verified', requestId: 'req-rv', manifestSha256: pkg.manifestSha256, packageId: 'pkg-001'})
  assert.equal(rDone.nextState.status, 'WAITING_REPLY')
  assert.equal(rDone.effect, null)
  assert.equal(rDone.nextState.committedReceipt.manifestSha256, pkg.manifestSha256)
  assert.equal(rDone.nextState.committedReceipt.status, 'WAITING_REPLY')

  const compact = visited.filter((s, i) => i === 0 || visited[i - 1] !== s)
  assert.deepEqual(compact, ['DRAFT', 'APPROVED', 'UPLOADING', 'VERIFYING', 'READY', 'WAITING_REPLY'])
  assert.deepEqual(effectTypes, ['upload', 'readback-verify', 'write-ready', 'readback-ready'])
  assert.ok(effectTypes.indexOf('write-ready') > effectTypes.lastIndexOf('readback-verify'))
})

test('partial readback before READY resumes UPLOADING with only missing items and still writes READY last', () => {
  const pkg = makePackage()
  let state = {status: 'VERIFYING', pending: 'readback-verify', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const r1 = exchange({
    state,
    event: {type: 'readback-verified', requestId: 'p-rb1', report: {verified: false, missing: ['a.txt'], mismatch: []}},
    identity: outIdentity
  })
  assert.equal(r1.nextState.status, 'UPLOADING')
  assert.equal(r1.nextState.partial, true)
  assert.deepEqual(r1.nextState.missing, ['a.txt'])
  assert.equal(r1.effect.type, 'upload')
  assert.equal(r1.effect.items.length, 1)
  assert.equal(r1.effect.items[0].path, 'a.txt')
  assert.ok(!r1.effects.some(e => e.type === 'write-ready'))
})

test('READY.json is never emitted by upload and readback failure before READY never writes READY', () => {
  const pkg = makePackage()
  const {effects} = drive(
    {status: 'APPROVED', files: pkg.files, manifestSha256: pkg.manifestSha256},
    [{type: 'start-upload'}, {type: 'uploaded'}, {
      type: 'readback-verified',
      report: {verified: false, missing: [], unexpected: [], mismatch: [{path: 'a.txt', expectedBytes: 5, actualBytes: 5}]}
    }],
    outIdentity
  )
  assert.ok(effects.some(e => e.type === 'upload'))
  assert.ok(effects.every(e => e.type !== 'write-ready'))
  for (const up of effects.filter(e => e.type === 'upload')) {
    assert.equal(up.writeReady, false)
    assert.ok(!up.items.some(i => (typeof i === 'string' ? i : i.path) === 'READY.json'))
  }
  // Hash mismatch on readback -> CONFLICT (immutable, never overwrite), retryable false.
  const res = drive(
    {status: 'VERIFYING', files: pkg.files, manifestSha256: pkg.manifestSha256},
    [{type: 'readback-verified', report: {verified: false, mismatch: [{path: 'a.txt'}], missing: []}}],
    outIdentity
  )
  assert.equal(res.state.status, 'CONFLICT')
  assert.equal(res.state.retryable, false)
  assert.deepEqual(res.effects, [])
})

test('inbox happy chain DISCOVERED→STAGED→CHECKED→PREVIEWED→APPLIED stages privately then verifies then applies', () => {
  const pkg = makePackage(PAYLOADS, {packageId: 'pkg-in-1'})
  const id = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  let state = {status: 'DISCOVERED', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const visited = [state.status]
  const effectTypes = []
  const run = event => {
    const res = checkStep(exchange({state, event, identity: id}))
    state = res.nextState
    visited.push(state.status)
    if (res.effect) effectTypes.push(res.effect.type)
    return res
  }

  const rStage = run({type: 'stage', requestId: 'in-s1'})
  assert.equal(rStage.effect.type, 'download')
  assert.equal(rStage.effect.target, 'private-staging')
  assert.equal(rStage.effect.privateStaging, true)
  assert.equal(typeof rStage.effect.stagingId, 'string')
  const firstStaging = rStage.effect.stagingId

  run({type: 'downloaded', requestId: 'in-d1'})
  assert.equal(state.status, 'STAGED')
  assert.equal(effectTypes.at(-1), 'verify-staged')

  const filesWithData = pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256, data: PAYLOADS.find(p => p.path === f.path).text}))
  const report = verifyManifest({manifest: pkg.built.json, files: filesWithData})
  const rChecked = run({type: 'verified', requestId: 'in-v1', report, manifestSha256: pkg.manifestSha256, ready: {present: true, manifestSha256: pkg.manifestSha256}})
  assert.equal(rChecked.nextState.status, 'CHECKED')
  assert.equal(rChecked.effect.type, 'preview')
  assert.equal(rChecked.effect.maxTextBytes, 65536)

  run({type: 'previewed', requestId: 'in-p1', manifestSha256: pkg.manifestSha256})
  assert.equal(state.status, 'PREVIEWED')

  const unapproved = run({type: 'apply', requestId: 'in-a0'})
  assert.equal(unapproved.nextState.status, 'PREVIEWED')
  assert.equal(unapproved.effect, null)
  assert.equal(unapproved.reason, 'APPLY_REQUIRES_APPROVAL')

  const applying = run({type: 'apply', requestId: 'in-a1', approved: true})
  assert.equal(applying.effect.type, 'apply-staged')
  assert.equal(applying.effect.stagingId, firstStaging)
  assert.equal(applying.effect.dedupeKey, applying.nextState.idempotencyKey)

  const applied = run({type: 'applied', requestId: 'in-a2'})
  assert.equal(applied.nextState.status, 'APPLIED')
  assert.equal(applied.effect, null)
  assert.ok(applied.nextState.committedReceipt)
  assert.ok(applied.nextState.ledger.some(e => e.idempotencyKey === applied.nextState.idempotencyKey))

  const compact = visited.filter((s, i) => i === 0 || visited[i - 1] !== s)
  assert.deepEqual(compact, ['DISCOVERED', 'STAGED', 'CHECKED', 'PREVIEWED', 'APPLIED'])
  assert.deepEqual(effectTypes, ['download', 'verify-staged', 'preview', 'apply-staged'])
})

test('missing READY on inbox stops at PARTIAL, never becomes loose file, and retries probe first', () => {
  const pkg = makePackage(PAYLOADS, {packageId: 'pkg-in-partial'})
  const id = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  const init = {status: 'DISCOVERED', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const {state: staged} = drive(init, [{type: 'stage'}, {type: 'downloaded'}], id)
  assert.equal(staged.status, 'STAGED')

  const partial = checkStep(exchange({
    state: staged,
    event: {type: 'verified', report: {verified: false, missing: ['a.txt']}, ready: {present: false}},
    identity: id
  }))
  assert.equal(partial.nextState.status, 'PARTIAL')
  assert.equal(partial.retryable, true)
  assert.equal(partial.reason, 'MISSING_READY_PARTIAL')
  assert.equal(partial.effect, null)

  // Cannot apply or auto-treat as loose item from PARTIAL.
  const tryApply = checkStep(exchange({state: partial.nextState, event: {type: 'apply', approved: true}, identity: id}))
  assert.equal(tryApply.nextState.status, 'PARTIAL')
  assert.equal(tryApply.effect, null)

  const retry = checkStep(exchange({state: partial.nextState, event: {type: 'retry'}, identity: id}))
  assert.equal(retry.effect.type, 'inspect-remote', 'retry from missing-READY PARTIAL checks remote readiness first')

  const stillPartial = checkStep(exchange({
    state: retry.nextState,
    event: {type: 'remote-inspected', items: pkg.files.map(f => ({path: f.path, sha256: f.sha256})), manifestSha256: pkg.manifestSha256, ready: {present: false}},
    identity: id
  }))
  assert.equal(stillPartial.nextState.status, 'PARTIAL')

  const nowReady = checkStep(exchange({
    state: stillPartial.nextState,
    event: {type: 'remote-inspected', items: pkg.files.map(f => ({path: f.path, sha256: f.sha256})), manifestSha256: pkg.manifestSha256, ready: {present: true, manifestSha256: pkg.manifestSha256}},
    identity: id
  }))
  assert.equal(nowReady.effect.type, 'download')
  assert.equal(nowReady.effect.target, 'private-staging')
})

// In-memory fake remote executor that enforces copyto --immutable semantics and tracks writes.
const makeFakeRemote = pkg => {
  const files = new Map() // path -> Buffer (payload paths + 'manifest.json' + 'READY.json')
  const stats = {uploadFileWrites: 0, reuploadSameFileAttempts: 0, writeReadyCount: 0, readbackCount: 0, inspectCount: 0}
  const execute = effect => {
    if (effect.type === 'upload') {
      for (const item of effect.items) {
        const path = item.path
        const source = PAYLOADS.find(p => p.path === path)?.text
        const buf = Buffer.from(source)
        if (files.has(path)) stats.reuploadSameFileAttempts++
        else {
          files.set(path, buf)
          stats.uploadFileWrites++
        }
      }
      if (effect.includeManifest) {
        if (!files.has('manifest.json')) files.set('manifest.json', Buffer.from(pkg.built.json, 'utf8'))
      }
      return {done: 'uploaded'}
    }
    if (effect.type === 'readback-verify') {
      stats.readbackCount++
      const remotePayload = []
      for (const f of pkg.files) {
        if (files.has(f.path)) {
          const buf = files.get(f.path)
          remotePayload.push({path: f.path, bytes: buf.byteLength, sha256: sha256Hex(buf), data: buf})
        }
      }
      const manifestBuf = files.get('manifest.json')
      const report = verifyManifest({
        manifest: manifestBuf ?? '',
        files: remotePayload
      })
      return {done: 'readback-verified', report}
    }
    if (effect.type === 'write-ready') {
      // Host-side safety invariant: READY may only be written when all payloads and manifest verify.
      const manifestBuf = files.get('manifest.json')
      assert.ok(manifestBuf, 'manifest must exist remotely before READY')
      const remotePayload = pkg.files.filter(f => files.has(f.path)).map(f => {
        const buf = files.get(f.path)
        return {path: f.path, bytes: buf.byteLength, sha256: sha256Hex(buf), data: buf}
      })
      const check = verifyManifest({manifest: manifestBuf, files: remotePayload})
      assert.equal(check.verified, true, 'refuse to write READY before payload/manifest verified')
      if (!files.has('READY.json')) {
        files.set('READY.json', Buffer.from(JSON.stringify({packageId: pkg.identity.packageId, manifestSha256: pkg.manifestSha256}) + '\n', 'utf8'))
        stats.writeReadyCount++
      }
      return {done: 'ready-written'}
    }
    if (effect.type === 'readback-ready') {
      const raw = files.get('READY.json')
      if (!raw) return {done: 'ready-missing'}
      const parsed = JSON.parse(raw.toString('utf8'))
      if (parsed.manifestSha256 === effect.manifestSha256 && parsed.packageId === effect.packageId) {
        return {done: 'ready-verified', manifestSha256: parsed.manifestSha256, packageId: parsed.packageId}
      }
      return {done: 'ready-mismatch', manifestSha256: parsed.manifestSha256, packageId: parsed.packageId}
    }
    if (effect.type === 'inspect-remote') {
      stats.inspectCount++
      const items = []
      for (const [path, buf] of files) {
        if (path === 'READY.json' || path === 'manifest.json') continue
        items.push({path, bytes: buf.byteLength, sha256: sha256Hex(buf)})
      }
      const readyBuf = files.get('READY.json')
      return {
        done: 'remote-inspected',
        items,
        manifestPresent: files.has('manifest.json'),
        manifestSha256: files.has('manifest.json') ? sha256Hex(files.get('manifest.json')) : undefined,
        ready: {present: Boolean(readyBuf), ...(readyBuf ? {manifestSha256: JSON.parse(readyBuf.toString('utf8')).manifestSha256} : {})}
      }
    }
    throw new Error(`unexpected fake remote effect ${effect.type}`)
  }
  return {files, stats, execute}
}

const eventForDone = (done, pkg) => {
  if (done.done === 'uploaded') return {type: 'uploaded'}
  if (done.done === 'readback-verified') return {type: 'readback-verified', report: done.report, manifestSha256: pkg.manifestSha256}
  if (done.done === 'ready-written') return {type: 'ready-written'}
  if (done.done === 'ready-verified') return {type: 'ready-verified', manifestSha256: done.manifestSha256, packageId: done.packageId}
  if (done.done === 'ready-missing') return {type: 'timeout'}
  if (done.done === 'ready-mismatch') return {type: 'response-lost'}
  if (done.done === 'remote-inspected') return {
    type: 'remote-inspected',
    items: done.items,
    ...(done.manifestSha256 !== undefined ? {manifestSha256: done.manifestSha256} : {}),
    ready: done.ready
  }
  throw new Error(`unmapped done ${done.done}`)
}

// Drives outbox machine to completion, optionally interrupting before completion of effect index `cut`.
const simulateOutboxRun = (cut, mode = 'response-lost') => {
  const pkg = makePackage(PAYLOADS, {packageId: `pkg-sim-${cut}-${mode}`})
  const id = pkg.identity
  const remote = makeFakeRemote(pkg)
  let persisted = {status: 'DRAFT', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const effectLog = []
  let cutInjected = cut < 0

  const nextCommandFor = state => {
    if (state.status === 'DRAFT' && !state.pending) return {type: 'approve'}
    if (state.status === 'APPROVED' && !state.pending) return {type: 'start-upload'}
    return null
  }

  let steps = 0
  while (persisted.status !== 'WAITING_REPLY' && steps++ < 80) {
    // 1. Obtain next effect from reducer if not currently executing one.
    let res = checkStep(exchange({state: persisted, event: nextCommandFor(persisted) ?? {type: 'dispatch-pending'}, identity: id}))
    if (!res.effect && persisted.pendingEffect) {
      res = checkStep(exchange({state: persisted, event: {type: 'dispatch-pending'}, identity: id}))
    }
    persisted = res.nextState

    // If reducer produced an immediate follow-up effect via inspect, handle in common effect execution below.
    let effect = res.effect ?? persisted.pendingEffect
    if (!effect) continue

    // Persisted `persisted` is the durable checkpoint BEFORE executing effect (crash window).
    const checkpoint = structuredClone(persisted)
    effectLog.push(effect.type)
    const isCut = !cutInjected && effectLog.length - 1 === cut
    if (!cutInjected && cut < 2) assert.equal(remote.files.has('READY.json'), false, `READY must never exist before pre-READY cut ${cut}`)
    if (isCut && mode === 'crash-before') {
      // Process crashed after reducer persisted state but BEFORE executing the side effect.
      cutInjected = true
      assert.equal(remote.files.has('READY.json'), cut >= 3, 'READY exists only after write-ready has executed')
      const afterCrash = checkStep(exchange({state: checkpoint, event: {type: 'timeout'}, identity: id}))
      assert.equal(afterCrash.nextState.status, 'UNKNOWN_REMOTE')
      assert.equal(afterCrash.effect.type, 'inspect-remote')
      persisted = afterCrash.nextState
      continue
    }
    const done = remote.execute(effect)

    if (!cutInjected && effectLog.length - 1 === cut) {
      const expectedCutTypes = ['upload', 'readback-verify', 'write-ready', 'readback-ready']
      assert.equal(effect.type, expectedCutTypes[cut], `cut ${cut} must interrupt expected effect type`)
      cutInjected = true
      // Response lost or timeout AFTER side effect may or may not have happened; Host restarts from checkpoint.
      const interruptType = mode === 'timeout' ? 'timeout' : 'response-lost'
      const afterLoss = checkStep(exchange({state: checkpoint, event: {type: interruptType}, identity: id}))
      assert.equal(afterLoss.nextState.status, 'UNKNOWN_REMOTE')
      assert.equal(afterLoss.retryable, true)
      // Never blindly emit upload or write-ready after loss: first effect must be read-only inspection.
      if (afterLoss.effect) assert.equal(afterLoss.effect.type, 'inspect-remote', `blind effect after ${interruptType} at cut ${cut}: ${afterLoss.effect.type}`)
      persisted = afterLoss.nextState
      continue
    }

    // Normal completion path.
    const ev = eventForDone(done, pkg)
    const nextRes = checkStep(exchange({state: persisted, event: ev, identity: id}))
    persisted = nextRes.nextState
  }
  assert.ok(persisted.status === 'WAITING_REPLY', `run cut=${cut} mode=${mode} did not reach WAITING_REPLY, at ${persisted.status} steps=${steps}`)
  // Verify final remote package contents independently with E02 and READY control file.
  const manifestBytes = remote.files.get('manifest.json')
  const remoteEntries = []
  for (const f of pkg.files) {
    const b = remote.files.get(f.path)
    assert.ok(b, `missing final remote payload ${f.path}`)
    remoteEntries.push({path: f.path, bytes: b.byteLength, sha256: sha256Hex(b), data: b})
  }
  const finalCheck = verifyManifest({manifest: manifestBytes, files: remoteEntries})
  assert.equal(finalCheck.verified, true)
  const ready = JSON.parse(remote.files.get('READY.json').toString('utf8'))
  assert.equal(ready.manifestSha256, pkg.manifestSha256)
  assert.equal(remote.stats.reuploadSameFileAttempts, 0, `no blind re-upload of already-present files at cut=${cut}`)
  assert.equal(remote.stats.writeReadyCount, 1, 'READY written exactly once on remote')
  assert.equal(ready.packageId, pkg.identity.packageId)
  return {stats: remote.stats, effectLog}
}

test('interrupt/replay after each outbox step yields exactly ONE valid package with probe-first recovery', () => {
  let runs = 0
  let totalInspects = 0
  // Cut points cover upload, readback-verify, write-ready and readback-ready across three failure modes.
  for (const mode of ['response-lost', 'timeout', 'crash-before']) {
    for (const cut of [0, 1, 2, 3]) {
      const {stats} = simulateOutboxRun(cut, mode)
      runs++
      totalInspects += stats.inspectCount
      assert.ok(stats.inspectCount >= 1, 'interrupted run must inspect remote before finishing')
    }
  }
  assert.equal(runs, 12)
  assert.ok(totalInspects >= 12)
})

// In-memory inbox simulation with private staging and an atomic dedupe-keyed apply store.
const simulateInboxRun = (cut, mode = 'response-lost') => {
  const pkg = makePackage(PAYLOADS, {packageId: `pkg-in-sim-${cut}-${mode}`})
  const id = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  const stagedByDir = new Map() // stagingId -> Map(path -> Buffer)
  const appliedStore = new Map() // dedupeKey -> files snapshot (atomic Host apply idempotency)
  let applyInvocations = 0
  let applyDedupeSkips = 0

  const execute = effect => {
    if (effect.type === 'download') {
      const dir = new Map()
      for (const f of pkg.files) {
        const src = PAYLOADS.find(p => p.path === f.path)
        dir.set(f.path, Buffer.from(src.text))
      }
      dir.set('manifest.json', Buffer.from(pkg.built.json, 'utf8'))
      dir.set('READY.json', Buffer.from(JSON.stringify({packageId: pkg.identity.packageId, manifestSha256: pkg.manifestSha256})))
      stagedByDir.set(effect.stagingId, dir)
      return {type: 'downloaded'}
    }
    if (effect.type === 'verify-staged') {
      const dir = stagedByDir.get(effect.stagingId)
      const mbytes = dir.get('manifest.json')
      const files = pkg.files.map(f => {
        const b = dir.get(f.path)
        return {path: f.path, data: b}
      })
      const report = verifyManifest({manifest: mbytes, files})
      return {type: 'verified', report, manifestSha256: pkg.manifestSha256, ready: {present: true, manifestSha256: pkg.manifestSha256}}
    }
    if (effect.type === 'preview') return {type: 'previewed', manifestSha256: pkg.manifestSha256}
    if (effect.type === 'apply-staged') {
      applyInvocations++
      if (appliedStore.has(effect.dedupeKey)) applyDedupeSkips++
      else appliedStore.set(effect.dedupeKey, stagedByDir.get(effect.stagingId))
      return {type: 'applied'}
    }
    if (effect.type === 'inspect-remote') {
      const items = pkg.files.map(f => ({path: f.path, sha256: sha256Hex(Buffer.from(PAYLOADS.find(p => p.path === f.path).text))}))
      return {
        type: 'remote-inspected',
        items,
        manifestSha256: pkg.manifestSha256,
        ready: {present: true, manifestSha256: pkg.manifestSha256}
      }
    }
    throw new Error(`unexpected inbox effect ${effect.type}`)
  }

  let persisted = {status: 'DISCOVERED', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const effectLog = []
  const statusSeq = ['DISCOVERED']
  let cutInjected = cut < 0
  let steps = 0

  const advance = ev => {
    const res = checkStep(exchange({state: persisted, event: ev, identity: id}))
    persisted = res.nextState
    if (statusSeq.at(-1) !== persisted.status) statusSeq.push(persisted.status)
    return res
  }

  while (persisted.status !== 'APPLIED' && steps++ < 80) {
    let event = null
    if (persisted.status === 'DISCOVERED' && !persisted.pending) event = {type: 'stage'}
    else if (persisted.status === 'PREVIEWED' && !persisted.pending) event = {type: 'apply', approved: true}
    else if (persisted.status === 'RETRYABLE') event = {type: 'retry'}
    else if (persisted.status === 'PARTIAL' && persisted.resumeStatus === 'PREVIEWED') event = {type: 'retry'}
    else event = {type: 'dispatch-pending'}

    const res = advance(event)
    const toRun = res.effect
    if (!toRun) continue
    effectLog.push(toRun.type)
    const checkpoint = structuredClone(persisted)

    if (!cutInjected && effectLog.length - 1 === cut) {
      cutInjected = true
      if (mode === 'crash-before') {
        // Side effect NOT executed before crash.
        advance({type: 'timeout'})
        continue
      }
      execute(toRun) // side effect executed, response lost
      const lostRes = exchange({state: checkpoint, event: {type: mode === 'timeout' ? 'timeout' : 'response-lost'}, identity: id})
      checkStep(lostRes)
      if (lostRes.effect || lostRes.nextState.status === 'UNKNOWN_REMOTE') {
        assert.ok(!lostRes.effect || lostRes.effect.type === 'inspect-remote', `inbox blind effect after loss: ${lostRes.effect?.type}`)
      }
      persisted = lostRes.nextState
      if (statusSeq.at(-1) !== persisted.status) statusSeq.push(persisted.status)
      continue
    }

    const completion = execute(toRun)
    advance(completion)
  }

  assert.equal(persisted.status, 'APPLIED', `inbox run cut=${cut} mode=${mode} failed to reach APPLIED (at ${persisted.status})`)
  assert.equal(appliedStore.size, 1, 'exactly ONE logical package applied')
  assert.equal(appliedStore.size, 1)
  assert.equal(applyDedupeSkips <= 1, true)
  // Verify applied contents match manifest.
  const appliedFiles = [...appliedStore.values()][0]
  const report = verifyManifest({
    manifest: appliedFiles.get('manifest.json'),
    files: pkg.files.map(f => ({path: f.path, data: appliedFiles.get(f.path)}))
  })
  assert.equal(report.verified, true)
  return {applyInvocations, applyDedupeSkips, statusSeq, effectLog}
}

test('inbox interrupt/replay at every step applies exactly one valid package and never duplicates local apply', () => {
  const runs = []
  for (const mode of ['response-lost', 'timeout', 'crash-before']) {
    for (const cut of [0, 1, 2, 3]) runs.push(simulateInboxRun(cut, mode))
  }
  assert.equal(runs.length, 12)
  for (const r of runs) {
    const compact = r.statusSeq
    assert.ok(compact.includes('STAGED') && compact.includes('CHECKED') && compact.includes('PREVIEWED') && compact.at(-1) === 'APPLIED')
    assert.ok(compact.indexOf('STAGED') < compact.indexOf('CHECKED'))
    assert.ok(compact.indexOf('CHECKED') < compact.indexOf('PREVIEWED'))
    assert.ok(compact.indexOf('PREVIEWED') < compact.indexOf('APPLIED'))
  }
})

test('replayable event fixture with fixed event sequence and effect counts replays without any side effects', () => {
  const pkg = makePackage(PAYLOADS, {packageId: 'pkg-fixture'})
  const identity = pkg.identity
  const report = verifyManifest({
    manifest: pkg.built.json,
    files: pkg.files.map(f => ({path: f.path, data: PAYLOADS.find(p => p.path === f.path).text}))
  })
  const events = [
    {type: 'approve', requestId: 'fx-1'},
    {type: 'start-upload', requestId: 'fx-2'},
    {type: 'uploaded', requestId: 'fx-3'},
    {type: 'readback-verified', requestId: 'fx-4', report, manifestSha256: pkg.manifestSha256},
    {type: 'ready-written', requestId: 'fx-5'},
    {type: 'ready-verified', requestId: 'fx-6', manifestSha256: pkg.manifestSha256, packageId: pkg.identity.packageId}
  ]
  const runOnce = () => {
    let state = {status: 'DRAFT', files: pkg.files, manifestSha256: pkg.manifestSha256}
    const sequence = [state.status]
    const emitted = []
    const receipts = []
    for (const ev of events) {
      const res = exchange({state, event: ev, identity})
      state = res.nextState
      sequence.push(state.status)
      if (res.effect) emitted.push(res.effect.type)
      receipts.push(res.receipt)
    }
    return {state, sequence, emitted, receipts}
  }
  const a = runOnce()
  const b = runOnce()
  assert.deepEqual(a, b)
  assert.deepEqual(a.sequence, ['DRAFT', 'APPROVED', 'UPLOADING', 'VERIFYING', 'READY', 'READY', 'WAITING_REPLY'])
  assert.deepEqual(a.emitted, ['upload', 'readback-verify', 'write-ready', 'readback-ready'])

  // Replaying EVERY historical requestId at the end emits zero effects and never changes state.
  let replayState = a.state
  for (let i = 0; i < events.length; i++) {
    const res = exchange({state: replayState, event: events[i], identity})
    assert.equal(res.reason, 'DUPLICATE_REQUEST_REPLAY')
    assert.deepEqual(res.effects, [])
    assert.deepEqual(res.receipt, a.receipts[i])
    replayState = res.nextState
  }
  assert.deepEqual(replayState, a.state)
})

test('crash before executing persisted pending effect replays effect idempotently via dispatch-pending', () => {
  const pkg = makePackage()
  let state = {status: 'DRAFT', files: pkg.files, manifestSha256: pkg.manifestSha256}
  // Advance to APPROVED then start-upload; persisted state holds pendingEffect.
  state = exchange({state, event: {type: 'approve'}, identity: pkg.identity}).nextState
  const started = exchange({state, event: {type: 'start-upload'}, identity: pkg.identity})
  assert.equal(started.effect.type, 'upload')
  assert.deepEqual(started.nextState.pendingEffect, started.effect)
  // Host crashes before dispatch; re-drive via dispatch-pending twice -> identical persisted effect payload.
  const d1 = exchange({state: started.nextState, event: {type: 'dispatch-pending'}, identity: pkg.identity})
  const d2 = exchange({state: d1.nextState, event: {type: 'dispatch-pending'}, identity: pkg.identity})
  assert.deepEqual(d1.effect, started.effect)
  assert.deepEqual(d2.effect, started.effect)
  assert.equal(d1.nextState.status, 'UPLOADING')
})

test('response loss during write-ready detects remote READY via inspect and never writes READY twice', () => {
  const pkg = makePackage()
  const remote = makeFakeRemote(pkg)
  // Pre-populate remote with all verified payloads and manifest, already verified.
  for (const p of PAYLOADS) remote.files.set(p.path, Buffer.from(p.text))
  remote.files.set('manifest.json', Buffer.from(pkg.built.json, 'utf8'))
  let state = {
    status: 'READY', pending: 'write-ready', resumeStatus: 'READY', readyWritten: true,
    files: pkg.files, manifestSha256: pkg.manifestSha256
  }
  // Execute write-ready effect once on remote, then response lost.
  state = exchange({state, event: {type: 'ready-written'}, identity: pkg.identity}).nextState // moves to readback-ready
  // Simulate state where write-ready effect was emitted and remote already has READY:
  const r0 = exchange({state: {...state, status: 'READY', pending: 'write-ready'}, event: {type: 'response-lost'}, identity: pkg.identity})
  assert.equal(r0.nextState.status, 'UNKNOWN_REMOTE')
  assert.equal(r0.effect.type, 'inspect-remote')

  // Remote did NOT write READY yet in this branch: inspect returns ready.present=false -> resumes write-ready once, no upload.
  const inspectedNoReady = eventForDone(remote.execute({type: 'inspect-remote'}), pkg)
  const afterProbe = exchange({state: r0.nextState, event: inspectedNoReady, identity: pkg.identity})
  assert.equal(afterProbe.nextState.status, 'READY')
  assert.equal(afterProbe.effect.type, 'write-ready')
  assert.ok(!afterProbe.effect.items)

  // Now remote writes READY and response to that write is lost again:
  remote.execute(afterProbe.effect)
  const rLostAgain = exchange({state: afterProbe.nextState, event: {type: 'response-lost'}, identity: pkg.identity})
  assert.equal(rLostAgain.nextState.status, 'UNKNOWN_REMOTE')
  assert.equal(rLostAgain.effect.type, 'inspect-remote')
  const inspectedReady = eventForDone(remote.execute(rLostAgain.effect), pkg)
  const recovered = exchange({state: rLostAgain.nextState, event: inspectedReady, identity: pkg.identity})
  assert.equal(recovered.nextState.status, 'WAITING_REPLY')
  assert.equal(recovered.effect, null, 'already-ready remote must not receive a second write-ready')
  assert.equal(recovered.reason, 'REMOTE_ALREADY_READY_SKIP_WRITE')
  assert.equal(remote.stats.writeReadyCount, 1)
  assert.equal(remote.stats.uploadFileWrites, 0, 'payloads already present never re-uploaded')
})

test('remote-inspected partial upload reports partial=true and upload effect contains only missing items', () => {
  const pkg = makePackage()
  // Simulate remote already holding first payload with correct sha256, missing the other two.
  const presentPath = pkg.files[0].path
  const inspectedItems = [{path: presentPath, bytes: pkg.files[0].bytes, sha256: pkg.files[0].sha256}]
  const state = {
    status: 'UNKNOWN_REMOTE',
    resumeStatus: 'UPLOADING',
    resumePending: 'upload',
    pending: 'inspect-remote',
    files: pkg.files,
    manifestSha256: pkg.manifestSha256,
    attempt: 1
  }
  const res = checkStep(exchange({
    state,
    event: {type: 'remote-inspected', items: inspectedItems, manifestSha256: pkg.manifestSha256, ready: {present: false}},
    identity: pkg.identity
  }))
  assert.equal(res.nextState.status, 'UPLOADING')
  assert.equal(res.nextState.partial, true)
  assert.deepEqual(res.nextState.confirmed, [presentPath])
  assert.deepEqual(res.nextState.missing, pkg.files.slice(1).map(f => f.path).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))))
  assert.equal(res.effect.type, 'upload')
  assert.deepEqual(res.effect.items.map(i => i.path), res.nextState.missing)
  assert.equal(res.effect.items.length, 2)
  assert.equal(res.retryable, true)
})

test('remote-inspected with only MD5/size metadata never trusts it as SHA-256 and schedules readback verify', () => {
  const pkg = makePackage()
  const md5Items = pkg.files.map(f => ({path: f.path, size: f.bytes, hashes: {md5: '900150983cd24fb0d6963f7d28e17f72'}}))
  const state = {
    status: 'UNKNOWN_REMOTE', resumeStatus: 'UPLOADING', pending: 'inspect-remote', files: pkg.files, manifestSha256: pkg.manifestSha256
  }
  const res = checkStep(exchange({
    state,
    event: {type: 'remote-inspected', items: md5Items, manifestSha256: pkg.manifestSha256, ready: {present: false}},
    identity: pkg.identity
  }))
  assert.equal(res.nextState.confirmed.length, 0, 'MD5/size cannot confirm SHA-256 identity')
  assert.equal(res.effect.type, 'readback-verify', 'must read back bytes to compute SHA-256 rather than overwrite or trust MD5')
  assert.notEqual(res.effect.type, 'upload')

  // Remote item with conflicting sha256 -> CONFLICT, never overwrite.
  const conflictItems = [{path: pkg.files[0].path, bytes: pkg.files[0].bytes, sha256: sha256Hex('different')} , ...pkg.files.slice(1).map(f => ({path: f.path, sha256: f.sha256}))]
  const c = checkStep(exchange({
    state,
    event: {type: 'remote-inspected', items: conflictItems, manifestSha256: pkg.manifestSha256, ready: {present: false}},
    identity: pkg.identity
  }))
  assert.equal(c.nextState.status, 'CONFLICT')
  assert.equal(c.retryable, false)
  assert.equal(c.effect, null)
})

test('same idempotency key: same manifest digest replays original receipt from ledger; different digest conflicts', () => {
  const pkg1 = makePackage(PAYLOADS, {packageId: 'pkg-idem'})
  const id = pkg1.identity
  const done = drive(
    {status: 'VERIFYING', files: pkg1.files, manifestSha256: pkg1.manifestSha256},
    [
      {type: 'readback-verified', report: {verified: true}, manifestSha256: pkg1.manifestSha256},
      {type: 'ready-verified', manifestSha256: pkg1.manifestSha256, packageId: pkg1.identity.packageId}
    ],
    id
  )
  assert.equal(done.state.status, 'WAITING_REPLY')
  const originalReceipt = done.state.committedReceipt
  const ledger = done.state.ledger

  // Fresh state for same key with SAME digest replays original receipt and emits no effect.
  const freshSame = checkStep(exchange({
    state: {status: 'DRAFT', ledger, manifestSha256: pkg1.manifestSha256},
    event: {type: 'start-upload'},
    identity: id
  }))
  assert.equal(freshSame.effect, null)
  assert.deepEqual(freshSame.effects, [])
  assert.equal(freshSame.reason, 'IDEMPOTENT_LEDGER_REPLAY')
  assert.deepEqual(freshSame.receipt, originalReceipt)
  assert.equal(freshSame.nextState.status, 'DRAFT')

  // Same key with DIFFERENT manifest digest conflicts.
  const otherHash = sha256Hex('other-manifest-bytes')
  const freshDiff = checkStep(exchange({
    state: {status: 'DRAFT', ledger},
    event: {type: 'start-upload', manifestSha256: otherHash},
    identity: id
  }))
  assert.equal(freshDiff.retryable, false)
  assert.equal(freshDiff.nextState.status, 'CONFLICT')
  assert.equal(freshDiff.reason, 'IDEMPOTENT_DIGEST_CONFLICT')
  assert.equal(freshDiff.effect, null)

  // Same key conflict mid-flight also conflicts.
  const midConflict = checkStep(exchange({
    state: {status: 'UPLOADING', pending: 'upload', manifestSha256: pkg1.manifestSha256},
    event: {type: 'uploaded', manifestSha256: otherHash},
    identity: id
  }))
  assert.equal(midConflict.nextState.status, 'CONFLICT')
  assert.equal(midConflict.reason, 'IDEMPOTENT_DIGEST_CONFLICT')

  // Late conflicting digest AFTER completion preserves original committedReceipt and committed ledger entry.
  const late = checkStep(exchange({
    state: done.state,
    event: {type: 'readback-verified', report: {verified: true}, manifestSha256: otherHash},
    identity: id
  }))
  assert.equal(late.nextState.status, 'CONFLICT')
  assert.equal(late.retryable, false)
  assert.deepEqual(late.nextState.committedReceipt, originalReceipt)
  assert.deepEqual(late.receipt, originalReceipt)
  const ledgerEntry = late.nextState.ledger.find(e => e.idempotencyKey === late.nextState.idempotencyKey)
  assert.deepEqual(ledgerEntry.receipt, originalReceipt, 'committed ledger receipt never overwritten by conflict')
})

test('requestId binds one request body: same body replays original receipt, different body conflicts', () => {
  const pkg = makePackage()
  const base = {status: 'APPROVED', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const first = checkStep(exchange({
    state: base,
    event: {type: 'start-upload', requestId: 'rq-1', at: '2026-01-01T00:00:00Z'},
    identity: pkg.identity,
    attempt: 1
  }))
  assert.equal(first.effect.type, 'upload')

  // Same requestId, same business body, reordered nested keys, new timestamp and bumped attempt -> replay original receipt, no new effect.
  const reorderedState = JSON.parse(JSON.stringify(first.nextState))
  const replay = checkStep(exchange({
    state: reorderedState,
    event: {type: 'start-upload', requestId: 'rq-1', at: '2026-01-01T00:01:00Z'},
    identity: pkg.identity,
    attempt: 1
  }))
  assert.equal(replay.reason, 'DUPLICATE_REQUEST_REPLAY')
  assert.equal(replay.effect, null)
  assert.deepEqual(replay.effects, [])
  assert.deepEqual(replay.receipt, first.receipt)
  assert.equal(replay.nextState.status, 'UPLOADING')
  assert.deepEqual(replay.nextState, first.nextState, 'duplicate requestId replay does not mutate state')
})

test('requestId different body uses clean differing field and keeps original binding', () => {
  const pkg = makePackage()
  const first = checkStep(exchange({
    state: {status: 'PREVIEWED', manifestSha256: pkg.manifestSha256},
    event: {type: 'apply', requestId: 'rq-apply', approved: true},
    identity: makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  }))
  assert.equal(first.effect.type, 'apply-staged')
  const conflict = checkStep(exchange({
    state: first.nextState,
    event: {type: 'apply', requestId: 'rq-apply', approved: false},
    identity: makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  }))
  assert.equal(conflict.reason, 'REQUEST_ID_BODY_CONFLICT')
  assert.equal(conflict.retryable, false)
  assert.equal(conflict.effect, null)
  assert.deepEqual(conflict.receipt, first.receipt)
  assert.equal(conflict.nextState.status, 'PREVIEWED')
  // Original replay still returns original receipt even after conflicting attempt.
  const again = checkStep(exchange({
    state: conflict.nextState,
    event: {type: 'apply', requestId: 'rq-apply', approved: true},
    identity: makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  }))
  assert.equal(again.reason, 'DUPLICATE_REQUEST_REPLAY')
  assert.deepEqual(again.receipt, first.receipt)
})

test('inbox same name different ID -> CONFLICT; same ID different digest -> CONFLICT; same ID same digest dedupes', () => {
  const id = inboxIdentity
  const h1 = 'a'.repeat(64)
  const h2 = 'b'.repeat(64)
  const s1 = checkStep(exchange({
    state: 'DISCOVERED',
    event: {type: 'discover', remoteId: 'drive-id-1', name: '交接目录', manifestSha256: h1},
    identity: id
  })).nextState
  assert.deepEqual(s1.remoteSource, {remoteId: 'drive-id-1', name: '交接目录'})

  const dup = checkStep(exchange({
    state: s1,
    event: {type: 'discover', remoteId: 'drive-id-1', name: '交接目录', manifestSha256: h1},
    identity: id
  }))
  assert.equal(dup.effect, null)
  assert.equal(dup.reason, 'DUPLICATE_DISCOVERY')

  const sameNameDiffId = checkStep(exchange({
    state: s1,
    event: {type: 'discover', remoteId: 'drive-id-2', name: '交接目录', manifestSha256: h1},
    identity: id
  }))
  assert.equal(sameNameDiffId.nextState.status, 'CONFLICT')
  assert.equal(sameNameDiffId.reason, 'SAME_NAME_DIFFERENT_ID')
  assert.equal(sameNameDiffId.retryable, false)
  assert.equal(sameNameDiffId.effect, null)

  const sameIdDiffHash = checkStep(exchange({
    state: s1,
    event: {type: 'discover', remoteId: 'drive-id-1', name: '交接目录', manifestSha256: h2},
    identity: id
  }))
  assert.equal(sameIdDiffHash.nextState.status, 'CONFLICT')
  assert.equal(sameIdDiffHash.retryable, false)
  assert.equal(sameIdDiffHash.reason, 'IDEMPOTENT_DIGEST_CONFLICT')
})

test('loose items require explicit selection, keep unverified trust and dedupe by source ID/revision/hash', () => {
  const id = makeIdentity({direction: 'inbox'})
  const content = 'loose content v1'
  const hash1 = sha256Hex(content)
  const hash2 = sha256Hex('loose content v2')
  let state = {status: 'DISCOVERED'}

  // Without explicit user selection loose items are not ingested.
  const notSelected = checkStep(exchange({
    state, event: {type: 'loose-item', name: 'note.txt', relativePath: 'note.txt', contentSha256: hash1, sourceId: 'src-1', revision: '1'},
    identity: id
  }))
  assert.equal(notSelected.effect, null)
  assert.equal(notSelected.reason, 'LOOSE_NOT_EXPLICITLY_SELECTED')
  assert.equal(notSelected.nextState.ledger.length, 0)

  const opts = {explicitSelection: true}
  const first = checkStep(exchange({
    state,
    event: {type: 'loose-item', name: 'note.txt', relativePath: 'note.txt', contentSha256: hash1, sourceId: 'src-1', revision: '1', ...opts},
    identity: id
  }))
  assert.equal(first.receipt.disposition, 'created')
  assert.equal(first.receipt.trust, 'unverified')
  assert.equal(first.receipt.weakIdentity, false)
  assert.equal(first.nextState.status, 'DISCOVERED', 'loose bookkeeping does not advance package status')
  state = first.nextState

  // Repeat same source ID + same hash/revision -> reuse existing, no duplicate ledger entry.
  const repeat = checkStep(exchange({
    state,
    event: {type: 'loose-item', name: 'note.txt', relativePath: 'note.txt', contentSha256: hash1, sourceId: 'src-1', revision: '1', ...opts},
    identity: id
  }))
  assert.equal(repeat.receipt.disposition, 'reused')
  assert.equal(repeat.receipt.itemId, first.receipt.itemId)
  assert.equal(repeat.nextState.ledger.length, 1)
  state = repeat.nextState

  // Same source ID, changed content/revision -> new revision (new itemId, original kept, trust still unverified).
  const revised = checkStep(exchange({
    state,
    event: {type: 'loose-item', name: 'note.txt', relativePath: 'note.txt', contentSha256: hash2, sourceId: 'src-1', revision: '2', ...opts},
    identity: id
  }))
  assert.equal(revised.receipt.disposition, 'new-revision')
  assert.notEqual(revised.receipt.itemId, first.receipt.itemId)
  assert.equal(revised.receipt.trust, 'unverified')
  assert.equal(revised.nextState.ledger.length, 2)

  // Two different source IDs with SAME display name do not conflate.
  const otherSourceSameName = checkStep(exchange({
    state: revised.nextState,
    event: {type: 'loose-item', name: 'note.txt', relativePath: 'note.txt', contentSha256: hash1, sourceId: 'src-2', revision: '1', ...opts},
    identity: id
  }))
  assert.equal(otherSourceSameName.receipt.disposition, 'created')
  assert.equal(otherSourceSameName.receipt.trust, 'unverified')
  state = otherSourceSameName.nextState

  // Without sourceId -> canonical relative path + hash fallback with weakIdentity warning.
  const weak1 = checkStep(exchange({
    state,
    event: {type: 'loose-item', name: 'loose2.txt', relativePath: 'folder/loose2.txt', contentSha256: hash1, ...opts},
    identity: id
  }))
  assert.equal(weak1.receipt.weakIdentity, true)
  assert.equal(weak1.receipt.trust, 'unverified')
  assert.ok(weak1.receipt.limitations.includes('NO_SOURCE_ID_PATH_HASH_FALLBACK'))
  const weakRepeat = checkStep(exchange({
    state: weak1.nextState,
    event: {type: 'loose-item', name: 'loose2.txt', relativePath: 'folder/loose2.txt', contentSha256: hash1, ...opts},
    identity: id
  }))
  assert.equal(weakRepeat.receipt.disposition, 'reused')
  assert.equal(weakRepeat.receipt.itemId, weak1.receipt.itemId)
})

test('corrupted staging download maps to RETRYABLE and retry uses fresh private staging then applies once', () => {
  const pkg = makePackage(PAYLOADS, {packageId: 'pkg-corrupt'})
  const id = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  let state = {status: 'DISCOVERED', files: pkg.files, manifestSha256: pkg.manifestSha256}
  state = exchange({state, event: {type: 'stage', requestId: 'c-s1'}, identity: id}).nextState
  const firstStagingId = state.pendingEffect.stagingId
  state = exchange({state, event: {type: 'downloaded', requestId: 'c-d1'}, identity: id}).nextState
  assert.equal(state.status, 'STAGED')

  // Tamper one staged payload byte -> real E02 report verified:false (inject bytes only, Host readback hashes them).
  const badFiles = pkg.files.map((f, i) => ({
    path: f.path,
    data: i === 0 ? Buffer.from('tampered bytes here') : PAYLOADS[i].text
  }))
  const badReport = verifyManifest({manifest: pkg.built.json, files: badFiles})
  assert.equal(badReport.verified, false)
  const failed = checkStep(exchange({
    state, event: {type: 'verified', report: badReport, ready: {present: true, manifestSha256: pkg.manifestSha256}, requestId: 'c-v1'}, identity: id
  }))
  assert.equal(failed.nextState.status, 'RETRYABLE')
  assert.equal(failed.retryable, true)
  assert.equal(failed.effect, null)
  state = failed.nextState

  const retried = checkStep(exchange({state, event: {type: 'retry', requestId: 'c-r1'}, identity: id}))
  assert.equal(retried.effect.type, 'download')
  assert.equal(retried.effect.target, 'private-staging')
  assert.notEqual(retried.effect.stagingId, firstStagingId, 'corrupted staging never reused')
  assert.ok(retried.nextState.attempt > state.attempt)
  state = retried.nextState

  // Finish cleanly and apply with real clean E02 report.
  state = exchange({state, event: {type: 'downloaded', requestId: 'c-d2'}, identity: id}).nextState
  const cleanFiles = pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256, data: PAYLOADS.find(p => p.path === f.path).text}))
  const cleanReport = verifyManifest({manifest: pkg.built.json, files: cleanFiles})
  const rest = drive(state, [
    {type: 'verified', report: cleanReport, ready: {present: true, manifestSha256: pkg.manifestSha256}, requestId: 'c-v2'},
    {type: 'previewed', requestId: 'c-p2'},
    {type: 'apply', approved: true, requestId: 'c-a2'},
    {type: 'applied', requestId: 'c-ap2'},
    // Replays after APPLIED must never emit another apply effect.
    {type: 'apply', approved: true, requestId: 'c-a3'},
    {type: 'apply', approved: true, requestId: 'c-a2'},
    {type: 'applied', requestId: 'c-ap2'}
  ], id)
  assert.equal(rest.state.status, 'APPLIED')
  assert.equal(rest.effects.filter(e => e.type === 'apply-staged').length, 1)
})

test('interrupted local apply retries with identical idempotency dedupe key so Host applies once', () => {
  const pkg = makePackage(PAYLOADS, {packageId: 'pkg-apply-apply'})
  const id = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  const previewed = {status: 'PREVIEWED', files: pkg.files, manifestSha256: pkg.manifestSha256, previewValid: true}
  const applying = exchange({state: previewed, event: {type: 'apply', approved: true}, identity: id})
  assert.equal(applying.effect.type, 'apply-staged')
  const dedupeKey = applying.effect.dedupeKey

  // Simulated interruption after local apply started (partial local apply state).
  const interrupted = exchange({state: applying.nextState, event: {type: 'timeout'}, identity: id})
  assert.equal(interrupted.nextState.status, 'PARTIAL')
  assert.equal(interrupted.effect, null)

  const retry = exchange({state: interrupted.nextState, event: {type: 'retry'}, identity: id})
  assert.equal(retry.effect.type, 'apply-staged')
  assert.equal(retry.effect.dedupeKey, dedupeKey, 'idempotency dedupe key stable across retry')
  assert.equal(retry.effect.stagingId, applying.effect.stagingId)

  const applied = exchange({state: retry.nextState, event: {type: 'applied'}, identity: id})
  assert.equal(applied.nextState.status, 'APPLIED')
  const again = exchange({state: applied.nextState, event: {type: 'applied'}, identity: id})
  assert.equal(again.effect, null)
  assert.equal(again.nextState.status, 'APPLIED')
})

test('stale attempt events ignored and cancel never cleans remote nor resumes work', () => {
  const pkg = makePackage()
  const s = {status: 'RETRYABLE', attempt: 3, resumeStatus: 'UPLOADING', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const stale = checkStep(exchange({state: s, event: {type: 'retry'}, identity: pkg.identity, attempt: 1}))
  assert.equal(stale.reason, 'STALE_ATTEMPT_IGNORED')
  assert.equal(stale.effect, null)
  assert.equal(stale.nextState.attempt, 3)

  for (const startStatus of ['UPLOADING', 'VERIFYING', 'READY', 'DRAFT']) {
    const cancelled = exchange({state: {status: startStatus, files: pkg.files}, event: {type: 'cancel'}, identity: pkg.identity})
    assert.equal(cancelled.nextState.status, 'CANCELLED')
    assert.equal(cancelled.retryable, false)
    assert.deepEqual(cancelled.effects, [])
    assert.equal(cancelled.reason, 'CANCELLED_NO_REMOTE_CLEANUP')
    for (const follow of [{type: 'start-upload'}, {type: 'retry'}, {type: 'start-upload'}]) {
      const after = exchange({state: cancelled.nextState, event: follow, identity: pkg.identity})
      assert.equal(after.nextState.status, 'CANCELLED')
      assert.equal(after.effect, null)
      assert.ok(!/delete|purge|clean/i.test(String(after.effect?.type)))
    }
  }
  // Inbox cancel also emits nothing.
  const inboxCancel = exchange({state: 'DISCOVERED', event: {type: 'cancel'}, identity: inboxIdentity})
  assert.equal(inboxCancel.nextState.status, 'CANCELLED')
  assert.deepEqual(inboxCancel.effects, [])
})

test('preview invalidation on scope/source/control/manifest change discards old preview without rewriting history', () => {
  const pkg = makePackage()
  const id = makeIdentity({direction: 'inbox'})
  const previewed = {status: 'PREVIEWED', files: pkg.files, manifestSha256: pkg.manifestSha256, previewValid: true}
  for (const cause of ['scope', 'source', 'control', 'manifest']) {
    const res = exchange({state: previewed, event: {type: 'invalidate', cause}, identity: id})
    assert.equal(res.nextState.status, 'DISCOVERED')
    assert.equal(res.nextState.previewValid, false)
    assert.equal(res.effect, null)
    assert.equal(res.nextState.committedReceipt, previewed.committedReceipt ?? null)
  }
  const applied = {status: 'APPLIED', manifestSha256: pkg.manifestSha256, previewValid: true, committedReceipt: {keep: true}}
  const invApplied = exchange({state: applied, event: {type: 'invalidate', cause: 'source'}, identity: id})
  assert.equal(invApplied.nextState.status, 'APPLIED', 'applied history is not rewritten')
  assert.equal(invApplied.nextState.previewValid, false)
  assert.deepEqual(invApplied.nextState.committedReceipt, {keep: true})
})

test('scope, mapping, tenant, principal, peer, direction and packageId isolation', () => {
  const baseId = makeIdentity()
  const variants = [
    baseId,
    {...baseId, tenant: 'tenant-2'},
    {...baseId, principal: 'principal-2'},
    {...baseId, scope: {...baseId.scope, projectId: 'proj-2'}},
    {...baseId, scope: {...baseId.scope, ref: 'feature/b'}},
    {...baseId, mappingVersion: 'map-2'},
    {...baseId, peer: 'other-peer'},
    {...baseId, packageId: 'pkg-002'}
  ]
  const keys = variants.map(id => exchange({state: 'DRAFT', event: {type: 'approve'}, identity: id}).nextState.idempotencyKey)
  assert.equal(new Set(keys).size, variants.length, 'every identity dimension participates in idempotency key')

  // Cross-tenant/scope event on already-bound state is ignored without mutating state.
  const owned = exchange({
    state: {status: 'UPLOADING', files: makePackage().files, manifestSha256: 'a'.repeat(64)},
    event: {type: 'start-upload'},
    identity: baseId
  }).nextState
  const foreignIds = [
    {...baseId, tenant: 'tenant-evil'},
    {...baseId, scope: {...baseId.scope, projectId: 'other-project'}},
    {...baseId, mappingVersion: 'map-99'}
  ]
  for (const foreign of foreignIds) {
    const res = exchange({state: owned, event: {type: 'cancel'}, identity: foreign})
    assert.equal(res.reason, 'CROSS_IDENTITY_IGNORED')
    assert.equal(res.retryable, false)
    assert.equal(res.effect, null)
    assert.equal(res.nextState.status, owned.status)
    assert.equal(res.nextState.idempotencyKey, owned.idempotencyKey)
    assert.equal(res.nextState.manifestSha256, owned.manifestSha256)
  }

  // Same packageId in different tenants uses independent ledger entries (no false cross-tenant conflict).
  const tenantB = makeIdentity({tenant: 'tenant-B'})
  const hashA = '1'.repeat(64)
  const hashB = '2'.repeat(64)
  const runA = exchange({
    state: {status: 'DRAFT', manifestSha256: hashA},
    event: {type: 'approve'},
    identity: baseId
  }).nextState
  // Build committed ledger entry for tenant A manually via reducer ledger from completed state:
  const ledgerA = [{
    idempotencyKey: runA.idempotencyKey,
    manifestSha256: hashA,
    status: 'WAITING_REPLY',
    receipt: {tag: 'A'}
  }]
  const freshB = exchange({
    state: {status: 'APPROVED', ledger: ledgerA},
    event: {type: 'start-upload', manifestSha256: hashB},
    identity: tenantB
  })
  assert.equal(freshB.nextState.status, 'UPLOADING', 'tenant B with different hash must not collide with tenant A ledger')
  assert.equal(freshB.effect.type, 'upload')
})

test('unknown events and disallowed transitions are no-ops without state mutation or effects', () => {
  const pkg = makePackage()
  const base = {status: 'UPLOADING', files: pkg.files, manifestSha256: pkg.manifestSha256}
  const unknown1 = exchange({state: base, event: {type: 'totally-unknown-event'}, identity: pkg.identity})
  const unknown2 = exchange({state: unknown1.nextState, event: {type: 'totally-unknown-event'}, identity: pkg.identity})
  assert.equal(unknown1.reason, 'UNKNOWN_EVENT')
  assert.equal(unknown1.retryable, false)
  assert.deepEqual(unknown1.effects, [])
  assert.equal(unknown1.effect, null)
  assert.equal(unknown1.nextState.status, 'UPLOADING')
  assert.equal(unknown1.nextState.history.length, unknown2.nextState.history.length, 'no-op does not append history')

  for (const wrong of [{type: 'stage'}, {type: 'apply', approved: true}, {type: 'approve'}]) {
    const res = exchange({state: base, event: wrong, identity: pkg.identity})
    assert.equal(res.reason, 'EVENT_NOT_ALLOWED_IN_STATE')
    assert.equal(res.effect, null)
    assert.equal(res.nextState.status, 'UPLOADING')
    assert.deepEqual(res.nextState, exchange({state: base, event: wrong, identity: pkg.identity}).nextState)
  }
})

test('input immutability, determinism and stable request digest under key reordering', () => {
  const pkg = makePackage()
  const baseEvent = {
    type: 'readback-verified',
    requestId: 'det-1',
    report: {verified: true, missing: [], unexpected: [], mismatch: []},
    manifestSha256: pkg.manifestSha256
  }
  const frozenInput = deepFreeze({
    state: clone({status: 'VERIFYING', files: pkg.files, manifestSha256: pkg.manifestSha256}),
    event: clone(baseEvent),
    identity: clone(pkg.identity),
    attempt: 1
  })
  const beforeJson = JSON.stringify(frozenInput)
  const r1 = exchange(frozenInput)
  const r2 = exchange(frozenInput)
  assert.equal(JSON.stringify(frozenInput), beforeJson)
  assert.deepEqual(r1, r2)

  // Mutating output must not touch frozen input (deep copy).
  r1.nextState.files[0].path = 'changed-locally'
  assert.notEqual(frozenInput.state.files[0].path, 'changed-locally')

  // Same requestId with same report keys inserted in reverse order -> same request digest (DUPLICATE replay).
  const reorderedReport = {
    mismatch: [],
    unexpected: [],
    missing: [],
    verified: true
  }
  const r3 = exchange({
    state: r1.nextState,
    event: {type: 'readback-verified', requestId: 'det-1', report: reorderedReport, manifestSha256: pkg.manifestSha256},
    identity: pkg.identity
  })
  assert.equal(r3.reason, 'DUPLICATE_REQUEST_REPLAY')
  assert.equal(r3.effect, null)
})

test('consumes real E01 failure envelopes and maps to UNKNOWN_REMOTE / CONFLICT / REJECTED', async () => {
  // Real E01 executeRclone error envelopes via failing fake runners.
  const mkReq = {operation: 'list', remoteKey: 'exchange', timeoutMs: 20}
  const host = {executable: '/usr/bin/rclone', remotes: {exchange: 'drive:x'}}
  const realTimeout = await executeRclone(mkReq, host, {runner: () => new Promise(() => {})})
  assert.equal(realTimeout.ok, false)
  assert.equal(realTimeout.error.code, 'TIMEOUT')
  const tRes = exchange({
    state: {status: 'UPLOADING', pending: 'upload'},
    event: {type: 'failed', outcome: realTimeout},
    identity: outIdentity
  })
  assert.equal(tRes.nextState.status, 'UNKNOWN_REMOTE')
  assert.equal(tRes.effect.type, 'inspect-remote')

  const realDenied = await executeRclone(mkReq, host, {runner: async () => ({exitCode: 2, stderr: 'permission denied', stdout: ''})})
  assert.equal(realDenied.error.code, 'DENIED')
  const dRes = exchange({
    state: {status: 'UPLOADING', pending: 'upload'},
    event: {type: 'failed', outcome: realDenied},
    identity: outIdentity
  })
  assert.equal(dRes.nextState.status, 'REJECTED')
  assert.equal(dRes.retryable, false)

  const realConflict = await executeRclone(mkReq, host, {runner: async () => ({exitCode: 2, stderr: 'immutable file mismatch', stdout: ''})})
  assert.equal(realConflict.error.code, 'CONFLICT')
  const cRes = exchange({
    state: {status: 'UPLOADING', pending: 'upload'},
    event: {type: 'failed', outcome: realConflict},
    identity: outIdentity
  })
  assert.equal(cRes.nextState.status, 'CONFLICT')
  assert.equal(cRes.retryable, false)
})

test('input validation rejects malformed envelopes, bad paths, MD5 hashes, prototype keys and oversize state', () => {
  const id = outIdentity
  for (const bad of [null, 42, 'x', {}]) throwsCode(() => exchange(bad), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'approve'}, identity: id, extra: 1}), 'OUT_OF_SCOPE')
  throwsCode(() => exchange({event: {type: 'approve'}, identity: id}), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 123}, identity: id}), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'approve', flags: ['-R']}, identity: id}), 'OUT_OF_SCOPE')
  throwsCode(() => exchange({state: 'UNKNOWN_STATE', event: {type: 'approve'}, identity: id}), 'OUT_OF_SCOPE')
  throwsCode(() => exchange({state: 'UPLOADING', event: {type: 'start-upload'}, identity: inboxIdentity}), 'INVALID_REQUEST')

  // Prototype keys.
  const protoEvent = JSON.parse('{"type":"approve","__proto__":{"polluted":true}}')
  throwsCode(() => exchange({state: 'DRAFT', event: protoEvent, identity: id}), 'OUT_OF_SCOPE')
  assert.equal({}.polluted, undefined)

  // Path traversal in descriptors.
  for (const badPath of ['../x', 'C:/x', 'a\\b', '/abs', 'CON.txt', 'sub/../y']) {
    throwsCode(() => exchange({
      state: {status: 'UPLOADING', files: [{path: badPath, bytes: 1, sha256: 'a'.repeat(64)}]},
      event: {type: 'uploaded'},
      identity: id
    }), 'OUT_OF_SCOPE')
    throwsCode(() => exchange({
      state: {status: 'UNKNOWN_REMOTE', resumeStatus: 'UPLOADING'},
      event: {type: 'remote-inspected', items: [{path: badPath, sha256: 'a'.repeat(64)}], ready: {present: false}},
      identity: id
    }), 'OUT_OF_SCOPE')
  }
  // MD5-sized digest rejected as SHA-256.
  throwsCode(() => exchange({state: {status: 'DRAFT', manifestSha256: '900150983cd24fb0d6963f7d28e17f72'}, event: {type: 'approve'}, identity: id}), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'readback-verified', report: {verified: true}, manifestSha256: 'abc'}, identity: id}), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'VERIFYING', event: {type: 'readback-verified', report: {verified: 'yes'}}, identity: id}), 'INVALID_REQUEST')

  // Attempt bounds.
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'approve'}, identity: id, attempt: 0}), 'INVALID_REQUEST')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'approve'}, identity: id, attempt: 2000000}), 'LIMIT')
  throwsCode(() => exchange({state: 'DRAFT', event: {type: 'approve'}, identity: id, attempt: 1.5}), 'INVALID_REQUEST')

  // Oversize state collections.
  const bigFiles = Array.from({length: 1001}, (_, i) => ({path: `f${i}.txt`, bytes: 1, sha256: 'a'.repeat(64)}))
  throwsCode(() => exchange({state: {status: 'DRAFT', files: bigFiles}, event: {type: 'approve'}, identity: id}), 'LIMIT')
  const bigLedger = Array.from({length: 513}, (_, i) => ({idempotencyKey: `k${i}`, manifestSha256: 'a'.repeat(64), status: 'DRAFT', receipt: null}))
  throwsCode(() => exchange({state: {status: 'DRAFT', ledger: bigLedger}, event: {type: 'approve'}, identity: id}), 'LIMIT')

  // Missing manifestSha256 when starting upload.
  throwsCode(() => exchange({state: {status: 'APPROVED', files: []}, event: {type: 'start-upload'}, identity: id}), 'INVALID_REQUEST')

  // Invalid loose relativePath.
  throwsCode(() => exchange({
    state: 'DISCOVERED',
    event: {type: 'loose-item', relativePath: '../escape', contentSha256: 'a'.repeat(64), explicitSelection: true},
    identity: inboxIdentity
  }), 'OUT_OF_SCOPE')
})


test('review: readback-verified and verified without report or non-boolean verified raise stable INVALID_REQUEST', () => {
  const pkg = makePackage()
  const hash = pkg.manifestSha256
  throwsCode(() => exchange({
    state: {status: 'VERIFYING', files: pkg.files, manifestSha256: hash},
    event: {type: 'readback-verified'},
    identity: outIdentity
  }), 'INVALID_REQUEST')
  throwsCode(() => exchange({
    state: {status: 'VERIFYING', files: pkg.files, manifestSha256: hash},
    event: {type: 'readback-verified', report: null},
    identity: outIdentity
  }), 'INVALID_REQUEST')
  throwsCode(() => exchange({
    state: {status: 'STAGED', files: pkg.files, manifestSha256: hash},
    event: {type: 'verified', ready: {present: true, manifestSha256: hash}},
    identity: inboxIdentity
  }), 'INVALID_REQUEST')
  throwsCode(() => exchange({
    state: {status: 'VERIFYING', files: pkg.files, manifestSha256: hash},
    event: {type: 'readback-verified', report: {verified: 'true'}},
    identity: outIdentity
  }), 'INVALID_REQUEST')
  throwsCode(() => exchange({
    state: {status: 'STAGED', files: pkg.files, manifestSha256: hash},
    event: {type: 'verified', report: {verified: 1}, ready: {present: true, manifestSha256: hash}},
    identity: inboxIdentity
  }), 'INVALID_REQUEST')
})

test('review: READY present without manifestSha256 never reaches WAITING_REPLY or CHECKED and converges via readback/PARTIAL', () => {
  const pkg = makePackage()
  const items = pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256}))

  const outState = {
    status: 'UNKNOWN_REMOTE', resumeStatus: 'READY', resumePending: 'write-ready', pending: 'inspect-remote',
    files: pkg.files, manifestSha256: pkg.manifestSha256, confirmed: pkg.files.map(f => f.path)
  }
  const rOut = checkStep(exchange({
    state: outState,
    event: {type: 'remote-inspected', items, manifestSha256: pkg.manifestSha256, ready: {present: true}},
    identity: outIdentity
  }))
  assert.notEqual(rOut.nextState.status, 'WAITING_REPLY')
  assert.equal(rOut.nextState.status, 'UNKNOWN_REMOTE')
  assert.equal(rOut.retryable, true)
  assert.ok(rOut.effect, 'further readback effect required')
  assert.equal(rOut.effect.type, 'readback-ready')

  const rAfterReadback = checkStep(exchange({
    state: rOut.nextState,
    event: {type: 'ready-verified', manifestSha256: pkg.manifestSha256, packageId: pkg.identity.packageId},
    identity: outIdentity
  }))
  assert.equal(rAfterReadback.nextState.status, 'WAITING_REPLY')
  assert.equal(rAfterReadback.effect, null)

  const outUploadingResume = {
    status: 'UNKNOWN_REMOTE', resumeStatus: 'UPLOADING', pending: 'inspect-remote', files: pkg.files, manifestSha256: pkg.manifestSha256
  }
  const rOut2 = checkStep(exchange({
    state: outUploadingResume,
    event: {type: 'remote-inspected', items, manifestSha256: pkg.manifestSha256, ready: {present: true}},
    identity: outIdentity
  }))
  assert.notEqual(rOut2.nextState.status, 'WAITING_REPLY')

  const inId = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  const rInVerified = checkStep(exchange({
    state: {status: 'STAGED', pending: 'verify-staged', files: pkg.files, manifestSha256: pkg.manifestSha256},
    event: {type: 'verified', report: {verified: true}, manifestSha256: pkg.manifestSha256, ready: {present: true}},
    identity: inId
  }))
  assert.notEqual(rInVerified.nextState.status, 'CHECKED')
  assert.equal(rInVerified.nextState.status, 'PARTIAL')
  assert.notEqual(rInVerified.effect?.type, 'preview')
  assert.equal(rInVerified.retryable, true)

  const rInInspect = checkStep(exchange({
    state: {status: 'UNKNOWN_REMOTE', resumeStatus: 'DISCOVERED', pending: 'inspect-remote', files: pkg.files, manifestSha256: pkg.manifestSha256},
    event: {type: 'remote-inspected', items, manifestSha256: pkg.manifestSha256, ready: {present: true}},
    identity: inId
  }))
  assert.equal(rInInspect.nextState.status, 'PARTIAL')
  assert.equal(rInInspect.effect, null)
  assert.equal(rInInspect.retryable, true)
})

test('review: providing mismatched packageId on readback/verify/inspect events is CONFLICT on outbox and inbox', () => {
  const pkg = makePackage()
  const wrong = 'pkg-OTHER'
  const items = pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256}))
  const inId = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})

  const cases = [
    [
      {status: 'VERIFYING', pending: 'readback-verify', files: pkg.files, manifestSha256: pkg.manifestSha256},
      {type: 'readback-verified', report: {verified: true}, manifestSha256: pkg.manifestSha256, packageId: wrong},
      outIdentity
    ],
    [
      {status: 'UNKNOWN_REMOTE', resumeStatus: 'READY', pending: 'inspect-remote', files: pkg.files, manifestSha256: pkg.manifestSha256},
      {type: 'remote-inspected', items, manifestSha256: pkg.manifestSha256, packageId: wrong, ready: {present: true, manifestSha256: pkg.manifestSha256}},
      outIdentity
    ],
    [
      {status: 'STAGED', pending: 'verify-staged', files: pkg.files, manifestSha256: pkg.manifestSha256},
      {type: 'verified', report: {verified: true}, manifestSha256: pkg.manifestSha256, packageId: wrong, ready: {present: true, manifestSha256: pkg.manifestSha256}},
      inId
    ],
    [
      {status: 'UNKNOWN_REMOTE', resumeStatus: 'DISCOVERED', pending: 'inspect-remote', files: pkg.files, manifestSha256: pkg.manifestSha256},
      {type: 'remote-inspected', items, manifestSha256: pkg.manifestSha256, packageId: wrong, ready: {present: true, manifestSha256: pkg.manifestSha256}},
      inId
    ]
  ]
  for (const [state, event, identity] of cases) {
    const res = checkStep(exchange({state, event, identity}))
    assert.equal(res.nextState.status, 'CONFLICT', `${event.type} with wrong packageId must be CONFLICT`)
    assert.equal(res.retryable, false)
    assert.deepEqual(res.effects, [])
    assert.equal(res.reason, 'PACKAGE_ID_CONFLICT')
  }

  const rNested = checkStep(exchange({
    state: {status: 'STAGED', pending: 'verify-staged', files: pkg.files, manifestSha256: pkg.manifestSha256},
    event: {
      type: 'verified', report: {verified: true}, manifestSha256: pkg.manifestSha256,
      ready: {present: true, manifestSha256: pkg.manifestSha256, packageId: wrong}
    },
    identity: inId
  }))
  assert.equal(rNested.nextState.status, 'CONFLICT')
  assert.equal(rNested.retryable, false)
  assert.deepEqual(rNested.effects, [])
})

test('review: uppercase event.manifestSha256 normalized to lowercase for bind, compare, state and replay', () => {
  const pkg = makePackage()
  const lower = pkg.manifestSha256
  const upper = lower.toUpperCase()
  assert.notEqual(upper, lower)

  const approveEvent = deepFreeze({type: 'approve', requestId: 'up-bind-1', manifestSha256: upper})
  const rApprove = checkStep(exchange({state: 'DRAFT', event: approveEvent, identity: outIdentity}))
  assert.equal(rApprove.nextState.manifestSha256, lower)
  assert.equal(approveEvent.manifestSha256, upper, 'frozen input must not be mutated in place')

  const rbEvent = deepFreeze({type: 'readback-verified', report: {verified: true}, manifestSha256: upper})
  const rRb = checkStep(exchange({
    state: {status: 'VERIFYING', files: pkg.files, manifestSha256: lower},
    event: rbEvent,
    identity: outIdentity
  }))
  assert.equal(rRb.nextState.status, 'READY')
  assert.equal(rRb.nextState.manifestSha256, lower)
  assert.equal(rRb.effect.type, 'write-ready')
  assert.equal(rRb.effect.manifestSha256, lower)

  const rReadyV = checkStep(exchange({
    state: rRb.nextState,
    event: {type: 'ready-verified', manifestSha256: upper, packageId: pkg.identity.packageId},
    identity: outIdentity
  }))
  assert.equal(rReadyV.nextState.status, 'WAITING_REPLY')

  const inId = makeIdentity({direction: 'inbox', packageId: pkg.identity.packageId})
  const rInV = checkStep(exchange({
    state: {status: 'STAGED', pending: 'verify-staged', files: pkg.files, manifestSha256: lower},
    event: {
      type: 'verified', report: {verified: true}, manifestSha256: upper,
      ready: {present: true, manifestSha256: upper}
    },
    identity: inId
  }))
  assert.equal(rInV.nextState.status, 'CHECKED')
  assert.equal(rInV.nextState.manifestSha256, lower)
  assert.equal(rInV.effect.manifestSha256, lower)

  const rInsp = checkStep(exchange({
    state: {
      status: 'UNKNOWN_REMOTE', resumeStatus: 'READY', pending: 'inspect-remote',
      files: pkg.files, manifestSha256: lower, confirmed: pkg.files.map(f => f.path)
    },
    event: {
      type: 'remote-inspected',
      items: pkg.files.map(f => ({path: f.path, bytes: f.bytes, sha256: f.sha256.toUpperCase()})),
      manifestSha256: upper,
      ready: {present: true, manifestSha256: upper}
    },
    identity: outIdentity
  }))
  assert.equal(rInsp.nextState.status, 'WAITING_REPLY')
  assert.equal(rInsp.nextState.manifestSha256, lower)

  const ledger = rReadyV.nextState.ledger
  const rLedger = checkStep(exchange({
    state: {status: 'DRAFT', ledger, manifestSha256: lower},
    event: {type: 'start-upload', manifestSha256: upper},
    identity: outIdentity
  }))
  assert.equal(rLedger.reason, 'IDEMPOTENT_LEDGER_REPLAY')
  assert.deepEqual(rLedger.receipt, rReadyV.nextState.committedReceipt)

  const rReq1 = checkStep(exchange({
    state: {status: 'DRAFT', files: pkg.files},
    event: {type: 'approve', requestId: 'case-req-1', manifestSha256: lower},
    identity: outIdentity
  }))
  const rReq2 = checkStep(exchange({
    state: rReq1.nextState,
    event: {type: 'approve', requestId: 'case-req-1', manifestSha256: upper},
    identity: outIdentity
  }))
  assert.equal(rReq2.reason, 'DUPLICATE_REQUEST_REPLAY')
  assert.deepEqual(rReq2.receipt, rReq1.receipt)

  const rPrev = checkStep(exchange({
    state: {status: 'CHECKED', pending: 'preview', files: pkg.files, manifestSha256: lower},
    event: {type: 'previewed', manifestSha256: upper},
    identity: inId
  }))
  assert.equal(rPrev.nextState.status, 'PREVIEWED')
  assert.equal(rPrev.effect, null)
})
