"""Additional R5.1 interaction tests. Same prerequisites as smoke.py."""
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[1], args=["--no-sandbox"])
    for width in (1280, 390):
        page = browser.new_page(viewport={"width":width,"height":844})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:8276/examples/task-chat/")
        page.evaluate("""async()=>{
          const {mountMessages,mountForm}=await import('/packages/ui/messages.mjs')
          const h=document.createElement('div')
          document.body.append(h)
          const check=(x,label)=>{if(!x)throw Error(label)}
          const tick=()=>new Promise(r=>setTimeout(r,0))
          let push,ids=0,attempts=[]
          const journal={load:k=>JSON.parse(sessionStorage.getItem(k)??'[]'),
            save:(k,v)=>sessionStorage.setItem(k,JSON.stringify(v))}
          const opts={conversationId:'c',selfId:'me',newId:()=>String(++ids),journal,
            channel:{subscribe:f=>{push=f},send:async m=>{attempts.push(m.id);throw Error('offline')}}}
          const card={v:1,id:'c1',sequence:1,type:'element',senderId:'host',conversationId:'c',
            payload:{element:'ui.form',version:1,token:'private-token',interactionId:'i',action:'submit_fields',
              props:{fields:[{name:'rank',type:'integer',enum:[16,32],value:16}]}}}
          const receipt={...card,id:'end',type:'receipt',sequence:2,replyTo:'c1',payload:{status:'expired'}}
          let view=mountMessages(h,{...opts,messages:[card]})
          const root=h.shadowRoot
          const form=()=>root.querySelector('article div').shadowRoot
          const select=form().querySelector('select')
          select.value='1'
          select.dispatchEvent(new Event('input',{bubbles:true}))
          push([receipt])
          check(view.isDirty()&&select.disabled,'dirty card dropped')
          root.querySelector('article button').click()
          check(!view.isDirty(),'discard did not settle')
          view.destroy()
          view=mountMessages(h,{...opts,after:5000,messages:[{...card,sequence:5001}]})
          check(form().querySelector('select').disabled,'historical form was editable')
          view.destroy()
          view=mountMessages(h,{...opts,messages:[card]})
          form().querySelector('form').requestSubmit()
          await tick()
          check(!JSON.stringify(sessionStorage).includes('private-token'),'persisted token')
          view.destroy()
          view=mountMessages(h,{...opts,messages:[card]})
          form().querySelector('form').requestSubmit()
          await tick()
          check(attempts.join()==='1,1','lost form request identity')
          push([{...receipt,payload:{status:'accepted',requestId:'1'}}])
          check(!view.isDirty(),'card not acknowledged')
          const submit=async text=>{
            root.querySelector('textarea').value=text
            root.querySelector('form').requestSubmit()
            await tick()
          }
          await submit('abc')
          view.destroy()
          view=mountMessages(h,{...opts,channel:{...opts.channel,send:async m=>attempts.push(m.id)}})
          await submit('abc')
          check(attempts.join()==='1,1,2,2'&&view.isDirty(),'transport is not a receipt')
          push([{...receipt,replyTo:'out',payload:{status:'accepted',requestId:'2'}}])
          check(!view.isDirty(),'missing text acknowledgement')
          view.destroy()
          for(const changed of [true,false]){
            view=mountMessages(h,{...opts,messages:[card]})
            const field=form().querySelector('select')
            field.value='1'
            form().querySelector('form').requestSubmit()
            await tick()
            if(changed)field.value='0'
            push([{...receipt,payload:{status:'accepted',requestId:changed?attempts.at(-1):undefined}}])
            check(view.isDirty(),'unmatched or superseded local changes silently confirmed')
            view.destroy()
          }
          const {defineTask,structuredTask,taskProcessor,taskCard}=await import('/packages/core/task.mjs')
          const fields=[{name:'seats',type:'integer',required:true,min:1,max:10}]
          const task=defineTask({id:'booking',goal:'reserve seats',version:'1',
            implementation:structuredTask({fields}),checkResult:v=>v.seats>0})
          const state=task.start({id:'trial',contextVersion:'1'})
          const finish=s=>task.confirm(s,task.preview(s)).result.seats
          const edit=values=>task.advance(state,{...task.snapshot(state),kind:'edit',values}).state
          const api=finish(edit({seats:3}))
          let standalone,chat,calls=0
          const f=mountForm(h,{fields,onSubmit:v=>{standalone=finish(edit(v))}})
          const submitForm=async r=>{
            r.querySelector('form').elements.seats.value='3'
            r.querySelector('form').requestSubmit()
            await tick()
          }
          await submitForm(root)
          f.destroy()
          const {binding,message}=taskCard(task,state,{actor:'me',conversationId:'c',messageId:'book',
            sequence:1,interactionId:'input',token:'local'})
          const processor=taskProcessor(task,{parse:()=>{calls++;return null}})
          view=mountMessages(h,{...opts,messages:[message],channel:{send:async m=>{
            chat=finish(processor.process(state,m,binding).state)
          }}})
          await submitForm(form())
          check(api===3&&api===standalone&&api===chat&&calls===0,'three entry points')
          view.destroy()
        }""")
        assert not errors,errors
        print(width,"A1 A4 A6 A7 PASS")
        page.close()
    browser.close()
