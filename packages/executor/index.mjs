export {local} from './local.mjs'
export {ssh} from './ssh.mjs'
import {requireValid} from './process.mjs'

function lookup(targets,key){
  requireValid(targets&&typeof targets.has==='function'&&typeof targets.get==='function')
  if(typeof key!=='string'||!targets.has(key))throw Object.assign(Error('UNKNOWN_TARGET'),{code:'UNKNOWN_TARGET'})
  return targets.get(key)
}
export async function check(targets,input,signal){
  requireValid(input&&typeof input==='object'&&!Array.isArray(input))
  return lookup(targets,input.target).check(signal)
}
export async function run(targets,input,signal){
  requireValid(input&&typeof input==='object'&&!Array.isArray(input))
  const {target,...request}=input
  return lookup(targets,target).run(request,signal)
}
