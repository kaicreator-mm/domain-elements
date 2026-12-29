// Server-side, append-only conversation history. Never include authorization tokens.
function requireValue(ok,code){
  if(!ok)throw Object.assign(new Error(code),{code})
}
const key=v=>typeof v==='string'&&v.trim()&&v.length<=256
function history(storage){
  return {
    append(message){
      requireValue(message?.v===1&&[message.id,message.conversationId,message.type,message.senderId].every(key)&&
        message.payload&&typeof message.payload==='object'&&!Object.hasOwn(message,'sequence'),'MESSAGE')
      const body=JSON.stringify(message,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
        Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
      requireValue(body.length<=262144,'TOO_LARGE')
      return storage.write(message.conversationId,message.id,body)
    },
    list(conversationId,{after=0,limit=50}={}){
      requireValue(key(conversationId)&&Number.isSafeInteger(after)&&after>=0&&
        Number.isSafeInteger(limit)&&limit>=1&&limit<=500,'PAGE')
      return storage.read(conversationId,after,limit).map(({body,seq})=>({...JSON.parse(body),sequence:seq}))
    }
  }
}
function existing(row,body){
  requireValue(row.body===body,'REQUEST_CONFLICT')
  return {sequence:row.seq,replay:true}
}
export function memoryHistory(){
  const streams=new Map()
  return history({
    write(c,id,body){
      if(!streams.has(c))streams.set(c,{rows:[],ids:new Map()})
      const {rows,ids}=streams.get(c)
      if(ids.has(id))return existing(ids.get(id),body)
      const entry={seq:rows.length+1,body}
      rows.push(entry);ids.set(id,entry)
      return {sequence:entry.seq,replay:false}
    },
    read:(c,after,limit)=>(streams.get(c)?.rows??[]).slice(after,after+limit)
  })
}

// Caller owns a synchronous SQLite connection. One INSERT assigns the sequence
// inside SQLite and can participate in the host's existing transaction.
export function sqliteHistory(db){
  db.exec('CREATE TABLE IF NOT EXISTS de_history_v1(c TEXT NOT NULL,id TEXT NOT NULL,seq INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(c,id),UNIQUE(c,seq))')
  const add=db.prepare('INSERT INTO de_history_v1(c,id,seq,body) VALUES(?,?,(SELECT coalesce(max(seq),0)+1 FROM de_history_v1 WHERE c=?),?) ON CONFLICT(c,id) DO NOTHING RETURNING seq')
  const get=db.prepare('SELECT seq,body FROM de_history_v1 WHERE c=? AND id=?')
  const page=db.prepare('SELECT seq,body FROM de_history_v1 WHERE c=? AND seq>? ORDER BY seq LIMIT ?')
  return history({
    write(c,id,body){
      const row=add.get(c,id,c,body)
      return row?{sequence:row.seq,replay:false}:existing(get.get(c,id),body)
    },
    read:(c,after,limit)=>page.all(c,after,limit)
  })
}
