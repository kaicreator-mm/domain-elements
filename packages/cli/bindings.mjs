// Explicit allowlist. Catalog strings never select executable modules.
import {normalize, nonempty, deduplicate, deduplicatePairs} from '@kaicreator/de-data'
export const bindings = new Map([
  ['data.text.normalize', normalize],
  ['data.text.nonempty', nonempty],
  ['data.text.dedup', deduplicate],
  ['data.pairs.dedup', deduplicatePairs]
])
