// Exercise a real R6 checkout against the candidate, without migrating any host data.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {sqliteHistory} from '../../packages/core/history.mjs'
import {messageStore} from '../../packages/ui/messages.mjs'
const prior=path=>import(pathToFileURL(resolve(process.argv[2],path)))
const oldHistory=await prior('packages/core/history.mjs')
const oldUi=await prior('packages/ui/messages.mjs')
const db=new DatabaseSync(':memory:')
try{
  const writers={old:oldHistory.sqliteHistory(db),next:sqliteHistory(db)}
  let owner='old'
  const append=(name,id)=>{
    if(name!==owner)throw Error('INACTIVE_WRITER')
    return writers[name].append({v:1,id,conversationId:'c',senderId:'u',type:'text',payload:{text:id}})
  }
  append('old','one')
  owner='next'
  assert.throws(()=>append('old','two'),/INACTIVE_WRITER/)
  assert.equal(append('next','one').replay,true)
  append('next','two')
  const next=messageStore('c')
  next.merge(writers.next.list('c'))
  owner='old'
  assert.throws(()=>append('next','three'),/INACTIVE_WRITER/)
  const before=oldUi.messageStore('c')
  before.merge(writers.old.list('c'))
  assert.deepEqual(before.messages(),next.messages())
  assert.equal(append('old','three').sequence,3)
  console.log('R6 → R7 → R6 SQLite, replay, reader parity and exclusive writer PASS')
}finally{db.close()}
