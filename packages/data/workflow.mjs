// Optional integration, loaded only by SDK consumers.
import {WorkflowElement} from '@kaicreator/domain-harness'
import {normalize, nonempty, deduplicate} from './index.mjs'
export class CleanTextElement extends WorkflowElement {
  async run(input) {
    try {
      return {status:'COMPLETE', value:deduplicate(nonempty(normalize(input)))}
    } catch (error) {
      if (error.message !== 'EXPECTED_TEXT_ARRAY') throw error
      return {status:'REJECT', reason:{code:error.message, message:'Expected up to 50000 strings'}}
    }
  }
}
