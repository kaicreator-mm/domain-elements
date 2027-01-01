# Core helpers

Read signature.result.calls for method-specific errors. Draft matches/settle can throw plain Error with message IDENTITY. documentBlocks requires an iterable of Uint8Array chunks, not a string. Use [new TextEncoder().encode(text)] for text. Bad UTF-8 fails ENCODING. For Markdown supply a trusted parser with parse(text).walker(). Bind fresh resources per trial and close search handles before databases in finally.

Import from @kaicreator/de-core. Use core.json.canonical for flat rows with nonempty safe keys and scalar values only. Output follows JSON.stringify object enumeration after key sorting; no arbitrary JSON or signature guarantee. core.draft.sync retains free text and surviving string fields across a revision, reporting pruned names. The caller handles user confirmation, revision conflicts and persistence.

## First call from de contract

Read result.calls for draft operations, graph walk and subgraph. result.maps describes graph maps. Validation failures can include property keys and array indices. A Dataset row error carries line when decoding, parsing or validating. Database handles and backing Maps remain host-owned.

Use signature.exampleArgs as positional data. For exampleInputs bind only named fields and supply missing resources yourself. Read guidance before writing assertions. Never evaluate metadata. Fields use required on the property and nested properties/items. validateSchema returns {ok:false,error:{code,path}} for value errors. Invalid schemas throw. For thrown failures check error.code where defined and error.message for plain Error. A graph transaction is a function, not an object with a transaction method.

For a local Record → Search trial bind a dedicated node:sqlite DatabaseSync(':memory:') and a host permission check. Use the record scope and schema from exampleInputs, then result.calls.create.exampleArgs. Bind fields from the search contract, refresh before find, close the search and then the database in finally. Revoked access throws DENIED even on a miss. For JSONL encode fixture.utf8 with TextEncoder into a one-element chunks array and bind options from exampleInputs. Stage privately until commit.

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

## R11.1 callable returns and nested definitions

Read `de contract ID` before invocation. `signature.definitions` appends the
object-schema variants and graph-v1 port/endpoint fields without changing the
legacy parameter ABI. Data edges require matching out/in ports; control and
reference edges forbid ports. Locale dictionaries map each locale to a flat
message-key to string map; nested message objects are invalid.
`additionalFailures` appends newly documented failures without rewriting legacy
arrays: JSONL value validation can throw VALUE and graph edge/port checks can
throw PORT or EDGE. Errors delegated to an implementation propagate unchanged.

`signature.result.invoke` describes direct returned functions. memoryGraphStore,
sqliteGraphStore and borrowedGraphStore accept one synchronous
`(read,write) => value` transaction callback; do not return a Promise from it.
selectionIndex returns a locator validator, and flowTask returns an async
`input => results` function that must be awaited. runCursor remains a direct
event function, not an object with consume.

structuredTask advance events may bind taskId to the current instance and carry
a canonical proposal of values. Edits require nonempty values. follow requires a
distinct successor id and a previous instance that is no longer draft (or has
exhausted maxMessages); cancelled predecessors create a retries relation.

## R11.2 concrete errors and result semantics

Value mismatches are not collapsed into SCHEMA, PREFERENCE or SHAPE. Read the
actual error code: string length failures use LENGTH, closed enums use ENUM,
numeric bounds use RANGE, wrong scalar values use VALUE and unknown object keys
use UNKNOWN_FIELD. Record, Config and JSONL imports preserve these delegated
validation codes; JSONL row errors also carry error.line. validateSchema returns
error.path as string property keys and integer array indices. Array shape and
uniqueness failures identify the array property, while item validation adds its
index. Invalid schemas throw separately. validateFields throws rather than
returning {ok,error}. Plain Error failures such as distinctBatches maxRows use
error.message (LIMIT) and have no error.code.

For analyzeDag, cycles[].members contains the cycle members; blocked contains
only non-cycle nodes downstream of a cycle. For graphDiff, direct contains the
changed nodes and immediate edge/order effects, potential contains data-edge
downstream nodes, and recheck contains control-edge downstream nodes. Read the
concrete validator error rather than assuming an umbrella SHAPE code.
localization.lookup returns {text,locale} on a hit and null on a miss; nested
message objects throw MESSAGE.

## R10.4 Schema and scoped storage

Import validateSchema from @kaicreator/de-core/fields. Pass the existing fields
dialect and a plain JSON value. On success use result.value, a detached copy.
Validation and the returned copy use the same stable snapshot, so accessors
cannot substitute a different value after validation.
On mismatch read result.error.code and .path (string keys and zero-based
numeric indices). Invalid rules and non-JSON inputs can throw. Use validateFields
for legacy throwing validation. Do not pass JSON Schema documents directly.

`interactionReply` keeps SDK actions distinct. `text` requires a nonblank text payload;
`submit` requires values; `revise` requires exactly one of text or nonempty values;
`no-fit`, `reject` and `cancel` accept no payload. When values are used, an omitted
`prompt.fields` is an empty field schema rather than a native iteration error.
Explicit null or a non-array fields value is rejected with FIELDS for every action.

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

## R14 task routing, policy, proposal and memory

Static subpath factories, portable and effect-free; none extends de run:

- `@kaicreator/de-core/router` · `planRoutes(input)` → `{v,messageId,kind,rows}`. R14.1: optional `part.targetResolution` distinguishes explicit current, matched/explicit target, NO_MATCH/AMBIGUOUS etc.; `ids:[]` never binds a mutating update to `currentId`, missing referenced targets return `CLARIFY`. Throws `SHAPE`/`LIMIT`/`SEGMENT`; never calls models/tools, never emits original text or hidden IDs; CLARIFY omits targets.
- `@kaicreator/de-core/task-policy` · `guardTransition({instance,event,template,evidence,now})` → `{allowed,reason,nextPhase?,expectedRevision}`. Completed/cancelled always `CLOSED`; custom states map to standard phases; undeclared transitions deny; finish needs completion evidence; retry needs bounded recovery and fresh runRef.
- `@kaicreator/de-core/proposal` · `reduceProposal({proposal,event,now,policy})` → `{next,issues,createIntent?}`. Confirm requires the exact saved preview and complete schema fields; expiry is `now >= expiresAt`; historical inheritance is whitelist-only and blocks token/authorization/outbound permission keys. `prefillValues` preserves null/false/0/empty/missing; `fitHistory` lives here and is re-exported by @kaicreator/de-agent.
- `@kaicreator/de-core/task-memory` · `planMemory({records,revokedRefs,query,liveTasks,now,budget,reserved,turns})` → `{selectedRefs,invalidRefs,turns,used,omitted,reasons}`. Uses Host-measured costs + fitHistory; revoked sources propagate through summaries; duplicate merge isolates if a source is invalid; supersedes wins; liveTasks outranks stale summaries; candidate/inference are labelled hints; `reserved > budget` throws `CONTEXT_INSUFFICIENT`. `planCompression` plans incremental watermarks.
- `@kaicreator/de-core/task-template` · `validateTemplate({template,catalog,bindings,fixtures})` → `{valid,issues,requiredRefs}` and `templateDigest`. Rejects functions/commands/paths/credentials without executing; checks initial uniqueness, reachability, waiting exit+timeout, terminal writes, bounded retry/auto loops, DAG cycles, catalog/binding refs, schema/card/prefill/inherit/actor/participants, route conflicts and compound examples, exact digest.

Read `de contract ID` for definitions, exampleArgs, guidance and failure codes.

## Public entries (generated by tools/r108.mjs)

Use inspect for aliases and full contracts. Only json-sync supports de run. Optional dependencies end in ?. Host policy controls effects.

V01 evidence covers CLI examples, direct consumer calls, browser fixtures (DOM), or export checks only (import). A dash means no declared reference. All entries remain alpha.

| ID | Import / symbol | V01 | Use | Input → output | Runtime / direct effects | Requires |
|---|---|---|---|---|---|---|
| core.draft.sync | @kaicreator/de-core · reconcileDraft | CLI | json-sync | draft-v1@1 → draft-sync-v1@1 | node / – | – |
| core.json.canonical | @kaicreator/de-core · canonicalRowJson | CLI | json-sync | flat-row-v1@1 → string-v1@1 | node / – | – |
| core.graph.graphIndex | @kaicreator/de-core/graph · graphIndex | import | factory | core.graph.graphIndex.args@1 → graph-index@1 | portable / host-callback | – |
| core.dag.analyzeDag | @kaicreator/de-core/dag · analyzeDag | consumer | factory | core.dag.analyzeDag.args@1 → dag-report@1 | portable / host-callback | – |
| core.dag.validateDag | @kaicreator/de-core/dag · validateDag | import | factory | core.dag.validateDag.args@1 → dag-report@1 | portable / host-callback | – |
| core.task-dag.bindTask | @kaicreator/de-core/task-dag · bindTask | import | factory | core.task-dag.bindTask.args@1 → task-binding@1 | portable / host-callback | – |
| core.task-dag.selectionIndex | @kaicreator/de-core/task-dag · selectionIndex | import | factory | core.task-dag.selectionIndex.args@1 → locator-validator@1 | portable / host-callback | – |
| core.task-dag.projectTasks | @kaicreator/de-core/task-dag · projectTasks | import | factory | core.task-dag.projectTasks.args@1 → task-projection[]@1 | portable / host-callback | – |
| core.task-dag.runCursor | @kaicreator/de-core/task-dag · runCursor | import | factory | core.task-dag.runCursor.args@1 → event-consumer@1 | portable / host-callback | – |
| core.graph-change.graphDiff | @kaicreator/de-core/graph-change · graphDiff | import | factory | core.graph-change.graphDiff.args@1 → graph-diff@1 | portable / host-callback | – |
| core.graph-change.applyChanges | @kaicreator/de-core/graph-change · applyChanges | import | factory | core.graph-change.applyChanges.args@1 → graph-v1@1 | portable / host-callback | – |
| core.graph-store.memoryGraphStore | @kaicreator/de-core/graph-store · memoryGraphStore | import | factory | core.graph-store.memoryGraphStore.args@1 → graph-transaction@1 | node / storage, host-callback | – |
| core.graph-store.sqliteGraphStore | @kaicreator/de-core/graph-store · sqliteGraphStore | import | factory | core.graph-store.sqliteGraphStore.args@1 → graph-transaction@1 | node / storage, host-callback | – |
| core.graph-store.graphService | @kaicreator/de-core/graph-store · graphService | import | factory | core.graph-store.graphService.args@1 → graph-service@1 | node / storage, host-callback | – |
| core.task.definition | @kaicreator/de-core/task · defineTask | import | factory | core.task.definition.args@1 → defined-task@1 | portable / host-callback | – |
| core.history.memory | @kaicreator/de-core/history · memoryHistory | import | factory | core.history.memory.args@1 → message-history@1 | node / storage, host-callback | – |
| core.history.sqlite | @kaicreator/de-core/history · sqliteHistory | import | factory | core.history.sqlite.args@1 → message-history@1 | node / storage, host-callback | – |
| core.task.structured | @kaicreator/de-core/task · structuredTask | import | factory | core.task.structured.args@1 → task-implementation@1 | portable / host-callback | – |
| core.task.flow | @kaicreator/de-core/task · flowTask | import | factory | core.task.flow.args@1 → async-flow@1 | portable / host-callback | – |
| core.task.processor | @kaicreator/de-core/task · taskProcessor | import | factory | core.task.processor.args@1 → task-processor@1 | portable / host-callback | – |
| core.task.card | @kaicreator/de-core/task · taskCard | import | factory | core.task.card.args@1 → task-card@1 | portable / host-callback | – |
| core.task.submit | @kaicreator/de-core/task · applySubmission | import | factory | core.task.submit.args@1 → submission-result@1 | portable / host-callback | – |
| core.fields.validateFields | @kaicreator/de-core/fields · validateFields | import | factory | core.fields.validateFields.args@1 → validated-value@1 | portable / – | – |
| core.fields.interactionReply | @kaicreator/de-core/fields · interactionReply | import | factory | core.fields.interactionReply.args@1 → interaction-reply@1 | portable / – | – |
| core.draft.draftController | @kaicreator/de-core/draft · draftController | import | factory | core.draft.draftController.args@1 → draft-controller@1 | portable / host-callback | – |
| core.storage.scopedHistory | @kaicreator/de-core/storage · scopedHistory | import | factory | core.storage.scopedHistory.args@1 → scoped-history@1 | node / storage, host-callback | – |
| core.storage.borrowedGraphStore | @kaicreator/de-core/storage · borrowedGraphStore | import | factory | core.storage.borrowedGraphStore.args@1 → single-use-transaction@1 | node / storage, host-callback | – |
| core.router.planRoutes | @kaicreator/de-core/router · planRoutes | import | factory | core.router.planRoutes.args@1 → route-plan-v1@1 | portable / – | – |
| core.task-policy.guardTransition | @kaicreator/de-core/task-policy · guardTransition | import | factory | core.task-policy.guardTransition.args@1 → transition-decision-v1@1 | portable / – | – |
| core.proposal.reduceProposal | @kaicreator/de-core/proposal · reduceProposal | import | factory | core.proposal.reduceProposal.args@1 → proposal-reduction-result-v1@1 | portable / – | – |
| core.task-memory.planMemory | @kaicreator/de-core/task-memory · planMemory | import | factory | core.task-memory.planMemory.args@1 → memory-plan-result-v1@1 | portable / – | – |
| core.task-template.validateTemplate | @kaicreator/de-core/task-template · validateTemplate | import | factory | core.task-template.validateTemplate.args@1 → template-validation-result-v1@1 | portable / – | – |
| core.fields.validateSchema | @kaicreator/de-core/fields · validateSchema | consumer | factory | core.fields.validateSchema.args@1 → validation-result@1 | portable / – | – |
| core.kv.memoryStorage | @kaicreator/de-core/kv · memoryStorage | import | factory | core.kv.memoryStorage.args@1 → scoped-kv@1 | portable / storage, host-callback | – |
| core.kv.sqliteStorage | @kaicreator/de-core/kv · sqliteStorage | consumer | factory | core.kv.sqliteStorage.args@1 → scoped-kv@1 | node / storage, host-callback | – |
| core.record.sqliteRecords | @kaicreator/de-core/record · sqliteRecords | consumer | factory | core.record.sqliteRecords.args@1 → record-store@1 | node / storage, host-callback | – |
| core.config.config | @kaicreator/de-core/config · config | consumer | factory | core.config.config.args@1 → preferences@1 | portable / storage, host-callback | – |
| core.localization.localization | @kaicreator/de-core/localization · localization | consumer | factory | core.localization.localization.args@1 → localizer@1 | portable / host-callback | – |
| core.search.sqliteSearch | @kaicreator/de-core/search · sqliteSearch | consumer | factory | core.search.sqliteSearch.args@1 → search-index@1 | node / storage, host-callback | – |
| core.document.documentBlocks | @kaicreator/de-core/document · documentBlocks | consumer | factory | core.document.documentBlocks.args@1 → document-block[]@1 | portable / host-callback | – |
| core.dataset.importJsonl | @kaicreator/de-core/dataset · importJsonl | consumer | host-only | core.dataset.importJsonl.args@1 → dataset-receipt@1 | node / storage, host-callback | – |
| core.media.probeMedia | @kaicreator/de-core/media · probeMedia | consumer | host-only | core.media.probeMedia.args@1 → media-metadata@1 | node / storage, process, network, host-callback | – |
