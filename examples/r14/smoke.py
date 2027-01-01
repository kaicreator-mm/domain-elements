"""R14 IM composition browser gate. Run against a local static server from repo root.
Usage: python examples/r14/smoke.py /path/to/chromium [base-url]

Contact business-action permissions (a contact cannot cancel/confirm/send for the
owner) are enforced by the reference Host, not by this synthetic page UI; that
boundary is tested in tests/r142-host.test.mjs. This browser gate keeps the
terminal read-only and contact outbox assertions, and exercises the R14.2 model
candidate journey through the page's real ES modules without adding production
switches.
"""
import sys
import time
from playwright.sync_api import sync_playwright, expect

exe = sys.argv[1]
base = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:8276"

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    for width in (1280, 390):
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        page = ctx.new_page()
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/examples/r14/", wait_until="networkidle")
        expect(page.locator("#checklist li")).to_have_count(11)

        # Historical read-only task, old card lock, dynamic field draft and degrade fallback.
        page.locator("#conversations tr", has_text="历史打印任务").locator("button").click()
        expect(page.locator("#detail-title")).to_have_text("历史打印任务")
        expect(page.locator("#detail-notice")).to_contain_text("历史只读")
        expect(page.locator("#task-chat input[name=copies]")).to_be_disabled()
        expect(page.locator("#task-chat select[name=paper]")).to_be_disabled()
        expect(page.locator("#task-chat button")).to_be_disabled()
        # Terminal task has no message composer and locked old card ignores submit attempts.
        composer_count = page.locator("#task-chat").evaluate(
            "e=>e.shadowRoot?e.shadowRoot.querySelectorAll('form textarea').length:-1")
        assert composer_count == 0, f"terminal composer present: {composer_count}"
        history_before_card = [task for task in page.evaluate("window.__r14.getState().tasks")
                               if task["taskId"] == "history"][0]
        page.evaluate("""()=>{
          const host = document.getElementById('task-chat')
          const cards = host.shadowRoot.querySelectorAll('article[data-card=true]')
          for (const card of cards) {
            const inner = card.querySelector('div').shadowRoot
            const form = inner.querySelector('form')
            if (form) form.requestSubmit()
          }
        }""")
        page.wait_for_timeout(200)
        history_after_card = [task for task in page.evaluate("window.__r14.getState().tasks")
                              if task["taskId"] == "history"][0]
        assert history_after_card == history_before_card
        assert len(page.evaluate("window.__r14.getState().outbox")) == 0
        field = page.locator("#fields input[data-field-id=preferredTime]")
        expect(field).to_have_value("09:00")
        field.fill("11:30")
        page.wait_for_timeout(250)
        assert "11:30" in page.evaluate(
            "localStorage.getItem('de-r14:draft:fields:history') || ''")
        page.locator("#degrade").click()
        page.wait_for_timeout(200)
        chat_text = page.locator("#task-chat").evaluate(
            "e=>e.shadowRoot?e.shadowRoot.textContent:''")
        assert "历史打印卡（旧卡已锁定）" in chat_text
        page.locator("#degrade").click()
        page.wait_for_timeout(200)

        # Derived candidate from historical task leaves old result unchanged.
        page.locator("#derive").click()
        page.wait_for_timeout(200)
        expect(page.locator("#pending .pending-item[data-kind=candidate]")).to_have_count(1)
        state = page.evaluate("window.__r14.getState()")
        derived = [item for item in state["pending"] if item.get("proposal")][0]
        assert derived["proposal"]["values"] == {"copies": 2}
        history = [task for task in state["tasks"] if task["taskId"] == "history"][0]
        assert history["phase"] == "completed" and history["revision"] == 3
        assert history["values"] == {"copies": 2, "paper": "a4"}
        page.locator("#pending .pending-item[data-kind=candidate] button[data-action=cancel]").click()

        # Waiting progress can be cancelled and updates only the demo task state.
        page.locator("#conversations tr", has_text="等待外部回执").locator("button").click()
        page.wait_for_timeout(200)
        expect(page.locator("#progress button")).to_have_count(1)
        page.locator("#progress button").click()
        page.wait_for_timeout(250)
        waiting = [task for task in page.evaluate("window.__r14.getState().tasks")
                   if task["taskId"] == "waiting"][0]
        assert waiting["phase"] == "cancelled"

        # Router Chat multi-intent scenario A with the current page on plan.
        page.locator("#tab-task").click()
        page.wait_for_timeout(150)
        page.locator("#conversations tr", has_text="电话卡套餐").locator("button").click()
        page.wait_for_timeout(150)
        page.locator("#tab-router").click()
        page.wait_for_timeout(200)
        # The page has no model injection entry (routeRouterOutgoing passes
        # model:()=>null), so exercise the same public segment/router modules the
        # page imports with a full-text single-segment update model candidate.
        model_journey = page.evaluate("""async () => {
          const [{segmentMessage}, {planRoutes}, {DOMAINS, journeyCases}] = await Promise.all([
            import('/examples/r14/segment.mjs'),
            import('/packages/core/router.mjs'),
            import('/examples/r14/fixtures.mjs')
          ])
          const before = window.__r14.getState()
          const baseById = new Map(
            DOMAINS.city.tasks.concat(DOMAINS.software.tasks, DOMAINS.training.tasks)
              .map(task => [task.id, task]))
          const visible = before.tasks.map(task => {
            const base = baseById.get(task.taskId)
            return {
              id: task.taskId, revision: task.revision, phase: task.phase,
              allowedOps: task.allowedOps ?? base?.allowedOps ?? ['continue', 'read'],
              kind: task.kind ?? base?.kind ?? task.definitionId,
              title: task.title ?? base?.title ?? task.taskId,
              aliases: base?.aliases ?? [],
              definitionRef: task.definitionId ?? base?.definitionRef
            }
          })
          const definitions = [...new Set([
            ...DOMAINS.city.definitions, ...DOMAINS.software.definitions,
            ...DOMAINS.training.definitions
          ].map(item => item.definitionId))]
          const rules = [
            ...DOMAINS.city.rules, ...DOMAINS.software.rules, ...DOMAINS.training.rules
          ]
          const text = journeyCases.A.text
          const messageId = 'browser-r142-model-a'
          const currentId = before.selectedTaskId
          let calls = 0
          const model = ({text: candidateText}) => {
            calls += 1
            return [{op: 'update', span: [0, candidateText.length]}]
          }
          const parts = segmentMessage({
            v: 1, messageId, origin: 'router-chat', text,
            ...(currentId ? {currentId} : {}),
            visible, definitions, rules, model
          })
          const plan = planRoutes({
            v: 1, messageId, origin: 'router-chat', text,
            ...(currentId ? {currentId} : {}),
            visible: visible.map(({id, revision, phase, allowedOps}) =>
              ({id, revision, phase, allowedOps: [...allowedOps]})),
            definitions, parts
          })
          const after = window.__r14.getState()
          const business = state => JSON.stringify({
            tasks: state.tasks, outbox: state.outbox,
            confirmations: state.confirmations, proposals: state.proposals,
            pending: state.pending, messageCounts: state.messageCounts
          })
          return {
            calls, currentId, unchanged: business(before) === business(after),
            partOps: parts.map(part => part.op),
            evidence: parts.map(part => part.evidenceRefs),
            decisions: plan.rows.map(row => row.decision),
            targets: plan.rows.map(row => row.target ?? null),
            definitions: plan.rows.map(row => row.definitionRef ?? null),
            summary: plan.rows.map(row =>
              `${row.decision} → ${row.target ?? row.definitionRef ?? '-'}`).join(' · ')
          }
        }""")
        assert model_journey["calls"] == 1
        assert model_journey["currentId"] == "plan"
        assert model_journey["partOps"] == ["continue", "update", "new"]
        assert model_journey["evidence"][0][0] == "rule:city.tariff.question"
        assert model_journey["evidence"][1][0] == "rule:city.ride.reschedule"
        assert model_journey["evidence"][2][0] == "rule:city.print.new"
        assert all("model:verified" not in refs for refs in model_journey["evidence"])
        assert model_journey["decisions"] == [
            "PASS_THROUGH", "UPDATE_EXISTING", "NEW_TASK"]
        assert model_journey["targets"] == ["plan", "ride", None]
        assert model_journey["definitions"] == [None, None, "print"]
        expected_route = ("PASS_THROUGH → plan · UPDATE_EXISTING → ride · "
                          "NEW_TASK → print")
        assert model_journey["summary"] == expected_route
        assert model_journey["unchanged"] is True
        business_before = page.evaluate("""() => {
          const s = window.__r14.getState()
          return {tasks: s.tasks, outbox: s.outbox, confirmations: s.confirmations}
        }""")
        textarea = page.locator("#router-chat textarea")
        textarea.fill("这个套餐多少流量？另外帮我把昨天的机场接送改到十点，再帮我打印两份材料。")
        textarea.press("Control+Enter")
        page.wait_for_timeout(500)
        router_text = page.locator("#router-chat").evaluate(
            "e=>e.shadowRoot?e.shadowRoot.textContent:''")
        assert "PASS_THROUGH" in router_text and "UPDATE_EXISTING" in router_text
        assert "NEW_TASK" in router_text
        assert expected_route in router_text, router_text
        expect(page.locator("#pending .pending-item[data-kind=preview]")).to_have_count(1)
        expect(page.locator("#pending .pending-item[data-kind=candidate]")).to_have_count(1)
        state = page.evaluate("window.__r14.getState()")
        assert state["tasks"] == business_before["tasks"], "unconfirmed business write"
        assert state["outbox"] == business_before["outbox"]
        assert state["confirmations"] == business_before["confirmations"]
        assert len(state["outbox"]) == 0
        assert all(proposal["status"] != "consumed" for proposal in state["proposals"])
        preview = [item for item in state["pending"] if item["kind"] == "preview"][0]["preview"]
        assert preview["before"]["time"] == "08:00"
        assert preview["after"]["time"] == "10:00"
        ride = [task for task in state["tasks"] if task["taskId"] == "ride"][0]
        assert ride["values"]["time"] == "08:00"  # not modified before confirm
        candidate = [item for item in state["pending"] if item["kind"] == "candidate"][0]
        assert candidate["proposal"]["values"]["copies"] == 2

        # Candidate card edit via mounted ui.form, then defer and cancel preview.
        candidate_input = page.locator("#router-chat input[name=copies]:not([disabled])")
        expect(candidate_input).to_have_count(1)
        candidate_input.fill("5")
        card = page.locator("#router-chat article[data-card=true]").filter(
            has=page.locator("input[name=copies]:not([disabled])"))
        card.locator("button").click()
        page.wait_for_timeout(300)
        state = page.evaluate("window.__r14.getState()")
        candidate = [item for item in state["pending"] if item["kind"] == "candidate"][0]
        assert candidate["proposal"]["values"]["copies"] == 5
        page.locator("#pending .pending-item[data-kind=candidate] button[data-action=defer]").click()
        page.wait_for_timeout(150)
        assert len(page.evaluate("window.__r14.getState().deferred")) == 1
        page.locator("#pending .pending-item[data-kind=preview] button[data-action=cancel-preview]").click()
        page.wait_for_timeout(200)
        state = page.evaluate("window.__r14.getState()")
        assert [task for task in state["tasks"] if task["taskId"] == "ride"][0]["values"]["time"] == "08:00"
        assert [item["kind"] for item in state["pending"]] == ["candidate"]
        assert state["pending"][0]["proposal"]["status"] == "deferred"

        # Unmount/remount preserves deferred candidate; day 2 + reload restores draft/candidate.
        page.locator("#remount").click()
        page.wait_for_timeout(200)
        expect(page.locator("#pending .pending-item[data-kind=candidate]")).to_have_count(1)
        page.locator("#day2").click()
        page.wait_for_timeout(150)
        page.reload(wait_until="networkidle")
        expect(page.locator("#day-label")).to_contain_text("第 2 天")
        page.locator("#conversations tr", has_text="历史打印任务").locator("button").click()
        expect(page.locator("#fields input[data-field-id=preferredTime]")).to_have_value("11:30")
        expect(page.locator("#pending .pending-item[data-kind=candidate]")).to_have_count(1)
        pending_text = page.locator("#pending").inner_text()
        assert "跨日恢复" in pending_text

        # Confirm deferred candidate and verify idempotent duplicate submission.
        page.locator("#pending .pending-item[data-kind=candidate] button[data-action=confirm]").click()
        page.wait_for_timeout(300)
        state = page.evaluate("window.__r14.getState()")
        assert len(state["tasks"]) == 10
        new_task = [task for task in state["tasks"] if task["taskId"] == "task-1"][0]
        assert new_task["values"]["copies"] == 5
        consumed = [proposal for proposal in state["proposals"]
                    if proposal["status"] == "consumed"][0]
        request_id = consumed["receipt"]["requestId"]
        proposal_id = consumed["proposalId"]
        first_replay = page.evaluate(
            "([id, request]) => window.__r14.actions.confirmCandidate(id, request)",
            [proposal_id, request_id])
        second_replay = page.evaluate(
            "([id, request]) => window.__r14.actions.confirmCandidate(id, request)",
            [proposal_id, request_id])
        assert first_replay.get("replay") is True and second_replay.get("replay") is True
        assert len(page.evaluate("window.__r14.getState().tasks")) == 10
        history = [task for task in state["tasks"] if task["taskId"] == "history"][0]
        assert history["phase"] == "completed" and history["values"]["copies"] == 2

        # Cross-task insert: "继续当前任务" on plan is PASS_THROUGH without creating tasks.
        page.evaluate("window.__r14.actions.setTab('task')")
        page.wait_for_timeout(150)
        page.locator("#conversations tr", has_text="电话卡套餐").locator("button").click()
        page.wait_for_timeout(150)
        page.locator("#tab-router").click()
        page.wait_for_timeout(150)
        # Fresh Router view after remount to read its committed log cleanly.
        page.reload(wait_until="networkidle")
        page.locator("#conversations tr", has_text="电话卡套餐").locator("button").click()
        page.wait_for_timeout(150)
        page.locator("#tab-router").click()
        page.wait_for_timeout(200)
        rt = page.locator("#router-chat textarea")
        rt.fill("继续当前任务")
        rt.press("Control+Enter")
        page.wait_for_timeout(400)
        router_log = page.locator("#router-chat").evaluate(
            "e=>e.shadowRoot?e.shadowRoot.textContent:''")
        assert "PASS_THROUGH" in router_log
        s_cont = page.evaluate("window.__r14.getState()")
        assert len(s_cont["tasks"]) == 10

        # Missing target: remove ride from live task store and reload; update on missing
        # ride must CLARIFY and never modify current plan or create a preview.
        page.evaluate("""()=>{
          const key = 'de-r14:demo-v1'
          const saved = JSON.parse(localStorage.getItem(key))
          saved.tasks = saved.tasks.filter(task => task.taskId !== 'ride')
          localStorage.setItem(key, JSON.stringify(saved))
        }""")
        page.reload(wait_until="networkidle")
        page.locator("#conversations tr", has_text="电话卡套餐").locator("button").click()
        page.wait_for_timeout(150)
        page.locator("#tab-router").click()
        page.wait_for_timeout(200)
        rt = page.locator("#router-chat textarea")
        rt.fill("把昨天的机场接送改到十点")
        rt.press("Control+Enter")
        page.wait_for_timeout(500)
        router_log = page.locator("#router-chat").evaluate(
            "e=>e.shadowRoot?e.shadowRoot.textContent:''")
        assert "CLARIFY" in router_log, router_log
        assert "UPDATE_EXISTING" not in router_log, router_log
        missing_state = page.evaluate("window.__r14.getState()")
        assert not [item for item in missing_state["pending"] if item["kind"] == "preview"]
        plan_now = [task for task in missing_state["tasks"] if task["taskId"] == "plan"][0]
        assert plan_now["values"] == {"tariff": "5GB"} and plan_now["revision"] == 3
        # Restore ride into live store for subsequent Scenario B context.
        page.evaluate("""()=>{
          const key = 'de-r14:demo-v1'
          const saved = JSON.parse(localStorage.getItem(key))
          saved.tasks.push({
            taskId:'ride',title:'机场接送',kind:'ride',definitionId:'ride',
            phase:'active',revision:5,values:{time:'08:00',pickup:'机场'},
            actorId:'virtual:ride-bot',relations:{related:['plan']},
            inheritWhitelist:['time'],allowedOps:['update','read','cancel','follow']
          })
          localStorage.setItem(key, JSON.stringify(saved))
        }""")
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(200)

        # Scenario B: current review continues, build config preview needs input,
        # regression candidate is not confirmed and no executor is started.
        page.locator("#tab-task").click()
        page.wait_for_timeout(150)
        page.locator("#conversations tr", has_text="代码审核").locator("button").click()
        page.wait_for_timeout(150)
        page.locator("#tab-router").click()
        page.wait_for_timeout(150)
        textarea = page.locator("#router-chat textarea")
        textarea.fill("继续当前审核，同时修改昨天的构建配置，再创建一个浏览器回归测试任务。")
        textarea.press("Control+Enter")
        page.wait_for_timeout(500)
        state = page.evaluate("window.__r14.getState()")
        previews = [item for item in state["pending"] if item["kind"] == "preview"]
        candidates = [item for item in state["pending"] if item["kind"] == "candidate"]
        assert len(previews) == 1 and previews[0]["preview"]["missing"] == ["config"]
        assert len(candidates) == 1 and candidates[0]["proposal"]["definitionId"] == "regression"
        expect(page.locator(
            "#pending .pending-item[data-kind=preview] button[data-action=apply]")).to_be_disabled()
        page.locator("#router-chat input[name=config]").fill("node22 --esm")
        config_card = page.locator("#router-chat article[data-card=true]").filter(
            has=page.locator("input[name=config]"))
        config_card.locator("button").click()
        page.wait_for_timeout(300)
        expect(page.locator(
            "#pending .pending-item[data-kind=preview] button[data-action=apply]")).to_be_enabled()
        page.locator("#pending .pending-item[data-kind=preview] button[data-action=apply]").click()
        page.wait_for_timeout(300)
        state = page.evaluate("window.__r14.getState()")
        build = [task for task in state["tasks"] if task["taskId"] == "build"][0]
        assert build["values"]["config"] == "node22 --esm" and build["revision"] == 3
        assert len(state["tasks"]) == 10  # regression candidate unconfirmed, no executor
        page.locator("#pending .pending-item[data-kind=candidate] button[data-action=cancel]").click()

        # Contact tasks: same contact two tasks, multi-participant task, private
        # input never auto-sends, changed recipient invalidates confirmation.
        page.locator("#tab-contact").click()
        page.wait_for_timeout(300)
        contact_group = page.locator("#contact-tasks [data-participant=contact-1] li")
        expect(contact_group).to_have_count(2)
        tasks_text = page.locator("#contact-tasks").inner_text()
        assert "虚拟主体" in tasks_text and "真人" in tasks_text
        assert "参与方 3" in tasks_text  # print-contact has three participants
        page.locator("#private-editor textarea").fill("私下提醒")
        page.locator("#save-private").click()
        page.wait_for_timeout(150)
        assert len(page.evaluate("window.__r14.getState().outbox")) == 0
        page.locator("#make-confirm").click()
        page.wait_for_timeout(100)
        assert "已创建外发确认" in page.locator("#outbox-status").inner_text()
        page.locator("#confirm-form input[name=recipient]").fill("contact-2")
        page.locator("#send-outbox").click()
        page.wait_for_timeout(150)
        assert "CONFIRM_STALE" in page.locator("#outbox-status").inner_text()
        state = page.evaluate("window.__r14.getState()")
        assert len(state["outbox"]) == 0
        assert state["confirmations"][-1]["state"] == "invalidated"
        page.locator("#make-confirm").click()
        page.wait_for_timeout(100)
        page.locator("#send-outbox").click()
        page.wait_for_timeout(200)
        state = page.evaluate("window.__r14.getState()")
        assert len(state["outbox"]) == 1 and state["outbox"][0]["state"] == "pending"
        assert state["outbox"][0]["recipient"] == "contact-2"
        print_contact = [task for task in state["tasks"] if task["taskId"] == "print-contact"][0]
        assert print_contact["phase"] == "active"
        page.locator("#unknown-outbox").click()
        page.wait_for_timeout(100)
        assert page.evaluate("window.__r14.getState().outbox[0].state") == "unknown"
        page.locator("#reconcile-outbox").click()
        page.wait_for_timeout(150)
        state = page.evaluate("window.__r14.getState()")
        assert state["outbox"][0]["state"] == "sent"
        print_contact = [task for task in state["tasks"] if task["taskId"] == "print-contact"][0]
        assert print_contact["phase"] == "active"  # sent != completed

        # Derived from historical task confirmed: new ID, derivedFrom relation, old unchanged.
        derived_pid = page.evaluate(
            "window.__r14.actions.deriveFromTask('history')")
        page.wait_for_timeout(150)
        derived_confirm = page.evaluate(
            "pid => window.__r14.actions.confirmCandidate(pid)", derived_pid)
        assert derived_confirm.get("replay") is False
        page.wait_for_timeout(150)
        after_derive = page.evaluate("window.__r14.getState()")
        new_derived = [task for task in after_derive["tasks"]
                       if task["taskId"] == derived_confirm["taskId"]][0]
        assert new_derived["relations"]["derivedFrom"]["taskId"] == "history"
        old_history = [task for task in after_derive["tasks"] if task["taskId"] == "history"][0]
        assert old_history["phase"] == "completed" and old_history["revision"] == 3
        assert old_history["values"] == {"copies": 2, "paper": "a4"}
        assert not errors, errors
        print(width, "R14 IM PASS")
        ctx.close()
    browser.close()
