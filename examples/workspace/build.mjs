import {readFileSync,writeFileSync} from 'node:fs'
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const ui=['index','browser'].map(name=>read('../../packages/ui/'+name+'.mjs')
  .replace(/^import .*$/gm,'').replace(/^export function /gm,'function ')).join('\n')
const html=read('index.html').replace(/^import .*$/gm,'').replace('<script type="module">',tag=>tag+'\n'+ui)
writeFileSync(process.argv[2],html,{flag:'wx'})
