# Text lines

Import normalize, nonempty or deduplicate from @kaicreator/de-data. Input and output are arrays of at most 50000 strings. Functions are synchronous and do not mutate input. Validate field alignment before any filtering. Never clean paired corpora column by column. Use normalize only if NFC and trimming are wanted. Exact deduplication preserves case and first occurrence. No semantic inference. Check the output against the selected example and task invariants.
