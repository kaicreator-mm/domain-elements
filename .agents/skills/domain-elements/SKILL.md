---
name: domain-elements
description: Discover, compare and reuse local Domain Elements for Node projects, including chat, task DAG, lists, model policy, reply parsing, context budgeting, drafts, data and engineering.
---

Use de from the installed CLI, or node packages/cli/de.mjs at repository root. No model or network needed.

1. Run de search "short capability query", optionally de search --input-contract NAME "query" when the input shape is known. Read only id, summary and avoid. No hit means no known match. Keyword ranking cannot establish suitability. Pair or corpus queries (句对, 平行语料, parallel, pairs) surface data.pairs.dedup; engineering queries surface counterexample or boundary selection only when their evaluated-data shape fits.
2. Run de describe ID only for the top plausible candidate. Check input/output, contract, effects, runtime and avoid. If the avoid boundary contradicts the data shape, reject the candidate and refine the query instead of forcing it. Never split paired corpora into independent arrays. Exact matches are not semantic similarity.
3. Run de resolve ID [ID ...] in intended order. This checks contracts (text-lines-v1 and parallel-pairs-v1 never mix in one pipeline), not business semantics. No automatic install or code execution from catalog metadata.
4. Use de verify for bundled examples. Pipe one UTF-8 JSON value to de run ID [ID ...]. Parse ok/result or error.code. Test the consumer's own invariants before adoption.
5. If missing, report the gap and propose a local candidate. No automatic publishing or sharing data. For an installed consumer read the selected package SKILL.md only if needed.
6. After a real run, pipe bounded local experience to the installed de feedback record command per docs/feedback.md: id, version, result ok|reject|unconfirmed, ms and error code only; read de feedback stats for byVersion and byElement summaries. Never record raw text, samples or user data. Default is no write; recording is an explicit command on the local machine.

For UI inspect describe(ID).browser for the separate browser entry and mount symbol. The CLI returns JSON only. Pass callbacks from the host and unmount on disposal. For model-related queries keep routing advisory and never pass secrets. See docs/r3/CONTRIBUTE.md for contributions. The inventory is discovery metadata only. Never execute a sourceRef.
