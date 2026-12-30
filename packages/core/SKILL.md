# Core helpers
Import from @kaicreator/de-core. Use core.json.canonical for flat rows with nonempty safe keys and scalar values only. Output follows JSON.stringify object enumeration after key sorting; no arbitrary JSON or signature guarantee. core.draft.sync retains free text and surviving string fields across a revision, reporting pruned names. The caller handles user confirmation, revision conflicts and persistence.

## R5 Task Chat
Import structuredTask, flowTask, taskProcessor, taskCard and applySubmission from
@kaicreator/de-core/task. Only trusted hosts call accept. Persist card bindings
and receipts with state, check identity and current domain revision inside the
transaction, and keep commands distinct from approval and execution. A model
candidate never writes a draft. Review before applying at the same revision.

R5.1: defineTask wraps structuredTask with shared Chat/DAG identity, snapshot
checks and a default 100-input policy. @kaicreator/de-core/history exports
memoryHistory and sqliteHistory(db). Persist sanitized history only. The caller
owns transactions, durable receipts, domain authorization and external effects.

## R10.4 Schema and scoped storage

Import validateSchema from @kaicreator/de-core/fields. Pass the existing fields
dialect and a plain JSON value. On success use result.value, a detached copy.
Validation and the returned copy use the same stable snapshot, so accessors
cannot substitute a different value after validation.
On mismatch read result.error.code and .path (string keys and zero-based
numeric indices). Invalid rules and non-JSON inputs can throw. Use validateFields
for legacy throwing validation. Do not pass JSON Schema documents directly.

Import memoryStorage or sqliteStorage from @kaicreator/de-core/kv. Pass a
dedicated Map or open Node DatabaseSync, a trusted {host,tenant,actor,kind,target}
and a synchronous (scope,key,op) => boolean policy. Grant only on literal true.
Only expose the returned facade. get(key) returns {found:false} or
{found:true,value}, set(key,json) replaces a snapshot, delete(key) reports
whether it existed. First authorized SQLite access may create de_kv_v1.
The Host controls connection and transactions. Map does not survive reload.
When testing disk SQLite on Windows, close the current connection before removing
its directory; register combined cleanup hooks in that order.
See examples/r104 and docs/r10/r104.md in the repository.

## R10.5 Record and Config

For insertion-ordered collections import sqliteRecords from @kaicreator/de-core/record.
Pass an open DatabaseSync, the five-part Storage scope, a synchronous
(scope,null,op) => boolean collection policy, and one object field schema.
Use create(id,value), get(id), update(id,version,value), delete(id,version)
and list({after,limit}). The complete schema is validated when binding the
collection. Version is opaque. On STALE re-read and reconcile.
Only pass non-null next cursors to the same collection. The Host owns the DB.

Import config from @kaicreator/de-core/config and pass a dedicated scoped KV,
trusted preference rules, complete defaults and optional application values.
Read get(key).source and .value. set(key,value) and reset(key) only affect user
overrides. Use non-sensitive booleans, bounded integers and closed string enums.
Keep secrets and arbitrary text outside this interface.

## R10.6 Localization, Search and Document

- Import localization from @kaicreator/de-core/localization. Supply trusted
  locale dictionaries and {locale,fallback}. locale may read Config on demand.
  fallback must be a dense array of valid language tags; sparse entries fail
  eagerly with LOCALE rather than leaking a later native TypeError.
  lookup(key) returns {text,locale} or null. Use number and date for Intl
  formatting. Dates use epoch milliseconds or Date and default to UTC.
- Import sqliteSearch from @kaicreator/de-core/search on Node with SQLite
  FTS5 trigram. Bind one scoped sqliteRecords facade and an array of top-level
  string field names. Call refresh() before find(query,{limit}) and after
  changes. Hits are checked against the current Record version and policy.
  Refresh builds a new memory index. Always close on disposal or user change.
  Queries are nonempty single-line strings up to 256 UTF-16 code units; NUL,
  newlines and lone surrogates fail QUERY. Literal matching is NFC plus
  JavaScript lowercase only; trigram case-sensitive mode prevents SQLite from
  adding unrelated Unicode case-fold matches.
- Import documentBlocks from @kaicreator/de-core/document. Await the complete
  result from an iterable of UTF-8 chunks, for example File.read. For Markdown
  supply {format:'markdown',parser:new Parser()} using a trusted CommonMark
  host adapter. Lines are one-based inclusive. Treat block text as untrusted
  source, never HTML. Options must be a plain object with only format, parser,
  maxBytes and maxBlocks; malformed or unknown options fail OPTIONS before reads.
  Do not publish partial results after errors.

## R10.7 Dataset and Media

Import importJsonl from @kaicreator/de-core/dataset. Supply byte chunks from
File.read, {source,schema,batchSize} with a file descriptor from a trusted
Artifact.resolve result, and a private sink with stage(batch), commit(receipt)
and rollback(). Stage receives {line,value} rows. Keep all writes invisible
until atomic commit. The Host owns the transaction and closes its resources,
including final cleanup after preflight or rollback failures. If rollback itself
fails, the importer throws ROLLBACK_FAILED with the original error as cause and
both errors in errors. The optional fourth argument is an AbortSignal. Pass it
to upstream operations too. Do not infer a successful import from stage calls.

Import probeMedia from @kaicreator/de-core/media. Supply {executor,program,
timeoutMs} and a Host-authorized absolute path on the selected target. The
default executable is ffprobe. No URL, free flags, decoding or transcoding.
durationSeconds may be null. Unknown remote termination is never success: SSH
cancellation, timeout and output limit remain UNKNOWN rather than a confirmed
local outcome. A remote exit 127 and local ENOENT both report TOOL_MISSING.
See examples/r107 for real SQLite, File, Artifact and ffprobe probes.

### Portable import @kaicreator/de-core/source-evidence
SourceEvidenceElement.lines(text) keeps one-based LF/CRLF line numbers, trims and skips blanks. index(rows) snapshots unique positive line IDs and returns an exact contiguous quote predicate. Use bounded host inputs. No normalization, file I/O or semantic verification.

## Public entries (generated by tools/r108.mjs)

Use inspect for aliases and full contracts. Only json-sync supports de run. Optional dependencies end in ?. Host policy controls effects.

V01 evidence covers CLI examples, direct consumer calls, browser fixtures (DOM), or export checks only (import). A dash means no declared reference. All entries remain alpha.

| ID | Import / symbol | V01 | Use | Input → output | Runtime / direct effects | Requires |
|---|---|---|---|---|---|---|
| core.draft.sync | @kaicreator/de-core · reconcileDraft | CLI | json-sync | draft-v1@1 → draft-sync-v1@1 | node / – | – |
| core.json.canonical | @kaicreator/de-core · canonicalRowJson | CLI | json-sync | flat-row-v1@1 → string-v1@1 | node / – | – |
| core.graph.graphIndex | @kaicreator/de-core/graph · graphIndex | import | factory | – → – | portable / host-callback | – |
| core.dag.analyzeDag | @kaicreator/de-core/dag · analyzeDag | consumer | factory | – → – | portable / host-callback | – |
| core.dag.validateDag | @kaicreator/de-core/dag · validateDag | import | factory | – → – | portable / host-callback | – |
| core.task-dag.bindTask | @kaicreator/de-core/task-dag · bindTask | import | factory | – → – | portable / host-callback | – |
| core.task-dag.selectionIndex | @kaicreator/de-core/task-dag · selectionIndex | import | factory | – → – | portable / host-callback | – |
| core.task-dag.projectTasks | @kaicreator/de-core/task-dag · projectTasks | import | factory | – → – | portable / host-callback | – |
| core.task-dag.runCursor | @kaicreator/de-core/task-dag · runCursor | import | factory | – → – | portable / host-callback | – |
| core.graph-change.graphDiff | @kaicreator/de-core/graph-change · graphDiff | import | factory | – → – | portable / host-callback | – |
| core.graph-change.applyChanges | @kaicreator/de-core/graph-change · applyChanges | import | factory | – → – | portable / host-callback | – |
| core.graph-store.memoryGraphStore | @kaicreator/de-core/graph-store · memoryGraphStore | import | factory | – → – | node / storage, host-callback | – |
| core.graph-store.sqliteGraphStore | @kaicreator/de-core/graph-store · sqliteGraphStore | import | factory | – → – | node / storage, host-callback | – |
| core.graph-store.graphService | @kaicreator/de-core/graph-store · graphService | import | factory | – → – | node / storage, host-callback | – |
| core.task.definition | @kaicreator/de-core/task · defineTask | import | factory | – → – | portable / host-callback | – |
| core.history.memory | @kaicreator/de-core/history · memoryHistory | import | factory | – → – | node / storage, host-callback | – |
| core.history.sqlite | @kaicreator/de-core/history · sqliteHistory | import | factory | – → – | node / storage, host-callback | – |
| core.task.structured | @kaicreator/de-core/task · structuredTask | import | factory | – → – | portable / host-callback | – |
| core.task.flow | @kaicreator/de-core/task · flowTask | import | factory | – → – | portable / host-callback | – |
| core.task.processor | @kaicreator/de-core/task · taskProcessor | import | factory | – → – | portable / host-callback | – |
| core.task.card | @kaicreator/de-core/task · taskCard | import | factory | – → – | portable / host-callback | – |
| core.task.submit | @kaicreator/de-core/task · applySubmission | import | factory | – → – | portable / host-callback | – |
| core.fields.validateFields | @kaicreator/de-core/fields · validateFields | import | factory | – → – | portable / host-callback | – |
| core.fields.interactionReply | @kaicreator/de-core/fields · interactionReply | import | factory | – → – | portable / host-callback | – |
| core.draft.draftController | @kaicreator/de-core/draft · draftController | import | factory | – → – | portable / host-callback | – |
| core.storage.scopedHistory | @kaicreator/de-core/storage · scopedHistory | import | factory | – → – | node / storage, host-callback | – |
| core.storage.borrowedGraphStore | @kaicreator/de-core/storage · borrowedGraphStore | import | factory | – → – | node / storage, host-callback | – |
| core.fields.validateSchema | @kaicreator/de-core/fields · validateSchema | consumer | factory | – → – | portable / – | – |
| core.kv.memoryStorage | @kaicreator/de-core/kv · memoryStorage | import | factory | – → – | portable / storage, host-callback | – |
| core.kv.sqliteStorage | @kaicreator/de-core/kv · sqliteStorage | consumer | factory | – → – | node / storage, host-callback | – |
| core.record.sqliteRecords | @kaicreator/de-core/record · sqliteRecords | consumer | factory | – → – | node / storage, host-callback | – |
| core.config.config | @kaicreator/de-core/config · config | consumer | factory | – → – | portable / storage, host-callback | – |
| core.localization.localization | @kaicreator/de-core/localization · localization | consumer | factory | – → – | portable / host-callback | – |
| core.search.sqliteSearch | @kaicreator/de-core/search · sqliteSearch | consumer | factory | – → – | node / storage, host-callback | – |
| core.document.documentBlocks | @kaicreator/de-core/document · documentBlocks | consumer | factory | – → – | portable / host-callback | – |
| core.dataset.importJsonl | @kaicreator/de-core/dataset · importJsonl | consumer | host-only | – → – | node / storage, host-callback | – |
| core.media.probeMedia | @kaicreator/de-core/media · probeMedia | consumer | host-only | – → – | node / storage, process, network, host-callback | – |
