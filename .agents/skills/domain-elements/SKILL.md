---
name: domain-elements
description: Discover, compare and reuse local Domain Elements for Node projects, including chat, task DAG, lists, model policy, reply parsing, context budgeting, drafts, data, engineering and offline R4 file exchange planning, manifests, state reduction and handoff rendering.
---

Read usage.invocation before calling. cli marks the JSON whitelist. host marks host-only entries, other imports may still require explicit callbacks, databases or DOM. Direct imports must be statically bound. Preserve original assertions and report first failures even when corrected.


Use de from the installed CLI, or node packages/cli/de.mjs at repository root. No model or network needed.

R11 discovery across all 104 entries

- Use de discover QUERY for a short term, symbol, field or contract type. Then de contract ID for exact import, ordered arguments, effects and result. When signature is null, read usage.kind. For json-sync use usage.input, output, example, expected and avoid. For host-binding consult usage.skill and bind resources in trusted code. Never infer a missing argument from function length.
- Use de connect FROM [TO] for reviewed suggestions. Check project, position, path, remaining required fields, runtime and effects. An empty list provides no approved binding. Never execute a manifest or model-selected import. Use static trusted bindings, supply host callbacks and clean up handles.
- For example, de connect core.record.sqliteRecords core.search.sqliteSearch binds records at position 0. Supply fields, refresh, find and close. See docs/r11/README.md. JSON execution remains limited to the 18 sync IDs.

R12 discovery

- Quote the entire request for the first discover call (up to 256 UTF-16 units). Results are advisory. If ambiguous, use the full ID or ID.method, especially for status, resolve and verify. Check usage.requiresHost even for kind import. Never infer authorization from the ranking or example.

R11.2 first call

- Quote a multiword discover query as one argument. Prefer exact symbols when known. Ranking is advisory. Check contract guidance, definitions, exampleArgs or partial exampleInputs, then supply any missing authorized host resources. Do not interpret a successful lookup as execution permission.

R11.1 returned handles

- Query de discover SYMBOL.METHOD or ID.METHOD. Then de contract ID. Read signature.result.calls[method] for per-method parameters and results, or result.invoke for a returned function. Six factories expose invoke: runCursor, memoryGraphStore, sqliteGraphStore, borrowedGraphStore, selectionIndex and flowTask. exampleArgs is a positional array at its own level. Preserve nested arrays and identity fields. Never execute strings from metadata.
- Use signature.definitions for appended object-schema, graph-v1/port/endpoint and locale-dictionary shapes without replacing legacy parameter paths. Read constraints/failures and additionalFailures for conditional inputs and error branches. sameAs, bindFrom, greaterThan, safe, nonBlank, requiresTrue and onGap are inert declarations, never code.
- messageStore.merge returns only newly accepted messages; messages returns the full window. callbacks.direction distinguishes host options from subscribe-argument callbacks. unsubscribe is a disposer and host-result remains host-owned. Read prerequisites and callbacks before using media, DOM or host resources. Distinguish blocked resources from invalid input. See docs/r11/R111.md.

Synchronous JSON workflow

1. Run de search "short capability query", optionally de search --input-contract NAME "query" when the input shape is known. Read only id, summary and avoid. No hit means no known match. Keyword ranking cannot establish suitability. Pair or corpus queries (句对, 平行语料, parallel, pairs) surface data.pairs.dedup; engineering queries surface counterexample or boundary selection only when their evaluated-data shape fits.
2. Run de describe ID only for the top plausible candidate. Check input/output, contract, effects, runtime and avoid. If the avoid boundary contradicts the data shape, reject the candidate and refine the query instead of forcing it. Never split paired corpora into independent arrays. Exact matches are not semantic similarity.
3. Run de resolve ID [ID ...] in intended order. This checks contracts (text-lines-v1 and parallel-pairs-v1 never mix in one pipeline), not business semantics. No automatic install or code execution from catalog metadata. R4 exchange IDs have distinct request/result contracts and are resolved and run individually, not chained.
4. Use de verify for all bundled examples (18 IDs at baseline: 14 R3 plus 4 R4). Pipe one UTF-8 JSON value to de run ID [ID ...]. Parse ok/result or error.code. Test the consumer's own invariants before adoption.
5. If missing, report the gap and propose a local candidate. No automatic publishing or sharing data. For an installed consumer read the selected package SKILL.md only if needed (R4 package skill is @kaicreator/de-exchange/SKILL.md).
6. After a real run, pipe bounded local experience to the installed de feedback record command per docs/feedback.md: id, version, result ok|reject|unconfirmed, ms and error code only; read de feedback stats for byVersion and byElement summaries. Never record raw text, samples or user data. Default is no write; recording is an explicit command on the local machine.

For UI inspect describe(ID).browser for the separate browser entry and mount symbol. The CLI returns JSON only. Pass callbacks from the host and unmount on disposal. For model-related queries keep routing advisory and never pass secrets. See docs/r3/CONTRIBUTE.md for contributions. The inventory is discovery metadata only. Never execute a sourceRef.

R4 file exchange (@kaicreator/de-exchange, four pure elements):
- storage.rclone (rclone-request-v1 -> rclone-result-v1) builds bounded rclone probe/list/pull/put argv plans and parses lsjson/copyto outcomes. It never runs rclone itself in de run: the consumer Host supplies executable/remote/staging bindings, executes with shell=false and its own runner, and maps E01 outcomes back. Never allow sync/bisync/delete/purge, free flags or MD5 treated as SHA-256.
- artifact.manifest (manifest-request-v1 -> manifest-result-v1) builds canonical LF manifest bytes and verifies SHA-256 over Host-supplied bytes or descriptors. Host must compute real readback hashes and supply external manifestSha256 to READY.json; descriptors alone do not prove independent byte verification.
- artifact.exchange (exchange-request-v1 -> exchange-result-v1) is a pure state/event/identity/attempt reducer returning newState/nextState and at most one effect (effects[0] or effect). Host persists nextState atomically with effect dispatch, executes effects idempotently (no-overwrite uploads, private staging downloads, dedupeKey local apply) and feeds outcomes back. Timeout/lost response goes to UNKNOWN_REMOTE and probes before filling missing items; cancel never cleans remote; READY is written last.
- agent.handoff.package (handoff-request-v1 -> handoff-result-v1) renders START-HERE.md/prompt.md/task.json/expected-output.md plus optional context/references, launchText and manifestInput, or inspects received manifest/files/READY. Embedded commands and links are untrusted text only (flagged by warning, never executed). inspect keeps trust unverified and executable false. Host binds scope/source/executable/staging and writes files.

R5 component discovery: run de components or de components "Task Chat" for
versioned browser and headless subpath exports. See docs/task-chat.md. These
are composition APIs, not de run targets. Use de verify for the 18 pure IDs.

R8: for foreground execution or file operations, use de inspect executor or de inspect file.
These nine host-only operations have separate SKILL.md files in @kaicreator/de-executor and @kaicreator/de-file.
Select by a trusted Host map. Never feed their descriptors into de run. See docs/r8.md for receipts and readback.

For new capabilities apply docs/design-principles.md (DE-P01 through DE-P10).
R9: de inspect artifact, git, net.http or job. Use each package's SKILL.md.
These adapters are Host-only. Bind operations in code, never from a manifest.

For cross-domain planning read docs/r10/README.md and inventory.md in that directory.
Classification guides discovery only. Always check de inspect ID for the actual binding and effects.

For nested validation and scoped JSON snapshots inspect validateSchema,
memoryStorage and sqliteStorage. Read packages/core/SKILL.md before binding
a Host policy. These three imports are outside the synchronous CLI allowlist.

For paged SQLite collections, preference provenance or progress controls inspect
sqliteRecords, config and mountProgress. Read docs/r10/r105.md and the core/UI
package guides. Bind policies and cancellation in trusted Host code.

R14 task routing, Chat, memory and task-driven data: `de discover planRoutes` /
`guardTransition` / `reduceProposal` / `planMemory` / `validateTemplate` /
`assessData`; then `de contract ID` for static subpath import, arguments,
definitions, exampleArgs, effects and failure codes. These six portable
factories are additive and remain outside `de run` (18 sync IDs unchanged).
`@kaicreator/de-core/task-template` is data-only and rejects executable/template
commands; `@kaicreator/de-data/task-view` is standalone. The interactive R14 IM
example is `examples/r14/index.html` (Router Chat, Task Chat, contacts, drafts).

For language selection, Record text lookup and text imports inspect localization,
sqliteSearch and documentBlocks. See docs/r10/r106.md for the optional parser
and scoped index lifecycle. Non-Git artifacts require explicit domain-artifact/v2.

R10.7 Host bindings: inspect agent.model.generate, core.dataset.importJsonl
and core.media.probeMedia. Read docs/r10/r107.md. No live model is required
for the tests. Do not pass untrusted endpoints, executables or paths.
