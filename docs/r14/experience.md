# R14 implementation experience

Synthetic, sanitized records only. Each entry mirrors a line in experience.jsonl.

| Task | Scenario | Observed failure | Root cause | Final solution | Reusable rule | Boundary | Evidence |
|---|---|---|---|---|---|---|---|
| D01 | Freeze R14 v1 contracts and legacy surface | No implementation existed to protect; fixtures could drift into sentence-to-answer lookup tables | Design had prose contracts but no executable baseline snapshot | Stored identity keys, error/decision vocab, exact source spans, injected keyword rules and legacy descriptor/signature/export hashes | Freeze old exports by set + content hash; keep domain words in injected fixtures | Snapshot covers the 104-entry R11/R12 public surface, not future R14 entries | tests/r14-contract.test.mjs 6/6 |
| D02 | Keyword segmentation with injected rules and model candidates | Positive/negative examples were not enforced; oversized text returned SHAPE instead of LIMIT | Validation gap and guard ordering | Enforced examples in the adapter, narrowed fixture negative terms, separated LIMIT from SHAPE, kept domain vocabulary out of the adapter | Rule packs must self-check examples; size limit checks follow shape checks | Semantic paraphrases outside injected terms remain unknown unless verified model evidence matches | tests/r14-segment.test.mjs 13/13 |
