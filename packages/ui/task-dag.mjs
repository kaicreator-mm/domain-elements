import {mountGraph,control,locator,nodeStatus} from './graph.mjs'

const text=(tag,value)=>{
  const n=document.createElement(tag);n.textContent=value;return n
}
function same(a,b){
  const key=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
  return key(a)===key(b)
}
function full(m){
  const ids=m.layers?.flat()??[]
  const seen=new Set(ids)
  return m.complete===true&&m.valid===true&&!m.diagnostics?.length&&m.current===true&&m.online===true&&
    ids.length===m.graph.nodes.length&&seen.size===ids.length&&m.graph.nodes.every(n=>seen.has(n.id))
}
export function mountTaskDag(host,initial,events={}){
  const root=host.shadowRoot??host.attachShadow({mode:'open'})
  const canvas=document.createElement('div'),inspector=document.createElement('aside')
  const style=text('style',`
    :host{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,30%);gap:14px;font:14px/1.55 system-ui;color:#193444}
    aside{padding:14px;border:1px solid #dce5e6;border-radius:14px;overflow-wrap:anywhere}
    h3{margin:8px 0}button{font:inherit;background:#eef7f5;border:1px solid #bbd5d3;border-radius:6px;padding:6px 10px;margin:4px;cursor:pointer}
    pre{white-space:pre-wrap;max-height:280px;overflow:auto}
    @media(max-width:600px){:host{display:block}aside{margin-top:8px}:host(.detail) div.canvas{display:none}}`)
  canvas.className='canvas'
  root.replaceChildren(style,canvas,inspector)
  let m=initial,epoch=0,disposed=false,abort,slot,last
  const media=matchMedia('(max-width: 600px)')
  const back=()=>{
    if(events.leave?.(m.selection)===false)return
    events.select?.(null)
    if(last)view.focus(last)
  }
  function select(s){
    if(events.leave?.(m.selection)===false)return
    last=s.nodeId
    events.select?.(s)
  }
  const view=mountGraph(canvas,m,{...events,select,back})
  function update(next){
    if(disposed)return
    m=next
    const round=++epoch
    abort?.abort();slot?.destroy?.();slot=null
    abort=new AbortController()
    view.update(next)
    if(round!==epoch)return
    const s=next.selection,n=next.graph.nodes.find(v=>v.id===s?.nodeId)
    const valid=n&&same(s,locator(next,n.id))&&same(s.ref,next.graph.ref)
    host.classList.toggle('detail',!!valid)
    inspector.replaceChildren()
    if(!valid){inspector.append(text('p','请选择节点'));return}
    const close=control('返回',back)
    inspector.append(close,text('h3',n.label),text('small',n.id+' · '+s.ref.revision))
    if(media.matches)close.focus()
    const status=nodeStatus(next,s)
    if(status)inspector.append(text('p',[status.status,status.gate,status.validity,...(status.reasons??[])].filter(Boolean).join(' · ')))
    const actions=document.createElement('div'),body=document.createElement('div')
    inspector.append(actions,body)
    const button=(label,kind)=>actions.append(control(label,()=>{
      if(!disposed&&epoch===round)events.intent?.({kind,selection:structuredClone(s)})
    }))
    if(events.intent&&next.chat===true)button('打开对话','openChat')
    if(next.mode==='monitor'&&s.projection==='run'&&events.intent&&next.locators?.has(n.id)&&
       status?.nodeId===s.nodeId&&status.runId===s.runId&&status.attemptId===s.attemptId){
      for(const [kind,label] of [['run','运行'],['pause','暂停'],['cancel','取消']]){
        if(!Array.isArray(status.actions)||!status.actions.includes(kind)||next.online!==true||next.current!==true)continue
        if(kind==='run'&&(!full(next)||status.status!=='ready'||status.gate!=='satisfied'||
          status.validity!=='current'||!Array.isArray(status.reasons)||status.reasons.length))continue
        if(kind!=='run'&&!['running','waiting'].includes(status.status))continue
        button(label,kind)
      }
    }
    if(events.details){
      body.textContent='加载中…'
      Promise.resolve().then(()=>round===epoch?events.details(s,abort.signal):null).then(detail=>{
        if(disposed||epoch!==round)return
        body.replaceChildren()
        if(events.inspector)slot=events.inspector(body,detail,s)
        else body.append(text('pre',JSON.stringify(detail,null,2)))
      }).catch(()=>{if(!disposed&&epoch===round)body.textContent='详情暂不可用'})
    }
  }
  inspector.onkeydown=e=>{if(e.key==='Escape')back()}
  update(initial)
  return {update,focus:view.focus,fitView:view.fitView,destroy(){
    disposed=true;epoch++;abort?.abort();slot?.destroy?.();view.destroy();host.classList.remove('detail');root.replaceChildren()
  }}
}

// A review is a server response. Partial selections can only request a new preview.
export function mountReview(host,model,intent){
  let closed=false
  const {diff,review}=structuredClone({diff:model.diff,review:model.review})
  const bound=()=>model.mode==='review'&&full(model)&&model.canConfirm===true&&
    ['reviewId','proposalId','candidateDigest','impactDigest','basisRef'].every(k=>typeof review?.[k]==='string'&&review[k].trim())&&
    Number.isSafeInteger(review.expiresAt)&&Date.now()<review.expiresAt&&
    same(review,model.review)&&same(diff,model.diff)&&same(model.graph.ref,model.base)&&
    model.authorizedReview?.(review,diff,model.graph.ref)===true
  const page=text('section',''),selected=new Set()
  page.append(text('h3','变更审核 · '+diff.changes.length),text('p','潜在影响 '+diff.potential.join('、')+' · 重查门禁 '+diff.recheck.join('、')))
  const accept=control('确认此版本',()=>send('confirm')),adjust=control('重新预览',()=>send('preview'))
  const reject=control('拒绝',()=>send('reject'))
  function sync(){
    reject.disabled=closed||!bound()
    accept.disabled=reject.disabled||selected.size!==diff.changes.length
    adjust.disabled=reject.disabled||!selected.size
  }
  function send(kind){
    sync()
    if(reject.disabled||kind==='confirm'&&accept.disabled||kind==='preview'&&adjust.disabled)return
    closed=true;sync()
    intent({kind,reviewId:review.reviewId,indices:[...selected]})
  }
  diff.changes.forEach((change,i)=>{
    const row=text('label',''),box=document.createElement('input')
    box.type='checkbox';box.checked=true;selected.add(i)
    box.onchange=()=>{if(box.checked)selected.add(i);else selected.delete(i);sync()}
    row.append(box,text('strong',change.op+' · '+(change.id??change.kind)),text('pre',JSON.stringify([change.before,change.after],null,2)))
    page.append(row)
  })
  page.append(adjust,accept,reject)
  sync();host.replaceChildren(page)
  return {destroy(){closed=true;page.remove()}}
}

// Resolve opaque card IDs in the authenticated conversation. Never execute card fields.
export function registerDagCard(registry,{resolve,open}){
  return registry.register('ui.dag',2,(host,props)=>{
    const model=resolve(props.cardId)
    if(!model||!same(model.graph.ref,props.ref))throw Error('STALE_CARD')
    return mountGraph(host,{...model,mode:'历史快照',selection:null},{
      select:s=>open({cardId:props.cardId,selection:s})})
  })
}
