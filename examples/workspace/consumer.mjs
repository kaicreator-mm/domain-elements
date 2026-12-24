// Copy this file to a clean consumer with the six local packages installed.
import assert from 'node:assert/strict'
import {describe,search,verify} from '@kaicreator/domain-elements-cli'
import {fitHistory,selectModel,parseReply} from '@kaicreator/de-agent'
import {reconcileDraft,canonicalRowJson} from '@kaicreator/de-core'
import {chatPage,dagPage,listPage} from '@kaicreator/de-ui'
import * as ui from '@kaicreator/de-ui/browser'

const ids=verify()
for(const q of ['Chat 对话页面','Task DAG页面','列表页面']){
  const {browser}=describe(search(q)[0].id)
  assert.equal(typeof ui[browser.symbol],'function')
}
const draft=reconcileDraft({text:'检查批次',form:{batch:'A',old:'1'},fields:['batch'],revision:3})
assert.equal(canonicalRowJson(draft.form),'{"batch":"A"}')
const {used}=fitHistory({turns:[],budget:256,reserved:120})
const choice=selectModel({profiles:[],mode:'off',pin:'',inputTokens:used,tools:false})
assert.equal(choice.reason,'OFF')
const {label}=parseReply({raw:'{"label":"复核"}',fields:['label']})
const tasks=[{id:'R1',label,status:'pending',dependsOn:[]}]
const {ready}=dagPage(tasks)
const {visible}=listPage({rows:tasks.map(({id,label})=>({id,label})),columns:['label'],query:'核'})
assert.equal(visible[0].id,ready[0])
assert.equal(chatPage({messages:[{id:'M1',role:'system',text:visible[0].label}]}).visible[0].text,'复核')
console.log(JSON.stringify({ok:true,ids,ready,route:choice.reason}))
