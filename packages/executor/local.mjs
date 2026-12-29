import {execute,requireValid,validate} from './process.mjs'

function environment(overrides){
  const inherited={...process.env}
  if(process.platform==='win32'){
    const requested=new Set()
    for(const key of Object.keys(overrides)){
      const folded=key.toLowerCase()
      requireValid(!requested.has(folded))
      requested.add(folded)
      for(const existing of Object.keys(inherited))if(existing.toLowerCase()===folded)delete inherited[existing]
    }
  }
  return {...inherited,...overrides}
}

export function local({maxOutput}={}){
  async function run(input,signal){
    const request=validate(input)
    return execute(request.program,request.args,{...request,env:environment(request.env)},signal,maxOutput)
  }
  return {run,check:signal=>run({program:process.execPath,args:['-e','0']},signal)}
}
