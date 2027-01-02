# R14.2 最终增量整改验收记录（P1-04B）

2027-01-02 · 分支 `task/domain-elements-r142-fix`。本轮仅修复独立审核剩余的唯一 P1：P1-04B（模型细分候选导致原有意图丢失）。其余已验收内容（P0-03 参与方权限、P1-04 原有合并/隔离行为、P1-05 内部命令隔离、Memory、Data、Task Factory、生命周期、公共 Element 与运行时）全部保持冻结；未修改 `main`、未合并、未发布、未部署、未强制推送，未调用真实模型、真实外发或训练，未修改其它项目仓库。

## 精确提交对象

- REPO：`kaicreator-mm/domain-elements`
- BRANCH：`task/domain-elements-r142-fix`
- BASE_HEAD：`0a5f18a95e9ba7de08be12ac8ec0f2c49433e7a8`
- BASE_TREE：`706514c636419e5d1d80d830d3f98b235c34c6ae`
- PREVIOUS_IMPLEMENTATION_HEAD：`38cc4ddd5cf8ad789ac63661ac2e74789a8904c5`
- PREVIOUS_IMPLEMENTATION_TREE：`9b403fd59444aa0a88dbdb1535819c7022ec2ce0`
- **RED_HEAD**：`81e715a97834629ecbf463081bc50a11a5ff3d0c`
- **RED_TREE**：`362505486b3102b8d6a88de9d76ccb771b839408`
- D02 最小修复提交：`13861cb`（仅 `examples/r14/segment.mjs`）
- **代码候选 IMPLEMENTATION_HEAD**：`7514541aa21b49040d8ffeaaf9701216d814f76f`（D03 扩展回归提交，包含 D02 修复与全部 9 个永久回归测试）
- **代码候选 IMPLEMENTATION_TREE**：`563ee2f259ba6075614062cef4210185bef722f2`

最终交付提交（FINAL_HEAD / FINAL_TREE）只追加 `docs/r14/r142/FINAL_DELTA.md` 与 `docs/r14/experience.md`、`docs/r14/experience.jsonl`；其精确 SHA/Tree、候选至最终零代码漂移核对及远端回读结果由最终交付回执给出，不将自身 SHA 写入本文自身。既有 `docs/r14/r142/ACCEPTANCE.md` 及 R14、R14.1 验收记录均未改动。

## DAG / 执行节点（D01–D05）

本轮不新建架构规划、不重跑历史 DAG。在原 R14.2 分支上连续完成 D01–D05：

|节点|提交 / 结果|直接证据|
|---|---|---|
|D01 红测冻结|PASS（冻结）· `81e715a97834629ecbf463081bc50a11a5ff3d0c`|只改 `tests/r142-segment.test.mjs` 增加 M07-01；聚焦 1 项 0 pass / 1 fail，全量 605 项 604 pass / 1 fail / 0 skipped；已独立推送到 `origin`|
|D02 最小实现修复|PASS · `13861cb05c9b5abb532b9f45a8b86cb569ebbd13`|只改 `examples/r14/segment.mjs` 2 行守卫代码与注释微调；M07-01 原样转绿，`r142-segment` 9/9 PASS|
|D03 扩展反例与跨领域回归|PASS · 代码候选 `7514541aa21b49040d8ffeaaf9701216d814f76f`|新增 `tests/r142-refinement.test.mjs`（M07-02..M07-09 共 8 项）；未修复代码上预先实测 3 pass / 5 fail，修复后 8/8 PASS|
|D04 精确候选全量及浏览器验证|PASS · 在固定 `7514541` / `563ee2f` 上执行|离线 `npm ci`、指定聚焦命令、`npm run check` 613/613、`git diff --check`、R14.2 DAG `check.mjs`、R14 IM 双视口浏览器门禁全部 PASS|
|D05 经验化与最终收口|PASS · 仅文档增量（SHA 见交付回执）|追加 7 条经验（28→35），新增本文，代码目录相对候选空差异，正常非强制推送并回读远端|

## 根因与修复位置

- 根因：`examples/r14/segment.mjs` 的 `reviewCandidate` 对 `group.length === 1` 走 `reviewSingleInterval`，能处理错操作、错 ID、错定义与同区间语义冲突；但对 `group.length > 1` 的细分路径只检查每个子候选 `status === 'verified'`、`ruleId` 组内不重复、`actionSignature` 不与组内或 `otherSignatures` 重复，以及区间无缝拼接。文本覆盖完整、子候选各自有规则证据，并不等于原 `rulePart` 的语义仍被保留。
- 修复位置：`examples/r14/segment.mjs` `reviewCandidate`（函数位于第 385 行）内 `group.length > 1` 分支、第 **409–410 行**（`const otherSignatures = new Set()` 之前）：

  ```js
  if(rulePart.op!=='unknown'&&
    !group.some(entry=>entry.status==='verified'&&sameSemantics(entry.part,rulePart)))return null
  ```

- 语义对应题目第五节的 10 条约束：
  1. 已知规则意图片段被细分时必须保留原意图：不满足即返回 `null`。
  2. 要求至少一个 `verified`（合法）候选满足等价关系。
  3. 复用既有 `sameSemantics`（`segment.mjs:300-307`），完整比较 `op`、`ids`（长度与逐项有序相等）、`targetResolution`、`definitionRef`、`patchRef`。
  4. 不依赖操作名称、候选数量或文本覆盖范围；M07-03/04/05 反例均专门设计成操作名称相同、段数合法、覆盖完整且旧检查全过，只有五元语义不等价才触发拒绝。
  5. 丢失原有明确意图时 `reviewCandidate` 整体返回 `null`，由 `segmentMessage` 第 569 行 `if(reviewed)textParts=reviewed` 保持 `ruleParts` 规则基线，安全回退。
  6. `rulePart.op === 'unknown'` 的片段不受该守卫拦截，继续按既有合同处理（M07-07）。
  7. 合法细分保持可用且 `model:verified` 证据保留（M07-02、M07-07、M07-09 正向细分、M05 原正向测试）。
  8. 错 ID、错定义、错操作的 `reviewSingleInterval` 局部隔离未改动（`r14-segment` / `r142-segment` M04 等 32/32 与 9/9 全绿）。
  9. 未禁用模型路径：测试中模型回调调用次数均断言为 1，合法候选确实产出 `model:verified`。
  10. 适配器中无 City Atlas 专用关键词硬编码：`tests/r14-segment.test.mjs` 的源码关键词扫描持续通过；跨领域 Software、Training 复用同一逻辑。

本轮没有修改 `host.mjs`、`router.mjs`、`task-policy.mjs`、`task-memory.mjs`、`proposal.mjs`、`task-view.mjs`，也没有修改 `fixtures.mjs` 等正式合成领域规则文件。

## 红测与修复前证据

### D01 独立红测（M07-01）

- 测试代码原样固化审核复现逻辑于 `tests/r142-segment.test.mjs:531`（末尾追加 M07-01，并额外断言回退后 `got.parts` 与 `baseline.parts` 完全一致）。
- 输入：`text='查套餐流量 把机场接送改到十点 打印两份材料'`，`currentId='plan'`，`messageId='m-extra'`；模型返回 `continue [0,6]` 与 `new print [6,22]`。
- 无模型基线正对照：1 个 part，span `[0,22]`，`op:'update'`，`ids:['ride']`，`patchRef:'patch.city.ride.time'`，`rows[0]` 为 `UPDATE_EXISTING` 且 `target:'ride'`（断言先行通过）。
- 模型介入后修复前实际路由：`PASS_THROUGH(plan)` 与 `NEW_TASK(print)`，`UPDATE_EXISTING(ride)` 消失。
- 聚焦命令 `node --test --test-name-pattern="M07-01" tests/r142-segment.test.mjs`：**tests 1 / pass 0 / fail 1 / skipped 0**，EXIT=1；失败为 `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value`（`tests/r142-segment.test.mjs:542` 的 `assert.ok(got.plan.rows.some(...))`），不是导入、语法或环境错误。
- RED_HEAD 全量 `npm test`：**tests 605 / pass 604 / fail 1 / skipped 0**，唯一失败即 M07-01；原 604 项全绿。红测提交 `81e715a97834629ecbf463081bc50a11a5ff3d0c` 已先行独立推送远端，后续修复未回写任何断言。

### D03 扩展测试在未修复实现上的首次表现

在保持 `segment.mjs` 未修复（BASE_HEAD 实现）的情况下运行新增的 `tests/r142-refinement.test.mjs`：**8 tests / 3 pass / 5 fail / 0 skipped**。所有基线正对照均先通过：

|用例|未修复代码首次结果|修复前模型介入后的实际路由|
|---|---|---|
|M07-02|PASS（正向控制）|合法细分被允许（`repair` + `print`，均带 `model:verified`）|
|M07-03|FAIL（第 87 行 `assert.deepEqual(wrongTarget.parts, baseline.parts)`）|基线 `UPDATE_EXISTING(task-A, patch.alpha)` 被替换为两个 `task-B` 的 `update` 候选，丢失 `task-A`|
|M07-04|FAIL（第 147 行 `assert.deepEqual(got.parts, baseline.parts)`）|基线 `definition-A` 被替换为两个 `definition-B` 候选|
|M07-05|FAIL（第 178 行 `assert.deepEqual(got.parts, baseline.parts)`）|基线 `UPDATE_EXISTING(task-A, patch.time)` 被替换为同目标上的 `patch.location` 与 `patch.driver`|
|M07-06|FAIL（第 234 行 `assert.deepEqual(got.parts, baseline.parts)`）|3 段基线（`print` / `task-A update` / `repair`）变成 4 段（两侧保留但中段变成两个 `task-B` 更新），`task-A` 丢失|
|M07-07|PASS（正向控制）|`unknown` 区间凭独立证据合法细分为 `alpha`/`beta` 被允许|
|M07-08|PASS（核查用例）|跨组核查两类场景均符合既有边界，无需改代码|
|M07-09|FAIL（第 409 行 Software `assert.deepEqual(swBad.parts, swBase.parts)`）|Software 基线 `UPDATE_EXISTING(build, patch.software.build.config)` 变成 `PASS_THROUGH(review)` + `NEW_TASK(regression)`；Training 基线 `UPDATE_EXISTING(training, patch.training.learningRate)` 变成 `PASS_THROUGH(evaluation)` + `NEW_TASK(vocabulary)`（单独探针实测确认）|

## M07 永久回归矩阵（修复后）

M07-01 位于 `tests/r142-segment.test.mjs`，M07-02..M07-09 位于 `tests/r142-refinement.test.mjs`，共新增 **9 个 `test()` 永久测试**，全部计入 `npm test` / `npm run check` 全量门禁。

|用例|结果|核心断言与验证内容|
|---|---|---|
|M07-01|PASS|原失败反例：保留 `UPDATE_EXISTING(ride)`，且 `got.parts` 与基线完全一致|
|M07-02|PASS|`车辆故障需要检修 打印材料` 原识别 `repair`；模型合法细分为 `repair [0,8]` + `print [8,13]` 被允许，`model:verified` 证据齐全，`NEW_TASK` 有序无重复，M05 原正向测试保持 100% 通过|
|M07-03|PASS|同 `op:'update'` 但只有 `task-B` 候选不视为保留 `task-A`；附加仅 `targetResolution` 不同（`EXPLICIT_CURRENT` 替换 `EXPLICIT_TARGET`）的子用例，验证 `targetResolution` 属于等价性必要条件|
|M07-04|PASS|原 `definition-A` 细分后只有 `definition-B`，拒绝该细分并回退 `definition-A`，不出现 `definition-B` 的 `NEW_TASK`|
|M07-05|PASS|同 `op` 同 `task-A`，但 `patchRef` 为 `patch.location`/`patch.driver` 而原 `patch.time` 不同，不视为等价，回退保留 `patch.time`|
|M07-06|PASS|3 个规则片段中段错误细分时，整候选安全回退规则基线：其它合法意图（`print`、`repair`）完整保留且顺序不变，`parts`/`plan.rows` 与基线深度相等、key 唯一、无重复操作；附加双子 `print` 基线在同候选被拒细分时仍保留两个独立 `NEW_TASK`|
|M07-07|PASS|原 `unknown` 片段（`'甲乙'`）在有独立验证证据时仍可合法细分为 `alpha`、`beta`（带 `model:verified`）；混合 `'甲乙。车辆故障需要检修。'` 中 unknown 细分与已知 `repair` 段共存且互不污染|
|M07-08|PASS|跨组重复核查（详见下节）：合法的两个独立来源同类需求不去重；与另一基线组签名冲突的细分候选仍被 `otherSignatures` 拒绝并回退基线|
|M07-09|PASS|Software（`DOMAINS.software.rules`）与 Model Training（`DOMAINS.training.rules` + 现有 `TRAINING_EDITABLE_VISIBLE`）均验证：不完整细分回退保留 `UPDATE_EXISTING(build)` / `UPDATE_EXISTING(training)`；保留原意图的多段合法细分仍被接受（`model:verified`、三段有序 / 两段有序）；未改任何正式领域规则|

## M07-08 跨规则组重复候选核查结论

按“原文来源、片段身份、操作语义”三要素核查，结论为：**当前代码无需为跨组重复扩大架构或增加全局去重**，理由与实测证据如下：

1. **结构约束保证原文区间不重叠**：`reviewCandidate` 要求候选严格按 `rulePart.span` 无缝切分（`start !== cursor || end > ruleEnd` 拒绝，`cursor !== ruleEnd` 拒绝，`index !== entries.length` 拒绝）。因此任意两个输出文本片段的 `span` 必然不相交，不可能把同一段原文重复分发两次。
2. **未细分组不会与细分组碰撞**：`group.length === 1` 的组经 `reviewSingleInterval` 只会输出 `unknownPart`（`op:'unknown'`，Router 映射为 `CLARIFY`）或与 `rulePart` `sameSemantics` 的 `entry.part`；而细分组内要求 `entry.status === 'verified'`，从不输出 `op:'unknown'`，且其 `otherSignatures` 已包含所有非 `unknown` 其它组 `rulePart` 的 `actionSignature`。所以未细分组输出的业务动作签名不可能出现在细分组输出中。
3. **跨组相同签名只可能来自两个各自细分的组、且不是任何基线 `rulePart` 的签名**：若某非 `unknown` 基线组 `k` 的 `actionSignature` 等于 S，则当 `k ≠ i` 时 S 在第 `i` 组的 `otherSignatures` 中（该组不能发出 S）；要同时出现在 `i ≠ j` 两组，必须同时有 `k = i` 与 `k = j`，矛盾。因此跨组重复的签名 S 必然是两个细分组各自在额外子区间上识别出的补充意图。
4. **实测复现与语义判定**：在 `'车辆故障打印材料。把机场接送改到十点打印材料'` 上，原规则基线为 `new repair [0,9]` 与 `update ride [9,24]`（两个 clause 内的 `print` 证据分别被更强规则合并）。模型细分为 `[new repair [0,4], new print [4,9], update ride [9,18], new print [18,24]]` 后两组各自均保留了原 `rulePart` 且通过复核。此时两个 `new print`：
   - 原文来源不同：span `[4,9]` 与 `[18,24]` 严格不相交，且 `text.slice(span)` 各自真实包含用户原文中的 `'打印'`（原文中确实写了两次“打印材料”），`evidenceRefs` 各自独立含 `rule:city.print.new` 与 `model:verified`；
   - 片段身份不同：`numberKeys` 生成的 `key` 分别为 `m-m07-08-a:seg:1:4-9` 与 `m-m07-08-a:seg:3:18-24`，无共享 `actionRef`；
   - 操作语义相同（`op:'new'`、`definitionRef:'print'`、`ids:[]`、`patchRef` 均为空），但它们是**用户在同一条消息不同位置明确提出的两个同类需求**，不是同一来源片段的重复执行。因此按题目要求**不做全局去重**，两者都保留（`M07-08` Audit 1 断言 4 行且 key 全唯一）。
5. **真正的跨组基线碰撞仍被拒绝**：当细分组试图发出与另一非 `unknown` 基线组 `rulePart` 相同 `actionSignature` 的候选时（Audit 2：`'车辆故障打印材料。打印材料。'` 中第一组细分出的 `print` 撞上第二组基线 `print`），既有 `otherSignatures`（`segment.mjs:411-415`）继续拦截并整体回退到规则基线，保证只有 1 个 `NEW_TASK(print)`。
6. 结构化卡片动作（`actionRef`）的防重由 `validatePartsShape` 与 `assertCoverage` / `router` 的 `validateCoverage` 独立保证，模型候选也不能伪造 `actionRef`（M06 测试持续通过）。

## 精确候选最终门禁（在 IMPLEMENTATION_HEAD 上实测）

环境：Windows x64，Node.js `v24.21.0`，npm `11.19.0`；Chromium 1234（`C:\Users\cc\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe`）与 Python `3.14.6` Playwright。本机 Python 3.14 默认把 `.mjs` 猜测为 `text/plain`，因此静态服务显式映射 `.mjs -> text/javascript`；服务绑定 `http://127.0.0.1:8276`，运行前 `curl -sI` 实测响应头 `Content-type: text/javascript`，运行后已关闭。

执行前断言：`git status --porcelain` 为空；`git rev-parse HEAD` = `7514541aa21b49040d8ffeaaf9701216d814f76f`；`git rev-parse HEAD^{tree}` = `563ee2f259ba6075614062cef4210185bef722f2`。全部门禁在该精确候选上通过，结束后 HEAD/Tree 未变且 tracked 工作区干净。

|门禁命令|真实结果|
|---|---|
|`npm ci --offline --ignore-scripts --no-audit --no-fund`|EXIT 0（added 13 packages）|
|`node --test tests/r142-segment.test.mjs`|9/9 PASS，0 fail，0 skipped|
|`node --test tests/r142-refinement.test.mjs`（新增独立测试文件）|8/8 PASS，0 fail，0 skipped|
|`node --test tests/r142-host.test.mjs tests/r142-segment.test.mjs tests/r142-journey.test.mjs`|23/23 PASS（原 22 + M07-01 计入 segment），0 fail，0 skipped|
|`node --test tests/r14-segment.test.mjs tests/r14-router.test.mjs tests/r141-router.test.mjs`|32/32 PASS，0 fail，0 skipped|
|`node --test tests/r14-contract.test.mjs tests/r14-journey.test.mjs tests/r142-journey.test.mjs`|34/34 PASS（含旧导出快照哈希、Router 合同与旅程兼容）|
|`npm run check`（catalog --check + tasks check + r10 check + `npm test`）|**613/613 PASS，0 fail，0 cancelled，0 skipped**（完整保留基线 604，新增 9）|
|`git diff --check`|EXIT 0|
|`node docs/r14/r142/check.mjs A01 A02 A03 A04 A05 A06`|`ok:true`，`ready:[]`，`plannedCases:22`|
|`python examples/r14/smoke.py <chromium-1234>`（R14 IM 浏览器门禁）|**1280 R14 IM PASS；390 R14 IM PASS**（`SMOKE_EXIT=0`）|

浏览器四项重点核对均由 `examples/r14/smoke.py` 在 1280 与 390 两种视口下直接断言通过：

- **复合意图完整性**：页面真实 ES 模块注入全文单段模型候选，`partOps` 为 `['continue','update','new']`、`decisions` 为 `PASS_THROUGH / UPDATE_EXISTING / NEW_TASK`、targets 为 `['plan','ride',None]`、`definitionRef` 第三项为 `'print'`，摘要 `PASS_THROUGH → plan · UPDATE_EXISTING → ride · NEW_TASK → print`；正常 UI 复合输入同样显示该三段路由。
- **错误目标澄清**：隐藏 `ride` 后复合请求返回 `CLARIFY`（router_log 含 `CLARIFY` 且不含 `UPDATE_EXISTING`），不生成 preview，`plan` 任务仍为 `tariff:'5GB'`、`revision:3` 不被误改。
- **历史只读**：终态历史任务无 composer（计数 0），旧卡锁定，点击旧卡前后历史 tasks 快照完全一致，历史任务保持 `phase:'completed'`、`revision:3`。
- **用户确认前零业务写入**：模型探针 `unchanged === true`；正常复合输入后 `tasks`、`outbox`、`confirmations` 与业务前快照完全一致，`outbox` 长度为 0，`proposals` 均无 `consumed`，`ride.values.time` 仍为 `'08:00'`（确认前不修改）。

## 兼容性与未做项说明

- `LEGACY_COMPATIBILITY`：`r14-contract.test.mjs` 通过（`LEGACY_EXPORTS` 104 项计数与 descriptor/signature SHA-256 快照不变）；`npm run check` 内 catalog、tasks 与 R10 检查全绿，公共面保持 R14.2 已验收的 110 descriptors、18 synchronous IDs、33 components，R14 六个工厂仍未进入 `de run` 白名单。错误 ID/定义/操作局部隔离为 `unknown → CLARIFY` 的旧行为由 M04 等测试原样保留。
- 按题目说明“本轮变更范围集中在分段逻辑，无需重复无关的外部消费者大型实验”，本轮未重复 Tally r124 外部消费者大型实验与 City 扩展外部探针；上一轮（基线 `0a5f18a`）这些外部证据已记录在 `ACCEPTANCE.md`，且相关 Host/路由/核心文件本轮零改动。
- 经验记录：向 `docs/r14/experience.md` 与 `docs/r14/experience.jsonl` 各纯追加 7 条（`R14.2-FD01`..`R14.2-FD07`，对应题目九 7 条经验要点），原 28 条 JSONL 与 Markdown 原内容经脚本断言为字节级前缀不变，未覆盖任何 R14/R14.1/R14.2 历史验收记录；追加后 `experience.jsonl` 共 **35 行、35 条全部可解析 JSON**。本文新增为 `docs/r14/r142/FINAL_DELTA.md`，未覆盖既有 `ACCEPTANCE.md`。

## 剩余边界与后续优化项

1. **后续优化项（本轮按题目要求采用保守回退，不在本轮实现）**：当模型候选中某一组细分丢失原意图时，当前实现将整个候选回退到 `ruleParts` 规则基线——这能 100% 保住原意图，但同一候选中其它组本来合法的新增细分也会一并回退。未来若要保留“原意图等价候选 + 额外不冲突候选”的部分细分结果，需要设计跨组顺序保持、去重、证据合并与语义合入规则并单独做反例验证。
2. 规则适配器不新增自然语言识别能力；没有规则证据的隐晦表达仍是 `unknown → CLARIFY`。模型仍由合成函数模拟，未调用真实模型。
3. M07-08 中跨组相同 `actionSignature` 的两个片段各自对应独立原文子串与独立 segment key；`planRoutes` 只生成纯路由预览行（`key` 唯一），本身无副作用。真实执行侧若要把多次 `NEW_TASK` 合并为一个任务或做业务幂等，属于 Host 确认/提案层职责，不在分段层做全局去重。
4. R14.2 既有的 Host 权限回调、可信内部端口、模拟外发与 Chromium-only 验证边界保持不变（详见未改动的 `ACCEPTANCE.md`“剩余边界”一节）。
