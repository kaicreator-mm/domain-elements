#!/usr/bin/env node
import {contract,discover,connect,inspect,components,search,describe,plan,run,verify,reject} from './registry.mjs'
import {record as recordFeedback,stats as feedbackStats} from './feedback.mjs'
async function input() {
  let size=0
  const chunks=[]
  for await(const chunk of process.stdin) {
    if((size+=chunk.length)>4194304) reject('INPUT_TOO_LARGE')
    chunks.push(chunk)
  }
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}
  catch {reject('INVALID_JSON')}
}
async function main([command,...args]) {
  if(command==='contract'&&args.length===1)return contract(args[0])
  if(command==='discover'&&args.length<=1)return discover(args[0])
  if(command==='connect'&&args.length>=1&&args.length<=2)return connect(...args)
  if(command==='inspect'&&args.length<=1)return inspect(args[0])
  if(command==='dag'&&args.length===0){
    const {analyzeDag}=await import('@kaicreator/de-core/dag')
    return analyzeDag(await input())
  }
  if(command==="components" && args.length<=1)return components(args[0])
  if(command==='search') {
    const query=[]
    let inputContract
    for(let i=0;i<args.length;i++) {
      if(args[i]==='--input-contract' && inputContract===undefined && args[i+1]) inputContract=args[++i]
      else query.push(args[i])
    }
    return search(query.join(' '),{inputContract})
  }
  if(command==='describe' && args.length===1) return describe(args[0])
  if(command==='resolve') return plan(args)
  if(command==='run') { plan(args); return run(args,await input()) }
  if(command==='verify' && !args.length) return verify()
  if(command==='feedback' && args[0]==='record' && args.length===1)
    return recordFeedback(await input())
  if(command==='feedback' && args[0]==='stats' && args.length===1)
    return feedbackStats()
  reject('USAGE')
}
try {
  console.log(JSON.stringify({ok:true,result:await main(process.argv.slice(2))}))
} catch(error) {
  const code=error.message==='EXPECTED_TEXT_ARRAY'?error.message:error.code??'INTERNAL'
  console.log(JSON.stringify({ok:false,error:{code}}))
  process.exitCode=code==='INTERNAL'?1:2
}
