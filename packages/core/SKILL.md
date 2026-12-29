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
