// R10.7 C02 media validation: real Windows FFmpeg/FFprobe synthesis and
// SSH Executor remote probes. Only touches the documented temp directories.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {mkdtemp, mkdir, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {release, type as osType} from 'node:os'
import {isDeepStrictEqual} from 'node:util'
import {local, ssh} from '@kaicreator/de-executor'
import {probeMedia} from '@kaicreator/de-core/media'

const SSH_HOST = process.env.DE_R107_SSH_HOST?.trim() || null
const FFMPEG = process.env.FFMPEG || 'ffmpeg'
const FFPROBE = process.env.FFPROBE || 'ffprobe'
const PROBE_FORMATS = 'wav,flac,mp3,aac,ogg,opus,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts'
const PROBE_ENTRIES = 'format=format_name,duration:stream=index,codec_type,codec_name,sample_rate,channels,width,height'
const expectedProbeArgs = path => [
  '-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', PROBE_FORMATS,
  '-show_entries', PROBE_ENTRIES, '-of', 'json', '-i', path
]
const SPECIAL_DIR = "媒体 课程 မြန်မာ (a&b) [x] #1 + @ ! % , ; = $ ' quote"
const SPECIAL_CHARS = "()[]#&+@!%,;=$'"
const GPU_PATTERN = /hwaccel|nvenc|qsv|vaapi|cuda|vulkan|amf|videotoolbox/i

const SAMPLES = [
  {
    id: 'wav-16000-mono-1s',
    layout: 'single-audio',
    file: "音频 测试 (a&b) [x] #1 + @ ! % , ; = $ 课.wav",
    ffmpegArgs: ['-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '1', '-c:a', 'pcm_s16le'],
    expect: {
      format: 'wav', duration: 1, tolerance: 0.05,
      streams: [{type: 'audio', codec: 'pcm_s16le', sampleRate: 16000, channels: 1}]
    }
  },
  {
    id: 'flac-44100-stereo-1.5s',
    layout: 'single-audio',
    file: '音频 မြန်မာ 缅甸 44k.flac',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '1.5', '-c:a', 'flac'],
    expect: {
      format: 'flac', duration: 1.5, tolerance: 0.05,
      streams: [{type: 'audio', codec: 'flac', sampleRate: 44100, channels: 2}]
    }
  },
  {
    id: 'mp3-48000-mono-2s',
    layout: 'single-audio',
    file: '录音 课程 48k.mp3',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '2', '-c:a', 'libmp3lame', '-b:a', '64k'],
    expect: {
      format: 'mp3', duration: 2, tolerance: 0.05,
      streams: [{type: 'audio', codec: 'mp3', sampleRate: 48000, channels: 1}]
    }
  },
  {
    id: 'mp4-160x96-10fps-1s-multistream',
    layout: 'video+audio',
    file: '视频 课程 မြန်မာ 160x96.mp4',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'testsrc2=size=160x96:rate=10', '-f', 'lavfi', '-i', 'anullsrc=r=32000:cl=mono',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-t', '1'],
    expect: {
      format: 'mov,mp4,m4a,3gp,3g2,mj2', duration: 1, tolerance: 0.05,
      streams: [
        {type: 'video', codec: 'h264', width: 160, height: 96},
        {type: 'audio', codec: 'aac', sampleRate: 32000, channels: 1}
      ]
    }
  },
  {
    id: 'mkv-320x240-15fps-2s-singlevideo',
    layout: 'single-video',
    file: '视频 测试 320x240.mkv',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=15', '-c:v', 'mpeg4', '-q:v', '5', '-threads', '1', '-t', '2'],
    expect: {
      format: 'matroska,webm', duration: 2, tolerance: 0.05,
      streams: [{type: 'video', codec: 'mpeg4', width: 320, height: 240}]
    }
  },
  {
    id: 'webm-128x72-8fps-1.5s-multistream',
    layout: 'video+audio',
    file: '视频 မြန်မာ webm 128x72 (ok).webm',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=8', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=stereo',
      '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '80k', '-c:a', 'libvorbis', '-q:a', '2', '-t', '1.5'],
    expect: {
      format: 'matroska,webm', duration: 1.5, tolerance: 0.05,
      streams: [
        {type: 'video', codec: 'vp8', width: 128, height: 72},
        {type: 'audio', codec: 'vorbis', sampleRate: 24000, channels: 2}
      ]
    }
  }
]

const REMOTE_SAMPLES = [
  {
    id: 'remote-wav-22050-stereo-1.25s',
    layout: 'single-audio',
    file: '音频 (测试) 课程.wav',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=stereo', '-t', '1.25', '-c:a', 'pcm_s16le'],
    expect: {
      format: 'wav', duration: 1.25, tolerance: 0.05,
      streams: [{type: 'audio', codec: 'pcm_s16le', sampleRate: 22050, channels: 2}]
    }
  },
  {
    id: 'remote-mp4-176x144-10fps-1s-multistream',
    layout: 'video+audio',
    file: '视频 (测试) 课程.mp4',
    ffmpegArgs: ['-f', 'lavfi', '-i', 'testsrc2=size=176x144:rate=10', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-t', '1'],
    expect: {
      format: 'mov,mp4,m4a,3gp,3g2,mj2', duration: 1, tolerance: 0.05,
      streams: [
        {type: 'video', codec: 'h264', width: 176, height: 144},
        {type: 'audio', codec: 'aac', sampleRate: 24000, channels: 1}
      ]
    }
  }
]

const clip = (text, limit = 1200) => {
  const value = String(text ?? '')
  return value.length > limit ? value.slice(0, limit) + '...' : value
}

const exists = async path => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

class Checks {
  constructor(scope) {
    this.scope = scope
    this.items = []
  }
  async run(name, fn) {
    const started = performance.now()
    try {
      const value = await fn()
      this.items.push({name, ok: true, durationMs: Math.round(performance.now() - started)})
      return {ok: true, value}
    } catch (error) {
      this.items.push({name, ok: false, code: error?.code, error: clip(error?.message ?? error),
        durationMs: Math.round(performance.now() - started)})
      return {ok: false, error}
    }
  }
  fail(name, error) {
    this.items.push({name, ok: false, code: error?.code, error: clip(error?.message ?? error)})
  }
  skip(name, reason) {
    this.items.push({name, ok: true, skipped: true, reason: clip(reason, 400), durationMs: 0})
  }
  summary() {
    const failures = this.items.filter(item => !item.ok).map(item => ({name: item.name, code: item.code, error: item.error}))
    return {
      total: this.items.length,
      passed: this.items.filter(item => item.ok && !item.skipped).length,
      skipped: this.items.filter(item => item.skipped).length,
      failed: failures.length,
      failures,
      items: this.items
    }
  }
}

function locate(program) {
  if (program.includes('/') || program.includes('\\')) return program
  const command = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(command, [program], {encoding: 'utf8', windowsHide: true})
  if (result.status === 0) return result.stdout.split(/\r?\n/).map(line => line.trim()).find(Boolean) || program
  return program
}

async function versionOf(executor, program) {
  const receipt = await executor.run({program, args: ['-version'], timeoutMs: 15000})
  assert.equal(receipt.status, 'completed', `${program} -version status ${receipt.status}`)
  assert.equal(receipt.exitCode, 0, `${program} -version exit ${receipt.exitCode}: ${receipt.stderr}`)
  return receipt.stdout.split(/\r?\n/).find(line => line.trim())?.trim() ?? ''
}

function track(inner) {
  const requests = []
  const receipts = []
  return {
    requests,
    receipts,
    async run(request, signal) {
      requests.push(structuredClone(request))
      const receipt = await inner.run(request, signal)
      receipts.push(receipt)
      return receipt
    }
  }
}

function stub(receiptOrFactory) {
  const requests = []
  return {
    requests,
    async run(request) {
      requests.push(structuredClone(request))
      return typeof receiptOrFactory === 'function'
        ? receiptOrFactory(request)
        : structuredClone(receiptOrFactory)
    }
  }
}

function assertFixedRequest(request, {path, program, timeoutMs = 15000}, counter) {
  assert.deepEqual(Object.keys(request).sort(), ['args', 'program', 'timeoutMs'])
  assert.equal(request.program, program)
  assert.equal(request.timeoutMs, timeoutMs)
  assert.deepEqual(request.args, expectedProbeArgs(path))
  counter.count++
}

function pathFeatures(path) {
  return {
    chinese: /[\u4e00-\u9fff]/u.test(path),
    burmese: /[\u1000-\u109f]/u.test(path),
    spaces: path.includes(' '),
    specialChars: [...SPECIAL_CHARS].every(char => path.includes(char))
  }
}

function normalizeNative(raw) {
  const rawFormat = raw?.format ?? {}
  const durationSeconds = rawFormat.duration === undefined || rawFormat.duration === 'N/A'
    ? null
    : Number(rawFormat.duration)
  const streams = (raw?.streams ?? []).filter(stream => ['audio', 'video'].includes(stream.codec_type)).map(stream => {
    const item = {index: stream.index, type: stream.codec_type, codec: stream.codec_name}
    if (stream.codec_type === 'audio') {
      if (stream.sample_rate !== undefined) item.sampleRate = Number(stream.sample_rate)
      if (stream.channels !== undefined) item.channels = stream.channels
    } else {
      if (stream.width !== undefined) item.width = stream.width
      if (stream.height !== undefined) item.height = stream.height
    }
    return item
  })
  return {format: rawFormat.format_name, durationSeconds, streams}
}

const sortedStreams = streams => [...streams].sort((a, b) => a.index - b.index)

function compareWithNative(probe, native) {
  const format = probe.format === native.format
  const bothNull = probe.durationSeconds === null && native.durationSeconds === null
  const durationDelta = bothNull ? 0
    : probe.durationSeconds === null || native.durationSeconds === null
      ? null
      : Math.abs(probe.durationSeconds - native.durationSeconds)
  const durationSeconds = bothNull || (durationDelta !== null && durationDelta <= 0.001)
  const streams = isDeepStrictEqual(sortedStreams(probe.streams), sortedStreams(native.streams))
  return {
    format,
    durationSeconds,
    streams,
    durationDelta,
    streamsChecked: probe.streams.length,
    streamIndices: probe.streams.map(stream => stream.index),
    ok: format && durationSeconds && streams
  }
}

function assertExpected(value, expected) {
  assert.equal(value.format, expected.format)
  assert.notEqual(value.durationSeconds, null)
  assert.ok(Math.abs(value.durationSeconds - expected.duration) <= expected.tolerance,
    `duration ${value.durationSeconds} not within ${expected.duration} +/- ${expected.tolerance}`)
  assert.equal(value.streams.length, expected.streams.length)
  for (const want of expected.streams) {
    const stream = value.streams.find(item => item.type === want.type)
    assert.ok(stream, `missing ${want.type} stream`)
    assert.equal(stream.codec, want.codec)
    if (want.sampleRate !== undefined) assert.equal(stream.sampleRate, want.sampleRate)
    if (want.channels !== undefined) assert.equal(stream.channels, want.channels)
    if (want.width !== undefined) assert.equal(stream.width, want.width)
    if (want.height !== undefined) assert.equal(stream.height, want.height)
  }
  assert.equal(new Set(value.streams.map(stream => stream.index)).size, value.streams.length)
  for (const stream of value.streams) assert.ok(Number.isSafeInteger(stream.index) && stream.index >= 0)
}

async function nativeLocal(path) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', '-i', path
  ], {encoding: 'utf8', windowsHide: true})
  assert.ifError(result.error)
  assert.equal(result.status, 0, `native ffprobe failed (${result.status}): ${result.stderr}`)
  return normalizeNative(JSON.parse(result.stdout))
}

async function captureRejection(fn) {
  try {
    const value = await fn()
    return {unexpectedSuccess: true, value}
  } catch (error) {
    return {code: error?.code ?? null, message: error?.message ?? String(error)}
  }
}

const localProbeHost = (executor, extra = {}) => ({
  executor,
  ...(process.env.FFPROBE ? {program: process.env.FFPROBE} : {}),
  ...extra
})

const sshProbeHost = (executor, extra = {}) => ({executor, program: 'ffprobe', ...extra})

const VALID_PAYLOAD = {
  format: {format_name: 'wav', duration: '1.25'},
  streams: [{index: 0, codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: '16000', channels: 1}]
}

async function runWindowsPhase(summary, log) {
  const section = summary.windows
  const WORK_ROOT = await mkdtemp(join(tmpdir(), 'de-r107-media-'))
  section.workDir = WORK_ROOT
  const localBase = local()
  const tracked = track(localBase)
  const fixedCounter = {count: 0}
  try {
    const sampleDir = join(WORK_ROOT, SPECIAL_DIR)
    const missingToolsDir = join(WORK_ROOT, 'missing-tools')
    const negativeDir = join(WORK_ROOT, 'negative 负例')
    await mkdir(sampleDir, {recursive: true})
    await mkdir(missingToolsDir, {recursive: true})
    await mkdir(negativeDir, {recursive: true})
    section.workDirPrepared = true

    const nodeMajor = Number(process.versions.node.split('.')[0])
    const ffmpegVersion = await versionOf(localBase, FFMPEG)
    const ffprobeVersion = await versionOf(localBase, FFPROBE)
    section.tools = {
      ffmpeg: {program: FFMPEG, located: locate(FFMPEG), version: ffmpegVersion,
        source: process.env.FFMPEG ? 'env FFMPEG' : 'PATH'},
      ffprobe: {program: FFPROBE, located: locate(FFPROBE), version: ffprobeVersion,
        source: process.env.FFPROBE ? 'env FFPROBE' : 'PATH'}
    }
    await log.run('windows.node-and-tools', async () => {
      assert.equal(process.platform, 'win32')
      assert.ok(nodeMajor >= 24, `node major ${nodeMajor}`)
      assert.match(ffmpegVersion, /ffmpeg version/i)
      assert.match(ffprobeVersion, /ffprobe version/i)
    })

    const samplePaths = new Map()
    for (const sample of SAMPLES) {
      const path = join(sampleDir, sample.file)
      samplePaths.set(sample.id, path)
      const record = {id: sample.id, path, layout: sample.layout, ok: false}
      section.validMedia.push(record)
      await log.run(`windows.sample.${sample.id}`, async () => {
        const features = pathFeatures(path)
        record.pathFeatures = features
        assert.deepEqual(features, {chinese: true, burmese: true, spaces: true, specialChars: true})
        assert.ok(!sample.ffmpegArgs.some(arg => GPU_PATTERN.test(arg)), 'software codecs only')
        const synthArgs = ['-nostdin', '-v', 'error', '-y', ...sample.ffmpegArgs, path]
        const synth = await localBase.run({program: FFMPEG, args: synthArgs, timeoutMs: 60000})
        assert.equal(synth.status, 'completed', synth.stderr)
        assert.equal(synth.exitCode, 0, synth.stderr)
        const fileInfo = await stat(path)
        assert.ok(fileInfo.isFile() && fileInfo.size > 0)
        record.synthesis = {
          tool: FFMPEG, args: synthArgs, bytes: fileInfo.size,
          note: 'lavfi synthetic silence/testsrc2; software codecs only, no GPU'
        }
        const beforeRequests = tracked.requests.length
        const beforeReceipts = tracked.receipts.length
        const value = await probeMedia(localProbeHost(tracked), path)
        assert.equal(tracked.requests.length, beforeRequests + 1)
        assert.equal(tracked.receipts.length, beforeReceipts + 1)
        assertFixedRequest(tracked.requests.at(-1), {path, program: FFPROBE}, fixedCounter)
        const receipt = tracked.receipts.at(-1)
        assert.equal(receipt.status, 'completed')
        assert.equal(receipt.exitCode, 0)
        record.probe = value
        record.argvMatched = true
        const native = await nativeLocal(path)
        record.native = native
        const comparison = compareWithNative(value, native)
        record.match = comparison
        assert.ok(comparison.format, `format mismatch: probe=${value.format} native=${native.format}`)
        assert.ok(comparison.durationSeconds,
          `duration mismatch: probe=${value.durationSeconds} native=${native.durationSeconds}`)
        assert.ok(comparison.streams, `streams mismatch: ${JSON.stringify({probe: value.streams, native: native.streams})}`)
        assertExpected(value, sample.expect)
        record.match.expected = true
        record.ok = true
      })
    }

    const wavPath = samplePaths.get(SAMPLES[0].id)
    await log.run('windows.fixed-argv', async () => {
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const value = await probeMedia(localProbeHost(tracked, {timeoutMs: 4321}), wavPath)
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      const request = tracked.requests.at(-1)
      assertFixedRequest(request, {path: wavPath, program: FFPROBE, timeoutMs: 4321}, fixedCounter)
      assert.equal(tracked.receipts.at(-1).status, 'completed')
      assert.equal(tracked.receipts.at(-1).exitCode, 0)
      assert.equal(value.format, 'wav')
      section.fixedArgv = {
        program: request.program,
        timeoutMs: request.timeoutMs,
        args: request.args,
        keys: Object.keys(request).sort(),
        template: expectedProbeArgs('<authorized absolute path>'),
        verifiedOn: wavPath,
        verifiedFormat: value.format
      }
    })

    // Real files that ffprobe must reject with PROBE_FAILED.
    const mp4Path = samplePaths.get('mp4-160x96-10fps-1s-multistream')
    const negativeCases = [
      {name: 'empty-wav', kind: 'empty', file: '空 文件.wav',
        prepare: async path => writeFile(path, Buffer.alloc(0))},
      {name: 'corrupt-mp4', kind: 'corrupt', file: '损坏 文件.mp4',
        prepare: async path => writeFile(path, 'not a media container payload\n')},
      {name: 'truncated-mp4', kind: 'truncated', file: '截断 视频.mp4',
        prepare: async path => writeFile(path, (await readFile(mp4Path)).subarray(0, 64))},
      {name: 'truncated-wav', kind: 'truncated', file: '截断 音频.wav',
        prepare: async path => writeFile(path, (await readFile(wavPath)).subarray(0, 24))},
      {name: 'nonmedia-text', kind: 'non-media', file: '文本 文件.txt',
        prepare: async path => writeFile(path, 'plain text, not audio or video\n')},
      {name: 'missing-file', kind: 'missing-file', file: '缺失 文件.mp4',
        prepare: async path => rm(path, {force: true})}
    ]
    for (const test of negativeCases) {
      await log.run(`windows.failure-file.${test.name}`, async () => {
        const path = join(negativeDir, test.file)
        await test.prepare(path)
        if (test.kind === 'missing-file') assert.equal(await exists(path), false)
        else assert.ok((await stat(path)).isFile())
        const beforeRequests = tracked.requests.length
        const beforeReceipts = tracked.receipts.length
        const observed = await captureRejection(() => probeMedia(localProbeHost(tracked), path))
        const entry = {
          name: test.name, kind: test.kind, source: 'real', path,
          expectedCode: 'PROBE_FAILED', observedCode: observed.code ?? null, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 240)
        assert.equal(observed.code, 'PROBE_FAILED', `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(tracked.requests.length, beforeRequests + 1)
        assert.equal(tracked.receipts.length, beforeReceipts + 1)
        assertFixedRequest(tracked.requests.at(-1), {path, program: FFPROBE}, fixedCounter)
        const receipt = tracked.receipts.at(-1)
        entry.argvMatched = true
        entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
        assert.equal(receipt.status, 'failed')
        assert.notEqual(receipt.exitCode, 0)
        entry.ok = true
      })
    }

    // Path, URL and flag-injection rejection must happen before Executor.run.
    const invalidPaths = [
      {label: 'empty', kind: 'invalid-path', value: ''},
      {label: 'relative', kind: 'invalid-path', value: 'relative.mp4'},
      {label: 'flag-short', kind: 'invalid-path', value: '-h'},
      {label: 'flag-long', kind: 'invalid-path', value: '-show_streams'},
      {label: 'flag-leading-with-path', kind: 'invalid-path', value: '-show_streams D:\\authorized.wav'},
      {label: 'url-https', kind: 'url', value: 'https://example.org/a.wav'},
      {label: 'url-http', kind: 'url', value: 'http://127.0.0.1/a.wav'},
      {label: 'url-rtsp', kind: 'url', value: 'rtsp://example.org/a.wav'},
      {label: 'url-file', kind: 'url', value: 'file:///D:/a.wav'},
      {label: 'url-data', kind: 'url', value: 'data:audio/wav;base64,AAAA'},
      {label: 'unc-posix', kind: 'invalid-path', value: '//server/share/a.wav'},
      {label: 'unc-win', kind: 'invalid-path', value: '\\\\server\\share\\a.wav'},
      {label: 'drive-relative', kind: 'invalid-path', value: 'C:relative.wav'},
      {label: 'nul-byte', kind: 'invalid-path', value: 'D:\\a.wav\0'},
      {label: 'non-string-null', kind: 'invalid-path', value: null},
      {label: 'non-string-number', kind: 'invalid-path', value: 42},
      {label: 'non-string-array', kind: 'invalid-path', value: ['D:\\a.wav']}
    ]
    for (const test of invalidPaths) {
      await log.run(`windows.reject.${test.label}`, async () => {
        const beforeRequests = tracked.requests.length
        const observed = await captureRejection(() => probeMedia(localProbeHost(tracked), test.value))
        const entry = {
          name: test.label, kind: test.kind, source: 'real', input: test.value,
          expectedCode: 'PATH', observedCode: observed.code ?? null,
          executorCalled: tracked.requests.length > beforeRequests, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, 'PATH', `${test.label}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(tracked.requests.length, beforeRequests, `${test.label}: executor must not run`)
        entry.executorCalled = false
        entry.ok = true
      })
    }

    await log.run('windows.reject.extra-argument', async () => {
      const path = wavPath + ' -show_streams'
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() => probeMedia(localProbeHost(tracked), path))
      const entry = {
        name: 'extra-argument-in-path', kind: 'extra-argument', source: 'real', input: path,
        expectedCode: 'PROBE_FAILED', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(observed.code, 'PROBE_FAILED', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      const request = tracked.requests.at(-1)
      assertFixedRequest(request, {path, program: FFPROBE}, fixedCounter)
      assert.equal(request.args.length, 12)
      assert.equal(request.args.at(-1), path)
      const receipt = tracked.receipts.at(-1)
      entry.argCount = request.args.length
      entry.lastArg = request.args.at(-1)
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'failed')
      assert.notEqual(receipt.exitCode, 0)
      entry.ok = true
    })

    // Missing ffprobe executable on the local Executor.
    const missingPrograms = [
      {name: 'missing-absolute', program: join(missingToolsDir, 'ffprobe.exe')},
      {name: 'missing-bare-name', program: 'de-r107-no-such-ffprobe'}
    ]
    for (const test of missingPrograms) {
      await log.run(`windows.missing-tool.${test.name}`, async () => {
        const beforeRequests = tracked.requests.length
        const beforeReceipts = tracked.receipts.length
        const observed = await captureRejection(() =>
          probeMedia(localProbeHost(tracked, {program: test.program}), wavPath))
        const entry = {
          name: test.name, kind: 'missing-tool', source: 'real', input: test.program, path: wavPath,
          expectedCode: 'TOOL_MISSING', observedCode: observed.code ?? null, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, 'TOOL_MISSING', `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(tracked.requests.length, beforeRequests + 1)
        assert.equal(tracked.receipts.length, beforeReceipts + 1)
        assertFixedRequest(tracked.requests.at(-1), {path: wavPath, program: test.program}, fixedCounter)
        const receipt = tracked.receipts.at(-1)
        entry.argvMatched = true
        entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
        assert.equal(receipt.status, 'failed')
        assert.equal(receipt.exitCode, null)
        assert.equal(receipt.code, 'ENOENT')
        entry.ok = true
      })
    }

    // Illegal program configuration: rejected by Executor validation or not split.
    const programCases = [
      {name: 'empty-program', program: '', expected: 'INVALID_REQUEST', spawn: false},
      {name: 'nul-program', program: 'ffprobe\0', expected: 'INVALID_REQUEST', spawn: false},
      {name: 'non-string-program', program: 42, expected: 'INVALID_REQUEST', spawn: false},
      {name: 'program-with-extra-args', program: 'ffprobe -show_streams', expected: 'TOOL_MISSING', spawn: true}
    ]
    for (const test of programCases) {
      await log.run(`windows.invalid-program.${test.name}`, async () => {
        const beforeRequests = tracked.requests.length
        const beforeReceipts = tracked.receipts.length
        const observed = await captureRejection(() =>
          probeMedia(localProbeHost(tracked, {program: test.program}), wavPath))
        const entry = {
          name: test.name, kind: 'invalid-program', source: 'real', input: test.program, path: wavPath,
          expectedCode: test.expected, observedCode: observed.code ?? null, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, test.expected, `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(tracked.requests.length, beforeRequests + 1)
        assertFixedRequest(tracked.requests.at(-1), {path: wavPath, program: test.program}, fixedCounter)
        entry.argvMatched = true
        if (test.spawn) {
          assert.equal(tracked.receipts.length, beforeReceipts + 1)
          const receipt = tracked.receipts.at(-1)
          entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
          assert.equal(receipt.status, 'failed')
          assert.equal(receipt.exitCode, null)
          assert.equal(receipt.code, 'ENOENT')
        } else {
          assert.equal(tracked.receipts.length, beforeReceipts)
        }
        entry.ok = true
      })
    }

    // Real timeout, cancellation and output limit branches.
    await log.run('windows.timeout-real', async () => {
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() =>
        probeMedia(localProbeHost(tracked, {timeoutMs: 1}), wavPath))
      const entry = {
        name: 'timeout-real', kind: 'timeout', source: 'real', hostTimeoutMs: 1, path: wavPath,
        expectedCode: 'TIMEOUT', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(observed.code, 'TIMEOUT', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      assertFixedRequest(tracked.requests.at(-1), {path: wavPath, program: FFPROBE, timeoutMs: 1}, fixedCounter)
      const receipt = tracked.receipts.at(-1)
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'timeout')
      assert.equal(receipt.exitCode, null)
      assert.equal(receipt.code, 'TIMEOUT')
      entry.ok = true
    })

    await log.run('windows.cancel-preaborted', async () => {
      const beforeRequests = tracked.requests.length
      const observed = await captureRejection(() =>
        probeMedia(localProbeHost(tracked), wavPath, AbortSignal.abort()))
      const entry = {
        name: 'cancel-preaborted', kind: 'cancel', source: 'real', path: wavPath,
        expectedCode: 'CANCELLED', observedCode: observed.code ?? null, requestsIssued: 0, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(observed.code, 'CANCELLED', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests)
      entry.requestsIssued = tracked.requests.length - beforeRequests
      entry.ok = true
    })

    await log.run('windows.cancel-midflight', async () => {
      const controller = new AbortController()
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() => {
        const pending = probeMedia(localProbeHost(tracked), wavPath, controller.signal)
        setImmediate(() => controller.abort())
        return pending
      })
      const entry = {
        name: 'cancel-midflight', kind: 'cancel', source: 'real', path: wavPath,
        expectedCode: 'CANCELLED', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(observed.code, 'CANCELLED', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      assertFixedRequest(tracked.requests.at(-1), {path: wavPath, program: FFPROBE}, fixedCounter)
      const receipt = tracked.receipts.at(-1)
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'cancelled')
      assert.equal(receipt.exitCode, null)
      assert.equal(receipt.code, 'CANCELLED')
      entry.ok = true
    })

    await log.run('windows.output-limit-real', async () => {
      const limitTracked = track(local({maxOutput: 16}))
      const observed = await captureRejection(() => probeMedia(localProbeHost(limitTracked), wavPath))
      const entry = {
        name: 'output-limit-real', kind: 'output-limit', source: 'real', maxOutput: 16, path: wavPath,
        expectedCode: 'LIMIT', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(observed.code, 'LIMIT', observed.message ?? 'unexpected success')
      assert.equal(limitTracked.requests.length, 1)
      assert.equal(limitTracked.receipts.length, 1)
      assertFixedRequest(limitTracked.requests[0], {path: wavPath, program: FFPROBE}, fixedCounter)
      const receipt = limitTracked.receipts[0]
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'limit')
      assert.equal(receipt.exitCode, null)
      assert.equal(receipt.code, 'LIMIT')
      entry.ok = true
    })

    // Synthetic Executor receipts for deterministic malformed / incomplete metadata.
    const syntheticPath = join(WORK_ROOT, 'synthetic-probe.wav')
    const syntheticNote = 'Executor stub receipt; branch is deterministic without a real ffprobe process'
    const malformedCases = [
      {name: 'truncated-json', stdout: '{'},
      {name: 'empty-stdout', stdout: ''},
      {name: 'json-null', stdout: 'null'},
      {name: 'duplicate-key', stdout: '{"format":{"format_name":"wav","format_name":"mp3"},"streams":[{"index":0,"codec_type":"audio","codec_name":"pcm_s16le"}]}'},
      {name: 'streams-not-array', stdout: '{"format":{"format_name":"wav"},"streams":{}}'},
      {name: 'format-missing', stdout: '{"streams":[{"index":0,"codec_type":"audio","codec_name":"pcm_s16le"}]}'}
    ]
    for (const test of malformedCases) {
      await log.run(`windows.synthetic-json.${test.name}`, async () => {
        const executor = stub({status: 'completed', exitCode: 0, stdout: test.stdout, stderr: ''})
        const observed = await captureRejection(() => probeMedia(localProbeHost(executor), syntheticPath))
        const entry = {
          name: test.name, kind: 'malformed-json', source: 'synthetic-executor', synthetic: true,
          receiptSource: syntheticNote, expectedCode: 'INVALID_MEDIA', observedCode: observed.code ?? null, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, 'INVALID_MEDIA', `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(executor.requests.length, 1)
        assertFixedRequest(executor.requests[0], {path: syntheticPath, program: FFPROBE}, fixedCounter)
        entry.argvMatched = true
        entry.ok = true
      })
    }

    const requiredStreamCases = [
      {name: 'stream-missing-index', payload: {format: {format_name: 'wav', duration: '1'},
        streams: [{codec_type: 'audio', codec_name: 'pcm_s16le'}]}},
      {name: 'stream-missing-codec-type', payload: {format: {format_name: 'wav', duration: '1'},
        streams: [{index: 0, codec_name: 'pcm_s16le'}]}},
      {name: 'stream-missing-codec-name', payload: {format: {format_name: 'wav', duration: '1'},
        streams: [{index: 0, codec_type: 'audio'}]}},
      {name: 'streams-empty', payload: {format: {format_name: 'wav', duration: '1'}, streams: []}},
      {name: 'streams-missing', payload: {format: {format_name: 'wav', duration: '1'}}},
      {name: 'format-name-missing', payload: {format: {duration: '1'},
        streams: [{index: 0, codec_type: 'audio', codec_name: 'pcm_s16le'}]}},
      {name: 'subtitle-only-stream', payload: {format: {format_name: 'matroska,webm', duration: '1'},
        streams: [{index: 0, codec_type: 'subtitle', codec_name: 'subrip'}]}},
      {name: 'sample-rate-invalid', payload: {format: {format_name: 'wav', duration: '1'},
        streams: [{index: 0, codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: 'N/A', channels: 1}]}},
      {name: 'duration-nonnumeric', payload: {format: {format_name: 'wav', duration: 'abc'},
        streams: [{index: 0, codec_type: 'audio', codec_name: 'pcm_s16le'}]}}
    ]
    for (const test of requiredStreamCases) {
      await log.run(`windows.synthetic-streams.${test.name}`, async () => {
        const executor = stub({status: 'completed', exitCode: 0, stdout: JSON.stringify(test.payload), stderr: ''})
        const observed = await captureRejection(() => probeMedia(localProbeHost(executor), syntheticPath))
        const entry = {
          name: test.name, kind: 'missing-stream-field', source: 'synthetic-executor', synthetic: true,
          receiptSource: syntheticNote, expectedCode: 'INVALID_MEDIA', observedCode: observed.code ?? null, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, 'INVALID_MEDIA', `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(executor.requests.length, 1)
        assertFixedRequest(executor.requests[0], {path: syntheticPath, program: FFPROBE}, fixedCounter)
        entry.argvMatched = true
        entry.ok = true
      })
    }

    const compatibilityCases = [
      {
        name: 'missing-duration',
        payload: {format: {format_name: 'wav'}, streams: [
          {index: 0, codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: '16000', channels: 1}]},
        verify: value => {
          assert.equal(value.durationSeconds, null)
          assert.equal(value.format, 'wav')
          assert.equal(value.streams[0].sampleRate, 16000)
          assert.equal(value.streams[0].channels, 1)
        }
      },
      {
        name: 'duration-N/A',
        payload: {format: {format_name: 'wav', duration: 'N/A'}, streams: [
          {index: 0, codec_type: 'audio', codec_name: 'pcm_s16le', sample_rate: '16000', channels: 1}]},
        verify: value => assert.equal(value.durationSeconds, null)
      },
      {
        name: 'missing-optional-stream-fields',
        payload: {format: {format_name: 'wav', duration: '1'}, streams: [
          {index: 0, codec_type: 'audio', codec_name: 'pcm_s16le'},
          {index: 1, codec_type: 'video', codec_name: 'h264'}]},
        verify: value => {
          for (const stream of value.streams) assert.deepEqual(Object.keys(stream).sort(), ['codec', 'index', 'type'])
        }
      }
    ]
    for (const test of compatibilityCases) {
      await log.run(`windows.synthetic-compat.${test.name}`, async () => {
        const executor = stub({status: 'completed', exitCode: 0, stdout: JSON.stringify(test.payload), stderr: ''})
        const value = await probeMedia(localProbeHost(executor), syntheticPath)
        const entry = {
          name: test.name, kind: 'metadata-tolerance', source: 'synthetic-executor', synthetic: true,
          receiptSource: syntheticNote, result: value, ok: false
        }
        section.compatibilityProbes.push(entry)
        test.verify(value)
        assert.equal(executor.requests.length, 1)
        assertFixedRequest(executor.requests[0], {path: syntheticPath, program: FFPROBE}, fixedCounter)
        entry.argvMatched = true
        entry.ok = true
      })
    }

    // Terminal status receipts: UNKNOWN must never be reported as success, even
    // when stdout contains a well-formed media payload.
    const terminalCases = [
      {name: 'unknown-valid-stdout', kind: 'terminal-status',
        receipt: {status: 'unknown', code: 'SSH_TRANSPORT', exitCode: 255,
          stdout: JSON.stringify(VALID_PAYLOAD), stderr: 'transport lost'},
        expected: 'UNKNOWN', validStdout: true},
      {name: 'unknown-cancelled-valid-stdout', kind: 'terminal-status',
        receipt: {status: 'unknown', code: 'CANCELLED', exitCode: null,
          stdout: JSON.stringify(VALID_PAYLOAD), stderr: ''},
        expected: 'UNKNOWN', validStdout: true},
      {name: 'unknown-timeout-receipt', kind: 'terminal-status',
        receipt: {status: 'unknown', code: 'TIMEOUT', exitCode: null, stdout: '', stderr: ''},
        expected: 'UNKNOWN', validStdout: false},
      {name: 'local-timeout-receipt', kind: 'timeout',
        receipt: {status: 'timeout', code: 'TIMEOUT', exitCode: null, stdout: '', stderr: ''},
        expected: 'TIMEOUT', validStdout: false}
    ]
    for (const test of terminalCases) {
      await log.run(`windows.synthetic-terminal.${test.name}`, async () => {
        const executor = stub(test.receipt)
        const observed = await captureRejection(() => probeMedia(localProbeHost(executor), syntheticPath))
        const entry = {
          name: test.name, kind: test.kind, source: 'synthetic-executor', synthetic: true,
          receiptSource: syntheticNote, expectedCode: test.expected, observedCode: observed.code ?? null,
          validStdoutSupplied: test.validStdout,
          receipt: {status: test.receipt.status, code: test.receipt.code, exitCode: test.receipt.exitCode},
          reportedSuccess: false, ok: false
        }
        section.failureProbes.push(entry)
        if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
        else entry.message = clip(observed.message, 200)
        assert.equal(observed.code, test.expected, `${test.name}: ${observed.message ?? 'unexpected success'}`)
        assert.equal(executor.requests.length, 1)
        assertFixedRequest(executor.requests[0], {path: syntheticPath, program: FFPROBE}, fixedCounter)
        entry.argvMatched = true
        entry.ok = true
      })
    }

    // An uncertain remote outcome stays UNKNOWN even when the caller's signal
    // was aborted while the receipt was in flight; it must not become CANCELLED
    // or success.
    await log.run('windows.synthetic-terminal.unknown-cancelled-aborted-signal', async () => {
      const controller = new AbortController()
      const executor = stub(() => {
        controller.abort()
        return {
          status: 'unknown', code: 'CANCELLED', exitCode: null,
          stdout: JSON.stringify(VALID_PAYLOAD), stderr: ''
        }
      })
      const observed = await captureRejection(() =>
        probeMedia(localProbeHost(executor), syntheticPath, controller.signal))
      const entry = {
        name: 'unknown-cancelled-aborted-signal', kind: 'terminal-status',
        source: 'synthetic-executor', synthetic: true, receiptSource: syntheticNote,
        expectedCode: 'UNKNOWN', observedCode: observed.code ?? null,
        signalAbortedDuringRun: controller.signal.aborted,
        receipt: {status: 'unknown', code: 'CANCELLED', exitCode: null},
        reportedSuccess: false, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 200)
      assert.equal(controller.signal.aborted, true)
      assert.equal(observed.code, 'UNKNOWN', observed.message ?? 'unexpected success')
      assert.equal(executor.requests.length, 1)
      assertFixedRequest(executor.requests[0], {path: syntheticPath, program: FFPROBE}, fixedCounter)
      entry.argvMatched = true
      entry.ok = true
    })

    const completedSamples = section.validMedia.filter(record => record.ok)
    section.coverage = {
      formats: [...new Set(completedSamples.map(record => record.probe.format))],
      sampleRates: [...new Set(SAMPLES.flatMap(sample =>
        sample.expect.streams.map(stream => stream.sampleRate).filter(value => value !== undefined)))],
      channels: [...new Set(SAMPLES.flatMap(sample =>
        sample.expect.streams.map(stream => stream.channels).filter(value => value !== undefined)))],
      resolutions: [...new Set(SAMPLES.flatMap(sample =>
        sample.expect.streams.filter(stream => stream.width !== undefined).map(stream => `${stream.width}x${stream.height}`)))],
      durations: [...new Set(SAMPLES.map(sample => sample.expect.duration))],
      layouts: [...new Set(SAMPLES.map(sample => sample.layout))],
      paths: 'Chinese, Burmese, spaces and legal special characters ()[]#&+@!%,;=$\' on every valid sample'
    }
    await log.run('windows.coverage', async () => {
      assert.equal(completedSamples.length, SAMPLES.length)
      assert.ok(section.coverage.sampleRates.length >= 4)
      assert.ok(section.coverage.channels.length >= 2)
      assert.ok(section.coverage.resolutions.length >= 3)
      assert.ok(section.coverage.durations.length >= 3)
      assert.deepEqual([...section.coverage.layouts].sort(), ['single-audio', 'single-video', 'video+audio'])
    })
  } finally {
    await log.run('windows.cleanup', async () => {
      await rm(WORK_ROOT, {recursive: true, force: true})
      assert.equal(await exists(WORK_ROOT), false)
    })
    section.workDirCleaned = !(await exists(WORK_ROOT))
    section.fixedArgv.checkedRequests = fixedCounter.count
  }
}

async function runSshPhase(summary, log) {
  const section = summary.ssh
  if (!SSH_HOST) {
    section.status = 'skipped'
    section.skipped = true
    section.skippedReason = 'Set DE_R107_SSH_HOST to explicitly enable the remote probe'
    log.skip('ssh.available', section.skippedReason)
    return
  }
  const sshExecutor = ssh({host: SSH_HOST})
  const tracked = track(sshExecutor)
  const fixedCounter = {count: 0}
  let remoteDir = null
  let available = false
  try {
    let availability
    try {
      availability = await sshExecutor.run({program: 'true', timeoutMs: 8000})
    } catch (error) {
      availability = {status: 'failed', exitCode: null, code: error?.code, error: error?.message}
    }
    section.availability = {
      status: availability.status, exitCode: availability.exitCode,
      code: availability.code, durationMs: availability.durationMs
    }
    if (availability.status !== 'completed' || availability.exitCode !== 0) {
      section.status = 'skipped'
      section.skipped = true
      section.skippedReason = `SSH unavailable: status=${availability.status} exit=${availability.exitCode ?? 'null'} code=${availability.code ?? 'none'}`
      log.skip('ssh.available', section.skippedReason)
      return
    }
    available = true
    await log.run('ssh.available', async () => {
      assert.equal(availability.status, 'completed')
      assert.equal(availability.exitCode, 0)
    })

    await log.run('ssh.identity-and-versions', async () => {
      const script = [
        `printf 'USER=%s\\n' "$(whoami)"`,
        `printf 'UNAME=%s\\n' "$(uname -srm)"`,
        `printf 'FFMPEG=%s\\n' "$(ffmpeg -version 2>/dev/null | head -n 1)"`,
        `printf 'FFPROBE=%s\\n' "$(ffprobe -version 2>/dev/null | head -n 1)"`,
        `printf 'LOCALE=%s\\n' "$LANG"`
      ].join('; ')
      const receipt = await sshExecutor.run({program: 'sh', args: ['-c', script], timeoutMs: 30000})
      assert.equal(receipt.status, 'completed', receipt.stderr)
      assert.equal(receipt.exitCode, 0, receipt.stderr)
      const fields = Object.fromEntries(receipt.stdout.split(/\r?\n/).map(line => {
        const index = line.indexOf('=')
        return index > 0 ? [line.slice(0, index), line.slice(index + 1)] : null
      }).filter(Boolean))
      section.versions = {
        user: fields.USER, uname: fields.UNAME, ffmpeg: fields.FFMPEG,
        ffprobe: fields.FFPROBE, locale: fields.LOCALE
      }
      assert.equal(fields.USER, 'cc')
      assert.match(fields.UNAME ?? '', /Linux/)
      assert.match(fields.FFMPEG ?? '', /ffmpeg version/)
      assert.match(fields.FFPROBE ?? '', /ffprobe version/)
    })

    await log.run('ssh.temp-dir', async () => {
      const receipt = await sshExecutor.run({
        program: 'mktemp', args: ['-d', '/tmp/de-r107-XXXXXX'], timeoutMs: 10000
      })
      assert.equal(receipt.status, 'completed', receipt.stderr)
      assert.equal(receipt.exitCode, 0, receipt.stderr)
      const dir = receipt.stdout.trim()
      assert.match(dir, /^\/tmp\/de-r107-[A-Za-z0-9]+$/)
      remoteDir = dir
      section.remoteDir = dir
      section.tempDir = {
        createdBy: 'mktemp -d /tmp/de-r107-XXXXXX', path: dir,
        receipt: {status: receipt.status, exitCode: receipt.exitCode}
      }
    })
    if (!remoteDir) throw new Error('remote temp directory was not created')

    const remoteSub = `${remoteDir}/课程 素材 မြန်မာ`
    await log.run('ssh.prepare-paths', async () => {
      const receipt = await sshExecutor.run({
        program: 'mkdir', args: ['-p', remoteSub], timeoutMs: 10000
      })
      assert.equal(receipt.status, 'completed', receipt.stderr)
      assert.equal(receipt.exitCode, 0, receipt.stderr)
      const features = pathFeatures(remoteSub)
      assert.equal(features.chinese, true)
      assert.equal(features.burmese, true)
      assert.equal(features.spaces, true)
      section.pathFeatures = {
        chinese: true, burmese: true, spaces: true, specialChars: false,
        note: 'Chinese, Burmese and spaces; ssh Executor quotes every remote word'
      }
    })

    const remoteSamplePaths = new Map()
    for (const sample of REMOTE_SAMPLES) {
      const path = `${remoteSub}/${sample.file}`
      remoteSamplePaths.set(sample.id, path)
      const record = {id: sample.id, path, layout: sample.layout, ok: false}
      section.samples.push(record)
      await log.run(`ssh.sample.${sample.id}`, async () => {
        assert.ok(!sample.ffmpegArgs.some(arg => GPU_PATTERN.test(arg)), 'software remote encoders only')
        const synthArgs = ['-nostdin', '-v', 'error', '-y', ...sample.ffmpegArgs, path]
        const synth = await sshExecutor.run({program: 'ffmpeg', args: synthArgs, timeoutMs: 60000})
        assert.equal(synth.status, 'completed', synth.stderr)
        assert.equal(synth.exitCode, 0, synth.stderr)
        record.synthesis = {
          tool: 'remote ffmpeg via ssh Executor', args: synthArgs, gpu: false,
          note: 'lavfi synthetic silence/testsrc2 with software encoders; no GPU or hwaccel'
        }
        const features = pathFeatures(path)
        record.pathFeatures = features
        assert.equal(features.chinese, true)
        assert.equal(features.burmese, true)
        assert.equal(features.spaces, true)
        const beforeRequests = tracked.requests.length
        const beforeReceipts = tracked.receipts.length
        const value = await probeMedia(sshProbeHost(tracked), path)
        assert.equal(tracked.requests.length, beforeRequests + 1)
        assert.equal(tracked.receipts.length, beforeReceipts + 1)
        assertFixedRequest(tracked.requests.at(-1), {path, program: 'ffprobe'}, fixedCounter)
        const receipt = tracked.receipts.at(-1)
        assert.equal(receipt.status, 'completed')
        assert.equal(receipt.exitCode, 0)
        record.probe = value
        record.argvMatched = true
        const raw = await sshExecutor.run({
          program: 'ffprobe',
          args: ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', '-i', path],
          timeoutMs: 20000
        })
        assert.equal(raw.status, 'completed', raw.stderr)
        assert.equal(raw.exitCode, 0, raw.stderr)
        const native = normalizeNative(JSON.parse(raw.stdout))
        record.native = native
        const comparison = compareWithNative(value, native)
        record.match = comparison
        assert.ok(comparison.format, `format mismatch: probe=${value.format} native=${native.format}`)
        assert.ok(comparison.durationSeconds,
          `duration mismatch: probe=${value.durationSeconds} native=${native.durationSeconds}`)
        assert.ok(comparison.streams, `streams mismatch: ${JSON.stringify({probe: value.streams, native: native.streams})}`)
        assertExpected(value, sample.expect)
        record.match.expected = true
        record.ok = true
      })
    }

    const remoteWav = remoteSamplePaths.get(REMOTE_SAMPLES[0].id)
    await log.run('ssh.missing-tool', async () => {
      const program = 'de-r107-no-such-ffprobe'
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() =>
        probeMedia({executor: tracked, program}, remoteWav))
      const entry = {
        name: 'remote-missing-tool', kind: 'missing-tool', source: 'real-ssh',
        input: program, path: remoteWav, expectedCode: 'TOOL_MISSING',
        observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 240)
      assert.equal(observed.code, 'TOOL_MISSING', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      assertFixedRequest(tracked.requests.at(-1), {path: remoteWav, program}, fixedCounter)
      const receipt = tracked.receipts.at(-1)
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'failed')
      assert.equal(receipt.exitCode, 127)
      entry.ok = true
    })

    const remoteBad = `${remoteSub}/损坏 文件.mp4`
    await log.run('ssh.corrupt-file', async () => {
      const created = await sshExecutor.run({
        program: 'dd', args: ['if=/dev/zero', `of=${remoteBad}`, 'bs=16', 'count=1'], timeoutMs: 10000
      })
      assert.equal(created.status, 'completed', created.stderr)
      assert.equal(created.exitCode, 0, created.stderr)
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() => probeMedia(sshProbeHost(tracked), remoteBad))
      const entry = {
        name: 'remote-corrupt-mp4', kind: 'corrupt', source: 'real-ssh', path: remoteBad,
        expectedCode: 'PROBE_FAILED', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 240)
      assert.equal(observed.code, 'PROBE_FAILED', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      assertFixedRequest(tracked.requests.at(-1), {path: remoteBad, program: 'ffprobe'}, fixedCounter)
      const receipt = tracked.receipts.at(-1)
      entry.argvMatched = true
      entry.receipt = {status: receipt.status, exitCode: receipt.exitCode, code: receipt.code}
      assert.equal(receipt.status, 'failed')
      assert.notEqual(receipt.exitCode, 0)
      entry.ok = true
    })

    await log.run('ssh.direct-timeout-unknown', async () => {
      const receipt = await sshExecutor.run({program: 'sh', args: ['-c', 'sleep 3'], timeoutMs: 200})
      const entry = {
        name: 'ssh-direct-timeout', kind: 'timeout', source: 'real-ssh', input: 'sh -c sleep 3 (timeoutMs=200)',
        expectedState: 'unknown/TIMEOUT', receipt: {
          status: receipt.status, code: receipt.code, exitCode: receipt.exitCode, durationMs: receipt.durationMs
        }, reportedSuccess: false, ok: false
      }
      section.failureProbes.push(entry)
      assert.equal(receipt.status, 'unknown')
      assert.equal(receipt.code, 'TIMEOUT')
      assert.equal(receipt.exitCode, null)
      assert.notEqual(receipt.status, 'completed')
      entry.ok = true
    })

    await log.run('ssh.probe-timeout-unknown', async () => {
      const slow = `${remoteDir}/slow-de-r107-ffprobe.sh`
      const script = '#!/bin/sh\nsleep 3\nexec ffprobe "$@"\n'
      const written = await sshExecutor.run({
        program: 'tee', args: [slow], stdin: script, timeoutMs: 10000
      })
      assert.equal(written.status, 'completed', written.stderr)
      assert.equal(written.exitCode, 0, written.stderr)
      const chmod = await sshExecutor.run({program: 'chmod', args: ['700', slow], timeoutMs: 10000})
      assert.equal(chmod.status, 'completed', chmod.stderr)
      assert.equal(chmod.exitCode, 0, chmod.stderr)
      const beforeRequests = tracked.requests.length
      const beforeReceipts = tracked.receipts.length
      const observed = await captureRejection(() =>
        probeMedia({executor: tracked, program: slow, timeoutMs: 400}, remoteWav))
      const entry = {
        name: 'ssh-probe-timeout-unknown', kind: 'timeout', source: 'real-ssh',
        input: remoteWav, program: slow, hostTimeoutMs: 400,
        expectedCode: 'UNKNOWN', observedCode: observed.code ?? null, ok: false
      }
      section.failureProbes.push(entry)
      if (observed.unexpectedSuccess) entry.unexpectedSuccess = true
      else entry.message = clip(observed.message, 240)
      assert.equal(observed.code, 'UNKNOWN', observed.message ?? 'unexpected success')
      assert.equal(tracked.requests.length, beforeRequests + 1)
      assert.equal(tracked.receipts.length, beforeReceipts + 1)
      assertFixedRequest(tracked.requests.at(-1), {path: remoteWav, program: slow, timeoutMs: 400}, fixedCounter)
      const receipt = tracked.receipts.at(-1)
      entry.argvMatched = true
      entry.receipt = {
        status: receipt.status, code: receipt.code, exitCode: receipt.exitCode, durationMs: receipt.durationMs
      }
      assert.equal(receipt.status, 'unknown')
      assert.equal(receipt.code, 'TIMEOUT')
      assert.equal(receipt.exitCode, null)
      assert.notEqual(receipt.status, 'completed')
      entry.reportedSuccess = false
      entry.ok = true
    })
  } catch (error) {
    if (!available) {
      if (!section.skipped) {
        section.status = 'skipped'
        section.skipped = true
        section.skippedReason = `SSH unavailable: ${error?.code ?? error?.message ?? String(error)}`
        log.skip('ssh.available', section.skippedReason)
      }
    } else {
      section.status = 'failed'
      log.fail('ssh.fatal', error)
    }
  } finally {
    if (remoteDir) {
      try {
        assert.match(remoteDir, /^\/tmp\/de-r107-[A-Za-z0-9]+$/)
        const cleaned = await sshExecutor.run({
          program: 'rm', args: ['-rf', '--', remoteDir], timeoutMs: 20000
        })
        assert.equal(cleaned.status, 'completed', cleaned.stderr)
        assert.equal(cleaned.exitCode, 0, cleaned.stderr)
        const verified = await sshExecutor.run({
          program: 'test', args: ['!', '-e', remoteDir], timeoutMs: 10000
        })
        assert.equal(verified.status, 'completed', verified.stderr)
        assert.equal(verified.exitCode, 0, verified.stderr)
        section.cleaned = true
        section.cleanup = {
          method: 'ssh Executor',
          program: 'rm',
          args: ['-rf', '--', remoteDir],
          receipt: {status: cleaned.status, exitCode: cleaned.exitCode},
          verifiedAbsent: true,
          verifyReceipt: {status: verified.status, exitCode: verified.exitCode}
        }
      } catch (error) {
        section.cleaned = false
        section.cleanup = {
          method: 'ssh Executor', program: 'rm', args: ['-rf', '--', remoteDir],
          ok: false, error: clip(error.message, 600)
        }
        log.fail('ssh.cleanup', error)
      }
    } else if (available) {
      section.cleaned = false
      section.cleanup = {skipped: true, reason: 'remote directory was not created'}
    } else {
      section.cleanup = {skipped: true, reason: 'SSH unavailable'}
    }
    section.fixedArgvRequestsChecked = fixedCounter.count
  }
  if (!section.skipped) {
    section.status = log.items.some(item => !item.ok) ? 'failed' : 'passed'
  }
}

const startedAt = new Date()
const started = performance.now()
const summary = {
  script: 'examples/r107/media-validation.mjs',
  status: 'running',
  ok: false,
  startedAt: startedAt.toISOString(),
  versions: {
    node: process.version,
    platform: process.platform,
    os: `${osType()} ${release()}`
  },
  fixedProbeContract: {
    formats: PROBE_FORMATS,
    entries: PROBE_ENTRIES,
    argsTemplate: expectedProbeArgs('<authorized absolute path>')
  },
  windows: {
    ok: false,
    workDir: null,
    workDirCleaned: false,
    tools: {},
    validMedia: [],
    failureProbes: [],
    compatibilityProbes: [],
    fixedArgv: {checkedRequests: 0}
  },
  ssh: {
    ok: false,
    status: 'not-run',
    target: SSH_HOST,
    host: SSH_HOST,
    skipped: false,
    remoteDir: null,
    cleaned: null,
    versions: {},
    samples: [],
    failureProbes: [],
    fixedArgvRequestsChecked: 0
  }
}
const windowsLog = new Checks('windows')
const sshLog = new Checks('ssh')
try {
  try {
    await runWindowsPhase(summary, windowsLog)
  } catch (error) {
    windowsLog.fail('windows.fatal', error)
    summary.windows.fatal = clip(error?.stack ?? error?.message ?? String(error), 1600)
  }
  try {
    await runSshPhase(summary, sshLog)
  } catch (error) {
    sshLog.fail('ssh.fatal', error)
    summary.ssh.status = 'failed'
    summary.ssh.fatal = clip(error?.stack ?? error?.message ?? String(error), 1600)
  }
  summary.windows.checks = windowsLog.summary()
  summary.ssh.checks = sshLog.summary()
  const windowsOk = summary.windows.checks.failed === 0 && summary.windows.workDirCleaned === true
  const sshStatus = summary.ssh.status
  summary.status = !windowsOk ? 'failed'
    : sshStatus === 'passed' ? 'passed'
      : sshStatus === 'skipped' ? 'skipped-ssh'
        : 'failed'
  summary.ok = summary.status === 'passed'
  summary.windows.ok = windowsOk
  summary.ssh.ok = sshStatus === 'passed'
  summary.durationMs = Math.round(performance.now() - started)
  summary.finishedAt = new Date().toISOString()
} catch (error) {
  summary.ok = false
  summary.status = 'failed'
  summary.error = clip(error?.stack ?? error?.message ?? String(error), 2000)
  summary.durationMs = Math.round(performance.now() - started)
}
process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
process.exitCode = summary.status === 'passed' ? 0 : summary.status === 'skipped-ssh' ? 2 : 1
