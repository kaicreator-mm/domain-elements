# Text lines

Import normalize, nonempty or deduplicate from @kaicreator/de-data. Input and output are arrays of at most 50000 strings. Functions are synchronous and do not mutate input. Validate field alignment before any filtering. Never clean paired corpora column by column. Use normalize only if NFC and trimming are wanted. Exact deduplication preserves case and first occurrence. No semantic inference. Check the output against the selected example and task invariants.

# Sentence pairs

Import deduplicatePairs for parallel-pairs-v1 data: arrays of at most 50000 {source,target} records with exactly these two string fields. The pair is the unit — never split a bilingual or aligned corpus into independent text lines. Deduplication is exact on both fields at once, keeps one-to-many and many-to-one mappings and the first occurrence order. Comparison is structured, so separator characters inside source or target strings cannot collide, and no Unicode normalization is applied (equivalent-looking Burmese or accented strings stay distinct). Rejects null, missing or extra fields and non-string values with EXPECTED_PAIRS_ARRAY. Check the output against the selected example and task invariants.
