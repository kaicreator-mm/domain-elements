# R14.2 集中整改验收记录

2027-01-02 · 分支 `task/domain-elements-r142-fix`。仅整改 P0-03、P1-04、P1-05；未修改 `main`、其它项目仓库、公共 Element 数量或运行时，未合并、发布、部署、调用真实模型、执行真实外发或训练。

## 精确提交对象

- PLAN_HEAD: `15f112f66cadb38130876d639d33ee822983e3a8`
- PLAN_TREE: `fc7b23507fcf4f4ace14387f9b99a18392bebd17`
- R141_BASE_HEAD: `56d4586f0138cd0371809190dddf1bbca05c08e3`
- R141_BASE_TREE: `33bc5b3635a8b50cbfde5a1e2c683201548e38e5`
- A01 RED_HEAD: `ce14d3ea6979712a45ce40c2044dab16ed8f13e4`
- **代码候选 IMPLEMENTATION_HEAD: `38cc4ddd5cf8ad789ac63661ac2e74789a8904c5`**
- **代码候选 IMPLEMENTATION_TREE: `9b403fd59444aa0a88dbdb1535819c7022ec2ce0`**

最终交付提交只追加本文与经验记录；其 SHA/Tree 和远端回读值由交付回执给出，不写入本文自身。候选至最终提交的代码目录必须保持空差异。

## DAG 节点

|节点|提交/状态|证据|
|---|---|---|
|A01|PASS · `ce14d3ea6979712a45ce40c2044dab16ed8f13e4`|只新增两个测试文件；未修复代码 4/4 真实业务红测|
|A02|PASS · `dd77811061935f9fc6ff03d18c61978d3f31e44e`|H01–H06；参与方访问与动作授权分离|
|A03|PASS · `905b9c9803582fccadc4e49d6082f617c5bea8bf`|M01–M06；规则基线与模型候选区间复核|
|A04|PASS · `4dfda1d8e1e4dbbace58efa13180b2984b3872eb`|I01–I05；独立可信内部函数端口|
|A05|PASS · `38cc4ddd5cf8ad789ac63661ac2e74789a8904c5`|J01–J03；真实 Host 组合及双视口浏览器回归|
|A06|PASS · 文档提交 SHA 见交付回执|V01–V02；精确候选门禁、经验、零漂移及远端核对|

`node docs/r14/r142/check.mjs A01 A02 A03 A04 A05` 返回 `ready:['A06']`、`plannedCases:22`；完成文档后传入 A01–A06 返回 `ready:[]`。R14 历史 DAG 20 项检查保持通过，`ready:[]`。

## 修复前红测

命令：`node --test --test-name-pattern=RED142 tests/r142-host.test.mjs tests/r142-segment.test.mjs`。结果：**4 tests / 0 pass / 4 fail / 0 skipped**。所有失败均为真实返回值断言，不是导入、语法或环境错误；owner 与确定性规则正向对照先行执行。

|反例|修复前实际结果|要求|
|---|---|---|
|H01|联系人取消返回 `allowed:true`、`nextPhase:'cancelled'`、`revision:1`|`DENIED`，任务保持 active/0|
|H02|contact-1 以自己身份向 contact-2 创建 `state:'valid'` 确认|确认阶段 `DENIED`，零确认、零 outbox|
|M01|全文单段 update 候选后仅剩 `UPDATE_EXISTING(ride)`|有序保留 PASS_THROUGH(plan)、UPDATE_EXISTING(ride)、NEW_TASK(print)|
|I01|API 携带真实 Run 的 internalCommand，省略 expectedRevision 仍返回 cancelled/1|外部路径明确拒绝，任务和 Run 不变|

红测提交后未删除或反写这些预期，最终同一批测试全部转绿。

## Finding 裁决与实现位置

### P0-03 · 参与方绑定不等于业务权限 — PASS

实现：`examples/r14/host.mjs` 的 `checkTaskAction`、`handleMessage`、`transitionTask`、`createConfirmation`、`requestSend`、`validateOutboxStart`。

- 所有者只从任务主会话 `r14_conversation.actor_id` 获取；`r14_task.actor_id`、联系人绑定、visibility、自报角色均不产生所有者或写权限。
- 缺省仅 owner 可执行业务写。协作者必须同时具有作用域、读取访问和 `authorizeTaskAction` 对该任务、动作、收件人/通道的显式严格 `true`；异常、非布尔、跨任务、跨作用域和已有读取拒绝均失败关闭。
- 动作覆盖具体 `event.kind`、任务会话 `message`、`outbound.confirm`、`outbound.submit`、`outbound.claim` 与兼容一次性 `outbound.dispatch`。模板仍决定动作合法性，Host 决定调用者权限。
- 确认后撤权禁止提交；排队后撤权禁止领取和一次性模拟派发，attempts 不增加。领取复核原提交者，不给予 worker 隐式业务授权。
- `receiveReply` 仍是绑定联系人的回信入口；已领取的真实结果在撤权或终态后仍可记录/对账，不重开任务。历史重放只读取原回执，不形成新执行。

证据：H01–H06 6/6；旧 `r14-host` 与 `r141-host` 31/31；最终聚焦含于 22/22。拒绝前后快照覆盖 phase、revision、Run、确认、outbox、消息和 attempts。

### P1-04 · 模型候选不得吞掉规则独立意图 — PASS

实现：`examples/r14/segment.mjs` 的 `reviewCandidate`、`reviewSingleInterval` 与 `segmentMessage`。

- 自由文本始终先由 `collectTextParts` 形成确定性规则基线；结构化动作继续由 `validateAction` 独立校验。
- 模型候选经既有形状、证据、目标、定义检查后，再按 UTF-16 区间核对归属与语义。跨越独立边界、合并相邻意图、移动边界、丢失已知段或重复动作时回退规则基线。
- 同区间错误操作、错误 ID、错误定义或不可信语义仅将该区间清空引用并置 unknown，由 Router 返回 CLARIFY；其它段不变。合法逐段候选与有独立证据的细分仍可到达。
- 无模型、异常、截断、无效候选安全回退；最终统一生成稳定 key 并执行覆盖检查。未按整句、固定段数、片段 ID 或城市专用词硬编码结果，未关闭模型路径。

证据：M01–M06 与旧分段/Router/R14.1 路由共 40/40；浏览器真实 ES 模块调用也保留三段，合法模型调用计数为 1。

### P1-05 · 外部 JSON 不得选择可信内部命令 — PASS

实现：`examples/r14/host.mjs` 的私有 `transitionTaskCommand`、外部 `transitionTask` 与可信 `transitionInternalTask`。

- 外部入口遇到 `entry:'internal'` 或 `event.internalCommand` 明确 `DENIED`，即使附带真实 Run、正确 attempt/inputRevision 或正确外部 expectedRevision；不静默剥离后继续，不新增 Run。
- 可信组合根持有独立函数端口；序列化字段不能选择它。共享私有事务实现仍调用 `guardTransition` 并执行 SQL CAS，不增加第二套 Runtime 或动态命令分发。
- 仅可信端口核对 commandId、taskId、runRef、attempt、inputRevision、持久 Run 和当前 revision。错误关联、过期重放及版本竞争无第二次转移；终态两条路径均 CLOSED。
- R14.1 合法内部 retry 已迁移至可信端口，原 `nextPhase:'active'`、`revision:2` 成功断言保留；错误 attempt 也在可信端口验证，外部伪造入口负例保留。

证据：I01–I05；Host/策略/R14/R14.1/R14.2 聚焦 49/49；双连接 BUSY、竞争和 CAS 独立测试 3/3。

## 精确候选最终门禁

环境：Windows x64、Node.js `v24.21.0`、npm `11.19.0`；Chromium 1234（`C:\Users\cc\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe`）与 Python Playwright（用户级 uv 环境）。本地静态服务绑定 `127.0.0.1:8276`，`.mjs` 使用 `text/javascript`。

|门禁|真实结果|
|---|---|
|HEAD / Tree 断言及干净 tracked 工作区|精确等于上述候选；通过|
|`npm ci --offline --ignore-scripts --no-audit --no-fund`|EXIT 0，13 packages|
|`npm run --silent ready`|历史 bootstrap DAG 检查通过；未重实施历史任务|
|`npm run check`|**604/604 PASS，0 fail，0 cancelled，0 skipped**；保留原 582 + 新增 22|
|三个新增测试入口（host/segment/journey）|**22/22 PASS，0 skipped**|
|`node --test tests/r142-segment.test.mjs tests/r14-segment.test.mjs tests/r14-router.test.mjs tests/r141-router.test.mjs`|40/40 PASS|
|`node --test tests/r142-host.test.mjs tests/r141-host.test.mjs tests/r14-host.test.mjs tests/r14-policy.test.mjs`|49/49 PASS|
|`node --test tests/r142-journey.test.mjs tests/r14-journey.test.mjs tests/r14-discovery.test.mjs`|32/32 PASS|
|SQLite 双连接独立聚焦|3/3 PASS：版本 CAS、outbox 竞争、内部/外部竞争|
|R14 DAG|20 checks PASS，`ready:[]`|
|R14.2 DAG|A01–A05 时 READY A06；最终 A01–A06 `ready:[]`|
|`git diff --check`|EXIT 0|
|`node --test tests/r14-discovery.test.mjs`|4/4 PASS；含 npm pack、SHA256、空缓存离线安装、公共子路径导入和 exampleArgs 重放|
|CLI 公共面|110 descriptors、18 synchronous IDs、33 components；`de verify` PASS；R14 factories 不进入 `de run`|
|Task Chat smoke|1280 PASS；390 PASS|
|Task Chat audit|1280 A1/A4/A6/A7 PASS；390 A1/A4/A6/A7 PASS|
|R14 IM smoke|1280 R14 IM PASS；390 R14 IM PASS|
|City Atlas 原始探针|7/7 PASS|
|三领域扩展探针|3/3 PASS，另含 training 终态 READ_ONLY 对照|
|`node tools/r124.mjs /d/xDev/tally/main`|EXIT 0；固定 `ce70e8a34c08682703aaae137365db73de92e089`；基线 6 + 候选 4 测试，104 descriptors，9 layouts，5 个已知 delta 一致|

## 22 组验收矩阵

|用例|结果与直接证据|
|---|---|
|H01|PASS · 联系人 cancel/edit/finish 全拒绝，快照不变|
|H02|PASS · 联系人 A 不能自行批准向联系人 B 外发，零确认/命令|
|H03|PASS · owner 正常；private/contact/shared 与只读访问均不赋写权；异常/非布尔策略拒绝|
|H04|PASS · 协作者仅 edit；取消、完成、确认、跨任务、跨作用域拒绝|
|H05|PASS · 确认后撤权禁止提交；排队后撤权禁止领取/一次性派发，attempts 不增|
|H06|PASS · 绑定回复正常归属；已领取结果可记录；重复/迟到事件不重开任务|
|M01|PASS · 场景 A 全文 update 候选仍保留三个有序决策与目标|
|M02|PASS · B、C_editable 与改序文本按原文顺序保留全部目标|
|M03|PASS · 合并相邻段、等段数错边界回退规则区间|
|M04|PASS · 已知两侧与未知中段保留；错 ID/op/definition 只隔离对应段|
|M05|PASS · 合法逐段/细分、无模型、异常、截断、重复调用有序无重复|
|M06|PASS · 卡片附文本动作一次；重复 key、代理对和越界沿用拒绝/降级合同|
|I01|PASS · API 真实 Run 元数据不能绕过 expectedRevision|
|I02|PASS · internal 标签与混合载荷拒绝，不创建 Run|
|I03|PASS · API/旧卡/快捷回复/回调/深链缺版本拒绝；0、STALE、未来版本正确|
|I04|PASS · 可信 retry 一次成功；错误 task/run/attempt/inputRevision/过期重放无二次转移|
|I05|PASS · 双连接内外部竞争仅一方成功；终态 CLOSED|
|J01|PASS · Router Chat、Task Chat、联系模板三入口归属一致；联系人不能替用户操作|
|J02|PASS · N01–N20/R14.1 回归、双连接、离线安装、110/18/33 公共合同保持|
|J03|PASS · 三组浏览器双视口；复合输入与终态只读通过；缺失目标仍 CLARIFY|
|V01|PASS · 固定候选 HEAD/Tree 后完成全量、聚焦、DAG、差异和浏览器门禁|
|V02|PASS 条件固化 · 最终仅文档增量；候选代码空差异、最终 SHA/Tree 与远端回读见交付回执|

**ACCEPTANCE_CASES_TOTAL=22；ACCEPTANCE_CASES_PASSED=22（V02 的最终远端值以交付回执为准）。**

## 浏览器复合输入与权限边界

两种视口均通过页面真实导入的 `segmentMessage` + `planRoutes` 注入全文单段 update 模拟候选，观察到 `continue/update/new` 三段与 `PASS_THROUGH → plan · UPDATE_EXISTING → ride · NEW_TASK → print`。该纯评估前后 tasks、proposals、pending、confirmations、outbox 与消息计数不变。随后页面正常复合输入也显示同一路由，仅新增既有预览/候选卡；tasks、outbox、confirmations 不变，所有 proposal 均未 consumed。历史任务无 composer，旧卡控件禁用且脚本提交无效。

该合成页面没有独立的联系人权限 UI；联系人不能取消、确认、提交或代用户写任务会话的证据来自真实 SQLite Host 测试，未伪造 UI 权限结果。浏览器全部外发均为页面既有模拟状态，无真实网络投递。

## 剩余边界

1. 参考 Host 的动作策略是可替换同步回调，不是组织级 RBAC、委托或代理审批系统；生产宿主仍须认证 actor/scope 并安全保管可信函数端口。
2. 规则适配器不新增自然语言识别能力；没有规则证据的隐晦表达仍 unknown/CLARIFY。模型只由合成函数模拟，未调用真实模型。
3. `dispatchOutbound` 无 token 仍是既有进程内原子模拟；真实 worker 应使用领取 → 事务外发送 → 结果记录/对账。本轮未执行真实外发。
4. City 探针使用保留的公开合成副本和本轮三领域扩展脚本；Tally 仅只读固定对象兼容检查。没有真实消费者生产采用证据，未修改消费者仓库。
5. 浏览器只验证 Chromium 1234 的 1280/390 两种视口。未验证其它浏览器或真实移动设备。
6. 本轮范围内 `P0_OPEN=0`、`P1_OPEN=0`、`P2_OPEN=0`；上述外部采用和生产集成边界不被表述为已覆盖。
