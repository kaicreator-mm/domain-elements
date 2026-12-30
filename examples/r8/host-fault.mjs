// Fault-injection harness only. Use a dedicated temporary SQLite database.
// Command parsing, target policy and authorization belong to the application.
import {randomUUID} from 'node:crypto'
import {canonical,check,id} from '../../packages/core/graph.mjs'

export function faultJournal(db,authorize){
  db.exec(`
    CREATE TABLE IF NOT EXISTS heads(actor TEXT,thread TEXT,target TEXT,revision INTEGER,checkpoint INTEGER,round INTEGER, PRIMARY KEY(actor,thread));
    CREATE TABLE IF NOT EXISTS receipts(actor TEXT,command TEXT,fingerprint TEXT,receipt TEXT,PRIMARY KEY(actor,command));
    CREATE TABLE IF NOT EXISTS outbox(request TEXT PRIMARY KEY,actor TEXT,thread TEXT,target TEXT,state TEXT);
    CREATE TABLE IF NOT EXISTS deliveries(scope TEXT,request TEXT,binding TEXT,state TEXT,PRIMARY KEY(scope,request));`)
  const grant=(actor,thread,target,op)=>check(authorize(actor,thread,structuredClone(target),op)===true,'DENIED')
  const transaction=run=>{
    db.exec('BEGIN IMMEDIATE')
    try{const result=run();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function complete(input,policy,inject=()=>{}){
    const {actor,thread,target,commandId,expectedRevision,expectedCheckpoint,throughSeq,targetRevision}=structuredClone(input)
    check([actor,thread,commandId].every(id)&&[expectedRevision,expectedCheckpoint,throughSeq,targetRevision]
      .every(n=>Number.isSafeInteger(n)&&n>=0)&&throughSeq>expectedCheckpoint,'COMMAND')
    const fingerprint=canonical(input),resource=canonical(target)
    return transaction(()=>{
      grant(actor,thread,target,'read')
      const prior=db.prepare('SELECT fingerprint,receipt FROM receipts WHERE actor=? AND command=?').get(actor,commandId)
      if(prior){
        check(prior.fingerprint===fingerprint,'CONFLICT')
        return JSON.parse(prior.receipt)
      }
      grant(actor,thread,target,'complete')
      check(policy.revision===targetRevision,'STALE')
      db.prepare('INSERT OR IGNORE INTO heads VALUES (?,?,?,0,0,0)').run(actor,thread,resource)
      const next=db.prepare('UPDATE heads SET checkpoint=?,round=round+1,revision=revision+1 WHERE actor=? AND thread=? AND target=? AND revision=? AND checkpoint=? RETURNING round')
        .get(throughSeq,actor,thread,resource,expectedRevision,expectedCheckpoint)
      check(next,'CONFLICT')
      inject('head')
      const {round}=next,requestId=randomUUID()
      const notes=policy.notesOnly&&(target.kind==='TASK'||!policy.graphExists)
      const state=policy.deleted||notes?'NOT_EXECUTED':policy.frozen||policy.blocked?'WAITING':'REQUESTED'
      const request=state==='NOT_EXECUTED'?null:{requestId,conversationId:thread,round,target}
      const record={state,request,summary:{round,requestId,fromExclusive:expectedCheckpoint,toInclusive:throughSeq}}
      db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(actor,commandId,fingerprint,JSON.stringify(record))
      inject('receipt')
      if(request)db.prepare('INSERT INTO outbox VALUES (?,?,?,?,?)').run(requestId,actor,thread,resource,state)
      inject('outbox')
      grant(actor,thread,target,'complete')
      return record
    })
  }
  function claim(actor,thread,target,requestId){
    return transaction(()=>{
      grant(actor,thread,target,'dispatch')
      return db.prepare("UPDATE outbox SET state='PENDING' WHERE request=? AND actor=? AND thread=? AND target=? AND state='REQUESTED'")
        .run(requestId,actor,thread,canonical(target)).changes===1
    })
  }
  function transport(ports){
    const key=b=>[b.scope,b.requestId,canonical(b)]
    return {
      authorize:(b,op)=>ports.authorize(b,op),
      reserve:b=>transaction(()=>{
        if(db.prepare("INSERT OR IGNORE INTO deliveries VALUES (?,?,?,'pending')").run(...key(b)).changes)return 'new'
        return db.prepare('SELECT state FROM deliveries WHERE scope=? AND request=? AND binding=?').get(...key(b))?.state
      }),
      releaseUnstarted:b=>db.prepare("DELETE FROM deliveries WHERE scope=? AND request=? AND binding=? AND state='pending'").run(...key(b)),
      transfer:b=>ports.transfer(b),
      readbackDigest:b=>ports.readbackDigest(b),
      markVerified:b=>db.prepare("UPDATE deliveries SET state='verified' WHERE scope=? AND request=? AND binding=? AND state='pending'").run(...key(b)).changes===1
    }
  }
  return {complete,claim,transport}
}
