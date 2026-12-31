import {readFileSync} from 'node:fs'
import {discover} from '@kaicreator/domain-elements-cli'
// Data only. One unmodified query per row, no retries or query expansion by an agent.
const rows=JSON.parse(readFileSync(process.argv[2]??new URL('./queries.json',import.meta.url),'utf8'))
if(!Array.isArray(rows)||!rows.length)throw Error('EMPTY')
const ranks=rows.map(row=>{
  if(!Array.isArray(row)||row.length!==2||!row.every(x=>typeof x==='string'&&x.trim()))throw Error('PAIR')
  const [query,id]=row
  return discover(query).findIndex(d=>d.id===id)+1||null
})
const count=n=>ranks.filter(x=>x!==null&&x<=n).length
console.log(JSON.stringify({total:ranks.length,top1:count(1),top3:count(3),found:count(Infinity),ranks}))
