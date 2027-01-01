# R14.1 集中整改验收记录

提交分支：`task/domain-elements-r14-task-router`（未合并、未发布、未部署、未修改 `main` 或任何消费者仓库）。

## 精确提交对象

- BASE_HEAD: `543067fc76a5f54be4e3535257b79a14078cec4f`
- BASE_TREE: `d3e1fb184cdc7a8d7a2e01b2e6aa70817918f5a2`
- **代码候选 IMPLEMENTATION_HEAD: `56fd42b0203c93d3543e8453c462e7eb2dfd6a79`**
- **代码候选 IMPLEMENTATION_TREE: `da5b4d711b274b52029cbfb58d7f44dd6f94130b`**
- 最终交付 FINAL_HEAD / FINAL_TREE：本文档与 `R141.md`、`experience.md/jsonl` 组成的文档提交（精确 SHA 见交付回执 `FINAL_HEAD` / `FINAL_TREE`）。`git diff 56fd42b..FINAL_HEAD -- packages examples tests tools` 为空，证明最终提交未改动代码。

## 候选实测门禁结果（均在候选 `56fd42b` 上真实执行）

环境：Node.js v24.21.0、npm 11.19.0、Windows x64；Chromium 1234（`C:\Users\cc\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe`）+ Python Playwright。浏览器验证通过带 `.mjs → text/javascript` MIME 映射的本地静态服务 `http://127.0.0.1:8276` 提供仓库根文件。

| 门禁 / 命令 | 真实结果 |
|---|---|
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | EXIT 0，13 packages |
| `npm run check`（含 `catalog.mjs --check`、`tasks.mjs check`、`r10.mjs check` 与全量 `node --test tests/*.test.mjs`） | **EXIT 0；tests 582, pass 582, fail 0, cancelled 0, skipped 0** |
| `git diff --check` | EXIT 0 |
| `node docs/r14/check.mjs D01 D02 D03 D04 D05 D06 D07 D08 D09 D10 D11 D12 D13` | `{"ok":true,"result":{...,"ready":[],"checks":20}}` |
| 新增回归聚焦测试（`r141-host` + `r141-router` + `r141-data`） | 全量内 40/40 通过（包含全部 F01 红测修复后转绿） |
| 修复前红测（在 BASE `543067f` 代码上运行 35 个 F01 测试） | `tests 35, pass 7, fail 28`（28 项真实缺陷失败已逐一记录于 `R141.md`） |
| `python examples/task-chat/smoke.py <chromium>` | `1280 PASS`、`390 PASS`（EXIT 0） |
| `python examples/task-chat/audit.py <chromium>` | `1280 A1 A4 A6 A7 PASS`、`390 A1 A4 A6 A7 PASS`（EXIT 0） |
| `python examples/r14/smoke.py <chromium>` | `1280 R14 IM PASS`、`390 R14 IM PASS`（EXIT 0） |
| `node --test tests/r14-discovery.test.mjs`（独立运行） | 4/4 PASS；13 包 `npm pack`、SHA256 校验、空缓存 `--offline` 安装、6 个公共子路径真实导入与 `exampleArgs` 重放全部通过 |
| CLI `verify` / `inspect` / `run` 白名单 | `verify` ok=true、18 个同步 ID 原序完全一致；`inspect` = 110；`components` = 33；新增 ID 调用 `de run` 返回 `UNKNOWN_ELEMENT` |
| City Atlas 原始 `router.probe.mjs`（只读副本，运行后移除） | 7/7 PASS |
| City Atlas 扩展预分段语义（`cases.json` 三旅程 + 跨日/终态/派生断言） | 3/3 PASS（与原始合计 10/10） |
| `node tools/r124.mjs /d/xDev/tally/main` | EXIT 0；固定 `ce70e8a34c08682703aaae137365db73de92e089`，104 descriptors、基线 6 + 候选 4 测试、9 layouts、5 个已知 delta 一致 |

## R14.1 浏览器补充验证点（已纳入 `examples/r14/smoke.py`）

在 1280 与 390 两种视口下真实操作并通过：

1. 当前任务跨任务插问与“继续当前任务”：`PASS_THROUGH` 命中当前任务，不新建任务、不改无关任务。
2. 目标任务不存在：从持久化实时任务集中移除 `ride` 后刷新，在 `plan` 当前任务上下文输入“把昨天的机场接送改到十点”，Router 输出 `CLARIFY` 且不含 `UPDATE_EXISTING`，`pending` 中零预览卡，`plan` 的 `values` 与 `revision` 完全不变。
3. 完成任务历史只读与旧卡片提交：历史任务详情无消息输入框（composer textarea 数为 0），旧卡片 input/select/button 全部 disabled；脚本触发旧卡 `form.requestSubmit()` 后历史任务字段和版本不变、outbox 仍为 0。
4. 联系人外发确认、修改收件人后重新确认、未确认时零外发：改收件人后旧确认置 `invalidated` 且 `CONFIRM_STALE` 零入队；重新创建确认后才进入 `pending`；模拟 `unknown` 后未对账不重发，对账后 `sent` 但任务仍 `active`（已发送 ≠ 已完成）。
5. 历史派生：从历史任务派生并确认后产生新的 `taskId`、写入新侧 `derivedFrom` 关系（指向 `history`），原历史任务仍为 `completed`、版本与 `values` 不变。
6. 卸载/重挂载、缺件降级、草稿与跨日恢复：原 R14 用例全部保留通过。

## 修复质量与兼容性核对

- **P0 优先**：F02（P0-01）与 F03（P1-03）先行，再实施 F04/F05 与依赖前两者的 F06（P0-02），符合 F01–F08 DAG。
- **未降低原有门槛**：未删除或弱化任何既有断言；F05 仅为 4 处既有合成事实补齐合同已要求的 `ruleRef` 或修正晚于采集时间的核验时间，所有原测试预期值逐字未改；F01 冻结的 35 个新测试零预期修改。
- **无循环依赖与重型依赖**：未新增包或第三方依赖；`@kaicreator/de-data` 仍无 `dependencies` 可单包安装；权限策略通过 Host 回调注入，未移入纯函数 Element；未引入第二套 Runtime 或消息队列。
- **合同与文档同步**：`targetResolution` 可选字段、`REVISION_REQUIRED`/`PARTICIPANT_UNBOUND`/`OUTBOX_CANCELLED` 等参考 Host 错误码、outbox 状态与两阶段接口已写入 `docs/r14/contracts.md` R14.1 补充段、`packages/core/SKILL.md`、`packages/data/SKILL.md` 与 `tools/call-details.mjs` guidance，并运行 `npm run catalog` 等生成命令更新派生文件（未手工编辑生成目录）。

## 剩余边界与风险

1. 参考 Host 的权限策略通过 `authorizeOutbound`/`authorizeRead` 回调由宿主注入，默认策略为“确认者==提交者”；更复杂的代理/委托授权本轮明确未建设，按需求以 Host 显式策略扩展。
2. `dispatchOutbound` 不带 `dispatchToken` 时是为兼容原参考接口保留的进程内原子一次性模拟（无网络）；接入真实外部发送器的 Host 应使用 `claimOutbound` → 事务外发送 → `recordOutboundResult`/`reconcileOutbound`。
3. `targetResolution` 是可选字段；第三方 Host 若自行构造 Part 而不传该字段，`NO_MATCH` 语义需由 Host 分段适配器正确输出（本项目参考适配器已输出）。旧 Part 对空 `ids` 的可变更操作已改为 `CLARIFY`，不会误改当前任务。
4. 真实外部消费者生产采用仍无证据（沿用 R14 的 PENDING_EXTERNAL 边界）；未执行真实模型调用、真实外发消息或训练。
5. 未验证浏览器类型除 Chromium 1234 以外范围；`P0_OPEN=0`、`P1_OPEN=0`、`P2_OPEN=0`（指本轮范围内已发现的审核问题全部修复并复验）。
