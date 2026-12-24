# Engineering testing

Import selectCounterexamples from @kaicreator/de-engineering. Input and output are observations-v1 arrays of at most 4096 evaluated records: {row,expected,observed}, where row has 1–16 string keys with only string, boolean or safe-integer values, expected is boolean and observed is boolean or NON_BOOLEAN. Correct observations are skipped. The first failing example of each expected/observed category is retained in input order, then distinct canonical rows fill remaining slots, up to three. Key order does not create duplicates; missing values and false remain different. Input is not mutated.

This is a general adaptation of CounterexampleElement.select from kaicreator-mm/tally at commit 44908465a8a9662380d40bfca7d03e42908d86ba. Rule compilation, project binding, prompts, scoring and host operations are intentionally excluded. Use only already evaluated observations and check consumer invariants before adoption.
