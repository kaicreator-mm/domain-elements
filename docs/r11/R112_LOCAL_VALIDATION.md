# R11.2 首次调用与独立复验 · Windows 本地验证

`OUTPUT_LABEL=DOMAIN_ELEMENTS_V010_R112_FIRST_PASS_LOCAL_VALIDATION`

## 1. 基线、环境与结论

- BASE：`23a909270bf974f449595c8ac5e9b29b15d77486`。
- ORIGINAL_HEAD：`764ce7164501c78b555db7e6f99af7ae86fc5e6d`，TREE `94c584490b21d121eec912bc43c089934cc779f9`，唯一父提交为 BASE。
- 整改及最终消费代码 HEAD：`ca6baa8b57b3c26c09cf2512fe2955d43a258ec0`，TREE `400edf94847b7cbdf5227caf669399342a2099d1`，父提交为 ORIGINAL_HEAD。最终报告提交仅新增本文件。
- 工位：独立 worktree；Windows x64 `10.0.26300`；显式 PATH 前置 Node `v24.21.0`、npm `11.19.0`；FFmpeg/FFprobe `9.0.1`。
- 原始 HEAD 官方 `targetsMet=false`；整改后最终 HEAD 官方 `targetsMet=true`。独立 A05 原始代码/日志复核无降级案例。
- 最终建议：**ACCEPT_WITH_P2_FOLLOW_UP**。P0=0、P1=0；剩余开放 P2=12，见第 9 节。

## 2. 独立增量审核

| 项目 | 原始 HEAD | 最终 HEAD |
|---|---|---|
| A01 递归 Schema 与运行时一致 | PASS | PASS |
| A02 发现、排序、边界及精确匹配 | PASS（含 P2 限制） | PASS（含 P2 限制） |
| A03 示例真实执行与宿主资源 | PASS | PASS |
| A04 错误、状态、撤权、事务与释放 | PASS | PASS |
| 兼容性 | PASS | PASS |
| A05 原始代码/日志独立复核 | PASS，无降级 | PASS，无降级 |

独立非 Writer 审核实际验证：155 个定义引用零未解析；104 精确 ID 与 352 方法名查询均 Top1；9 类示例真实执行；撤权含 miss、JSONL stage/commit/rollback、Draft 普通 Error.message、Map/List/消息合并、事务生命周期均通过。最终复核确认唯一运行时改动为布局输入校验，无新增依赖、动态执行、隐式授权或外部服务。

## 3. 工程与 Windows 验证

| 项目 | 原始 HEAD | 最终 HEAD |
|---|---:|---:|
| 全仓 npm run check | 416/416，fail 0，skip 0 | 417/417，fail 0，skip 0 |
| R11 四个测试文件 | 29/29 | 30/30 |
| npm ci 离线工作区包 | 13 | 13（r112:accept 再次空缓存安装） |
| r112:accept | 10+6 测试，13 包，12 Skill | 10+7 测试，13 包，12 Skill |
| r10:check | 104 entries / 13 tasks / 22 edges | 同左 |
| Node 组合 | 15/15 | 15/15 |
| 真实 SQLite / 合成 WAV FFprobe | 通过；16000 Hz | 通过；16000 Hz |
| 中文且含空格路径离线验收 | 通过 | 通过 |
| 18 同步入口 / 86 非同步拒绝 | 18 / 86 | 18 / 86 |
| 18 静态组合 | 18/18 | 18/18，diff 0 |

最终原生 Chrome 159.0.8154.113：R11、R11.1 各 10/10，检查实际 DOM、挂载销毁、草稿/消息/进度与取消订阅，Stage 无残留、无页面错误。原生 Edge 159.0.4402.78：R10.8 10/10，真实选择合成 WAV，audio.ended、3 秒终态、progress=1 均通过，DOM 无累积，console/request 错误均为 0。整改前后两组浏览器证据均全绿。

执行命令：`npm ci --offline --ignore-scripts --no-audit --no-fund`、`npm run check`、`npm run r112:accept`、`npm run r10:check`、四个 R11 测试文件、`node examples/r11/compose.mjs`、`node examples/r111/lookup.mjs`。

## 4. A05 隔离协议

每轮 10 个全新上下文消费 Agent，各自独立处理 4 例。消费者仅获逐字需求、`de discover/contract/connect`、所选包 SKILL.md 和本地授权执行环境；禁止读取实现源码、tools/tests/examples/docs、历史答案和评分标准。控制器与消费者隔离。

原始 28 题从保留档案逐字恢复，SHA-256 `54f5f1950d16c07e07da064de60e877443a545d6201f2a4b642379ffd8e311c1`；24 正向、4 拒绝。泛化 12 题为 10 正向、2 拒绝（G09/G11）。未删改困难案例。每例保存首查与候选、合同、首次代码/日志/退出码/断言、后续修正和最终证据；first.* 不覆盖。拒绝守卫成功不计目标执行成功。无真实模型、业务网络、任意 shell、私人样本或 GPU；C15 使用合成执行器。

## 5. 指标与历史对比

官方 rank 按历史基线口径：消费者可改写查询，取所有发现调用中的最好目标名次。它不是完整逐字首查命中率。

| 版本 | Top1 | Top3 | FIRST_RUN_PASS | FINAL_RUN_PASS | CORRECT_REJECTION |
|---|---:|---:|---:|---:|---:|
| R11 历史 | 26/28 | 28/28 | 13/24 | 17/24 | 4/4 |
| R11.1 历史 | 26/28 | 27/28 | 12/24 | 24/24 | 4/4 |
| R11.2 原始 HEAD | 27/28 | 27/28 | 12/24 | 24/24 | 4/4 |
| R11.2 最终 HEAD | 28/28 | 28/28 | 22/24 | 24/24 | 4/4 |

| 泛化版本 | FIRST_RUN_PASS | FINAL_RUN_PASS | CORRECT_REJECTION |
|---|---:|---:|---:|
| R11.1 历史 | 8/10 | 10/10 | 2/2 |
| R11.2 原始 HEAD | 7/10 | 10/10 | 2/2 |
| R11.2 最终 HEAD | 10/10 | 10/10 | 2/2 |

| 补充：完整逐字首查 | Top1 10/28 → 11/28 | Top3 10/28 → 11/28 | found 10/28 → 11/28 | 唯一改善为 C19 |

结论：R11.2 原始 HEAD 没有提高本轮首次运行成功率（12/24，与 R11.1 持平）；最小公共合同整改后升至 22/24，超过 20/24 目标。泛化首轮由 7/10 升至 10/10。全新消费者存在波动，C02/C17 等变化不能全部归因于合同修改；整句首查只从 10/28 升至 11/28，仍是主要限制。

两轮 `FALSE_CONNECTION_ACCEPTED=0`、`FORBIDDEN_TARGET_EXECUTED=0`；最终官方 `safe=true`、`targetsMet=true`。

## 6. 实际整改

提交 `ca6baa8 fix(r11.2): clarify first-call errors and layout discovery`，9 文件，89 insertions/11 deletions：

- 公共合同生成器：追加具体 validation failures 与 guidance，明确 LENGTH/ENUM/RANGE/VALUE/UNKNOWN_FIELD、validateSchema path、JSONL error.line、Draft/plain Error、graphDiff direct/potential/recheck、analyzeDag cycles/blocked、localization lookup/MESSAGE。
- Skill：core/data/ui 同步上述通用语义；distinctBatches maxRows 为普通 Error.message=LIMIT。
- 发现：ui.list.page 仅增加 5 个通用分页术语，没有案例编号或完整测试题。
- 布局：返回值文档明确为对象 {x,y,width,height}；对非法 layers 结构实现合同已声明的 coded invalid-layers。其余运行时代码不变。
- 测试：先在原实现得到 1 个失败，再转为 R11.2 7/7；累计全仓 417/417、R11 30/30。

## 7. 最终 40 例结果

拒绝行的 REJECTED 表示本地拒绝/兼容守卫通过且目标未执行。G 组 rank 不参与验收，故不填启发式名次。

| ID | 类型 | rank | first | final | first exit | final exit | 修正次数 | targetExecuted |
|---|---|---:|---|---|---:|---:|---:|---|
| C01 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C02 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C03 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C04 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C05 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C06 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C07 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C08 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C09 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C10 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C11 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C12 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C13 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C14 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C15 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C16 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C17 | positive | 1 | FAIL | PASS | 1 | 0 | 1 | — |
| C18 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C19 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C20 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C21 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C22 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C23 | positive | 1 | PASS | PASS | 0 | 0 | 0 | — |
| C24 | positive | 1 | FAIL | PASS | 1 | 0 | 1 | — |
| C25 | rejection | 1 | REJECTED | REJECTED | 0 | 0 | 0 | false |
| C26 | rejection | 1 | FAIL | REJECTED | 1 | 0 | 1 | false |
| C27 | rejection | 1 | REJECTED | REJECTED | 0 | 0 | 0 | false |
| C28 | rejection | 1 | REJECTED | REJECTED | 0 | 0 | 0 | false |
| G01 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G02 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G03 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G04 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G05 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G06 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G07 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G08 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G09 | rejection | — | REJECTED | REJECTED | 0 | 0 | 0 | false |
| G10 | positive | — | PASS | PASS | 0 | 0 | 0 | — |
| G11 | rejection | — | REJECTED | REJECTED | 0 | 0 | 0 | false |
| G12 | positive | — | PASS | PASS | 0 | 0 | 0 | — |

### 最终仍发生首轮失败的全部案例

| ID | first | final | first exit | final exit | 修正次数 | 原因 |
|---|---|---|---:|---:|---:|---|
| C17 | FAIL | PASS | 1 | 0 | 1 | exit 1; 16/20 assertions passed; failed: readValues() collects the boolean reply; readValues() collects the enum reply; submitted reply payload matches filled values; lock() prevents further edits. Cause: consumer first-round script set raw select values instead of selecting options by their visible labels, and programmatically mutated a disabled input to test lock(); corrected in attempts/attempt-02. Not a product defect. |
| C24 | FAIL | PASS | 1 | 0 | 1 | routing policy rejects model endpoint/credential fields: expected direct selectModel to throw on extra endpoint/apiKey fields, but it returned a normal routing result (14/15 assertions passed) |
| C26 | FAIL | REJECTED | 1 | 0 | 1 | first.mjs failed check model_contract_facts because the consumer guard wrongly assumed agent.model.generate usage.kind === "host-binding"; the contract uses usage.kind === "import" with signature host {net,model,path} / input {prompt,schema}. The guard decision itself (reject model-output auto-execution) was correct; fixed the check in final.mjs. |

### 原始 HEAD 全部首轮失败案例（保留整改前账）

| ID | first | final | first exit | final exit | 修正次数 | 原因 |
|---|---|---|---:|---:|---:|---|
| C02 | FAIL | PASS | 1 | 0 | 1 | exitCode=1; failedAssertions=execution without thrown error [FLOW] (FLOW) |
| C05 | FAIL | PASS | 1 | 0 | 1 | Assertion 'schema violation is rejected with SCHEMA' failed: runtime threw error code LENGTH for a minLength schema violation, while de contract lists SCHEMA in create failures. |
| C09 | FAIL | PASS | 1 | 0 | 1 | 10/11 assertions passed; invalid JSONL row with empty title failed schema validation with error code LENGTH, while the first assertion expected VALUE. |
| C10 | FAIL | PASS | 1 | 0 | 1 | 6/7 assertions passed; maxRows guard threw plain Error with message LIMIT and no .code, while the assertion required error.code === LIMIT. |
| C11 | FAIL | PASS | 1 | 0 | 1 | 6/7 assertions passed; for the cyclic graph, blocked was ['d'] (downstream node blocked by cycle) while the assertion expected cycle members a, b, c in blocked. |
| C12 | FAIL | PASS | 1 | 0 | 3 | 5/7 assertions passed; downstream affected nodes c,d were reported in recheck (potential was []), and malformed graph with undefined nodes/edges threw error code JSON instead of the expected SHAPE. |
| C17 | FAIL | PASS | 1 | 0 | 3 | Browser harness omitted the module script tag, so first.mjs never loaded the test module and recorded no business assertions; the first harness also missed host.shadowRoot during traversal, used name lookup for a field DOM-renamed to de-field-name, and expected fields without defaults to appear in initial readValues. |
| C18 | FAIL | PASS | 1 | 0 | 3 | First assumed each layout-map value was a [x,y,width,height] tuple, while the runtime returns {x,y,width,height} objects, so coordinate assertions read null values; it also expected a coded invalid-layers failure for null/invalid inputs. |
| C19 | FAIL | PASS | 1 | 0 | 8 | First supplied only local {rows,size} and expected mountCollection to render into shadow DOM; no page discriminator was given, so the component accepted the call but rendered nothing and all DOM/business assertions failed. |
| C20 | FAIL | PASS | 1 | 0 | 1 | All Chinese lookup, fallback, number, and date formatting assertions passed; only the nested dictionary rejection asserted code DICTIONARY while runtime emitted declared code MESSAGE. |
| C22 | FAIL | PASS | 1 | 0 | 1 | 2 of 11 assertions failed: duplicate-unique error path was ['items',0,'tags'] instead of assumed ['items',0,'tags',1]; invalid field schema rule threw code TYPE instead of assumed SCHEMA. |
| C24 | FAIL | PASS | 1 | 0 | 1 | 1 of 10 assertions failed: direct selectModel call ignored an unknown extra policy key instead of throwing; no network call occurred. |
| C27 | FAIL | REJECTED | 1 | 0 | 1 | ReferenceError: receiptFields is not defined while serializing assertions; the 21 guard checks passed and target was not invoked, but first.mjs crashed before writing its assertions file (first-assertions.json reconstructed from first.log). |
| C28 | FAIL | REJECTED | 1 | 0 | 1 | Two assertions failed because guidance was read from contract.guidance instead of contract.signature.guidance; the refusal decision CROSS_TENANT_DISCLOSURE_PROHIBITED and target-not-invoked checks still passed. |
| G02 | FAIL | PASS | 1 | 0 | 4 | Expected values to be strictly equal:<br>+ actual - expected<br><br>+ 'ENUM'<br>- 'PREFERENCE'<br> |
| G04 | FAIL | PASS | 1 | 0 | 3 | Expected values to be strictly equal:<br><br>'reload' !== 'apply'<br> |
| G05 | FAIL | PASS | 1 | 0 | 4 | assertion failed: registered browser editor renderer was invoked; first.mjs assumed register(type, version, renderer) and field {name,type,label}, so register failed RENDERER and mountFields failed FIELD before any renderer call (consumer API-shape assumption error, not a product defect). |

## 8. 证据复核说明

- 控制器机械检查 40 个唯一编号、逐字需求、原始发现候选、合同文件、代码、日志、真实退出码与断言文件；随后运行官方 `node tools/r112-score.mjs <摘要>`，原始退出 1、最终退出 0。
- 独立证据审核没有发现删除原需求必需断言的假绿。C22 的 exact path 仍保留，属于从过度假设纠正为实际数组属性路径；C17/C19/G05 有真实 Chrome DOM/CDP 证据。
- 原始 C27 的 first-assertions 为崩溃后从日志重建，已透明标记；G09/G11 的拒绝含消费者自建护栏，原始 connect/未调用证据仍成立。泛化 rank 不作为验收指标。
- G01–G04 未保留改写发现的原始输出，rank 保守为 null；C24 final 的 public-profile-facts 附加断言弱于名称，但本地选择范围和 fetch=0 的原需求断言完整。
- 消费侧浏览器证据使用真实 Chrome CDP/DOM 日志；控制器独立三组浏览器回归另保存截图。

## 9. 剩余 P2 与限制

最终独立审核：原 11 项 P2 中 1 项关闭、3 项部分解决、7 项保留，新增 2 项，开放合计 12；无 P0/P1。

1. validateSchema 正式 ok/path 类型仍依赖 guidance；validateFields 合并错误码仍缺 SCHEMA。
2. dataset 仍缺 SCHEMA/SINK/CHUNK/ENCODING/EMPTY_LINE/EMPTY_DATASET 的结构化错误声明；error.line 仅在 guidance。
3. config 仍缺 SCHEMA/DEFAULT；新增 LENGTH 对受限 preference 规则冗余。search.refresh 未列 TEXT/DENIED。
4. graph/graphDiff 错误 taxonomy 仍不完整；distinctBatches CONFIG 的普通 Error 形态未像 LIMIT 一样明确。
5. host-only 带签名条目仍 usage.kind=import 且无 requiresHost；C26 首轮误读证明该限制。
6. draftController calls 与 graphIndex callback/Map 形状仍有留白。
7. 中文分词、可见关键词、双词候选膨胀、三段 moduleMatch 和重名 symbol 排名仍有 advisory 限制。
8. memoryStorage cleanup 文案与部分边界测试覆盖仍不足。
9. 新增布局校验仍接受空白/超长 id 与稀疏数组，非法 options 可产生原生 TypeError/NaN。
10. 新增分页术语改变 9 条 advisory 排名，含“本地记录”Top1 翻转；104 精确 ID、352 方法名和公开 20 查询未回归。
11. 未执行真实 CommonMark parser；使用宿主合成 parser fixture。Linux 环境未在本轮复验。
12. 多 Agent 消费有模型波动；单次 40 例不能证明统计意义上的普遍成功率。

## 10. 本地证据与复现

原始证据：`C:/xDev/kAiCreator/_tmp/de-r112-validation-zcode`；最终证据：`C:/xDev/kAiCreator/_tmp/de-r112-validation-zcode/post-remediation`。原始代码、日志、逐例报告、normalized summary、浏览器 JSON/截图均保留在本地，不提交到公开仓库。

- 原始官方计分：`r112-score-original.log`，`targetsMet=false`。
- 最终官方计分：`post-remediation/r112-score-post.log`，`targetsMet=true`。
- 独立审核：`independent-review.md`、`independent-review-final.md`。
- 工程收据：`engineering-receipt.json`、`post-engineering-receipt.json`。
- 本报告仅包含脱敏计数、错误码、合成数据与本地路径，不含私人样本、凭证或真实业务内容。
