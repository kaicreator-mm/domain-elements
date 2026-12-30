// Independent R10.7 model HTTP acceptance over a synthetic Windows loopback
// Chat Completions server. No online model, real keys, temp files or training.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawnSync} from 'node:child_process'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {inspect} from 'node:util'
import {generate} from '@kaicreator/de-agent/model'

const FIXED_MODEL = 'local-r107-structured-model'
const HOST_MODEL = 'host-selected-model-77'
const PROMPT = '返回结构化 JSON'
const AUTH_TOKEN = 'SYNTHETIC_R107_MODEL_HTTP_AUTH_MARKER_e41c2a'
const AUTH_MARKER = `Bearer ${AUTH_TOKEN}`
const FORBIDDEN_VALUES = [
  'input-override-model',
  'http://127.0.0.1:9/override',
  '/input-override-path',
  'INPUT_OVERRIDE_SHOULD_NOT_SEND',
  'input-override-api-key'
]

const labelSchema = {
  type: 'object',
  properties: {label: {type: 'string', required: true, minLength: 1}}
}

const sharedSchema = {
  type: 'object',
  properties: {
    task: {type: 'string', required: true, minLength: 1},
    difficulty: {type: 'integer', required: true, min: 1, max: 5},
    score: {type: 'number', required: true, min: 0, max: 100},
    published: {type: 'boolean', required: true},
    meta: {
      type: 'object',
      required: true,
      properties: {
        language: {type: 'string', required: true, enum: ['zh', 'my', 'en']},
        tags: {
          type: 'array',
          required: true,
          minItems: 1,
          maxItems: 8,
          items: {type: 'string', required: true, minLength: 1}
        }
      }
    },
    steps: {
      type: 'array',
      required: true,
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          id: {type: 'string', required: true},
          done: {type: 'boolean', required: true},
          weight: {type: 'number', required: true, min: 0}
        }
      }
    }
  }
}

const requests = []
let handler = () => {
  throw new Error('unexpected loopback request')
}
const server = createServer(async (req, res) => {
  res.on('error', () => {})
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks)
  let body = null
  try {
    body = JSON.parse(raw.toString('utf8'))
  } catch {}
  const entry = {method: req.method, url: req.url, headers: req.headers, raw, body}
  requests.push(entry)
  try {
    await handler(req, res, body, entry)
  } catch {
    try {
      res.destroy()
    } catch {}
  }
})
server.on('clientError', (_, socket) => {
  try {
    socket.destroy()
  } catch {}
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`

function hostWith(netOverrides = {}, hostOverrides = {}) {
  return {
    model: FIXED_MODEL,
    ...hostOverrides,
    net: {
      origin,
      methods: ['POST'],
      timeoutMs: 5000,
      maxBytes: 1048576,
      headers: {authorization: AUTH_MARKER},
      ...netOverrides
    }
  }
}

function reply(content, finish_reason = 'stop', messageExtra = {}) {
  return {
    choices: [{
      finish_reason,
      message: {role: 'assistant', content, ...messageExtra}
    }]
  }
}

function sendJson(res, value, status = 200, extraHeaders = {}) {
  const bytes = Buffer.isBuffer(value)
    ? value
    : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))
  res.writeHead(status, {'content-type': 'application/json', ...extraHeaders})
  res.end(bytes)
}

function errorSurfaces(error) {
  const surfaces = {
    message: String(error?.message ?? ''),
    stack: String(error?.stack ?? ''),
    json: JSON.stringify(error) ?? '',
    string: String(error),
    inspect: inspect(error, {depth: 10, showHidden: true, breakLength: Infinity})
  }
  const seen = new Set()
  const walked = []
  function walk(value, depth) {
    if (depth > 8 || value == null) return
    if (typeof value === 'string') {
      walked.push(value)
      return
    }
    if (typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    for (const key of Reflect.ownKeys(value)) {
      walked.push(String(key))
      let child
      try {
        child = value[key]
      } catch {
        continue
      }
      walk(child, depth + 1)
    }
  }
  walk(error, 0)
  surfaces.walk = walked.join('\n')
  return surfaces
}

function assertNoMarker(error, label) {
  const surfaces = errorSurfaces(error)
  for (const [name, text] of Object.entries(surfaces)) {
    assert.equal(text.includes(AUTH_TOKEN), false, `${label}: error ${name} leaked auth marker`)
  }
}

async function expectError(promise, expected, label) {
  let error
  try {
    await promise
  } catch (caught) {
    error = caught
  }
  assert.ok(error instanceof Error, `${label}: expected rejection`)
  assert.equal(error.code, expected.code, `${label}: code (got ${error.code}; message ${error.message})`)
  if (Object.hasOwn(expected, 'status')) {
    assert.equal(error.status, expected.status, `${label}: status`)
  }
  assertNoMarker(error, label)
  return error
}

function assertRequest(entry, {
  prompt = PROMPT,
  schema = labelSchema,
  model = FIXED_MODEL,
  path = '/v1/chat/completions',
  headers = {}
} = {}) {
  assert.equal(entry.method, 'POST', 'request method')
  assert.equal(entry.url, path, 'request path')
  assert.equal(entry.headers['content-type'], 'application/json', 'request content-type')
  assert.equal(entry.headers.authorization, AUTH_MARKER, 'request authorization marker header')
  for (const [key, value] of Object.entries(headers)) {
    assert.equal(entry.headers[key.toLowerCase()], value, `request header ${key}`)
  }
  const body = entry.body
  assert.ok(body && typeof body === 'object' && !Array.isArray(body), 'request body JSON object')
  assert.deepEqual(Object.keys(body).sort(), ['messages', 'model', 'response_format', 'stream'], 'request body keys')
  assert.equal(body.model, model, 'request model fixed')
  assert.equal(body.stream, false, 'request stream false')
  assert.deepEqual(body.response_format, {type: 'json_object'}, 'request response_format')
  assert.ok(Array.isArray(body.messages) && body.messages.length === 2, 'request messages length')
  assert.equal(body.messages[0].role, 'system')
  assert.equal(body.messages[1].role, 'user')
  assert.equal(body.messages[1].content, prompt)
  assert.equal(
    body.messages[0].content,
    'Return only one JSON object matching this field contract: ' + JSON.stringify(schema)
  )
  assert.equal(entry.raw.includes(Buffer.from(AUTH_TOKEN)), false, 'auth marker must not be in request body')
}

const responseResults = []
async function runResponseCase(name, respond, expected, opts = {}) {
  const host = opts.host ?? hostWith()
  const input = opts.input ?? {prompt: PROMPT, schema: labelSchema}
  handler = respond
  const start = requests.length
  let value
  let error
  try {
    value = await generate(host, input, opts.signal)
  } catch (caught) {
    error = caught
  }
  const turn = requests.slice(start)
  assert.equal(turn.length, opts.calls ?? 1, `${name}: HTTP call count`)
  for (const entry of turn) {
    assertRequest(entry, {
      prompt: input.prompt,
      schema: input.schema,
      model: host.model,
      path: host.path ?? '/v1/chat/completions',
      headers: opts.headers ?? {}
    })
  }
  if (Object.hasOwn(expected, 'value')) {
    assert.equal(error, undefined, `${name}: expected success, got ${error?.code ?? error}`)
    assert.deepEqual(value, expected.value, `${name}: value`)
    assert.equal(JSON.stringify(value).includes(AUTH_TOKEN), false, `${name}: result leaked auth marker`)
    responseResults.push({name, accepted: true})
    return value
  }
  assert.ok(error instanceof Error, `${name}: expected error`)
  assert.equal(error.code, expected.code, `${name}: code (got ${error.code}; message ${error.message})`)
  if (Object.hasOwn(expected, 'status')) {
    assert.equal(error.status, expected.status, `${name}: status`)
  }
  assertNoMarker(error, name)
  responseResults.push({
    name,
    accepted: false,
    code: error.code,
    ...(Object.hasOwn(expected, 'status') ? {status: error.status} : {})
  })
  return error
}

const preNetworkRejects = []
async function expectPreNetwork(label, host, input, code) {
  const start = requests.length
  const error = await expectError(generate(host, input), {code}, label)
  assert.equal(requests.length, start, `${label}: must reject before network`)
  preNetworkRejects.push({label, code: error.code, calls: 0})
  return error
}

async function waitUntil(predicate, label, tries = 1000) {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return
    await new Promise(resolve => setImmediate(resolve))
  }
  throw new Error(label)
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const safeDestroy = res => {
  try {
    res?.destroy()
  } catch {}
}

let evidence
let serviceClosed = false
try {
  // Shared structured contract across a software task and an HSK exercise.
  const softwarePrompt = '为软件任务生成结构化 JSON'
  const hskPrompt = '为 HSK 四级练习生成结构化 JSON'
  const softwareReply = {
    task: '实现本地队列重试',
    difficulty: 3,
    score: 87.5,
    published: false,
    meta: {language: 'zh', tags: ['backend', '队列', '测试']},
    steps: [
      {id: 's1', done: true, weight: 0.4},
      {id: 's2', done: false, weight: 0.6}
    ]
  }
  const hskReply = {
    task: '完成 HSK 四级听力练习',
    difficulty: 4,
    score: 92.5,
    published: true,
    meta: {language: 'my', tags: ['hsk', '听力', 'မြန်မာ']},
    steps: [
      {id: 'q1', done: true, weight: 1},
      {id: 'q2', done: false, weight: 2}
    ]
  }
  const sharedByPrompt = new Map([[softwarePrompt, softwareReply], [hskPrompt, hskReply]])
  handler = (req, res, body) => {
    const prompt = body?.messages?.[1]?.content
    const value = sharedByPrompt.get(prompt)
    if (!value) {
      res.writeHead(500, {'content-type': 'application/json'})
      res.end(JSON.stringify({error: 'unknown synthetic prompt'}))
      return
    }
    sendJson(res, reply(JSON.stringify(value)))
  }
  const sharedStart = requests.length
  const softwareResult = await generate(hostWith(), {prompt: softwarePrompt, schema: sharedSchema})
  const hskResult = await generate(hostWith(), {prompt: hskPrompt, schema: sharedSchema})
  assert.deepEqual(softwareResult, softwareReply)
  assert.deepEqual(hskResult, hskReply)
  const sharedTurn = requests.slice(sharedStart)
  assert.equal(sharedTurn.length, 2)
  assertRequest(sharedTurn[0], {prompt: softwarePrompt, schema: sharedSchema, model: FIXED_MODEL})
  assertRequest(sharedTurn[1], {prompt: hskPrompt, schema: sharedSchema, model: FIXED_MODEL})
  const sharedSystemMessage = sharedTurn[0].body.messages[0].content
  assert.equal(sharedTurn[1].body.messages[0].content, sharedSystemMessage, 'shared schema contract message must match')
  assert.notEqual(sharedTurn[0].body.messages[1].content, sharedTurn[1].body.messages[1].content)
  assert.equal(sharedSystemMessage, 'Return only one JSON object matching this field contract: ' + JSON.stringify(sharedSchema))
  assert.equal(typeof softwareResult.task, 'string')
  assert.equal(Number.isSafeInteger(softwareResult.difficulty), true)
  assert.equal(typeof softwareResult.score, 'number')
  assert.equal(typeof softwareResult.published, 'boolean')
  assert.equal(typeof softwareResult.meta, 'object')
  assert.equal(typeof softwareResult.meta.language, 'string')
  assert.ok(Array.isArray(softwareResult.meta.tags))
  assert.ok(Array.isArray(softwareResult.steps))
  assert.equal(typeof softwareResult.steps[0].done, 'boolean')
  assert.equal(typeof softwareResult.steps[0].weight, 'number')
  assert.ok(hskResult.meta.tags.includes('မြန်မာ'))
  assert.equal(JSON.stringify(softwareResult).includes(AUTH_TOKEN), false)
  assert.equal(JSON.stringify(hskResult).includes(AUTH_TOKEN), false)

  // Host selects model, path and headers; input cannot override any binding.
  const hostSelectHeaders = {'x-synthetic-host': 'r107-host-header'}
  const hostSelected = {
    model: HOST_MODEL,
    path: '/host/custom/chat',
    net: {
      origin,
      methods: ['POST'],
      timeoutMs: 5000,
      maxBytes: 1048576,
      headers: {authorization: AUTH_MARKER, ...hostSelectHeaders}
    }
  }
  handler = (_, res) => sendJson(res, reply(JSON.stringify({label: '宿主选择'})))
  const hostStart = requests.length
  const hostValue = await generate(hostSelected, {prompt: PROMPT, schema: labelSchema})
  assert.deepEqual(hostValue, {label: '宿主选择'})
  const hostTurn = requests.slice(hostStart)
  assert.equal(hostTurn.length, 1)
  assertRequest(hostTurn[0], {
    prompt: PROMPT,
    schema: labelSchema,
    model: HOST_MODEL,
    path: '/host/custom/chat',
    headers: hostSelectHeaders
  })
  assert.equal(hostTurn[0].url, '/host/custom/chat')
  assert.equal(hostTurn[0].headers['x-synthetic-host'], 'r107-host-header')
  assert.equal(hostTurn[0].body.model, HOST_MODEL)
  assert.equal(JSON.stringify(hostValue).includes(AUTH_TOKEN), false)

  const overrideValues = {
    model: 'input-override-model',
    endpoint: 'http://127.0.0.1:9/override',
    path: '/input-override-path',
    headers: {authorization: 'Bearer INPUT_OVERRIDE_SHOULD_NOT_SEND'},
    apiKey: 'input-override-api-key'
  }
  const inputOverrideResults = []
  handler = (_, res) => sendJson(res, reply(JSON.stringify({label: 'should-not-be-called'})))
  for (const [key, value] of Object.entries(overrideValues)) {
    const start = requests.length
    const error = await expectError(
      generate(hostWith(), {prompt: PROMPT, schema: labelSchema, [key]: value}),
      {code: 'INVALID_REQUEST'},
      `input-override-${key}`
    )
    assert.equal(requests.length, start, `input override ${key}: rejected before network`)
    inputOverrideResults.push({key, code: error.code, calls: 0})
  }
  assert.deepEqual(inputOverrideResults.map(item => item.key), ['model', 'endpoint', 'path', 'headers', 'apiKey'])

  // Invalid inputs and schemas reject before any network call.
  const invalidInputs = [
    ['input-null', null, 'INVALID_REQUEST'],
    ['prompt-missing', {schema: labelSchema}, 'INVALID_REQUEST'],
    ['prompt-empty', {prompt: '', schema: labelSchema}, 'INVALID_REQUEST'],
    ['prompt-whitespace', {prompt: ' \t ', schema: labelSchema}, 'INVALID_REQUEST'],
    ['prompt-non-string', {prompt: 42, schema: labelSchema}, 'INVALID_REQUEST'],
    ['schema-missing', {prompt: PROMPT}, 'INVALID_REQUEST'],
    ['schema-null', {prompt: PROMPT, schema: null}, 'INVALID_REQUEST'],
    ['schema-array-root', {prompt: PROMPT, schema: {type: 'array', items: {type: 'string'}}}, 'INVALID_REQUEST'],
    ['schema-nullable-root', {prompt: PROMPT, schema: {type: 'object', nullable: true, properties: {}}}, 'INVALID_REQUEST'],
    ['schema-uncloneable-function', {prompt: PROMPT, schema: {type: 'object', properties: {bad: () => true}}}, 'INVALID_REQUEST'],
    ['schema-unknown-type', {prompt: PROMPT, schema: {type: 'object', properties: {x: {type: 'unknown'}}}}, 'TYPE'],
    ['schema-enum-empty', {prompt: PROMPT, schema: {type: 'object', properties: {x: {type: 'string', enum: []}}}}, 'ENUM'],
    ['schema-min-gt-max', {prompt: PROMPT, schema: {type: 'object', properties: {x: {type: 'number', min: 2, max: 1}}}}, 'SCHEMA'],
    ['schema-required-non-boolean', {prompt: PROMPT, schema: {type: 'object', properties: {x: {type: 'string', required: 'yes'}}}}, 'SCHEMA'],
    ['schema-missing-properties', {prompt: PROMPT, schema: {type: 'object'}}, 'SCHEMA'],
    ['schema-array-missing-items', {prompt: PROMPT, schema: {type: 'object', properties: {x: {type: 'array'}}}}, 'SCHEMA']
  ]
  for (const [label, input, code] of invalidInputs) {
    await expectPreNetwork(label, hostWith(), input, code)
  }
  for (const [label, model] of [
    ['model-empty', ''],
    ['model-whitespace', '   '],
    ['model-non-string', 123],
    ['model-too-long', 'm'.repeat(257)]
  ]) {
    await expectPreNetwork(label, hostWith({}, {model}), {prompt: PROMPT, schema: labelSchema}, 'MODEL')
  }
  await expectPreNetwork(
    'host-path-relative',
    hostWith({}, {path: 'relative/chat'}),
    {prompt: PROMPT, schema: labelSchema},
    'INVALID_PATH'
  )

  // Accepted stop replies: normal, empty tool_calls list, null tool_calls.
  const validContent = JSON.stringify({label: '通过'})
  const acceptedValue = {label: '通过'}
  await runResponseCase('finish-stop-accepted', (_, res) => sendJson(res, reply(validContent)), {value: acceptedValue})
  await runResponseCase('tool-calls-empty-accepted', (_, res) => sendJson(res, reply(validContent, 'stop', {tool_calls: []})), {value: acceptedValue})
  await runResponseCase('tool-calls-null-accepted', (_, res) => sendJson(res, reply(validContent, 'stop', {tool_calls: null})), {value: acceptedValue})

  // Truncation, incomplete finish, tool calls, function_call and refusal.
  await runResponseCase('finish-length-truncated', (_, res) => sendJson(res, reply(validContent, 'length')), {code: 'TRUNCATED'})
  await runResponseCase('finish-tool-calls-incomplete', (_, res) => sendJson(res, reply(validContent, 'tool_calls')), {code: 'INCOMPLETE'})
  await runResponseCase('finish-content-filter-incomplete', (_, res) => sendJson(res, reply(validContent, 'content_filter')), {code: 'INCOMPLETE'})
  await runResponseCase('finish-missing-incomplete', (_, res) => sendJson(res, {choices: [{message: {role: 'assistant', content: validContent}}]}), {code: 'INCOMPLETE'})
  await runResponseCase('tool-calls-nonempty-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {
    tool_calls: [{id: 'call_1', type: 'function', function: {name: 'run', arguments: '{}'}}]
  })), {code: 'INVALID_RESPONSE'})
  await runResponseCase('tool-calls-wrong-type-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {
    tool_calls: {id: 'not-an-array'}
  })), {code: 'INVALID_RESPONSE'})
  await runResponseCase('function-call-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {
    function_call: {name: 'legacy_call', arguments: '{}'}
  })), {code: 'INVALID_RESPONSE'})
  await runResponseCase('refusal-string-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {refusal: 'cannot comply'})), {code: 'REFUSED'})
  await runResponseCase('refusal-true-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {refusal: true})), {code: 'REFUSED'})
  await runResponseCase('refusal-marker-rejected', (_, res) => sendJson(res, reply(validContent, 'stop', {refusal: AUTH_MARKER})), {code: 'REFUSED'})

  // Envelope shape: choices and message fields.
  const choiceValid = {finish_reason: 'stop', message: {role: 'assistant', content: validContent}}
  await runResponseCase('choices-multiple-rejected', (_, res) => sendJson(res, {choices: [choiceValid, choiceValid]}), {code: 'INVALID_RESPONSE'})
  await runResponseCase('choices-empty-rejected', (_, res) => sendJson(res, {choices: []}), {code: 'INVALID_RESPONSE'})
  await runResponseCase('choices-missing-rejected', (_, res) => sendJson(res, {}), {code: 'INVALID_RESPONSE'})
  await runResponseCase('choices-not-array-rejected', (_, res) => sendJson(res, {choices: {}}), {code: 'INVALID_RESPONSE'})
  await runResponseCase('message-missing-rejected', (_, res) => sendJson(res, {choices: [{finish_reason: 'stop'}]}), {code: 'INVALID_RESPONSE'})
  await runResponseCase('role-not-assistant-rejected', (_, res) => sendJson(res, {
    choices: [{finish_reason: 'stop', message: {role: 'user', content: validContent}}]
  }), {code: 'INVALID_RESPONSE'})
  await runResponseCase('content-missing-rejected', (_, res) => sendJson(res, {
    choices: [{finish_reason: 'stop', message: {role: 'assistant'}}]
  }), {code: 'INVALID_RESPONSE'})
  await runResponseCase('content-number-rejected', (_, res) => sendJson(res, reply(42)), {code: 'INVALID_RESPONSE'})
  await runResponseCase('envelope-array-rejected', (_, res) => sendJson(res, []), {code: 'INVALID_RESPONSE'})
  await runResponseCase('envelope-invalid-json-rejected', (_, res) => sendJson(res, '{"choices":'), {code: 'INVALID_RESPONSE'})
  await runResponseCase('envelope-empty-body-rejected', (_, res) => sendJson(res, ''), {code: 'INVALID_RESPONSE'})

  // Invalid content JSON, duplicate keys (content/outer/escaped) and bad UTF-8.
  await runResponseCase('content-invalid-json', (_, res) => sendJson(res, reply('{"label":')), {code: 'INVALID_JSON'})
  await runResponseCase('content-duplicate-key', (_, res) => sendJson(res, reply('{"label":"x","label":"y"}')), {code: 'DUPLICATE_FIELD'})
  await runResponseCase('content-escaped-duplicate-key', (_, res) => sendJson(res, reply('{"label":"x","la\\u0062el":"y"}')), {code: 'DUPLICATE_FIELD'})
  await runResponseCase('content-nested-duplicate-key', (_, res) => sendJson(res, reply('{"label":"x","nested":{"a":1,"a":2}}')), {code: 'DUPLICATE_FIELD'})
  const choiceRaw = JSON.stringify([choiceValid])
  const outerDuplicate = `{"choices":${choiceRaw},"choices":${choiceRaw}}`
  const outerEscapedDuplicate = `{"choices":${choiceRaw},"ch\\u006fices":${choiceRaw}}`
  const outerNestedDuplicate = `{"choices":[{"finish_reason":"stop","message":{"role":"assistant","role":"assistant","content":${JSON.stringify(validContent)}}}]}`
  await runResponseCase('envelope-duplicate-key', (_, res) => sendJson(res, outerDuplicate), {code: 'DUPLICATE_FIELD'})
  await runResponseCase('envelope-escaped-duplicate-key', (_, res) => sendJson(res, outerEscapedDuplicate), {code: 'DUPLICATE_FIELD'})
  await runResponseCase('envelope-nested-duplicate-key', (_, res) => sendJson(res, outerNestedDuplicate), {code: 'DUPLICATE_FIELD'})
  const invalidUtf8Byte = Buffer.concat([
    Buffer.from('{"choices":'),
    Buffer.from([0xff]),
    Buffer.from(']}')
  ])
  const truncatedUtf8 = Buffer.concat([
    Buffer.from('{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"'),
    Buffer.from([0xe4, 0xb8])
  ])
  await runResponseCase('utf8-invalid-byte', (_, res) => sendJson(res, invalidUtf8Byte), {code: 'INVALID_RESPONSE'})
  await runResponseCase('utf8-truncated-multibyte', (_, res) => sendJson(res, truncatedUtf8), {code: 'INVALID_RESPONSE'})

  // Missing, unknown and type-mismatched fields in flat and nested responses.
  await runResponseCase('field-required-missing', (_, res) => sendJson(res, reply('{}')), {code: 'REQUIRED'})
  await runResponseCase('field-unknown', (_, res) => sendJson(res, reply('{"label":"x","extra":1}')), {code: 'UNKNOWN_FIELD'})
  await runResponseCase('field-type-number', (_, res) => sendJson(res, reply('{"label":123}')), {code: 'VALUE'})
  await runResponseCase('field-type-boolean', (_, res) => sendJson(res, reply('{"label":true}')), {code: 'VALUE'})
  await runResponseCase('field-min-length', (_, res) => sendJson(res, reply('{"label":""}')), {code: 'LENGTH'})
  await runResponseCase('field-root-array', (_, res) => sendJson(res, reply('[]')), {code: 'OBJECT'})
  const nestedBadCases = [
    ['nested-required-missing', {
      task: 't', difficulty: 1, score: 1, published: true,
      meta: {language: 'zh', tags: ['a']},
      steps: [{id: 's', done: true}]
    }, 'REQUIRED'],
    ['nested-unknown-field', {
      task: 't', difficulty: 1, score: 1, published: true,
      meta: {language: 'zh', tags: ['a'], extra: 1},
      steps: [{id: 's', done: true, weight: 1}]
    }, 'UNKNOWN_FIELD'],
    ['nested-type-error', {
      task: 't', difficulty: 1, score: 'high', published: true,
      meta: {language: 'zh', tags: ['a']},
      steps: [{id: 's', done: true, weight: 1}]
    }, 'VALUE'],
    ['nested-array-item-type', {
      task: 't', difficulty: 1, score: 1, published: true,
      meta: {language: 'zh', tags: ['a']},
      steps: [{id: 's', done: 'yes', weight: 1}]
    }, 'VALUE'],
    ['nested-enum', {
      task: 't', difficulty: 1, score: 1, published: true,
      meta: {language: 'fr', tags: ['a']},
      steps: [{id: 's', done: true, weight: 1}]
    }, 'ENUM']
  ]
  for (const [name, value, code] of nestedBadCases) {
    await runResponseCase(name, (_, res) => sendJson(res, reply(JSON.stringify(value))), {code}, {
      input: {prompt: PROMPT, schema: sharedSchema}
    })
  }

  // Content character limits: 65536 accepted, 65537 rejected.
  const emptyLabelLength = JSON.stringify({label: ''}).length
  const acceptedLabelLength = 65536 - emptyLabelLength
  const acceptedContent = JSON.stringify({label: 'a'.repeat(acceptedLabelLength)})
  assert.equal(acceptedContent.length, 65536)
  const limitStart = requests.length
  handler = (_, res) => sendJson(res, reply(acceptedContent))
  const limitedAccepted = await generate(hostWith(), {prompt: PROMPT, schema: labelSchema})
  assert.deepEqual(limitedAccepted, {label: 'a'.repeat(acceptedLabelLength)})
  const limitAcceptedTurn = requests.slice(limitStart)
  assert.equal(limitAcceptedTurn.length, 1)
  assertRequest(limitAcceptedTurn[0])
  const rejectedContent = JSON.stringify({label: 'b'.repeat(65537 - emptyLabelLength)})
  assert.equal(rejectedContent.length, 65537)
  const rejectedStart = requests.length
  handler = (_, res) => sendJson(res, reply(rejectedContent))
  const rejectedLimitError = await expectError(
    generate(hostWith(), {prompt: PROMPT, schema: labelSchema}),
    {code: 'LIMIT'},
    'content-length-65537'
  )
  const limitRejectedTurn = requests.slice(rejectedStart)
  assert.equal(limitRejectedTurn.length, 1)
  assertRequest(limitRejectedTurn[0])

  // Transport: pre-cancel, timeout/cancel while waiting and reading, interrupted body, body limit.
  const transport = {}
  {
    const start = requests.length
    const error = await expectError(
      generate(hostWith(), {prompt: PROMPT, schema: labelSchema}, AbortSignal.abort()),
      {code: 'CANCELLED'},
      'pre-aborted'
    )
    assert.equal(requests.length, start, 'pre-aborted: no network')
    transport.preCancelled = {code: error.code, calls: 0}
  }
  {
    const start = requests.length
    let heldRes
    handler = (req, res) => {
      heldRes = res
    }
    const error = await expectError(
      generate(hostWith({timeoutMs: 150}), {prompt: PROMPT, schema: labelSchema}),
      {code: 'TIMEOUT'},
      'timeout-before-response'
    )
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    assert.ok(heldRes, 'server received request before timeout')
    safeDestroy(heldRes)
    transport.timeoutBeforeResponse = {code: error.code, calls: turn.length, timeoutMs: 150}
  }
  {
    const start = requests.length
    let heldRes
    let wrotePartial = false
    handler = (req, res) => {
      heldRes = res
      res.writeHead(200, {'content-type': 'application/json'})
      res.write('{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"{\\"label\\":\\"x\\"}')
      wrotePartial = true
    }
    const error = await expectError(
      generate(hostWith({timeoutMs: 200}), {prompt: PROMPT, schema: labelSchema}),
      {code: 'TIMEOUT'},
      'timeout-during-read'
    )
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    assert.equal(wrotePartial, true)
    safeDestroy(heldRes)
    transport.timeoutDuringRead = {code: error.code, calls: turn.length, serverWrotePartial: wrotePartial, timeoutMs: 200}
  }
  {
    const start = requests.length
    let heldRes
    let arrivedResolve
    const arrived = new Promise(resolve => {
      arrivedResolve = resolve
    })
    handler = (req, res) => {
      heldRes = res
      arrivedResolve()
    }
    const ctl = new AbortController()
    const pending = generate(hostWith({timeoutMs: 1000}), {prompt: PROMPT, schema: labelSchema}, ctl.signal)
    await arrived
    assert.equal(requests.length, start + 1, 'request reached server before cancel')
    ctl.abort()
    const error = await expectError(pending, {code: 'CANCELLED'}, 'cancel-before-response')
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    safeDestroy(heldRes)
    transport.cancelBeforeResponse = {code: error.code, calls: turn.length, requestReachedServer: true}
  }
  {
    const start = requests.length
    let heldRes
    let wrotePartial = false
    let partialResolve
    const partial = new Promise(resolve => {
      partialResolve = resolve
    })
    handler = (req, res) => {
      heldRes = res
      res.writeHead(200, {'content-type': 'application/json'})
      res.write('{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"{\\"label\\":\\"x\\"}')
      wrotePartial = true
      partialResolve()
    }
    const ctl = new AbortController()
    const pending = generate(hostWith({timeoutMs: 1000}), {prompt: PROMPT, schema: labelSchema}, ctl.signal)
    await partial
    await delay(30)
    ctl.abort()
    const error = await expectError(pending, {code: 'CANCELLED'}, 'cancel-during-read')
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    assert.equal(wrotePartial, true)
    safeDestroy(heldRes)
    transport.cancelDuringRead = {code: error.code, calls: turn.length, serverWrotePartial: wrotePartial}
  }
  {
    const start = requests.length
    let wrotePartial = false
    handler = (req, res) => {
      res.writeHead(200, {'content-type': 'application/json'})
      res.write('{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"{\\"label\\":\\"x\\"}')
      wrotePartial = true
      setTimeout(() => {
        try {
          res.destroy()
        } catch {}
      }, 25)
    }
    const error = await expectError(
      generate(hostWith({timeoutMs: 1000}), {prompt: PROMPT, schema: labelSchema}),
      {code: 'NETWORK'},
      'response-interrupted'
    )
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    assert.equal(wrotePartial, true)
    transport.responseInterrupted = {code: error.code, calls: turn.length, serverWrotePartial: wrotePartial}
  }
  {
    handler = (_, res) => sendJson(res, reply(JSON.stringify({label: 'probe'})))
    const probeStart = requests.length
    const probeValue = await generate(hostWith(), {prompt: PROMPT, schema: labelSchema})
    assert.deepEqual(probeValue, {label: 'probe'})
    assert.equal(requests.length, probeStart + 1)
    assertRequest(requests[probeStart])
    const requestBytes = requests[probeStart].raw.byteLength
    const maxBytes = requestBytes + 128
    assert.ok(maxBytes > requestBytes, 'maxBytes must exceed request body')
    const oversizedBody = Buffer.from(JSON.stringify(reply(JSON.stringify({label: 'b'.repeat(maxBytes)}))))
    assert.ok(oversizedBody.byteLength > maxBytes)
    let sentBytes = 0
    handler = (_, res) => {
      sentBytes = oversizedBody.byteLength
      res.writeHead(200, {'content-type': 'application/json'})
      res.end(oversizedBody)
    }
    const start = requests.length
    const error = await expectError(
      generate(hostWith({maxBytes}), {prompt: PROMPT, schema: labelSchema}),
      {code: 'LIMIT'},
      'response-body-over-maxBytes'
    )
    const turn = requests.slice(start)
    assert.equal(turn.length, 1)
    assertRequest(turn[0])
    assert.equal(turn[0].raw.byteLength, requestBytes, 'oversized response uses same request body')
    assert.ok(maxBytes > turn[0].raw.byteLength, 'maxBytes must exceed actual request body')
    assert.equal(sentBytes, oversizedBody.byteLength)
    transport.responseLimit = {
      code: error.code,
      calls: turn.length,
      requestBytes,
      maxBytes,
      responseBytes: sentBytes,
      maxBytesExceedsRequest: maxBytes > turn[0].raw.byteLength
    }
  }

  // HTTP statuses: single call, no redirect follow/retry/fallback, no marker leak.
  const httpErrorResults = []
  for (const status of [302, 401, 429, 500, 503]) {
    const start = requests.length
    let echoed = false
    handler = (req, res) => {
      const echo = JSON.stringify({
        syntheticStatus: status,
        authorizationEcho: req.headers.authorization,
        tokenEcho: AUTH_TOKEN
      })
      echoed = echo.includes(AUTH_TOKEN)
      const headers = status === 302 ? {location: `${origin}/redirect-target`} : {}
      res.writeHead(status, {'content-type': 'application/json', ...headers})
      res.end(echo)
    }
    const error = await expectError(
      generate(hostWith(), {prompt: PROMPT, schema: labelSchema}),
      {code: 'HTTP', status},
      `http-${status}`
    )
    const turn = requests.slice(start)
    assert.equal(turn.length, 1, `http-${status}: exactly one call`)
    assert.equal(turn[0].url, '/v1/chat/completions')
    assert.equal(turn[0].body.model, FIXED_MODEL)
    assertRequest(turn[0])
    assert.equal(turn[0].headers.authorization, AUTH_MARKER)
    assert.equal(echoed, true, `http-${status}: server echo included auth marker`)
    assert.equal(requests.some(entry => entry.url === '/redirect-target'), false, `http-${status}: redirect not followed`)
    assert.equal(error.status, status)
    httpErrorResults.push({
      status,
      code: error.code,
      observedStatus: error.status,
      calls: turn.length,
      model: turn[0].body.model,
      redirectFollowed: false,
      markerEchoed: echoed,
      markerLeaked: false
    })
  }
  assert.equal(httpErrorResults.length, 5)
  assert.ok(httpErrorResults.every(row => row.calls === 1 && row.model === FIXED_MODEL && row.markerEchoed))

  // Missing net binding and missing de-net module both report NET_UNAVAILABLE.
  const missingNetStart = requests.length
  const missingNetCases = []
  for (const [label, host] of [
    ['missing', {model: FIXED_MODEL}],
    ['undefined', {model: FIXED_MODEL, net: undefined}],
    ['null', {model: FIXED_MODEL, net: null}],
    ['array', {model: FIXED_MODEL, net: []}]
  ]) {
    const error = await expectError(
      generate(host, {prompt: PROMPT, schema: labelSchema}),
      {code: 'NET_UNAVAILABLE'},
      `missing-net-${label}`
    )
    missingNetCases.push({label, code: error.code})
  }
  assert.equal(requests.length, missingNetStart, 'missing net must not touch loopback server')
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const netHook = "import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,nextResolve){if(specifier==='@kaicreator/de-net'||specifier.startsWith('@kaicreator/de-net/')){const error=new Error('Cannot find package @kaicreator/de-net');error.code='ERR_MODULE_NOT_FOUND';throw error}return nextResolve(specifier,context)}})"
  const probeCode = "import {generate} from '@kaicreator/de-agent/model'\nlet code=null\ntry{await generate({model:'local-offline'},{prompt:'Return an object',schema:{type:'object',properties:{}}})}catch(error){code=error?.code??String(error)}\nconsole.log(JSON.stringify({code}))"
  const child = spawnSync(process.execPath, [
    '--import',
    'data:text/javascript,' + encodeURIComponent(netHook),
    '--input-type=module',
    '-e',
    probeCode
  ], {cwd: repoRoot, encoding: 'utf8', timeout: 15000})
  assert.equal(child.error, undefined)
  assert.equal(child.status, 0, child.stderr)
  const blockedNet = JSON.parse(child.stdout.trim())
  assert.deepEqual(blockedNet, {code: 'NET_UNAVAILABLE'})

  const invalidSchemaResults = preNetworkRejects.filter(item => item.label.startsWith('schema-'))
  const invalidHostResults = preNetworkRejects.filter(item =>
    item.label.startsWith('model-') || item.label.startsWith('host-path-'))
  const invalidInputResults = preNetworkRejects.filter(item =>
    !item.label.startsWith('schema-') && !item.label.startsWith('model-') && !item.label.startsWith('host-path-'))
  assert.ok(invalidSchemaResults.length >= 5)
  assert.ok(invalidHostResults.length >= 4)
  assert.ok(invalidInputResults.length >= 5)
  assert.ok(preNetworkRejects.every(item => item.calls === 0))

  evidence = {
    sharedContract: {
      schemaProperties: Object.keys(sharedSchema.properties),
      applications: {
        software: {prompt: softwarePrompt, value: softwareResult},
        hsk: {prompt: hskPrompt, value: hskResult}
      },
      sameSystemContractMessage: sharedTurn[0].body.messages[0].content === sharedTurn[1].body.messages[0].content,
      shape: {
        flat: ['task', 'difficulty', 'score', 'published'],
        nestedObject: typeof softwareResult.meta === 'object' && softwareResult.meta !== null,
        arrays: {tags: softwareResult.meta.tags.length, steps: softwareResult.steps.length},
        boolean: {published: softwareResult.published, stepDone: softwareResult.steps[0].done},
        numbers: {difficulty: softwareResult.difficulty, score: softwareResult.score, weight: softwareResult.steps[0].weight}
      },
      requests: sharedTurn.length
    },
    hostSelection: {
      model: hostTurn[0].body.model,
      path: hostTurn[0].url,
      defaultPath: sharedTurn[0].url,
      header: {'x-synthetic-host': hostTurn[0].headers['x-synthetic-host']},
      contentType: hostTurn[0].headers['content-type'],
      calls: hostTurn.length
    },
    inputOverrides: {
      rejected: inputOverrideResults,
      networkCalls: inputOverrideResults.reduce((sum, item) => sum + item.calls, 0)
    },
    preNetworkRejections: {
      schema: invalidSchemaResults,
      hostConfig: invalidHostResults,
      input: invalidInputResults,
      networkCalls: preNetworkRejects.reduce((sum, item) => sum + item.calls, 0)
    },
    responseCases: {
      accepted: responseResults.filter(item => item.accepted).map(item => item.name),
      rejected: responseResults.filter(item => !item.accepted).map(({name, code, status}) =>
        ({name, code, ...(status === undefined ? {} : {status})}))
    },
    contentLimit: {
      acceptedLength: acceptedContent.length,
      acceptedLabelLength,
      acceptedCalls: limitAcceptedTurn.length,
      rejectedLength: rejectedContent.length,
      rejectedCode: rejectedLimitError.code,
      rejectedCalls: limitRejectedTurn.length
    },
    transport,
    httpErrors: {
      statuses: httpErrorResults,
      singleCallPerError: httpErrorResults.every(row => row.calls === 1),
      redirectFollowed: requests.some(entry => entry.url === '/redirect-target'),
      retries: 0,
      modelFallbacks: 0
    },
    authMarker: {
      sentOnlyInSyntheticAuthorizationHeader: requests.every(entry => entry.headers.authorization === AUTH_MARKER),
      neverInRequestBody: requests.every(entry => !entry.raw.includes(Buffer.from(AUTH_TOKEN))),
      echoedByErrorResponses: httpErrorResults.every(row => row.markerEchoed),
      absentFromErrorSurfaces: true,
      errorSurfacesChecked: ['object-properties', 'message', 'stack', 'JSON.stringify', 'String', 'inspect']
    },
    missingNet: {
      direct: missingNetCases,
      blockedModuleProbe: blockedNet,
      networkCalls: 0
    }
  }
} finally {
  server.closeAllConnections?.()
  await new Promise(resolve => server.close(() => resolve()))
  serviceClosed = !server.listening
}
assert.equal(serviceClosed, true, 'loopback server must be closed in finally')

// Global request audit across every synthetic call.
const allowedPaths = new Set(['/v1/chat/completions', '/host/custom/chat'])
const allowedModels = new Set([FIXED_MODEL, HOST_MODEL])
assert.ok(requests.length > 0)
assert.equal(requests.some(entry => entry.url === '/redirect-target'), false, 'redirect target must never be requested')
for (const entry of requests) {
  assert.equal(entry.method, 'POST')
  assert.equal(entry.headers.authorization, AUTH_MARKER)
  assert.equal(entry.headers['content-type'], 'application/json')
  assert.equal(allowedPaths.has(entry.url), true, `unexpected path ${entry.url}`)
  assert.ok(entry.body && typeof entry.body === 'object' && !Array.isArray(entry.body))
  assert.deepEqual(Object.keys(entry.body).sort(), ['messages', 'model', 'response_format', 'stream'])
  assert.equal(entry.body.messages.length, 2)
  assert.equal(entry.body.stream, false)
  assert.deepEqual(entry.body.response_format, {type: 'json_object'})
  assert.equal(allowedModels.has(entry.body.model), true, `unexpected model ${entry.body.model}`)
  assert.equal(entry.raw.includes(Buffer.from(AUTH_TOKEN)), false, 'auth marker must stay out of request body')
  for (const forbidden of FORBIDDEN_VALUES) {
    assert.equal(entry.url.includes(forbidden), false, `forbidden value in URL: ${forbidden}`)
    assert.equal(entry.raw.toString('utf8').includes(forbidden), false, `forbidden value in request body: ${forbidden}`)
    assert.equal(JSON.stringify(entry.headers).includes(forbidden), false, `forbidden value in headers: ${forbidden}`)
  }
}
assert.equal(requests.filter(entry => entry.url === '/host/custom/chat').length, 1)
assert.equal(requests.filter(entry => entry.url === '/v1/chat/completions').length, requests.length - 1)
assert.equal(evidence.httpErrors.singleCallPerError, true)
assert.equal(evidence.transport.responseLimit.maxBytesExceedsRequest, true)

const summary = {
  ok: true,
  node: process.version,
  platform: process.platform,
  loopback: origin,
  tempFiles: [],
  serviceClosed,
  ...evidence,
  requestAudit: {
    totalRequests: requests.length,
    methods: [...new Set(requests.map(entry => entry.method))],
    paths: [...new Set(requests.map(entry => entry.url))],
    models: [...new Set(requests.map(entry => entry.body.model))],
    allStreamFalse: requests.every(entry => entry.body.stream === false),
    allResponseFormatJsonObject: requests.every(entry => entry.body.response_format?.type === 'json_object'),
    allContentTypeJson: requests.every(entry => entry.headers['content-type'] === 'application/json'),
    authMarkerOnlyInHeader: requests.every(entry =>
      entry.headers.authorization === AUTH_MARKER && !entry.raw.includes(Buffer.from(AUTH_TOKEN))),
    forbiddenOverrideValuesSent: 0,
    redirectTargetRequests: requests.filter(entry => entry.url === '/redirect-target').length,
    singleCallPerHttpError: evidence.httpErrors.singleCallPerError
  }
}
assert.equal(summary.requestAudit.totalRequests, requests.length)
assert.equal(summary.requestAudit.forbiddenOverrideValuesSent, 0)
console.log(JSON.stringify(summary))
