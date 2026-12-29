import {control} from './graph.mjs'

// No write endpoint here. The host owns the draft, including across unmounts.
export function draftJournal(limit=100){
  const slots=new Map(),used=new Set()
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('LIMIT')
  function slot(actor,selection,conversation){
    if(!actor||!selection?.ref||!conversation)throw Error('TARGET')
    const key=JSON.stringify([actor,selection,conversation],(_,v)=>
      v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
    if(!slots.has(key))slots.set(key,{past:[],future:[],value:null,epoch:0,pending:new Map()})
    const s=slots.get(key)
    const read=()=>structuredClone({value:s.value,epoch:s.epoch,pending:[...s.pending.keys()]})
    function move(from,to){
      if(from.length){to.push(s.value);s.value=from.pop();s.epoch++}
      return read()
    }
    return {binding:structuredClone(selection),read,edit(value){
      const copy=structuredClone(value)
      s.past.push(s.value);if(s.past.length>limit)s.past.shift()
      s.future=[];s.value=copy;s.epoch++
      return read()
    },undo:()=>move(s.past,s.future),redo:()=>move(s.future,s.past),
    begin(request){
      if(typeof request!=='string'||!request.trim()||used.has(request))throw Error('REQUEST')
      used.add(request)
      s.pending.set(request,s.epoch)
      return read()
    },settle(request,state){
      if(!s.pending.has(request))return false
      if(['waiting','requested','unknown'].includes(state))return false
      if(!['applied','rejected'].includes(state))throw Error('STATE')
      const epoch=s.pending.get(request);s.pending.delete(request)
      if(epoch===s.epoch&&state==='applied'){
        s.value=null;s.past=[];s.future=[];s.epoch++
        return true
      }
      return false
    }}
  }
  return {slot}
}
export function mountGraphEditor(host,{graph,slot,preflight,intent,complete,editable,invalidate}){
  const target=slot.binding
  if(target.projection!=='source'||complete!==true||editable!==true||
    !['host','scope','graphId','revision'].every(k=>graph.ref[k]&&target.ref[k]===graph.ref[k]))throw Error('READ_ONLY')
  let disposed=false
  const form=document.createElement('form'),note=document.createElement('output')
  const select=(label,items)=>{
    const s=document.createElement('select');s.setAttribute('aria-label',label)
    for(const [value,name] of items)s.add(new Option(name,value))
    form.append(s);return s
  }
  const op=select('操作',[['addEdge','添加前置'],['removeEdge','删除连线'],['addNode','添加节点'],['removeNode','删除节点'],['replaceNode','重命名']])
  const nodes=graph.nodes.map(n=>[n.id,n.label])
  const a=select('起点或节点',nodes),b=select('终点',nodes)
  const edge=select('连线',graph.edges.map(e=>[e.id,e.from.node+' → '+e.to.node]))
  const name=document.createElement('input')
  name.placeholder='名称';name.setAttribute('aria-label','名称');name.maxLength=256
  const saved=slot.read().value?.fields
  if(saved){op.value=saved.op;a.value=saved.a;b.value=saved.b;edge.value=saved.edge;name.value=saved.name}
  function fields(){return {op:op.value,a:a.value,b:b.value,edge:edge.value,name:name.value}}
  function show(){
    invalidate?.()
    const v=op.value
    a.hidden=!['addEdge','removeNode','replaceNode'].includes(v)
    b.hidden=v!=='addEdge';edge.hidden=v!=='removeEdge'
    name.hidden=!['addNode','replaceNode'].includes(v)
    note.textContent='草案 '+(slot.read().value?.ops?.length??0)+' 项'
  }
  function save(){slot.edit({...slot.read().value,fields:fields()});show()}
  form.oninput=save
  function preview(ops){
    try{
      if(!ops.length)throw Error('EMPTY')
      if(disposed)return
      const result=preflight(graph,structuredClone(ops))
      if(result?.then)Promise.resolve(result).catch(()=>{})
      if(result!==true)throw Error('PRECHECK')
      intent({base:graph.ref,origin:'editor',payload:structuredClone(ops)})
    }catch(e){note.textContent=e.code??e.message}
  }
  function edit(){
    if(disposed)return
    const v=op.value,key=crypto.randomUUID(),label=name.value.trim()
    let change
    if(v==='addEdge')change={op:v,value:{id:key,kind:'control',from:{node:a.value},to:{node:b.value}}}
    else if(v==='addNode')change={op:v,value:{id:key,label,ports:[]}}
    else if(v==='replaceNode')change={op:v,value:{...graph.nodes.find(n=>n.id===a.value),label}}
    else change={op:v,id:v==='removeEdge'?edge.value:a.value}
    const ops=[...(slot.read().value?.ops??[]),change]
    slot.edit({ops,fields:fields()});show();preview(ops)
  }
  function restore(value){
    const f=value?.fields
    if(f){op.value=f.op;a.value=f.a;b.value=f.b;edge.value=f.edge;name.value=f.name}
    else form.reset()
    show()
  }
  form.onsubmit=e=>{e.preventDefault();edit()}
  form.append(name,control('加入草案',edit),control('撤销',()=>restore(slot.undo().value)),
    control('重做',()=>restore(slot.redo().value)),control('重新预览',()=>preview(slot.read().value?.ops??[])),note)
  show();host.replaceChildren(form)
  return {destroy(){disposed=true;form.oninput=form.onsubmit=null;form.querySelectorAll("button").forEach(b=>b.onclick=null);form.remove()}}
}
