// Explicit allowlist. Catalog strings never select executable modules.
import {normalize, nonempty, deduplicate, deduplicatePairs} from '@kaicreator/de-data'
import {selectCounterexamples, selectBoundaries} from '@kaicreator/de-engineering'
export const bindings = new Map([
  ['data.text.normalize', normalize],
  ['data.text.nonempty', nonempty],
  ['data.text.dedup', deduplicate],
  ['data.pairs.dedup', deduplicatePairs],
  ['engineering.testing.counterexamples', selectCounterexamples],
  ['engineering.testing.boundaries', selectBoundaries]
])
