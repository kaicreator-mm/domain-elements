---
name: domain-elements
description: Discover, compare and reuse local Domain Elements for Node projects, including text normalization, blank filtering and exact deduplication.
---

Use de from the installed CLI, or node packages/cli/de.mjs at repository root. No model or network needed.

1. Run de search "short capability query". Read only id, summary and avoid. No hit means no known match. Keyword ranking cannot establish suitability.
2. Run de describe ID only for the top plausible candidate. Check input/output, effects, runtime and avoid. Never split paired corpora into independent arrays. Exact matches are not semantic similarity.
3. Run de resolve ID [ID ...] in intended order. This checks contracts, not business semantics. No automatic install or code execution from catalog metadata.
4. Use de verify for bundled examples. Pipe one UTF-8 JSON value to de run ID [ID ...]. Parse ok/result or error.code. Test the consumer's own invariants before adoption.
5. If missing, report the gap and propose a local candidate. No automatic publishing or sharing data. For an installed consumer read the selected package SKILL.md only if needed.
