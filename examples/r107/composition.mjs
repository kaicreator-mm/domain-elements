// Synthetic R10.7 composition consumer: three real local chains, user scope
// isolation and a missing-Net probe. No online model, keys or private data.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {spawnSync} from 'node:child_process'
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {config} from '@kaicreator/de-core/config'
import {sqliteStorage} from '@kaicreator/de-core/kv'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {validateSchema} from '@kaicreator/de-core/fields'
import {documentBlocks} from '@kaicreator/de-core/document'
import {importJsonl} from '@kaicreator/de-core/dataset'
import {probeMedia} from '@kaicreator/de-core/media'
import {localization} from '@kaicreator/de-core/localization'
import {create as createArtifact, resolve as resolveArtifact, verify as verifyArtifact} from '@kaicreator/de-artifact'
import {local as localFiles, read as readChunks, write as writeChunks, stat as statFile,
  hash as hashFile, verify as verifyFile, copy as copyFile} from '@kaicreator/de-file'
import {local as localExecutor} from '@kaicreator/de-executor'
import {generate} from '@kaicreator/de-agent/model'

const workRoot = 'D:\\xDev\\_tmp\\de-t107-validation-k3\\composition-work'
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const scopeFor = (actor, kind, target) => ({host:'composition-r107', tenant:'synthetic', actor, kind, target})
const allowActor = actor => scope => scope.actor === actor
const utf8 = text => new TextEncoder().encode(text)
const manifestText = manifest => JSON.stringify(manifest) + '\n'

async function withLoopback(handler, body) {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    handler(req, res, JSON.parse(Buffer.concat(chunks).toString('utf8')))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    return await body(`http://127.0.0.1:${server.address().port}`)
  } finally {
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
  }
}

function synthesizeWav({sampleRate = 16000, seconds = 1} = {}) {
  const samples = sampleRate * seconds
  const dataBytes = samples * 2
  const wav = Buffer.alloc(44 + dataBytes)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + dataBytes, 4)
  wav.write('WAVE', 8)
  wav.write('fmt ', 12)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < samples; i++) {
    wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / sampleRate) * 8000), 44 + i * 2)
  }
  return wav
}

let db
let evidence
try {
  await rm(workRoot, {recursive:true, force:true})
  await mkdir(workRoot, {recursive:true})
  db = new DatabaseSync(join(workRoot, 'composition.sqlite'))

  // Chain 1: Config -> loopback Chat Completions -> Schema -> Record -> Search -> Artifact.
  const prefs = config(
    sqliteStorage(db, scopeFor('learner-a', 'model-preferences', 'lesson'), allowActor('learner-a')),
    {model:{type:'string', enum:['local-default-model', 'local-app-model', 'local-user-model']}},
    {model:'local-default-model'},
    {model:'local-app-model'}
  )
  const applicationModel = prefs.get('model')
  assert.deepEqual(applicationModel, {source:'application', value:'local-app-model'})
  prefs.set('model', 'local-user-model')
  const selectedModel = prefs.get('model')
  assert.deepEqual(selectedModel, {source:'user', value:'local-user-model'})

  const draftSchema = {
    type:'object',
    properties:{
      title:{type:'string', required:true, minLength:1},
      body:{type:'string', required:true, minLength:1},
      language:{type:'string', enum:['zh', 'my', 'en'], required:true}
    }
  }
  const modelReply = {title:'中文课程任务', body:'完成中文练习并复核', language:'zh'}
  const prompt = '为中文课程生成一条结构化摘要'
  let seen
  const modelValue = await withLoopback((req, res, body) => {
    seen = {method:req.method, url:req.url, headers:req.headers, body}
    res.writeHead(200, {'content-type':'application/json'})
    res.end(JSON.stringify({
      choices:[{finish_reason:'stop', message:{role:'assistant', content:JSON.stringify(modelReply)}}]
    }))
  }, origin => generate({
    model:selectedModel.value,
    net:{origin, methods:['POST'], timeoutMs:5000, maxBytes:1048576}
  }, {prompt, schema:draftSchema}))
  assert.deepEqual(modelValue, modelReply)
  assert.equal(seen.method, 'POST')
  assert.equal(seen.url, '/v1/chat/completions')
  assert.equal(seen.headers.authorization, undefined)
  assert.equal(seen.body.model, selectedModel.value)
  assert.equal(seen.body.stream, false)
  assert.deepEqual(seen.body.response_format, {type:'json_object'})
  assert.equal(seen.body.messages.length, 2)
  assert.equal(seen.body.messages[0].role, 'system')
  assert.equal(seen.body.messages[1].content, prompt)
  const validated = validateSchema(draftSchema, modelValue)
  assert.deepEqual(validated, {ok:true, value:modelReply})

  const modelRecords = sqliteRecords(
    db, scopeFor('learner-a', 'model-drafts', 'model-lesson'), allowActor('learner-a'), draftSchema
  )
  const modelRecord = modelRecords.create('lesson-model-1', validated.value)
  assert.deepEqual(modelRecord.value, modelReply)
  assert.deepEqual(modelRecords.get('lesson-model-1'), modelRecord)

  const modelIndex = sqliteSearch(modelRecords, ['title', 'body'])
  let modelHits
  try {
    assert.equal(modelIndex.refresh(), 1)
    modelHits = modelIndex.find('中文练习')
    assert.equal(modelHits.length, 1)
    assert.equal(modelHits[0].id, modelRecord.id)
    assert.equal(modelHits[0].version, modelRecord.version)
    assert.deepEqual(modelHits[0].value, modelReply)
  } finally {
    modelIndex.close()
  }

  const chain1Dir = join(workRoot, 'chain1-artifact')
  await mkdir(chain1Dir, {recursive:true})
  const chain1Endpoints = new Map([['artifact-files', localFiles(chain1Dir)]])
  const recordPath = 'lesson-record.json'
  const recordBytes = utf8(JSON.stringify({id:modelRecord.id, value:modelRecord.value}) + '\n')
  await writeChunks(chain1Endpoints, {endpoint:'artifact-files', path:recordPath, data:recordBytes})
  const recordFile = await statFile(chain1Endpoints, {endpoint:'artifact-files', path:recordPath})
  assert.equal(recordFile.size, recordBytes.length)
  const recordHash = await hashFile(chain1Endpoints, {endpoint:'artifact-files', path:recordPath})
  assert.equal(recordHash, createHash('sha256').update(recordBytes).digest('hex'))
  assert.equal(await verifyFile(chain1Endpoints, {endpoint:'artifact-files', path:recordPath, sha256:recordHash}), true)
  const header1 = {
    schema:'domain-artifact/v2', packageId:'model-lesson', direction:'outbox', peer:'composition-reader',
    handoffId:'chain1', scope:{projectId:'composition-r107', versionId:'v1'},
    source:{kind:'file', id:'model-lesson-record', version:'v1'}
  }
  const item1 = await createArtifact({endpoints:chain1Endpoints, endpoint:'artifact-files'},
    {header:header1, files:[{path:recordPath, kind:'record'}]})
  assert.equal(item1.manifest.schema, 'domain-artifact/v2')
  const text1 = manifestText(item1.manifest)
  const host1 = {endpoints:chain1Endpoints, endpoint:'artifact-files',
    lookup:sha => sha === item1.ref.sha256 ? text1 : null}
  const resolved1 = await resolveArtifact(host1, item1.ref)
  assert.deepEqual(resolved1.manifest, item1.manifest)
  assert.deepEqual(resolved1.source, header1.source)
  const verified1 = await verifyArtifact(host1, resolved1)
  assert.equal(verified1.verified, true)
  assert.deepEqual(verified1.mismatch, [])
  assert.equal(item1.manifest.files[0].sha256, recordHash)
  assert.equal(item1.manifest.files[0].bytes, recordBytes.length)

  const chain1 = {
    config:{source:selectedModel.source, model:selectedModel.value, applicationFallback:applicationModel.value},
    model:{loopback:true, method:seen.method, path:seen.url, model:seen.body.model, stream:seen.body.stream,
      responseFormat:seen.body.response_format.type, messages:seen.body.messages.length, value:modelValue},
    schema:{ok:validated.ok},
    record:{id:modelRecord.id, value:modelRecord.value},
    search:{query:'中文练习', hits:modelHits.map(row => row.id)},
    artifact:{schema:item1.manifest.schema, ref:item1.ref,
      files:item1.manifest.files.map(({path, kind, bytes, sha256}) => ({path, kind, bytes, sha256})),
      verified:verified1.verified}
  }

  // Chain 2: Document -> Dataset -> Schema -> Record -> Search -> Localization (zh/my/en).
  const docsDir = join(workRoot, 'chain2-documents')
  await mkdir(docsDir, {recursive:true})
  const docEndpoints = new Map([['documents', localFiles(docsDir)]])
  const lessons = [
    {id:'zh', lang:'zh', title:'中文课程', body:'学习中文与复习'},
    {id:'my', lang:'my', title:'မြန်မာ သင်ခန်းစာ', body:'မြန်မာစာ လေ့လာရန်'},
    {id:'en', lang:'en', title:'English lesson', body:'review task and task list'}
  ]
  const docText = lessons.map(({title, body}) => `${title}\n${body}`).join('\n\n') + '\n'
  await writeFile(join(docsDir, 'lesson.txt'), docText, 'utf8')
  const blocks = await documentBlocks(readChunks(docEndpoints, {endpoint:'documents', path:'lesson.txt'}))
  assert.deepEqual(blocks, [
    {kind:'paragraph', start:1, end:2, text:`${lessons[0].title}\n${lessons[0].body}`},
    {kind:'paragraph', start:4, end:5, text:`${lessons[1].title}\n${lessons[1].body}`},
    {kind:'paragraph', start:7, end:8, text:`${lessons[2].title}\n${lessons[2].body}`}
  ])
  const rows = blocks.map((block, i) => {
    const [title, ...body] = block.text.split('\n')
    return {id:lessons[i].id, lang:lessons[i].lang, title, body:body.join('\n')}
  })
  assert.deepEqual(rows, lessons)

  const lessonSchema = {
    type:'object',
    properties:{
      id:{type:'string', required:true, minLength:1},
      lang:{type:'string', enum:['zh', 'my', 'en'], required:true},
      title:{type:'string', required:true, minLength:1},
      body:{type:'string', required:true, minLength:1}
    }
  }
  const sampleValidation = validateSchema(lessonSchema, rows[1])
  assert.deepEqual(sampleValidation, {ok:true, value:rows[1]})

  const jsonlPath = 'lessons.jsonl'
  const jsonlBytes = Buffer.from(rows.map(row => JSON.stringify(row)).join('\n') + '\n', 'utf8')
  await writeFile(join(docsDir, jsonlPath), jsonlBytes)
  const sourceFile = await statFile(docEndpoints, {endpoint:'documents', path:jsonlPath})
  assert.equal(sourceFile.type, 'file')
  assert.equal(sourceFile.size, jsonlBytes.length)
  const sourceSha = await hashFile(docEndpoints, {endpoint:'documents', path:jsonlPath})
  const source = {path:jsonlPath, bytes:sourceFile.size, sha256:sourceSha}
  assert.equal(await verifyFile(docEndpoints, {endpoint:'documents', path:jsonlPath, sha256:sourceSha}), true)

  const docRecords = sqliteRecords(
    db, scopeFor('learner-a', 'document-lessons', 'lesson-dataset'), allowActor('learner-a'), lessonSchema
  )
  assert.deepEqual(docRecords.list({limit:1}), {items:[], next:null})
  const staged = []
  let stageBatches = 0
  let committedReceipt = null
  let rollbackCalled = false
  let visibleDuringStage = 0
  const sink = {
    async stage(batch) {
      visibleDuringStage = Math.max(visibleDuringStage, docRecords.list({limit:1}).items.length)
      assert.equal(docRecords.list({limit:1}).items.length, 0)
      staged.push(...batch)
      stageBatches++
    },
    async commit(receipt) {
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const {value} of staged) docRecords.create(value.id, value)
        db.exec('COMMIT')
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        staged.length = 0
        throw error
      }
      committedReceipt = receipt
      staged.length = 0
    },
    async rollback() {
      rollbackCalled = true
      staged.length = 0
      if (db.isTransaction) db.exec('ROLLBACK')
    }
  }
  const receipt = await importJsonl(
    readChunks(docEndpoints, {endpoint:'documents', path:jsonlPath}),
    {source, schema:lessonSchema, batchSize:2},
    sink
  )
  assert.deepEqual(receipt, {path:jsonlPath, sha256:sourceSha, bytes:jsonlBytes.length, rows:3})
  assert.deepEqual(committedReceipt, receipt)
  assert.equal(stageBatches, 2)
  assert.equal(staged.length, 0)
  assert.equal(rollbackCalled, false)
  assert.equal(visibleDuringStage, 0)
  const storedLessons = docRecords.list({limit:100})
  assert.equal(storedLessons.items.length, 3)
  assert.equal(storedLessons.next, null)
  assert.deepEqual(storedLessons.items.map(row => row.value), rows)

  const lessonIndex = sqliteSearch(docRecords, ['title', 'body'])
  const searches = []
  try {
    assert.equal(lessonIndex.refresh(), 3)
    for (const [query, ids] of [
      ['中文课程', ['zh']], ['学习中文', ['zh']], ['မြန်မာစာ', ['my']],
      ['English lesson', ['en']], ['review task', ['en']]
    ]) {
      const hits = lessonIndex.find(query)
      assert.deepEqual(hits.map(row => row.id), ids, query)
      searches.push({query, hits:hits.map(row => row.id)})
    }
  } finally {
    lessonIndex.close()
  }

  let activeLocale = 'zh'
  const i18n = localization({
    zh:{title:'课程', retry:'重试'},
    my:{title:'သင်ခန်းစာ'},
    en:{title:'Lesson', retry:'Retry'}
  }, {locale:() => activeLocale, fallback:['en']})
  const localized = []
  for (const [locale, title] of [['zh', '课程'], ['my', 'သင်ခန်းစာ'], ['en', 'Lesson']]) {
    activeLocale = locale
    const found = i18n.lookup('title')
    assert.deepEqual(found, {text:title, locale})
    assert.equal(i18n.number(1234), new Intl.NumberFormat([locale, 'en']).format(1234))
    assert.equal(i18n.date(0), new Intl.DateTimeFormat([locale, 'en'], {timeZone:'UTC'}).format(0))
    localized.push({locale, title:found.text})
  }
  activeLocale = 'my'
  const fallback = i18n.lookup('retry')
  assert.deepEqual(fallback, {text:'Retry', locale:'en'})
  activeLocale = 'en'
  assert.equal(i18n.lookup('missing'), null)

  const chain2 = {
    document:{path:'lesson.txt', blocks:blocks.length, spans:blocks.map(block => [block.start, block.end]),
      languages:lessons.map(lesson => lesson.lang)},
    dataset:{path:source.path, bytes:source.bytes, sha256:source.sha256, rows:receipt.rows,
      batches:stageBatches, visibleDuringStage, rolledBack:rollbackCalled},
    schema:{sampleOk:sampleValidation.ok},
    record:{ids:storedLessons.items.map(row => row.id), values:storedLessons.items.map(row => row.value)},
    search:searches,
    localization:{locales:localized, fallback:{locale:'my', key:'retry', text:fallback.text, matchedLocale:fallback.locale},
      formatting:true}
  }

  // Chain 3: File -> Media (real ffprobe) -> Record -> Artifact v2 -> cross-dir Resolve -> Verify.
  const mediaSourceDir = join(workRoot, 'media-source')
  const mediaDeliveryDir = join(workRoot, 'media-delivery')
  const mediaManifestDir = join(workRoot, 'media-manifest')
  assert.notEqual(mediaSourceDir, mediaDeliveryDir)
  await Promise.all([mkdir(mediaSourceDir, {recursive:true}), mkdir(mediaDeliveryDir, {recursive:true}),
    mkdir(mediaManifestDir, {recursive:true})])
  const mediaEndpoints = new Map([
    ['source', localFiles(mediaSourceDir)],
    ['delivery', localFiles(mediaDeliveryDir)]
  ])
  const wav = synthesizeWav()
  const wavPath = 'lesson.wav'
  const wavSha = createHash('sha256').update(wav).digest('hex')
  await writeChunks(mediaEndpoints, {endpoint:'source', path:wavPath, data:wav})
  const wavFile = await statFile(mediaEndpoints, {endpoint:'source', path:wavPath})
  assert.deepEqual(wavFile, {name:wavPath, type:'file', size:wav.length})
  assert.equal(await hashFile(mediaEndpoints, {endpoint:'source', path:wavPath}), wavSha)
  assert.equal(await verifyFile(mediaEndpoints, {endpoint:'source', path:wavPath, sha256:wavSha}), true)

  const probeProgram = process.env.FFPROBE ?? 'ffprobe'
  const media = await probeMedia(
    {executor:localExecutor(), program:probeProgram, timeoutMs:15000},
    join(mediaSourceDir, wavPath)
  )
  assert.equal(media.format, 'wav')
  assert.equal(media.durationSeconds, 1)
  assert.equal(media.streams.length, 1)
  const audio = media.streams[0]
  assert.deepEqual(audio, {index:0, type:'audio', codec:'pcm_s16le', sampleRate:16000, channels:1})

  const mediaSchema = {
    type:'object',
    properties:{
      path:{type:'string', required:true, minLength:1},
      sha256:{type:'string', required:true, minLength:64, maxLength:64},
      format:{type:'string', required:true, minLength:1},
      codec:{type:'string', required:true, minLength:1},
      sampleRate:{type:'integer', required:true, min:1},
      channels:{type:'integer', required:true, min:1},
      durationSeconds:{type:'number', required:true, min:0}
    }
  }
  const mediaRecords = sqliteRecords(
    db, scopeFor('learner-a', 'media-records', 'lesson-audio'), allowActor('learner-a'), mediaSchema
  )
  const mediaValue = {path:wavPath, sha256:wavSha, format:media.format, codec:audio.codec,
    sampleRate:audio.sampleRate, channels:audio.channels, durationSeconds:media.durationSeconds}
  const mediaRecord = mediaRecords.create('media-lesson-1', mediaValue)
  assert.deepEqual(mediaRecord.value, mediaValue)
  assert.deepEqual(mediaRecords.get('media-lesson-1'), mediaRecord)

  const mediaRecordPath = 'media-record.json'
  const mediaRecordBytes = utf8(JSON.stringify({id:mediaRecord.id, value:mediaRecord.value}) + '\n')
  await writeChunks(mediaEndpoints, {endpoint:'source', path:mediaRecordPath, data:mediaRecordBytes})
  const mediaRecordHash = await hashFile(mediaEndpoints, {endpoint:'source', path:mediaRecordPath})
  const header3 = {
    schema:'domain-artifact/v2', packageId:'media-lesson', direction:'outbox', peer:'composition-reader',
    handoffId:'chain3', scope:{projectId:'composition-r107', versionId:'v1'},
    source:{kind:'media', id:'lesson-audio', version:'v1'}
  }
  const item3 = await createArtifact({endpoints:mediaEndpoints, endpoint:'source'}, {
    header:header3,
    files:[{path:wavPath, kind:'media'}, {path:mediaRecordPath, kind:'record'}]
  })
  assert.equal(item3.manifest.schema, 'domain-artifact/v2')
  assert.equal(item3.ref.project, 'composition-r107')
  assert.equal(item3.ref.id, 'media-lesson')
  assert.equal(item3.ref.version, 'v1')
  const artifactFiles = Object.fromEntries(item3.manifest.files.map(file => [file.path, file]))
  assert.deepEqual(Object.keys(artifactFiles).sort(), [mediaRecordPath, wavPath].sort())
  assert.equal(artifactFiles[wavPath].kind, 'media')
  assert.equal(artifactFiles[wavPath].bytes, wav.length)
  assert.equal(artifactFiles[wavPath].sha256, wavSha)
  assert.equal(artifactFiles[mediaRecordPath].sha256, mediaRecordHash)

  const manifestPath = join(mediaManifestDir, 'manifest.json')
  await writeFile(manifestPath, manifestText(item3.manifest), 'utf8')
  for (const file of item3.manifest.files) {
    const copied = await copyFile(mediaEndpoints, {
      source:{endpoint:'source', path:file.path},
      target:{endpoint:'delivery', path:file.path}
    })
    assert.deepEqual(copied, {bytes:file.bytes, sha256:file.sha256})
  }
  await rm(join(mediaSourceDir, wavPath), {force:true})
  await rm(join(mediaSourceDir, mediaRecordPath), {force:true})
  assert.equal(await statFile(mediaEndpoints, {endpoint:'source', path:wavPath}), null)

  const deliveryEndpoints = new Map([['delivery', localFiles(mediaDeliveryDir)]])
  let lookups = 0
  const deliveryHost = {
    endpoints:deliveryEndpoints,
    endpoint:'delivery',
    lookup:async sha => {
      lookups++
      return sha === item3.ref.sha256 ? readFile(manifestPath, 'utf8') : null
    }
  }
  const resolved3 = await resolveArtifact(deliveryHost, item3.ref)
  assert.equal(lookups, 1)
  assert.deepEqual(resolved3.ref, item3.ref)
  assert.deepEqual(resolved3.manifest, item3.manifest)
  assert.deepEqual(resolved3.source, header3.source)
  const verified3 = await verifyArtifact(deliveryHost, resolved3)
  assert.equal(verified3.verified, true)
  assert.deepEqual(verified3.mismatch, [])
  assert.deepEqual(verified3.ref, item3.ref)

  const chain3 = {
    file:{path:wavPath, bytes:wav.length, sha256:wavSha, verified:true, fixture:'synthesized PCM WAV'},
    probe:{executor:'local', program:probeProgram},
    media,
    record:{id:mediaRecord.id, value:mediaRecord.value},
    artifact:{schema:item3.manifest.schema, ref:item3.ref,
      files:item3.manifest.files.map(({path, kind, bytes, sha256}) => ({path, kind, bytes, sha256}))},
    crossDirectory:{source:'media-source', delivery:'media-delivery', manifestStore:'media-manifest',
      distinctDirectories:true, sourceRemovedBeforeResolve:true, lookupFromDisk:lookups},
    resolve:{ref:resolved3.ref,
      files:resolved3.manifest.files.map(({path, bytes, sha256}) => ({path, bytes, sha256}))},
    verify:{verified:verified3.verified, mismatch:verified3.mismatch}
  }

  // Different users keep the same record ID and config key without sharing data.
  const sharedSchema = {
    type:'object',
    properties:{
      title:{type:'string', required:true, minLength:1},
      body:{type:'string', required:true, minLength:1}
    }
  }
  const aRecords = sqliteRecords(
    db, scopeFor('learner-a', 'scope-check', 'shared'), allowActor('learner-a'), sharedSchema
  )
  const bRecords = sqliteRecords(
    db, scopeFor('learner-b', 'scope-check', 'shared'), allowActor('learner-b'), sharedSchema
  )
  const aRow = aRecords.create('same-id', {title:'甲私密课程', body:'仅甲可见'})
  const bRow = bRecords.create('same-id', {title:'B private lesson', body:'only B visible'})
  assert.equal(aRow.id, bRow.id)
  assert.deepEqual(aRecords.get('same-id').value, {title:'甲私密课程', body:'仅甲可见'})
  assert.deepEqual(bRecords.get('same-id').value, {title:'B private lesson', body:'only B visible'})
  assert.deepEqual(aRecords.list().items.map(row => row.id), ['same-id'])
  assert.deepEqual(bRecords.list().items.map(row => row.id), ['same-id'])
  assert.throws(() => bRecords.update('same-id', aRow.version, {title:'wrong', body:'wrong'}), {code:'STALE'})
  assert.deepEqual(bRecords.get('same-id').value, {title:'B private lesson', body:'only B visible'})
  const aIndex = sqliteSearch(aRecords, ['title', 'body'])
  const bIndex = sqliteSearch(bRecords, ['title', 'body'])
  try {
    assert.equal(aIndex.refresh(), 1)
    assert.equal(bIndex.refresh(), 1)
    assert.deepEqual(aIndex.find('仅甲可见').map(row => row.id), ['same-id'])
    assert.deepEqual(bIndex.find('仅甲可见'), [])
    assert.deepEqual(bIndex.find('only B visible').map(row => row.id), ['same-id'])
    assert.deepEqual(aIndex.find('only B visible'), [])
  } finally {
    aIndex.close()
    bIndex.close()
  }
  const languageRule = {language:{type:'string', enum:['zh', 'my', 'en']}}
  const prefsA = config(
    sqliteStorage(db, scopeFor('learner-a', 'language-preferences', 'lesson'), allowActor('learner-a')),
    languageRule, {language:'en'}
  )
  const prefsB = config(
    sqliteStorage(db, scopeFor('learner-b', 'language-preferences', 'lesson'), allowActor('learner-b')),
    languageRule, {language:'en'}
  )
  prefsA.set('language', 'zh')
  prefsB.set('language', 'my')
  assert.deepEqual(prefsA.get('language'), {source:'user', value:'zh'})
  assert.deepEqual(prefsB.get('language'), {source:'user', value:'my'})

  const scopeIsolation = {
    sameRecordId:'same-id',
    records:{'learner-a':aRow.value, 'learner-b':bRow.value},
    lists:{'learner-a':1, 'learner-b':1},
    search:{'learner-a':{own:1, cross:0}, 'learner-b':{own:1, cross:0}},
    config:{'learner-a':'zh', 'learner-b':'my'},
    crossUserUpdate:'STALE'
  }

  // Full workspace has Net; block it in a fresh child to verify model fallback
  // and unaffected core imports. Existing seven-package consumer is referenced.
  const netHook = "import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,nextResolve){if(specifier==='@kaicreator/de-net'||specifier.startsWith('@kaicreator/de-net/')){const error=new Error('Cannot find package @kaicreator/de-net');error.code='ERR_MODULE_NOT_FOUND';throw error}return nextResolve(specifier,context)}})"
  const probeCode = `
import {DatabaseSync} from 'node:sqlite'
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'
import {localization} from '@kaicreator/de-core/localization'
import {generate} from '@kaicreator/de-agent/model'
const db=new DatabaseSync(':memory:')
const scope={host:'composition-r107',tenant:'synthetic',actor:'offline',kind:'no-net',target:'probe'}
const records=sqliteRecords(db,scope,()=>true,{type:'object',properties:{body:{type:'string',required:true}}})
const row=records.create('probe-1',{body:'offline capability remains available'})
const index=sqliteSearch(records,['body'])
index.refresh()
const hit=index.find('offline capability')
const label=localization({en:{ok:'Available'}}).lookup('ok')
const imported=(await Promise.all([
  import('@kaicreator/de-core/document'),
  import('@kaicreator/de-core/dataset'),
  import('@kaicreator/de-core/media'),
  import('@kaicreator/de-artifact'),
  import('@kaicreator/de-file'),
  import('@kaicreator/de-executor')
])).length
let modelError=null
try {
  await generate({model:'local-offline'},{prompt:'Return an object',schema:{type:'object',properties:{}}})
} catch (error) {
  modelError=error.code??String(error)
}
index.close()
db.close()
console.log(JSON.stringify({imported,record:row.id,search:hit[0]?.id??null,localization:label?.text??null,modelError}))
`
  const child = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(netHook),
    '--input-type=module', '-e', probeCode
  ], {cwd:repoRoot, encoding:'utf8', timeout:15000})
  assert.equal(child.error, undefined)
  assert.equal(child.status, 0, child.stderr)
  const offline = JSON.parse(child.stdout.trim())
  assert.deepEqual(offline, {imported:6, record:'probe-1', search:'probe-1', localization:'Available',
    modelError:'NET_UNAVAILABLE'})
  assert.match(await readFile(join(repoRoot, 'tests', 'consumer.test.mjs'), 'utf8'), /NET_UNAVAILABLE/)

  const missingNet = {
    blockedSpecifier:'@kaicreator/de-net',
    method:'child process module resolve hook',
    modelImport:'ok',
    generate:offline.modelError,
    otherCapabilities:{imported:offline.imported, record:offline.record, search:offline.search,
      localization:offline.localization},
    independentSevenPackageTest:'tests/consumer.test.mjs'
  }

  evidence = {
    ok:true,
    node:process.version,
    tempDir:workRoot,
    chains:{
      configModelSchemaRecordSearchArtifact:chain1,
      documentDatasetSchemaRecordSearchLocalization:chain2,
      fileMediaRecordArtifactResolveVerify:chain3
    },
    scopeIsolation,
    missingNet
  }
} finally {
  try {
    db?.close()
  } finally {
    await rm(workRoot, {recursive:true, force:true})
  }
}
console.log(JSON.stringify(evidence))
