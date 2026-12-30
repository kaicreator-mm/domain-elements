import v2 from './index.v2.json' with {type:'json'}
export function inspectV2(query=''){
  if(typeof query!=='string'||query.length>256)throw Object.assign(Error('INVALID_QUERY'),{code:'INVALID_QUERY'})
  const q=query.trim().toLowerCase()
  return structuredClone(v2.capabilities.filter(c=>[c.owner,c.id,c.profile,...c.aliases,
    ...c.implementations.flatMap(x=>[x.language,x.package,x.symbol])].some(s=>s.toLowerCase().includes(q))))
}
