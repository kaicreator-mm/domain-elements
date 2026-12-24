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
// unsupported intents from wrong recommendations. Semantic intents match no
// element at all (whole dedup family suppressed); corpus intents suppress only
// the text row dedup, because data.pairs.dedup is the right answer there.
// Pure string matching, no model.
const PAIR_CUE = /parallel|paired|pairs|corpus|bilingual|平行|语料|配对|句对|中缅|翻译数据/u
const DEDUP_CUE = /dedup|duplicat|去重|重复/u
const MISSELECT_CUES = [
  [/semantic|fuzzy|similarity|相似|语义|模糊|近似/u, ['data.text.dedup','data.pairs.dedup']],
  [PAIR_CUE, ['data.text.dedup']]
]
export function search(query) {
  if(typeof query!=='string'||!query.trim()||query.length>512) reject('INVALID_QUERY')
  const q=query.toLowerCase().trim()
  const exactId=records.has(q) ? q : null
  const pairIntent=PAIR_CUE.test(q)
  const genericDedup=DEDUP_CUE.test(q) && !pairIntent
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
      // Data-shape evidence is explicit: pair cues select the pair element even
      // when its vocabulary is absent; shape-free dedup prefers text rows.
      if(pairIntent && DEDUP_CUE.test(q) && id==='data.pairs.dedup') score+=10
      if(genericDedup && id==='data.text.dedup' && score>0) score+=10
    }
    return {id,summary,avoid,score}
  }).filter(e=>e.score && !blocked.has(e.id) && (!exactId || e.id===exactId))
    .sort((a,b)=>b.score-a.score || (a.id<b.id?-1:1))
    .slice(0,5)
}
export function plan(ids) {
  if(!Array.isArray(ids)||!ids.length||ids.length>12) reject('INVALID_PIPELINE')
  const steps=ids.map(describe)
  for(let i=1;i<steps.length;i++)
    if(steps[i-1].contract!==steps[i].contract) reject('INCOMPATIBLE_CONTRACT')
  return steps.map(({id,package:pkg,version,symbol,contract})=>({id,package:pkg,version,symbol,contract}))
}
// Runtime contract predicates keyed by contract name. Keep in sync with
// tools/validate.mjs CONTRACTS: the published CLI cannot import repo tools.
const CONTRACT_CHECKS = {
  'text-lines-v1': {
    ok: v => Array.isArray(v) && v.length <= 50000 && Array.from(v).every(x => typeof x === 'string'),
    input: 'EXPECTED_TEXT_ARRAY'
  },
  'parallel-pairs-v1': {
    ok: v => Array.isArray(v) && v.length <= 50000 && Array.from(v).every(p => p &&
      typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length === 2 &&
      typeof p.source === 'string' && typeof p.target === 'string'),
    input: 'EXPECTED_PAIRS_ARRAY'
  }
}
function checkContract(contract,value,output) {
  const spec = CONTRACT_CHECKS[contract]
  if (!spec) reject('UNKNOWN_CONTRACT')
  if (!spec.ok(value)) reject(output ? 'OUTPUT_CONTRACT' : spec.input)
}
export function run(ids,input) {
  const steps=plan(ids)
  checkContract(steps[0].contract,input,false)
  const result=steps.reduce((value,{id})=>bindings.get(id)(value),input)
  checkContract(steps[steps.length-1].contract,result,true)
  return result
}
export function verify() {
  return catalog.entries.map(({id,example,expected})=>{
    if(!isDeepStrictEqual(run([id], example), expected)) reject('EXAMPLE_FAILED')
    return id
  })
}
