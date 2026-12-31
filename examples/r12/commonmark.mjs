// Opt-in integration test. Supply a trusted Python with markdown-it-py installed.
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {documentBlocks} from '@kaicreator/de-core/document'
const source='# 标题\r\n\r\nText **here**\r\n\r\n~~~js\r\n1+1\r\n~~~'
const python=process.argv[2]??'python3'
const parser={parse(text){
  const rows=JSON.parse(execFileSync(python,['-c',`
import json,sys
from markdown_it import MarkdownIt
tokens=MarkdownIt('commonmark').parse(sys.stdin.buffer.read().decode('utf8'))
print(json.dumps([[t.type,t.map] for t in tokens if t.map and t.type in ('heading_open','paragraph_open','fence','code_block')]))
`],{input:text,encoding:'utf8'}))
  const events=rows.map(([type,[start,end]])=>({entering:true,node:{
    type:type==='fence'?'code_block':type.replace(/_open$/,''),
    sourcepos:[[start+1,1],[end,1]]
  }}))
  const iterator=events.values()
  return {walker:()=>({next:()=>iterator.next().value})}
}}
const bytes=Buffer.from(source)
const blocks=await documentBlocks([bytes.subarray(0,3),bytes.subarray(3)],{format:'markdown',parser})
assert.deepEqual(blocks,[
  {kind:'heading',start:1,end:1,text:'# 标题'},
  {kind:'paragraph',start:3,end:3,text:'Text **here**'},
  {kind:'code_block',start:5,end:7,text:'~~~js\n1+1\n~~~'}
])
console.log(JSON.stringify({ok:true,blocks:blocks.length}))
