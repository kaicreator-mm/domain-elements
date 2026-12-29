import {analyzeDag} from '../../packages/core/dag.mjs'
import {applyChanges,graphDiff} from '../../packages/core/graph-change.mjs'
import {mountTaskDag,registerDagCard} from '../../packages/ui/task-dag.mjs'
import {draftJournal,mountGraphEditor} from '../../packages/ui/graph-editor.mjs'
import {elementRegistry,mountMessages} from '../../packages/ui/messages.mjs'
import {graph as fixture,node,edge} from './fixtures.mjs'
const labels=['审核需求','实现服务','构建界面','联合验收']
const graph={...fixture,nodes:['A','B','C','D'].map((id,i)=>({...node(id),label:labels[i]})),
  edges:[edge('A','B','data'),edge('A','C'),edge('B','D'),edge('C','D')]}
const model={graph,...analyzeDag(graph),mode:'设计',complete:true,title:'版本计划',selection:null}
const get=id=>document.getElementById(id)
function select(selection){model.selection=selection;board.update(model)}
const board=mountTaskDag(get('board'),model,{select,details:({nodeId})=>({
  前置:graph.edges.filter(e=>e.to.node===nodeId).map(e=>e.from.node),
  后继:graph.edges.filter(e=>e.from.node===nodeId).map(e=>e.to.node)
})})
const journal=draftJournal()
mountGraphEditor(get('editor'),{
  graph,complete:true,editable:true,invalidate:()=>get('preview').replaceChildren(),slot:journal.slot('demo',{ref:graph.ref,projection:'source'},'design'),
  preflight:(g,ops)=>{applyChanges(g,ops);return true},
  intent:({payload})=>{
    const diff=graphDiff(graph,applyChanges(graph,payload))
    const p=document.createElement('pre')
    p.textContent=JSON.stringify(diff,null,2)
    get('preview').replaceChildren(p)
  }
})
const registry=registerDagCard(elementRegistry(),{resolve:id=>id==='plan7'?model:null,open({selection}){
  select(selection);get('board').scrollIntoView()
}})
mountMessages(get('history'),{registry,conversationId:'demo',selfId:'me',title:'交付计划 · 历史记录',
  messages:[{v:1,id:'card',senderId:'planner',conversationId:'demo',sequence:1,type:'element',
    payload:{element:'ui.dag',version:2,props:{cardId:'plan7',ref:graph.ref},summary:'计划快照'}}]})
