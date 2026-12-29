"""Run against a local-only static server from the repository root."""
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[1],args=["--no-sandbox"])
    for width in (1280, 390):
        p = browser.new_page(viewport={"width":width,"height":844})
        p.set_default_timeout(3000)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        p.goto("http://127.0.0.1:8276/examples/task-chat/")
        draft=p.locator("textarea")
        p.locator("select").select_option(label="32")
        p.locator("#accept").click()
        expect(p.locator("#notice")).to_contain_text("未提交")
        draft.fill("预算 80")
        draft.press("Control+Enter")
        expect(p.locator("#summary")).to_contain_text("16 · 100")
        p.get_by_text("提交",exact=True).last.click()
        expect(p.locator("#summary")).to_contain_text("32 · 100")
        draft.fill("预算 80")
        draft.press("Control+Enter")
        expect(p.locator("#summary")).to_contain_text("80")
        expect(p.locator("#summary")).to_contain_text("32 · 80")
        expect(p.locator("select").first).to_be_disabled()
        p.locator("select").last.select_option(label="32")
        p.get_by_text("提交",exact=True).last.click()
        expect(p.locator("#summary")).to_contain_text("32")
        p.locator("#accept").click()
        expect(p.locator("#chat")).to_contain_text('已确认')
        p.locator("#accept").click()
        expect(p.locator("#summary")).to_contain_text("关联修订 · 草案 r0")
        expect(p.locator("#summary")).to_contain_text("32 · 80")
        p.locator("#plan").click()
        p.get_by_text("提交",exact=True).click()
        expect(p.locator(".task")).to_have_count(3)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.evaluate("""async()=>{
          const {mountMessages,mountForm}=await import('/packages/ui/messages.mjs')
          const host=document.createElement('div')
          document.body.append(host)
          const fields=[{name:'flag',type:'boolean'},{name:'cost',type:'number'},
            {name:'empty',type:'string',value:''},{name:'clear',type:'string',nullable:true,value:null}]
          const f=mountForm(host,{fields,onSubmit:v=>window.values=v})
          const form=host.shadowRoot.querySelector('form')
          form.elements.flag.value='1'
          form.elements.cost.value='0'
          form.requestSubmit()
          f.destroy()
          let push,release
          const channel={subscribe(fn){push=fn;return ()=>window.stopped=true},
            send(){return new Promise(r=>release=r)}}
          const msg=(sequence,text)=>({id:String(sequence),v:1,conversationId:'t',senderId:'x',sequence,type:'text',payload:{text}})
          const view=mountMessages(host,{conversationId:'t',selfId:'y',channel})
          const root=host.shadowRoot
          root.querySelector('textarea').value='test'
          root.querySelector('form').requestSubmit()
          push([msg(2,'second'),msg(2,'second')])
          push([msg(1,'<script>'),{...msg(3),type:'element',payload:{element:'bad',version:1}}])
          if(root.querySelectorAll('article').length!==3||view.cursor()!==3||root.querySelector('script')||
            root.querySelector('article p').textContent!=='<script>'||!root.textContent.includes('不支持')) throw Error('merge')
          release()
          view.destroy()
          if(push([msg(4,'late')])!==false||!window.stopped)throw Error('destroy')
        }""")
        assert p.evaluate("values")=={"cost":0,"flag":False,"empty":"","clear":None}
        assert not errors,errors
        p.close()
        print(width,"PASS")
    browser.close()
