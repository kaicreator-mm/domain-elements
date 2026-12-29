// Source-level comparison in an isolated checkout, never loaded by the packages.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {interactionReply} from '../../packages/core/fields.mjs'
const sdk=await import(pathToFileURL(process.argv[2]))
const fields=[
  {id:'one',label:'One',kind:'choice',options:[],completeness:'incomplete'},
  {id:'many',label:'Many',kind:'multi-choice',options:[{id:'a',label:'A'}],completeness:'complete'},
  {id:'file',label:'File',kind:'file'},
  {id:'n',label:'Number',kind:'number',min:0,max:10,required:true}
]
const key={decisionKey:'k',intentId:'q',revision:1}
const actions=['submit','revise','cancel','no-fit','text','reject']
const prompt=sdk.makePrompt({title:'Demo',decisionKey:'k',actions,fields},'q',1)
const cases=[
  [true,{action:'submit',values:{n:0,many:['a']}}],
  [true,{action:'revise',values:{many:[]}}],
  [true,{action:'revise',text:'more'}],
  [true,{action:'text',text:'test'}],
  ...['cancel','no-fit','reject'].map(action=>[true,{action}]),
  [false,{action:'submit',values:{}}],
  [false,{action:'submit',values:{n:1,one:'x'}}],
  [false,{action:'submit',values:{n:0,many:['a','a']}}],
  [false,{action:'revise',values:{file:' '}}],
  [false,{action:'cancel',revision:2}],
  [false,{action:'revise',values:{n:-1}}]
]
for(const [valid,body] of cases){
  const input={...key,...body}
  const check=valid?assert.doesNotThrow:assert.throws
  check(()=>sdk.readResponse(sdk.responseData(input),prompt))
  check(()=>interactionReply(prompt,input))
}
console.log('DH source interaction parity',cases.length)
