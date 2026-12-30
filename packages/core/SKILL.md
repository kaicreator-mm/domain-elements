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
