# R14 implementation experience

Synthetic, sanitized records only. Each entry mirrors a line in experience.jsonl.

| Task | Scenario | Observed failure | Root cause | Final solution | Reusable rule | Boundary | Evidence |
|---|---|---|---|---|---|---|---|
| D01 | Freeze R14 v1 contracts and legacy surface | No implementation existed to protect; fixtures could drift into sentence-to-answer lookup tables | Design had prose contracts but no executable baseline snapshot | Stored identity keys, error/decision vocab, exact source spans, injected keyword rules and legacy descriptor/signature/export hashes | Freeze old exports by set + content hash; keep domain words in injected fixtures | Snapshot covers the 104-entry R11/R12 public surface, not future R14 entries | tests/r14-contract.test.mjs 6/6 |
