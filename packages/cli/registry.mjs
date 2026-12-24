import {isDeepStrictEqual} from 'node:util'
import catalog from './catalog.json' with {type:'json'}
import {bindings} from './bindings.mjs'
const records = new Map(catalog.entries.map(e=>[e.id,e]))
export function reject(code) { throw Object.assign(new Error(code),{code}) }
export function describe(id) {
  if(!records.has(id) || !bindings.has(id)) reject('UNKNOWN_ELEMENT')
  return structuredClone(records.get(id))
}
const tokens = s => s.toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? []
export function search(query) {
  if(typeof query!=='string'||!query.trim()||query.length>512) reject('INVALID_QUERY')
  const q=query.toLowerCase().trim()
  const words=new Set(tokens(q))
  return catalog.entries.map(({id,summary,terms,avoid})=>{
    const tags=new Set([...tokens(id),...tokens(summary),...terms])
    let score=id===q?1000:0
    for(const tag of tags) {
      if(words.has(tag) || (/\p{Script=Han}/u.test(tag) && q.includes(tag))) score+=tag.length
    }
    return {id,summary,avoid,score}
  }).filter(e=>e.score).sort((a,b)=>b.score-a.score).slice(0,5)
}
export function plan(ids) {
  if(!Array.isArray(ids)||!ids.length||ids.length>12) reject('INVALID_PIPELINE')
  const steps=ids.map(describe)
  for(let i=1;i<steps.length;i++)
    if(!isDeepStrictEqual(steps[i-1].output,steps[i].input)) reject('INCOMPATIBLE_CONTRACT')
  return steps.map(({id,package:pkg,version,symbol})=>({id,package:pkg,version,symbol}))
}
export function run(ids,input) {
  return plan(ids).reduce((value,{id})=>bindings.get(id)(value),input)
}
export function verify() {
  return catalog.entries.map(({id,example,expected})=>{
    if(!isDeepStrictEqual(run([id], example), expected)) reject('EXAMPLE_FAILED')
    return id
  })
}
