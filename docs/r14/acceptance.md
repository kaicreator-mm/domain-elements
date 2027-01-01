# R14 综合验收记录

提交对象：`kaicreator-mm/domain-elements`，独立实施分支 `task/domain-elements-r14-task-router`。未合并、未发布、未部署、未修改 `main` 或任何消费者仓库。

## 精确提交

- Design HEAD: `a8207f5d30b3fe74f0e1d901328b01645727a4f6`
- Design Tree: `a1245b78f68de3e3cf70f59d8218511e16dfbc5e`
- Implementation Base / R12 discovery: `b84a64c134219387b4496ec2d9b4d25d4e72b432`
- **Code candidate HEAD: `761d4e6ae7138a428cb5a21a73030a5306242a44`**
- **Code candidate Tree: `f43dc40e2adbd82871d08ebb8c1d7bd53394048f`**
- Final delivery commit 仅为本文档、`experience.md/jsonl` 与 `adoption.md` 的文档提交，位于上述候选之上；精确 SHA 见交付回执中的 `FINAL_HEAD` / `FINAL_TREE`。

## 环境与命令门禁

Node v24.21.0，npm 11.19.0，Windows x64；Chromium `chromium-1234/chrome-win64/chrome.exe` + Python Playwright。浏览器静态服务使用带 `.mjs → text/javascript` MIME 映射的本机 HTTP 服务（Windows 上 `python -m http.server` 会把 `.mjs` 回为 `text/plain`，不能加载 ES module；这是环境差异，不是仓库缺陷）。

在候选 `761d4e6` 上执行：

| 命令 | 结果 |
|---|---|
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | EXIT 0，13 packages |
| `node docs/r14/check.mjs D01 ... D12` | `ok:true`，分层有效，`ready:["D13"]`，`checks:20` |
| `node docs/r14/check.mjs D01 ... D13`（验收文档完成后） | `ok:true`，`ready:[]`，全部节点及依赖闭合 |
| `npm run --silent ready` | bootstrap DAG 仍返回历史 DE01–DE04（本轮以 `docs/r14/tasks.json` 为准） |
| `npm run check` | **542/542 pass，0 fail，0 skipped**（基线 431，新增 111） |
| `git diff --check` | EXIT 0 |
| `python examples/task-chat/smoke.py <chromium>` | 1280 PASS，390 PASS |
| `python examples/task-chat/audit.py <chromium>` | 1280 A1 A4 A6 A7 PASS，390 A1 A4 A6 A7 PASS |
| `python examples/r14/smoke.py <chromium>` | 1280 R14 IM PASS，390 R14 IM PASS |
| `node --test tests/r14-discovery.test.mjs` | 4/4（含 13 包 npm pack、空缓存离线安装、六个公共子路径真实导入、18 CLI IDs） |
| `node --test tests/r14-journey.test.mjs` | 25/25（三域旅程 + xLearn + N01–N20） |
| CLI `verify` | 18 个旧同步 ID 完全一致 |
| CLI `inspect` | 110 descriptors（旧 104 原样 + 新 6） |
| CLI `components` | 33 项（未新增 UI 组件，原列表不变） |
| CLI `contract core.router.planRoutes` | `use: factory`，`cli:false`，direct `@kaicreator/de-core/router#planRoutes`，failures `SHAPE LIMIT SEGMENT` |
| City Atlas 原始 `router.probe.mjs`（只读副本，运行后移除） | 7/7 pass |
| `node tools/r124.mjs /d/xDev/tally/main` | EXIT 0；Tally 固定 `ce70e8a` 104 descriptors，基线 6 + 候选 4 测试、9 layouts 通过 |

## 精确候选固定后的独立包消费

`tests/r14-discovery.test.mjs` 在临时目录调用 `npm pack` 生成 13 个 tgz，校验 SHA256 与依赖闭合，使用空 `--cache` 离线安装到干净 consumer，静态导入：

- `@kaicreator/de-core/router` → `planRoutes`
- `@kaicreator/de-core/task-policy` → `guardTransition`
- `@kaicreator/de-core/proposal` → `reduceProposal`
- `@kaicreator/de-core/task-memory` → `planMemory`
- `@kaicreator/de-core/task-template` → `validateTemplate`
- `@kaicreator/de-data/task-view` → `assessData`

并在该安装中重放各 `de contract` 的 `exampleArgs`、断言 `verify()` 仍为 18 项、新 ID 调用 `de run` 返回 `UNKNOWN_ELEMENT`。`@kaicreator/de-data` 保持无依赖单包可安装（本地有界 schema 校验），未破坏既有单包 consumer 测试。

## 跨领域与负例结果

- **场景 A（城市生活）PASS**：原文分段为 `PASS_THROUGH`（plan）、`UPDATE_EXISTING`（ride，diff 08:00→10:00，仅预览）、`NEW_TASK`（print，预填 copies=2）；确认前零写入；额外“车辆故障需要检修，同时打印材料”得到 `NEW_TASK`(repair) + `NEW_TASK`(print)，未丢打印。Host 事务确认后恰一个实例/一个主会话。
- **场景 B（软件工程）PASS**：`PASS_THROUGH`、`UPDATE_EXISTING`（build 缺 config，不可应用）、`NEW_TASK`（regression，未确认不创建，未启动执行器或工具）；确认前零写入。
- **场景 C（模型训练）PASS**：`PASS_THROUGH`、`READ_ONLY`（已完成 training，结果逐字段不变）、`NEW_TASK`（vocabulary）；显式派生 `FOLLOW_CARD` 仅继承 `learningRate` 白名单并写新侧 `derivedFrom`；可编辑训练目标显示缺少 learningRate 幅度，确认前不改旧值。
- **场景 D（学习应用）PASS**：两学习任务共享来源；撤销来源后两份视图均 `blocked/invalid`，关联 L1/L2/index 记忆全部失效；历史结果保持原值；复习达标由测试内的领域策略函数计算，聊天摘要/推断不能改写结果。
- **N01–N20 全量**：`tests/r14-journey.test.mjs` 逐项独立用例全部通过（20/20）；专项测试 `r14-contract/segment/router/policy/proposal/host/memory/data/template/inbox` 各有独立反例与门禁，无弱化旧断言。

## 首个失败与修复摘要

| 阶段 | 首个失败 | 修复 |
|---|---|---|
| D02 | 规则正反例未实际校验，超长文本先报 SHAPE | 规则包自检正反例；分离 LIMIT/SHAPE |
| D03/D04 | 图变更 test 误以为返回成环图；通配 cancel 落入通用 phase 检查 | 复用 `graph-change` 的 eager CYCLE；显式处理 cancel；安全参数解构 |
| D05 | 测试复用 requestId 但新 expectedRevision 触发 REQUEST_CONFLICT | 明确幂等指纹包含完整事件；新操作换 requestId；窄化派生白名单 fixture |
| D06 | Host 存储 `state:undefined` 生成非法 JSON；SQLite 行 null prototype；Windows 清理顺序 EPERM | 省略 undefined；行转普通对象；先关库后清目录；重放指纹排除 conversationId 以支持跨日重连 |
| D07 | 字符串 query 缺 explicitRefs 崩溃；推断提示压过明确偏好；跨日 fixture 在边界过期；父级摘要零 sourceRefs 被误判缺源 | 规范化 query 默认值；hint 降级；修跨日 now；允许仅 parentRefs 的闭环来源 |
| D08 | selector 回退元数据丢失；缺 contract gap 崩溃；冲突夹具仅一条事实 | 保留 selectors/keys；缺合同转 manual；补齐第二条事实；SQLite 适配同断言 |
| D09 | 未使用标准阶段误报不可达；函数模板在 canonical 阶段抛错而非返回 EXECUTABLE；示例缺 DAG | 仅按声明/引用状态可达性；先扫可执行再算 digest；示例补合法 DAG |
| D10 | Windows `.mjs` MIME 失败；浏览器缺 import map；visible 映射丢 id；联系人字段读取错误；侧栏点击被遮挡 | 验证用 MIME 服务；补 importmap；修映射/字段/CSS；smoke 指定 plan 当前页 |
| D11 | de-data 增加 core 依赖破坏单包离线安装；`检索` 查询重排 legacy 结果；SKILL 表陈旧 | 移除依赖并内置有界 schema 校验；调整 R14 文案/关键词；运行 render；显式数量差分 |
| D12 | 夹具缺 values 导致预览 before 为空；N07 先开次日分区导致首条消息只读；N08 缺 taskRevision 被判冲突 | 补合成任务 values；按真实日切顺序测试；补齐 live task 元数据 |

## 剩余边界与未验项

- 真实 Tally 宿主 / xModel-Ext 运行时尚未基于 R14 固定提交接入；仅有 R12 固定提交 `ce70e8a` 的兼容回归与计划/文档只读复核，按 **PENDING_EXTERNAL** 记录。
- City Atlas 原型 R19/R7 为独立本地模拟，未在真实宿主提交上验证 T01–T16 全矩阵、真实消息投递或商户履约；本轮仅只读读取固定文档与原始探针 7/7。
- R13（`task/xlearn-r13-learning` @ `8e69e05`）保持独立未合流（相对本候选 10 ahead / 27 behind）；未复制、覆盖或硬依赖其类，仅作可选消费映射分析。
- 未调用真实 LLM、未发送网络消息、未执行训练/采集/外部业务操作；模型候选仅为合成 stub。
- 浏览器门禁使用 Chromium 1234；未验证其它浏览器/原生 RN 渲染。
- 实施分支已推送但未创建 PR、未合并、未发布 npm、未部署。
