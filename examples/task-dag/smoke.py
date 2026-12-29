"""From repo root serve only on 127.0.0.1:8276. Pass a local Chromium executable."""
import json
import sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=sys.argv[1], args=["--no-sandbox","--enable-precise-memory-info"])
    for width in (1280, 390):
        page = browser.new_page(viewport={"width": width, "height": 850})
        page.set_default_timeout(4000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:8276/examples/task-dag/")
        board = page.locator("#board")
        expect(board.locator(".item")).to_have_count(4)
        assert "可开始" not in board.locator("header").inner_text()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.locator("#history .item").nth(1).click()
        expect(board.locator("aside h3")).to_have_text("实现服务")
        board.locator("aside button").first.click()
        board.locator(".item").first.focus()
        page.keyboard.press("ArrowRight")
        page.keyboard.press("Enter")
        expect(board.locator("aside h3")).to_have_text("实现服务")
        board.locator("aside button").first.click()
        page.get_by_label("起点或节点").select_option("D")
        page.get_by_label("终点").select_option("A")
        page.get_by_text("加入草案").click()
        expect(page.locator("#editor output")).to_contain_text("CYCLE")
        page.get_by_text("撤销", exact=True).click()
        page.get_by_label("起点或节点").select_option("B")
        page.get_by_label("终点").select_option("C")
        page.get_by_text("加入草案").click()
        expect(page.locator("#preview")).to_contain_text("recheck")
        page.get_by_text("撤销", exact=True).click()
        expect(page.locator("#preview")).to_be_empty()
        result = page.evaluate("""async () => {
          const {mountTaskDag,mountReview}=await import('/packages/ui/task-dag.mjs')
          const {mountGraph,layeredLayout}=await import('/packages/ui/graph.mjs')
          const {graph,ref,node,edge}=await import('./fixtures.mjs')
          const h=document.createElement('div')
          document.body.append(h)
          const assert=(ok,k)=>{if(!ok)throw Error(k)}
          const base={graph,layers:[['A'],['B'],['C']],valid:true,complete:true,online:true,current:true}
          const s={ref,nodeId:'B',projection:'source'}
          let count=0,late,events=0
          const ui=mountTaskDag(h,{...base,selection:s},{
            intent:()=>events++,selectionInvalidated:()=>count++,select:()=>events++,
            details:s=>s.nodeId==='B'?new Promise(r=>late=r):'new'})
          await Promise.resolve()
          const aside=h.shadowRoot.querySelector('aside')
          const inner=h.shadowRoot.querySelector('.canvas').shadowRoot
          ui.update({...base,selection:{...s,nodeId:'A'}})
          late('obsolete')
          await new Promise(resolve=>setTimeout(resolve,0))
          assert(aside.textContent.includes('new')&&!aside.textContent.includes('obsolete'),'late')
          const deleted={...base,selection:s,graph:{...graph,nodes:[node('A')],edges:[]},layers:[['A']]}
          ui.update(deleted);ui.update(deleted)
          assert(count===1&&!aside.querySelector('h3'),'invalid selection')
          ui.update({...base,locators:new Map(),selection:s})
          assert(!aside.querySelector('h3'),'missing locator')
          const run={...s,projection:'run',runId:'r',attemptId:'a'}
          const row={...run,actions:['run'],status:'ready',validity:'current',gate:'satisfied',reasons:[]}
          function update(status,selection=run){
            ui.update({...base,mode:'monitor',selection,locators:new Map([['B',selection]]),status:new Map([['B',status]])})
            return aside.textContent.includes('运行')
          }
          assert(update(row)&&!update({...row,actions:'rerun'})&&!update({...row,attemptId:'old'})&&
            !update({...row,actions:{}})&&!update(row,{...s,projection:'run'}),'monitor')
          ui.update({...base,selection:null})
          const retained=inner.querySelector('.item')
          ui.destroy();retained.click()
          assert(!events&&!h.shadowRoot.childNodes.length,'destroy')
          const box=document.createElement('div');document.body.append(box)
          const review={reviewId:'r',candidateDigest:'d',impactDigest:'i',proposalId:'p',basisRef:'b',expiresAt:Date.now()+5000}
          const model={...base,mode:'review',authorizedReview:()=>true,review,canConfirm:true,base:ref,
            diff:{potential:[],recheck:[],changes:[{op:'add',id:'A'},{op:'remove',id:'B'}]}}
          const intents=[]
          const send=v=>intents.push(v)
          mountReview(box,{...model,review:{reviewId:'r'}},send)
          box.querySelectorAll('button')[1].click()
          assert(!intents.length,'unbound review')
          mountReview(box,model,send)
          box.querySelector('input').click()
          box.querySelectorAll('button')[1].click()
          assert(!intents.length,'partial')
          box.querySelector('button').click()
          assert(intents[0].kind==='preview','repreview')
          const big=Array.from({length:1001},(_,i)=>node(String(i)))
          const bigModel={...base,graph:{...graph,nodes:big,edges:[]},layers:[big.map(n=>n.id)]}
          const large=mountGraph(h,bigModel)
          assert(h.shadowRoot.querySelectorAll('.list button').length===1001,'capacity')
          large.destroy()
          const nodes=big.slice(0,200),layers=Array.from({length:20},(_,i)=>nodes.slice(i*10,i*10+10).map(n=>n.id))
          const edges=Array.from({length:400},(_,i)=>{
            const j=i%180
            return edge(String(j),String(j+10+Math.floor(i/180)))
          })
          const model2={...base,layers,graph:{...graph,nodes,edges}}
          const times={layout:[],first:[],select:[]}
          let peak=0
          for(let i=-3;i<30;i++){
            const t=performance.now()
            layeredLayout(layers)
            const a=performance.now()
            const view=mountGraph(h,model2)
            h.offsetHeight
            const b=performance.now()
            view.update({...model2,selection:{ref,nodeId:'1',projection:'source'}})
            h.offsetHeight
            const c=performance.now()
            peak=Math.max(peak,performance.memory.usedJSHeapSize)
            view.destroy()
            assert(!h.shadowRoot.childNodes.length,'leaked nodes')
            if(i>=0){times.layout.push(a-t);times.first.push(b-a);times.select.push(c-b)}
            await new Promise(r=>requestAnimationFrame(r))
          }
          const stats={sampledHeapMiB:Math.round(peak/1048576)}
          for(const [k,v] of Object.entries(times)){
            v.sort((a,b)=>a-b)
            stats[k]=[v[14],v[28]].map(x=>Math.round(x*100)/100)
          }
          return stats
        }""")
        assert not errors, errors
        print(width, json.dumps(result))
        page.close()
    browser.close()
