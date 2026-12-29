// Reference for a trusted host, scoped to one project. It never dispatches an action.
// resolve must synchronously check actor, current ACL, definition and target revision.
// Historical replay requires read authorization, but not a still-active card.
import {applySubmission} from '../../packages/core/task.mjs'

export function submissionPort(db,task,resolve){
  db.exec(`
    CREATE TABLE IF NOT EXISTS draft(id TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS applied(
      actor TEXT, task TEXT, chat TEXT, request TEXT, interaction TEXT, receipt TEXT NOT NULL,
      PRIMARY KEY(actor,task,chat,request), UNIQUE(task,chat,interaction));
  `)
  const find=db.prepare('SELECT receipt FROM applied WHERE actor=? AND task=? AND chat=? AND request=?')
  const save=db.prepare('INSERT INTO applied VALUES(?,?,?,?,?,?)')
  const load=db.prepare('SELECT json FROM draft WHERE id=?')
  const update=db.prepare('UPDATE draft SET json=? WHERE id=?')
  return function submit(actor,taskId,message){
    db.exec('BEGIN IMMEDIATE')
    try{
      const state=JSON.parse(load.get(taskId).json)
      const key=[actor,taskId,message.conversationId,message.id]
      const prior=find.get(...key)
      const binding=resolve(actor,state,message,!!prior)
      if(binding?.actor!==actor||state.id!==taskId)throw Error('BINDING')
      const result=applySubmission(task,state,message,binding,prior&&JSON.parse(prior.receipt))
      if(!result.replay){
        update.run(JSON.stringify(result.state),taskId)
        save.run(...key,binding.interactionId,JSON.stringify(result.receipt))
      }
      db.exec('COMMIT')
      return {revision:result.receipt.revision,replay:result.replay}
    }catch(error){
      db.exec('ROLLBACK')
      throw error
    }
  }
}
