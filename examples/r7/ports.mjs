// Read-only migration probes. No authority to save, apply, confirm or run.
import {draftController} from '../../packages/core/draft.mjs'

export function fileDraft(scope,file,editor){
  const original=structuredClone(file)
  const bind=f=>({...scope,actor:f.subject,kind:'file',target:editor.draftKey(f),
    baseRef:JSON.stringify([f.baseTree,f.blob])})
  const controller=draftController(bind(original),original.text,{parse:s=>s})
  return {controller,preview(current,reason){
    const {epoch,raw}=controller.read()
    if(!controller.matches(bind(current),epoch))throw Error('CONFLICT')
    return editor.preview(original,current,raw,reason)
  }}
}

// Host owns lineage, sanitization, permissions and the authoritative validator.
export async function templatePreview(controller,host,signal){
  const {epoch,error,validated}=controller.read()
  const current=()=>!signal.aborted&&controller.matches(host.identity(),epoch)
  if(error||!current())throw Error('STALE')
  const {template,expectedRevision}=structuredClone(host.plan(validated))
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!current())throw Error('PLAN')
  const result=await host.validate(structuredClone(template),signal)
  if(!current())throw Error('STALE')
  if(result.valid!==true||!result.template_digest)throw Error('INVALID')
  return {template,expected_revision:expectedRevision,digest:result.template_digest}
}
