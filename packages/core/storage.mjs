import {createHash} from 'node:crypto'
import {check,id,canonical} from './graph.mjs'
export {borrowedGraphStore} from './graph-store.mjs'

// Use a dedicated backing namespace; never expose the unscoped handle to clients.
export function scopedHistory(storage,scope,authorize){
  const key=['host','tenant','actor','kind','target'].map(k=>scope[k])
  check(key.every(id),'SCOPE')
  function stream(conversation,op){
    check(id(conversation)&&authorize([...key],conversation,op)===true,'DENIED')
    return createHash('sha256').update(canonical([...key,conversation])).digest('hex')
  }
  return {append:m=>storage.append({...m,conversationId:stream(m.conversationId,'append')}),
    list:(conversationId,page)=>storage.list(stream(conversationId,'read'),page).map(m=>({...m,conversationId}))}
}
