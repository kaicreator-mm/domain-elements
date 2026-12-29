// Mapping examples only. Invoke inside an authenticated host transaction.
// Use the loaded binding and current task, not client-supplied policy or target data.
import {submission} from '../../packages/core/task.mjs'

function patch(task,state,message,binding){
  if(state.id!==binding.taskId)throw Error('BINDING')
  const edit=submission(message,binding)
  task.advance(state,edit)
  return edit.values
}

export function appendForm(task,state,message,binding){
  const formPatch=patch(task,state,message,binding)
  if(Object.keys(formPatch).length>32||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(message.id))
    throw Error('FORM_CONTRACT')
  return {schemaVersion:1,clientMessageId:message.id,event:{kind:'form',formPatch}}
}

export function editDraft(task,state,message,binding){
  const {proposal,revision}=state.context
  if(!Number.isSafeInteger(revision)||revision<1||!proposal||Array.isArray(proposal)||typeof proposal!=='object')
    throw Error('DRAFT_BASE')
  // The complete validated draft includes initial overrides too, not just later edits.
  const next=task.advance(state,submission(message,binding))
  if(state.id!==binding.taskId)throw Error('BINDING')
  return {expected_revision:revision,proposal:{...structuredClone(proposal),...next.state.values}}
}
