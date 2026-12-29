const effects=['dom','storage','process','network','model','host-callback']
const key=x=>typeof x==='string'&&x.trim()
function requireValue(ok,code){if(!ok)throw Object.assign(Error(code),{code})}

// Static explanation only. Callers must use a separately trusted implementation map.
export function resolveEffects(records,root,{runtime='node',enabled=[],allow=[]}={}){
  requireValue(['node','browser'].includes(runtime)&&Array.isArray(enabled)&&Array.isArray(allow),'CONFIG')
  const names=new Map(),done=new Set(),stack=new Set(),result=new Set(),missing=[]
  for(const d of records){
    requireValue(key(d.id)&&key(d.contractVersion)&&Array.isArray(d.aliases)&&Array.isArray(d.effects)&&
      Array.isArray(d.requires)&&d.effects.every(e=>effects.includes(e))&&Array.isArray(d.runtime)&&
      d.runtime.every(v=>['node','browser','portable'].includes(v)),'DESCRIPTOR')
    for(const name of [d.id,...d.aliases]){
      requireValue(key(name)&&!names.has(name),'DUPLICATE')
      names.set(name,d)
    }
  }
  const requested=new Set(enabled.map(name=>names.get(name))),used=new Set()
  requireValue(!requested.has(undefined)&&requested.size===enabled.length,'CONFIG')
  function visit(d){
    requireValue(d,'MISSING')
    requireValue(d.runtime.includes(runtime)||d.runtime.includes('portable'),'RUNTIME')
    requireValue(!stack.has(d),'CYCLE')
    if(done.has(d))return
    stack.add(d)
    for(const edge of d.requires){
      requireValue(key(edge.id)&&key(edge.version)&&typeof edge.optional==='boolean','DEPENDENCY')
      const child=names.get(edge.id)
      if(edge.optional&&!requested.has(child)){
        missing.push(edge.id);continue
      }
      requireValue(child&&child.contractVersion===edge.version,'DEPENDENCY')
      if(edge.optional)used.add(child)
      visit(child)
    }
    for(const e of d.effects){requireValue(allow.includes(e),'EFFECT');result.add(e)}
    done.add(d);stack.delete(d)
  }
  visit(names.get(root))
  requireValue(used.size===requested.size,'CONFIG')
  return {order:[...done].map(d=>d.id),effects:[...result],disabled:missing}
}
