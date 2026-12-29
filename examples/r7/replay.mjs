import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {fileDraft} from './ports.mjs'
const editor=await import(pathToFileURL(process.argv[2]))
const original={subject:'user',projectId:'p',versionId:'1',phase:'build',taskId:'t',
  path:'src/a.ts',blob:'a'.repeat(40),baseTree:'b'.repeat(40),text:'old',writable:true}
const d=fileDraft({host:'tally',tenant:'t',authEpoch:'1',schemaRef:'text',contextRef:'repo'},original,editor)
d.controller.edit('new')
assert.deepEqual(d.preview(original,'edit'),editor.preview(original,original,'new','edit'))
for(const change of [{blob:'c'.repeat(40)},{baseTree:'d'.repeat(40)},{subject:'other'},{writable:false},{text:'other'}]){
  const current={...original,...change}
  assert.throws(()=>editor.preview(original,current,'new','edit'),/CONFLICT/)
  assert.throws(()=>d.preview(current,'edit'),/CONFLICT/)
}
assert.equal(d.controller.read().raw,'new')
console.log('Tally editor parity 6/6')
