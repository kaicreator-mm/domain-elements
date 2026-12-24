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
// Namespace tokens of composite ids are structural, not capability vocabulary.
const STOP = new Set(['data','text'])
// Bilingual lexical intent guards. Manifest avoid text is English-only, so ranking
// cannot see bilingual intent mismatch; these exact-match cues keep documented
// unsupported intents (semantic dedup, parallel-corpus column dedup) from
// recommending exact row dedup. Pure string matching, no model.
const MISSELECT_CUES = [
  [/semantic|fuzzy|similarity|相似|语义|模糊|近似/u, ['data.text.dedup']],
  [/parallel|paired|corpus|平行|语料|配对/u, ['data.text.dedup']]
]
export function search(query) {
  if(typeof query!=='string'||!query.trim()||query.length>512) reject('INVALID_QUERY')
  const q=query.toLowerCase().trim()
  const words=new Set(tokens(q).filter(w=>!STOP.has(w)))
  const blocked=new Set()
  for(const [pattern,ids] of MISSELECT_CUES)
    if(pattern.test(q)) for(const id of ids) blocked.add(id)
  return catalog.entries.map(({id,summary,terms,avoid})=>{
    const tags=new Map()
    const add=(tag,src)=>{
      if(STOP.has(tag)) return
      if(!tags.has(tag)) tags.set(tag,new Set())
      tags.get(tag).add(src)
    }
    for(const tag of tokens(id)) add(tag,'id')
    for(const tag of tokens(summary)) add(tag,'summary')
    for(const tag of terms) add(tag,'terms')
    let score=id===q?1000:0
    const matched=[]
    for(const [tag,src] of tags)
      if(words.has(tag) || (/\p{Script=Han}/u.test(tag) && q.includes(tag)))
        matched.push({tag,curated:src.has('id')||src.has('terms')})
    if(score<1000) {
      // A lone match from free summary prose is not evidence of intent.
      if(matched.length===1 && !matched[0].curated) matched.length=0
      for(const {tag} of matched) score+=tag.length
    }
    return {id,summary,avoid,score}
  }).filter(e=>e.score && !blocked.has(e.id))
    .sort((a,b)=>b.score-a.score || (a.id<b.id?-1:1))
    .slice(0,5)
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
