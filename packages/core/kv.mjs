import {canonical,check,id,record} from './graph.mjs'

// The Host owns the dedicated backing store. Only hand scoped operations to
// consumers. Canonical tuple encoding avoids delimiter and SQLite NUL collisions.
const dimensions=['host','tenant','actor','kind','target']
function scoped(scope,authorize,open){
  check(record(scope)&&Object.keys(scope).length===dimensions.length&&dimensions.every(k=>Object.hasOwn(scope,k)),'SCOPE')
  const identity=Object.freeze(Object.fromEntries(dimensions.map(k=>[k,scope[k]])))
  check(Object.values(identity).every(id),'SCOPE')
  check(typeof authorize==='function','DENIED')
  let backend
  function access(key,op){
    check(id(key),'KEY')
    check(authorize(identity,key,op)===true,'DENIED')
    backend??=open()
    return canonical([identity,key])
  }
  return Object.freeze({
    get(key){
      const address=access(key,'get')
      const raw=backend.get(address)
      return raw===undefined?{found:false}:{found:true,value:JSON.parse(raw)}
    },
    set(key,value){
      const address=access(key,'set')
      backend.set(address,canonical(value))
    },
    delete(key){
      const address=access(key,'delete')
      return backend.delete(address)
    }
  })
}

export function memoryStorage(map,scope,authorize){
  check(map instanceof Map,'MAP')
  return scoped(scope,authorize,()=>map)
}

// Borrow an open node:sqlite DatabaseSync. Never begin, commit or close a
// Host transaction. Initialization must also survive rollback of first use.
export function sqliteStorage(db,scope,authorize){
  check(typeof db?.prepare==='function'&&typeof db.exec==='function','SQLITE')
  return scoped(scope,authorize,()=>{
    let prepared
    function statements(){
      if(prepared)return prepared
      db.exec('CREATE TABLE IF NOT EXISTS de_kv_v1 (address TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL) WITHOUT ROWID')
      const sql={
        get:db.prepare('SELECT payload FROM de_kv_v1 WHERE address=?'),
        set:db.prepare('INSERT INTO de_kv_v1(address,payload) VALUES (?,?) ON CONFLICT(address) DO UPDATE SET payload=excluded.payload'),
        remove:db.prepare('DELETE FROM de_kv_v1 WHERE address=?')
      }
      if(db.isTransaction===false)prepared=sql
      return sql
    }
    return {
      get:key=>statements().get.get(key)?.payload,
      set:(key,value)=>statements().set.run(key,value),
      delete:key=>statements().remove.run(key).changes===1
    }
  })
}
