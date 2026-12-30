// The host journals intent before I/O. A lost reply only permits reconciliation.
export async function deliverArtifact({requestId,artifactRef,scope,digest},host){
  if(![requestId,artifactRef,scope].every(v=>typeof v==='string'&&v.trim()&&v.length<=256)||
    typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('IDENTITY')
  const binding=Object.freeze({requestId,artifactRef,scope,digest})
  const authorize=async op=>{if(await host.authorize(binding,op)!==true)throw Error('DENIED')}
  await authorize('read')
  await authorize('transfer')
  const claim=await host.reserve(binding)
  if(claim==='verified'){await authorize('read');return {state:'verified',requestId}}
  if(!['new','pending'].includes(claim))throw Error('CONFLICT')
  if(claim==='new'){
    try{await authorize('transfer')}catch(error){
      await host.releaseUnstarted(binding)
      throw error
    }
    try{await host.transfer(binding)}catch{await authorize('read');return {state:'unknown',requestId}}
  }
  await authorize('read')
  let actual
  try{actual=await host.readbackDigest(binding)}catch{await authorize('read');return {state:'unknown',requestId}}
  await authorize('read')
  if(actual!==digest)return {state:actual==null?'unknown':'mismatch',requestId}
  await authorize('verify')
  if(await host.markVerified(binding)!==true)throw Error('CONFLICT')
  await authorize('read')
  return {state:'verified',requestId}
}
