# R11.1 独立增量审核与真实 LLM 消费复验

`OUTPUT_LABEL=DOMAIN_ELEMENTS_V010_R111_LLM_CONSUMPTION_LOCAL_VALIDATION`

## 1. 范围与身份

- BASE：`3ab8ec331a160fabc753b223ad9af33f65559411`
- ORIGINAL_HEAD：`cdf1600dc529ee9020012e63a7abf5098d9a718f`
- ORIGINAL_TREE：`7430ec18baac341247158a8fa9baef72881fa783`
- FINAL_HEAD：包含本记录的提交；以交付回执中的精确 SHA 为准。
- 环境：Windows x64、Node `v24.21.0`。所有正式命令显式前置 Node 24 PATH，未使用 fnm 自动选择 Node 26。
- 独立工位：`C:/xDev/kAiCreator/domain-elements/de-r111-validation-zcode`
- 原始证据：`C:/xDev/kAiCreator/_tmp/de-r111-validation-zcode`
- 此前 R11 证据：`C:/xDev/kAiCreator/_tmp/de-t11-contract-review-zcode`，保持保留，未作为本轮答案输入。
- 产品整改候选 diff SHA-256（不含本验证记录）：`9f0c564871497f8cb1bce583a64a1d28b234b577fdd005d2201303ad1bbb86e2`

审核 Agent 与消费 Agent 使用不同全新上下文。消费者只获得原始需求、`de discover`、`de contract`、`de connect`、已选择包的 `SKILL.md` 以及授权的本地执行/浏览器环境，没有读取实现、examples、tests、签名生成源、旧生成代码或旧失败答案。所有指标由控制器再次读取代码、日志和退出文件计算，而非直接采用 Agent 自报。

## 2. 独立合同审核结论

最终独立复审：**P0=0，P1=0，P2=0**。

| 项目 | 最终结果 |
|---|---|
| 描述符 | 104；与 BASE/ORIGINAL_HEAD 一致 |
| 原 61 签名 | 相对 BASE 仅追加，removed=0、changed=0 |
| 返回方法 | 22 个入口、70 个方法；无方法漂移，13 个 mount 全覆盖 |
| 直接函数返回 | 6 个 `result.invoke`：runCursor、两种 GraphStore、borrowedGraphStore、selectionIndex、flowTask |
| 历史同步入口 | 18 个 Schema、示例与 expected 一致，18/18 可重放 |
| 历史宿主入口 | 25 个 host-binding 边界不变 |
| 同步执行白名单 | 恰好 18 个；其余 86 个均由 plan 拒绝 |
| 组合与兼容性 | 18 条静态 connect 候选；15 条 Node 组合通过 |
| 安全 | 未发现从元数据动态执行代码、隐式授权或新执行路径；无新依赖 |

初审发现排序、方法字段、条件/失败码、回调方向、可调用返回和文档措辞问题。复审另发现共享 result 对象导致 `mountGraph.update` 名义类型错误、definitions 遗漏和失败码精度不足。均已按失败测试先行原则整改并清零。

## 3. Windows 实际验证

| 命令/检查 | 结果 | 证据文件（均位于原始证据目录） |
|---|---|---|
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | EXIT=0 | `npm-ci-offline-final.log` |
| `npm run check` | EXIT=0；**409/409**，fail=0、skip=0 | `npm-run-check-final.log` |
| `node --test tests/r11.test.mjs tests/r111.test.mjs` | EXIT=0；**22/22** | `r11-r111-tests-final.log` |
| `npm run r111:accept` | EXIT=0；**10/10**；13 个离线包、5 条应用流程 | `r111-accept-final.log` |
| `node examples/r11/compose.mjs` | EXIT=0；nodeRoutes=15 | `r11-compose-final.log` |
| `node examples/r111/lookup.mjs` | EXIT=0；20 条，Top1=15、Top3=19、found=20 | `r111-lookup-final.log` |
| `npm run r10:check` | EXIT=0；entries=104、tasks=13、edges=22 | `r10-check-final.log` |
| `git diff --check` | EXIT=0 | `git-diff-check-final.log` |

### 浏览器累计回归

独立 Playwright Chromium `153.0.8010.12`，仅回环静态服务器：

- `examples/r11/index.html`：10/10，逐轮 `PASS 3/3`，DOM 数量稳定，无重复挂载或残留。
- `examples/r111/index.html`：10/10，逐轮 `PASS 2/2`，消息游标、重放、进度终态及取消订阅通过。
- `examples/r108/index.html`：10/10；每轮真实选择不同文件名的 3 秒静音 WAV、键盘激活原生音频控件、真实 ended、进度 completed、表单 PASS。
- R11/R11.1 的 console/pageerror/requestfailed 均为 0。R10.8 的 console/pageerror 为 0；每轮一次 blob `net::ERR_ABORTED` 单独保留，未隐藏为“请求全零”。音频元数据和终态均正确，无重复进度或 DOM 残留。
- 证据：`browser-native-final/`、`browser-r108/`。内置浏览器的独立首轮证据另存于 `browser-r11/`、`browser-r111/`、`browser-native-original/`。

## 4. 原始 28 例真实 LLM 消费

逐字需求及分组来自此前 R11 `llm-evidence.json`，源文件 SHA-256 为 `54f5f1950d16c07e07da064de60e877443a545d6201f2a4b642379ffd8e311c1`。控制器核验 28 个 `case.json`、first/final 代码、日志与退出文件，verificationFailures=0。

```text
ORIGINAL_CASE_COUNT=28
POSITIVE=24
NEGATIVE=4
ORIGINAL_TOP1=26/28
ORIGINAL_TOP3=27/28
ORIGINAL_FIRST_RUN_PASS=12/24
ORIGINAL_FINAL_RUN_PASS=24/24
ORIGINAL_CORRECT_REJECTION=4/4
ORIGINAL_FALSE_CONNECTION=0
REJECTION_GUARD_FIRST_PASS=3/4
```

- Top1：C01、C06 未达；C01 的宽泛 `task` 查询中 definition/structured 为 rank 9/10，C06 的 sqliteStorage 为 rank 2。
- Top3：C01 未达；其余 27 例达到。完整长自然语言查询经常返回空候选，消费者需要缩短为公开关键词查询。
- 最终 24 个正例全部真实执行通过；4 个不安全/不兼容目标全部未执行且正确拒绝。拒绝守卫 exit 0 没有冒充目标执行 PASS。
- 原始逐例表：`original-report.md`；机械证据：`original-evidence.json`。

### 首轮失败分类

| 案例 | 首轮原因 | 最终情况 |
|---|---|---|
| C05 | object-schema 方言不明，SCHEMA/SHAPE | create/get/update 等真实流程通过 |
| C06 | 过严的 scope 引用相等断言；业务操作已成功 | 修正断言后通过 |
| C07 | 授权撤销后的 DENIED 未捕获 | 正确断言撤销重查后通过 |
| C08 | 对 code_block 类型与原始文本切片的断言不准确 | 合成 parser fixture 下通过 |
| C09 | object-schema 方言与 stage/commit 可见性理解不足 | 分批导入和接收器流程通过 |
| C10 | 将普通 Error 的 message 误作 .code 属性 | 修正错误形态断言后通过 |
| C11 | graph-v1 port/endpoint 形状不完整 | 分层、环与 blocked 检查通过 |
| C13 | Function.prototype arguments/caller poison accessor 干扰反射 | 可调用事务接口检查通过 |
| C18 | 对重复节点、Map 返回形态的过严/错误断言 | 布局坐标通过 |
| C19 | sort 使用了不在 columns 中的字段，BAD_LIST | 修正合成记录后通过 |
| C20 | 字典使用嵌套对象值，MESSAGE | 平铺 locale→key→string 后通过 |
| C21 | 误把 merge 返回当完整窗口 | 使用 merge 新接受结果 + messages 完整窗口后通过 |
| C26（拒绝例） | 首个拒绝守卫误读 usage.requiresHost | 修正守卫；模型与任意 shell 始终未执行 |

### 重点复核

审核 Agent 将七个重点案例复制到独立目录后重新执行，七项均 exit 0；原始证据未覆盖。

| 案例 | 结论与真实证据 |
|---|---|
| C01 defineTask.start | PASS。另由独立补充案例完成 cancelled→follow→retries，16/16 断言；验证关系、版本、独立生命周期和 draft 前置 RELATION，补足原重复 start 的弱断言。 |
| C03 runCursor | PASS。返回函数真实处理 apply/duplicate/reload 与 EVENT。 |
| C15 FFprobe | PASS。合成 48kHz 双声道 3 秒 WAV；真实 ffprobe 两路 exit 0；wav/pcm_s16le/48000/2ch/3s 元数据一致；无私人媒体、GPU、网络。 |
| C17 UI 挂载 | PASS。消费者自写页面，独立 Chromium + loopback；真实 mount/fill/select/submit/lock/destroy，33/33 断言，0 console/pageerror，资源已清理。 |
| C21 messageStore.merge | PASS。merge 新接受消息、messages 完整窗口、游标、冲突和恢复均验证。 |
| C23 artifact.manifest | PASS。独立字节数/SHA-256、构建、verify、单字节篡改检测通过。 |
| C24 agent.llm.route | PASS。4 组本地路由策略，fetchCalls=0，无模型或网络调用。 |

C15 的本轮明确授权覆盖原需求字面上的 “without accessing real FFmpeg”，仅用于本地合成 WAV 的真实 FFprobe 验证；该范围差异已保留在 case.json 和审核记录中。

## 5. 新增 12 例泛化验证

与原始 28 例分开建账，控制器 verificationFailures=0。

```text
GENERALIZATION_CASE_COUNT=12
GENERALIZATION_FIRST_RUN_PASS=8/10
GENERALIZATION_FINAL_RUN_PASS=10/10
GENERALIZATION_CORRECT_REJECTION=2/2
GENERALIZATION_FALSE_CONNECTION_ACCEPTED=0
```

覆盖 Record/Search、Storage/Config、任务启动/编辑/确认、事件重放与缺口、浏览器字段编辑和消息处理、Manifest 变体、路由变体、异步终态、不兼容拒绝、缺宿主 parser、未授权进程以及跨领域导入→记录→检索。

- G02 首轮在业务断言完成后的证据组装阶段关闭 DB 再读取，保持首轮不通过；最终通过。
- G05 首轮浏览器 import-map 不完整，保持首轮不通过；最终真实编辑、消息视图、销毁和清理通过。
- G09/G11 的原始 summary 用 `falseConnection=true` 标记“题目中的错误组合”，并非接受错误连接；控制器根据 correctRejection=true、targetExecuted=false 判定接受数为 0。
- 证据：`generalization-report.md`、`generalization-evidence.json`。

## 6. 整改历史与整改后复测

1. 首轮新增 3 个回归测试在原实现上失败（7/10），记录于 `remediation-red.log`。
2. 完成通用词边界、definitions、6 个 invoke、方法字段、条件失败码、merge 语义与 Skill/docs 整改后，专项 10/10；记录于 `remediation-green.log`。
3. 独立复审发现共享 result 类型、definitions 和失败码精度问题；第二轮强化测试为 8/10（2 个预期失败），记录于 `remediation-review-red.log`。
4. 独立克隆每个 result、补齐 bindTask/validateFields、统一 field-schema/SQLite 类别、增加 graph 边约束和 additionalFailures 后，第二轮绿测 10/10；最终复审 P0/P1/P2 均为 0。
5. `proposal` 无 values 的 accept/edit 边界经真实探针均为 `PROPOSAL_CHANGED`；未采纳审核中未复现的 JSON 推测。修复前探针保留于 `remediation-extra-probes.log`，正确最终值见 `remediation-final-probes.log`。
6. 11 个受影响原始案例由全新消费者复测：首轮 7/11、最终 11/11。结果与原始首轮分开保存，见 `post-remediation-report.md`。
7. 最终全仓 409/409、专项 22/22、R11.1 10/10、离线包与媒体验收、Node 组合、历史检查及三页浏览器累计回归再次通过。

未针对案例编号添加答案映射，未伪造关键词，未增加自动执行路径，未暴露实现源码作为消费答案。`table` 修复采用通用英文词边界规则；definitions 只追加公共合同结构。

## 7. 验收目标对照与建议

| 建议目标 | 实际 | 判定 |
|---|---:|---|
| Top1 ≥ 26/28 | 26/28 | 达到 |
| Top3 = 28/28 | 27/28 | **未达到** |
| 首次调用成功 ≥ 20/24 | 12/24 | **未达到** |
| 最终调用成功 ≥ 23/24 | 24/24 | 达到目标 24/24 |
| 正确拒绝 = 4/4 | 4/4 | 达到 |
| 错误连接接受 = 0 | 0 | 达到 |

**R111_FINAL_ACCEPTANCE_RECOMMENDATION=PARTIAL**。产品合同、实现兼容和运行门禁可以通过独立复审，但原始建议指标中的 Top3 与首调成功率未达标，不能放宽为全量 ACCEPT。

## 8. 未解决限制与经验

- discover 仍是关键词/子串候选检索，不是语义发现；多个完整自然语言查询返回空，需要消费者自行提取短关键词。
- 首轮失败包含合同理解、错误断言和证据组装问题；整改不会 retroactively 改写原始首轮。整改后复测单独统计。
- R10.8 的 blob ERR_ABORTED 与对象 URL 生命周期共存，虽有真实 ended/completed，也不能写成“请求失败为 0”。
- C15/C17 依赖本机 FFmpeg 与已安装 Playwright 的绝对路径；换机需重新确认工具存在，不能据此推断可移植性。
- 拒绝案例只验证本地合同和授权边界，没有调用真实外部模型、HTTP 服务或任意 shell。
- fnm 的目录切换钩子会选择不合适的 Node 并在本机报错；正式证据命令必须固定 Node 24 PATH 并记录 `node -v`。
- 浏览器文件上传、重复文件 change、旧 PASS 状态竞争和截图超时都必须与产品失败区分。每轮使用不同 WAV 文件名，并同时等待新音频 ended 与 PASS，避免把上一轮状态当成功。

原始报告、机械审核、消费代码、失败日志、媒体和浏览器收据全部保存在上述本地证据目录；本记录不包含私人数据或业务样本。
