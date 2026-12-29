async()=>{
 const {mountChat}=await import('/packages/ui/browser.mjs'),{collection,mountCollection}=await import('/packages/ui/collection.mjs'),{fieldRegistry,mountFields}=await import('/packages/ui/form.mjs')
 const h=()=>document.body.appendChild(document.createElement('div')),o={},x=h(),msg=id=>({id,text:id,role:'user'}),tick=()=>new Promise(r=>setTimeout(r,1))
 let resolve,send,reads=0
 const c=mountChat(x,{messages:[msg('old')],onSend:()=>new Promise(r=>send=r),refresh:()=>{reads++;return new Promise(r=>resolve=r)}})
 x.shadowRoot.querySelector('textarea').value='reply';x.shadowRoot.querySelector('button').click()
 c.update([msg('old'),msg('mid')]);send([msg('reply')]);await tick();c.update([msg('old'),msg('mid'),msg('reply'),msg('newest')]);resolve([msg('old'),msg('mid'),msg('reply')]);await tick();if(reads===2)resolve(['old','mid','reply','newest'].map(msg));await tick();o.busy=[reads,x.shadowRoot.querySelector('main').innerText]
 const k=collection(),q={scope:'A',authEpoch:'1',filter:'',sort:'',size:10,snapshot:null,timeZone:'UTC'}
 k.reset(q);k.accept(k.request(),{kind:'cursor',rows:[{id:'OLD'}],next:'next',snapshot:null})
 try{k.reset({...q,scope:'B',authEpoch:'2',size:0})}catch(e){o.resetErr=e.name}
 try{k.read();throw Error('stale page')}catch(e){if(e.message!=='CLOSED')throw e}
 o.afterReset=k.reset({...q,scope:'B',authEpoch:'2'}).page
 const y=h(),r=fieldRegistry();let emit,valid,changed=[]
 r.register('x',()=>1,(slot,f,v,e)=>{emit=e;return {destroy(){}}})
 const ff=mountFields(y,{fields:[{id:'id'}],registry:r,change:s=>changed.push(s),validate:()=>new Promise(y=>valid=y)})
 emit('my draft');ff.destroy();valid(true);await tick();o.raw=changed
 const z=h();mountCollection(z,{columns:['id'],page:{kind:'cursor',rows:[{id:'a'}],next:null,consistency:{kind:'pinned',snapshot:'s'},filteredCount:4,authorizedCount:12}});o.cursor=z.innerText
 const {controlledMount}=await import('/packages/ui/lifecycle.mjs')
 const ll=h(),curr={},ctl=controlledMount(ll,(slot,v,current)=>{curr[v]=current;slot.textContent=v;return {destroy(){if(v==='A')ctl.update('C','C')}}})
 ctl.update('A','A');ctl.update('B','B');o.reentry=[ll.innerText,curr.B?.(),curr.C()]
 const {mountForm}=await import('/packages/ui/form.mjs')
 try{mountForm(h(),{fields:[{name:'elements',type:'string'}]})}catch(e){o.clobber=e.message}
 const {mountEditor}=await import('/packages/ui/editor.mjs'),{mountList}=await import('/packages/ui/browser.mjs')
 const a=h();let sent=0
 const t=mountEditor(a,{submit:()=>sent++}),input=a.querySelector('textarea')
 const press=()=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true}))
 input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true}));t.setReadonly(true);press();t.destroy();press();o.oldSubmit=sent
 const yy=h();let opens=[];const l=mountList(yy,{columns:['name'],rows:[{id:'OLD',name:'alpha'}],onOpen:id=>opens.push(id)})
 const old=yy.shadowRoot.querySelector('tbody button');l.update([{id:'NEW',name:'beta'}]);old.click();l.destroy();old.click();o.opens=opens
 for(const name of ['append','querySelectorAll','addEventListener','elements','onsubmit']){
 try{mountForm(h(),{fields:[{name,type:'string'}]})}catch(e){o[name]=e.message}
 }
 const {draftController}=await import('/packages/ui/draft-kernel.mjs')
 const id=Object.fromEntries('host tenant actor kind target authEpoch baseRef schemaRef contextRef'.split(' ').map(k=>[k,k]))
 const d=draftController(id,'{}');d.edit('{"a":1}');d.begin('r',id,d.read().epoch);d.edit('{');d.settle('r',id,'applied');o.late=d.read()
 const table=h(),model={columns:['id'],selection:'one',page:{kind:'local',complete:true,rows:[{id:'one'}]}}
 const view=mountCollection(table,model,{open:id=>opens.push(id)})
 if(!table.querySelector('[aria-current]'))throw Error('selection')
 const detached=table.querySelector('button')
 view.update({...model,page:{kind:'bounded',reason:'limit',complete:false,visited:1,rows:[]}})
 detached.click()
 if(!table.innerText.includes('部分结果'))throw Error('truncation')
 view.destroy()
 const unknown=h()
 mountFields(unknown,{fields:[{id:'q',renderer:'unknown'}],registry:r})
 if(!unknown.querySelector('fieldset').disabled)throw Error('unsupported')
 const {mountDraftEditor}=await import('/packages/ui/editor.mjs')
 const root=h(),opts={controller:d,label:'原稿'}
 const mounted=mountDraftEditor(root,opts)
 mounted.destroy()
 const restored=mountDraftEditor(root,{...opts,readonly:true})
 if(root.querySelector('textarea').value!=='{'||!root.querySelector('textarea').readOnly)throw Error('raw')
 restored.destroy()
 const legacy=mountEditor(root,{value:d.read().raw})
 if(legacy.getValue()!=='{')throw Error('legacy fallback')
 legacy.destroy()
 return o
 }
