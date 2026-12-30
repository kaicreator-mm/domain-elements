// Read-only projections. Trusted hosts parse commands and attach identity and authorization.
import {check,id,equal} from '../../packages/core/graph.mjs'
import {expandedProjection} from '../task-dag/ports.mjs'

export function conversationRow(actor,thread,target,checkpoint,access){
  check(id(actor)&&id(thread)&&access(actor,thread,structuredClone(target))===true,'DENIED')
  const {state,request,summary}=checkpoint
  check(['REQUESTED','WAITING','NOT_EXECUTED'].includes(state)&&
    Number.isSafeInteger(summary.round)&&summary.round>0&&
    Number.isSafeInteger(summary.fromExclusive)&&summary.fromExclusive>=0&&
    Number.isSafeInteger(summary.toInclusive)&&summary.toInclusive>summary.fromExclusive,'CHECKPOINT')
  if(state==='NOT_EXECUTED')check(request===null,'REQUEST')
  else check(request?.conversationId===thread&&request.round===summary.round&&
    id(request.requestId)&&request.requestId===summary.requestId&&equal(request.target,target),'REQUEST')
  return {thread,round:summary.round,through:summary.toInclusive,state,readonly:true}
}

// Project the same revision fields as the four designer tabs. No save method.
export function revisionPlan({tab,proposal,baseRef=null,baseProtocolId=null,storeRevision}){
  check(['template','method','preset','eval'].includes(tab)&&Number.isSafeInteger(storeRevision)&&storeRevision>=0,'TAB')
  const protocolId=tab==='eval'?baseProtocolId??String(proposal.method_id??'custom-eval'):null
  const target=String(proposal[tab==='eval'?'method_id':tab+'_id']??protocolId??'')
  check(id(target),'TARGET')
  const same=tab==='eval'?baseProtocolId!==null&&storeRevision>=1:
    baseRef?.id===target&&storeRevision===baseRef.revision
  const expected=same?storeRevision:0
  const parent=tab==='template'?(same?baseRef:proposal.parent?.id===target?proposal.parent:null):null
  const revision=!same&&parent&&Number.isSafeInteger(proposal.revision)&&proposal.revision>0?proposal.revision:expected+1
  check(Number.isSafeInteger(revision),'REVISION')
  return structuredClone({id:target,protocolId,revision,expectedRevision:expected,parent,
    parentDigest:tab==='method'&&same?baseRef.digest:null})
}

// snapshot binds the project, tab, auth epoch, resource and confirmation generation.
export function designerShadow(controller,{snapshot,authorized,prepare,validate}){
  let generation=0
  return async function preview(signal){
    const request=++generation
    const {epoch,error,validated,rebase,pending}=controller.read()
    const binding=structuredClone(snapshot())
    function current(){
      check(!signal?.aborted&&request===generation&&equal(snapshot(),binding)&&
        controller.matches(binding.identity,epoch)&&authorized(structuredClone(binding))===true,'STALE')
    }
    check(!error&&!rebase&&!pending.length,'DRAFT')
    current()
    const {tab}=binding
    const plan=revisionPlan({...binding,proposal:validated})
    const payload=structuredClone(prepare(structuredClone(validated),structuredClone(plan)))
    current()
    const result=await validate(structuredClone(payload),signal)
    current()
    if(tab==='template')check(result.valid===true&&id(result.template_digest),'INVALID')
    else check(result.config_valid===true&&(tab!=='eval'||id(result.protocol_digest)),'INVALID')
    return {plan,payload,readonly:true}
  }
}

export function expandedShadow(input){
  const v=input.validation
  check(v.training_authorized===false&&v.autostart===false&&v.runnable===false,'AUTHORITY')
  const {locators}=expandedProjection(input)
  return [...locators.values()].map(x=>({...x,readonly:true}))
}
