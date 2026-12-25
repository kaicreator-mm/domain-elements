import {chatPage, dagPage, listPage} from '@kaicreator/de-ui'
import {canonicalRowJson, reconcileDraft} from '@kaicreator/de-core'
import {selectModel, parseReply, fitHistory} from '@kaicreator/de-agent'
// Explicit allowlist. Catalog strings never select executable modules.
import {normalize, nonempty, deduplicate, deduplicatePairs} from '@kaicreator/de-data'
import {selectCounterexamples, selectBoundaries} from '@kaicreator/de-engineering'
import {rclone, manifest, exchange, handoffPackage} from '@kaicreator/de-exchange'

export const bindings = new Map([
  ['ui.chat.page', chatPage],
  ['ui.dag.page', dagPage],
  ['ui.list.page', listPage],
  ['core.json.canonical', canonicalRowJson],
  ['core.draft.sync', reconcileDraft],
  ['agent.llm.route', selectModel],
  ['agent.llm.fields', parseReply],
  ['agent.context.window', fitHistory],
  ['data.text.normalize', normalize],
  ['data.text.nonempty', nonempty],
  ['data.text.dedup', deduplicate],
  ['data.pairs.dedup', deduplicatePairs],
  ['engineering.testing.counterexamples', selectCounterexamples],
  ['engineering.testing.boundaries', selectBoundaries],
  ['storage.rclone', rclone],
  ['artifact.manifest', manifest],
  ['artifact.exchange', exchange],
  ['agent.handoff.package', handoffPackage]
])
