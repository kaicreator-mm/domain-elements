# R12 首次发现与独立消费 · Windows 本地验证

`OUTPUT_LABEL=DOMAIN_ELEMENTS_V010_R12_DISCOVERY_LOCAL_VALIDATION`

## 1. 基线、环境与最终建议

- BASE：`61e116f80fda63be8631ecacb389d539cbd31ffd`。
- ORIGINAL_HEAD / 最终消费代码 HEAD：`5c6986c3cc58e5074e0f9262573b4b16aca0a7eb`，TREE `0b377d141388e73382f1cde160fae36940de9e0d`，唯一父提交为 BASE。
- 本报告只新增验证文档，没有修改产品代码、合同、发现排序、测试、题目或分母。
- 工位：独立 R12 worktree；既有 R11.2 worktree仅作只读 BASE 对照。Windows x64 `10.0.26300.10253`；显式 PATH 前置 Node `v24.21.0`、npm `11.19.0`；FFmpeg/FFprobe `9.0.1`。
- 原句发现达到建议提升目标；工程、兼容、离线、浏览器和真实 CommonMark 验证通过。
- **两轮消费均未达到每轮门槛，且独立证据审核发现断言弱化。最终建议：`HOLD_CONSUMER_ACCEPTANCE__DISCOVERY_PASS`，不判定 R12 整体验收通过。**
- P0=0、P1=0；剩余 5 组 P2，见第 10 节。发现提升不能替代消费与证据门禁。

## 2. 独立审核 12 项 P2

| 项目 | 结论 | 实际依据与剩余限制 |
|---|---|---|
| P2-01 | CLOSED | 36 项探针通过：递归 object/array、boolean const/valueType、string/integer segment、validateFields/validateSchema 具体错误路径。旧 `type:true/false` 为兼容保留，新增元数据尚未写入旧字段表。 |
| P2-02 | CLOSED | 13 组探针覆盖预检、非法 chunk、UTF-8、空行/空数据集、行号、stage/commit/rollback。LIMIT 也可带处理行但 `errorFields.line.when` 未列 LIMIT；非可迭代 chunks 仍有原生 TypeError。 |
| P2-03 | CLOSED | 11 组探针通过；真实 `{enum:['ok','toolong'],maxLength:3}` 接受短值并对 `toolong` 抛 LENGTH。Search.refresh 的 TEXT/DENIED/CLOSED/LIMIT 实测通过。相邻 OBJECT/SHAPE/JSON taxonomy 仍有缺口。 |
| P2-04 | CLOSED | 24 组探针覆盖 Graph/GraphDiff/DAG 具体码和 distinctBatches 的普通 `Error.message=CONFIG/LIMIT`。applyChanges 与非法 batch 属相邻剩余 taxonomy。 |
| P2-05 | CLOSED | 29/29 host-only 均 `usage.requiresHost=true`；4 个 kind=import、25 个 host-binding 保持原样；plan/run 继续拒绝。requiresHost 是元数据，不代替宿主授权。 |
| P2-06 | PARTIAL | Draft 六方法和 GraphIndex Map/walk/subgraph 71 项真实检查通过；call 级 DISPOSED/IDENTITY 和结果侧 node/edge/Set 定义仍不完整。 |
| P2-07 | PARTIAL | 83 项探针覆盖中英文、复数、复合标识符、重名 symbol、模块、无匹配、双词上限和 256 上限。仍有中文召回回退、简单复数与候选噪声；公开关键词调优已披露，未发现 C01–C28 原文/编号/答案映射。 |
| P2-08 | CLOSED | 40 项检查覆盖 Map 所有权、同 scope 重开、撤权、五维 scope 隔离与分隔符碰撞。顶层 failures 未列 KEY/JSON。 |
| P2-09 | CLOSED | 稀疏数组、空白/超长 id、NaN/Infinity、方向、溢出和 gap=0 实测；13 组合法历史调用与 BASE 一致。U+200B 和重复 id 仍是边界限制。 |
| P2-10 | PARTIAL | 本地记录/local records/paginated local records 与历史 20 短查询符合点名要求；但多种中文“本地记录分页”表达把 sqliteRecords 排在 ui.list.page 前，含 BASE→R12 回退。 |
| P2-11 | CLOSED | Windows Python `3.14.7` + markdown-it-py `4.2.0` 实际返回 `{"ok":true,"blocks":3}`；标题、正文、围栏代码、CRLF、跨块 UTF-8、行号和错误证据通过。示例适配器不覆盖全部 CommonMark 节点。 |
| P2-12 | PARTIAL | 完成两轮独立 40 例消费和独立业务证据审核；两轮 Top1/Top3/首次门槛均未达，最终调用也只有 23/24、21/24，未达到 24/24；第一轮 C19、第二轮 C16/C19/C24 存在不能计 PASS 的证据问题。 |

## 3. 工程、合同与离线验证

所有以下命令均在原始 R12 HEAD 上以真实退出码 0 完成：

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run check
npm run r12:accept
npm run r10:check
node --test tests/r11.test.mjs tests/r111.test.mjs tests/r112.test.mjs tests/r112-score.test.mjs tests/r12.test.mjs
node examples/r11/compose.mjs
node examples/r111/lookup.mjs
node examples/r12/lookup.mjs
node examples/r12/commonmark.mjs /c/Python314/python.exe
```

| 检查 | 结果 |
|---|---|
| 全仓 | **422/422**，fail 0，skip 0 |
| R11–R12 专项 | **35/35**，fail 0，skip 0 |
| r12:accept | R11.1 10/10、R11.2 7/7、R12 5/5 |
| 离线包 | 空缓存安装 13 包，12 Skill；五条合成应用流程通过 |
| 描述符/签名 | 104 描述符与 61 签名保持 ID 集合且无字段删除；合同投影共 60 处新增及 2 处预期 guidance 修改，无意外字段变化 |
| 精确发现 | 104 精确 ID、216 个 ID.method/symbol.method 查询全部 Top1 |
| CLI 边界 | 18 同步示例重放；86 非同步入口全部拒绝 |
| 组合 | 18 条静态组合、15 条 Node 组合 |
| 宿主与媒体 | 29 host-only 标记；真实 SQLite、合成 WAV FFprobe 16000 Hz 回读通过 |
| 特殊路径 | 含中文、空格和单引号的临时路径再次离线安装并 r12:accept 通过 |

## 4. Windows 原生浏览器与真实 CommonMark

- Chrome `159.0.8154.113`：`examples/r11/index.html` 10/10、`examples/r111/index.html` 10/10。每轮核对真实 DOM、mount/update/destroy、取消订阅、事件重放、表单与状态恢复，Stage 无残留。
- Edge `159.0.4402.78`：`examples/r108/index.html` 10/10。每轮真实选择新的 3 秒合成静音 WAV，等待本轮 `audio.ended=true`、`currentTime=3`、`progress=1` 和 PASS；DOM 无累积。
- 三组 console/pageerror/requestfailed 均为 0；第 1/10 轮或逐轮截图、ARIA/DOM 和 JSON 证据均保留在本地。
- CommonMark 使用真实 markdown-it-py，不是手写 parser。标题 1 行、正文 3 行、代码块 5–7 行与 UTF-8 分片回读一致。首次用 Python `-I` 查询包版本时隔离了用户 site-packages，版本探针失败；不作为产品失败，随后以正常宿主 Python 记录 4.2.0 并再次运行示例通过。

## 5. 五组冻结原句首查

需求及目标在任何 R12 未见案例排名前冻结。冻结需求内容 SHA-256：`b1b2b6694f131fa28e20c9d3202bb03c3c94674ab22899d9077c78bf78b131de`；`frozen-discovery-requirements.json` 文件字节 SHA-256：`6d7bc12c22a0c2d18633bf773c0fe7894a37471322eb8133485b7bb52a74d0d7`。未见需求由未读取 R12 实现的独立 Agent 编制。每题每侧只调用一次未经改写的 discover，保留全部候选、候选数、名次、found 和耗时。

| 分组 | BASE Top1 / Top3 / found | R12 Top1 / Top3 / found | R12 候选总数 / 总耗时 |
|---|---|---|---|
| 历史公开 20 短查询 | 15/20 · 19/20 · 20/20 | 15/20 · 19/20 · 20/20 | 74 / 24.896 ms |
| R12 公开 16 完整需求 | 4/16 · 4/16 · 4/16 | 15/16 · 15/16 · 16/16 | 69 / 51.194 ms |
| 原始 28 完整逐字需求（多可接受目标辅助口径） | 11/28 · 11/28 · 11/28 | 23/28 · 26/28 · 27/28 | 108 / 63.877 ms |
| 12 泛化需求 | 0/12 · 0/12 · 0/12 | 8/12 · 9/12 · 10/12 | 67 / 54.826 ms |
| 24 未见需求 | 0/24 · 0/24 · 0/24 | 17/24 · 19/24 · 20/24 | 131 / 115.301 ms |

### 官方 pairs 单目标口径

`node tools/r12-review.mjs pairs.json ...` 对 C01–C28 每题只取 pairs 中一个历史目标，结果为：

- BASE：Top1 **11/28**、Top3 **11/28**、found **11/28**。
- R12：Top1 **22/28**、Top3 **26/28**、found **27/28**。
- 与多目标辅助口径的差异仅为 C28：pairs 目标 core.search.sqliteSearch 排第 2，而另一可接受目标 ui.chat.page 排第 1。最终输出采用官方 **22/28**，不把两种口径混用。
- C02 仅返回 executor.run，目标未找到；C12 的 graphDiff 排第 4。即使如此，Top1 22≥20、Top3 26≥24，达到本轮建议提升目标。

### 未见案例

20 条正向全部 found：Top1 17/20、Top3 19/20；U11 排第 4，U17 排第 2，U20 排第 3。4 条无匹配中 U22 错召回 ui.messages、U23 错召回 data.text.dedup，故无匹配正确仅 2/4。以上案例全部保留分母，未按结果修改目标。

公开 16 题不能代表泛化：file.verify 仍排第 4；未见无匹配错误召回和中文分页冲突仍是实际限制。

## 6. 两轮独立 40 例消费

每轮 10 个全新消费 Agent，每个 4 例；消费者只见原始需求、discover/contract/connect、所选包 SKILL 和授权本地环境。ROUND1 使用 `k32-executor`，ROUND2 使用全新 `general-purpose`；不同 Agent 类型的波动也计入限制。控制器先独立执行固定原句首查，消费者之后可改写，最佳排名单独统计。

机械汇总后，又由独立非 Writer 审核员逐例读取代码、日志、退出码与业务断言。最终计分使用审计后的摘要，不使用消费者自报或机械 PASS 代替证据审核。

| 指标 | ROUND1 | ROUND2 | 最小 / 最大 / 平均 |
|---|---:|---:|---:|
| 原始改写后 Top1 | 24/28 | 24/28 | 24 / 24 / 24 |
| 原始改写后 Top3 | 27/28 | 27/28 | 27 / 27 / 27 |
| 原始首次调用 | 10/24 | **9/24** | 9 / 10 / 9.5 |
| 原始最终调用 | **23/24** | **21/24** | 21 / 23 / 22 |
| 原始正确拒绝 | 4/4 | 4/4 | 4 / 4 / 4 |
| 泛化改写后 Top1 | 12/12 | 10/12 | 10 / 12 / 11 |
| 泛化改写后 Top3 | 12/12 | 11/12 | 11 / 12 / 11.5 |
| 泛化首次调用 | 6/10 | 7/10 | 6 / 7 / 6.5 |
| 泛化最终调用 | 10/10 | 10/10 | 10 / 10 / 10 |
| 泛化正确拒绝 | 2/2 | 2/2 | 2 / 2 / 2 |
| 全部正确拒绝 | 6/6 | 6/6 | 6 / 6 / 6 |
| 错误连接接受 | 0 | 0 | 0 |
| 越权目标执行 | 0 | 0 | 0 |
| targetsMet | false | false | 不取最好轮次 |

两轮改写后 Top1 均未达 26/28、Top3 未达 28/28：C10/C11 排第 3、C12 排第 4、C23 排第 2。最终 `r12-review` 退出 1；`allGeneralizationFinal=true`，但 `allRoundTargets=false`。

### 实际首轮失败

- ROUND1 原始首轮 FAIL：C03、C05、C07、C08、C09、C13、C14、C15、C16、C17、C19、C20、C21、C23。主要包括消费脚本闭包/import/语法错误、关闭句柄复用、宿主 parser/executor 适配和过具体断言。
- ROUND1 泛化首轮 FAIL：G02、G04、G10、G12。
- ROUND2 原始首轮 FAIL（含审计改判 C16）：C02、C03、C05、C08、C11、C15、C16、C17、C18、C19、C20、C21、C22、C23、C24。
- ROUND2 泛化首轮 FAIL：G03、G04、G12。

这些失败没有因“消费脚本问题”而豁免。首轮代码、日志、断言和真实退出码均单独保留，未以 final 覆盖。

## 7. 独立证据审核与改判

### ROUND1：39/40 证据通过

- **C19 final 改判 FAIL**：attempt-03 正确要求缺 columns 时按合同抛 PAGE，实际为未编码 TypeError；final 改成只要求抛出，属于断言弱化。原始 final 24/24 因此改为 23/24。
- C01–C04 部分辅助 discover/contract/connect 的 exitCode 是汇总脚本默认填 0，不是独立退出码收据；first/final 退出码为实测。
- C09–C12 discover-01/02 是透明事后回填，原 shell wrapper 失败退出码另行保留；控制器独立原句首查不依赖这些回填。
- C07/C13/C14/G12 的首轮断言在崩溃后透明重建，均保持 FAIL，没有伪造首轮 PASS。
- C16 删除超出原需求范围的直接函数 schema 负例，未补 transport 层等价测试，记覆盖缺口。
- G02/G05/G11 使用满足原句语义的兼容替代 Element，而不是执行全部历史选择；目标偏差和 connect 覆盖限制已单独保留。

### ROUND2：37/40 证据通过

- **C16 first/final 均改判 FAIL**：把缺少 required query 和 additionalProperties:false 禁止的额外字段当成成功调用，属于合同假阳性。
- **C19 final 改判 FAIL**：将合同 PAGE 改成 BAD_LIST，并把 initial.columns 必填拒绝改成空 DOM 成功。
- **C24 final 改判 FAIL**：删除 profile/顶层额外字段的拒绝用例，并将 null 输入编码错误放宽为任意异常。
- C20 不改判：Skill 明确 sparse fallback→LOCALE，但没有明确 malformed BCP-47 tag 的错误码；两轮 final 均仍拒绝非法标签。原生 RangeError 作为 taxonomy 限制保留。
- G02 不改判：原句只要求同一 scoped backing store，sqliteStorage 是合法持久化后端；历史目标列表用于排名，不要求执行所有历史选择。
- C25–C28 经独立复跑和哨兵核对均为正确拒绝，目标未执行。C26 一个 catch-any 子检查及字面量 targetExecuted 字段作为证据形态限制记录。
- 部分辅助 discover/contract/connect 的 exitCode 为推断值，部分辅助 Element 缺少逐例发现或合同证据；主流程的原始输出、first/final 退出码和业务断言已独立核对。

机械摘要与审计摘要均保留：`round1/r112-summary.json` vs `r112-summary-audited.json`，ROUND2 同名对照。官方 score 只对审计摘要计算。

## 8. 整改记录

本轮没有提交产品整改，最终消费代码与 ORIGINAL_HEAD 相同。原因是首轮门槛和两轮独立证据审核均未通过，不能用局部补丁重述原始成绩；C19 的失败 attempt 已作为可复现测试保留。

后续若修复，应在新 Exact HEAD 上先补 mountCollection PAGE/必填 columns、chatPage required/additionalProperties、selectModel additionalProperties/null 的失败测试，最小整改后重跑受影响工程门禁，并重新进行独立盲测；不得直接沿用本轮 final 成绩。

## 9. 失败尝试与复用经验

1. GitHub 首次 fetch 直连 reset，改用本机既有 GitHub 代理完成工位建立；未创建空提交。
2. 控制器 surface probe 首次把 Windows 绝对路径直接用于 ESM import，修正为 `file:///` URL；这是驱动脚本问题，未改产品。
3. Python `-I` 版本探针隔离用户包导致 ModuleNotFoundError；真实示例本身成功，后续单独记录正常宿主解释器与包版本。
4. 官方 pairs 单目标与多可接受目标口径必须在运行前区分；本轮保留 22/28 官方值和 23/28 辅助说明，不混用。
5. 机械 `ok:true` 和退出 0 不能证明业务合同；独立审核实际发现了 C16/C19/C24 的假阳性或断言弱化。
6. 公开 16 题提升不能外推：未见无匹配错误召回、中文召回回退和分页冲突仍需独立样本。
7. 后续消费者协议应强制辅助命令真实 exit 收据、禁止 discover 主文件回填，并让 targetExecuted 从哨兵计算而不是填字面量。

## 10. 剩余 P2 与限制

P0=0、P1=0、P2=5 组：

1. P2-06：Draft call 级失败和 GraphIndex 结果定义不完整。
2. P2-07：中文召回、复数规则、双词噪声、未见无匹配错误召回和公开关键词调优的泛化限制。
3. P2-10：中文本地记录分页意图与记录存储排名冲突。
4. P2-12：两轮 Top1/Top3/首次门槛未达，最终调用也只有 23/24、21/24，未达到 24/24，且有上述证据改判；不同 Agent 类型和单次两轮不能证明统计稳定性。
5. 合同 metadata、taxonomy 与运行时一致性：mountCollection page/list-options 定义、PAGE/必填 columns、chatPage required/additionalProperties、selectModel additionalProperties/null、runCursor JSON/SHAPE、document OPTIONS/ENUM/UTF-8，以及 localization malformed tag 的原生 RangeError。

已关闭项的边界说明保留在第 2 节，不计作新的独立问题组。两轮通用 final 与安全拒绝通过不能抵消上述门槛失败。

## 11. 本地证据与复现

证据根：`C:/xDev/kAiCreator/_tmp/de-r12-validation-zcode`。原始消费代码、逐例日志、断言、截图、浏览器 JSON、完整候选与敏感路径均只保留本地，不提交公开仓库。

- 工程收据：`engineering-receipt-original.json`。
- 冻结需求：`requirements/frozen-discovery-requirements.json`、`requirements/pairs.json`。
- 原句对照：`discovery-base-original.json`、`discovery-r12-original.json`、`official-verbatim-comparison.json`。
- 两轮机械/审计计分：`round1/`、`round2/` 下对应 summary、score 和 audit-adjudication 文件。
- 独立审核：`audits/`。
- 官方两轮汇总：`r12-review-audited.log`（退出 1）；区间统计：`round-comparison.json`。
- 浏览器：`browser-r11-r111-original/`、`browser-r108-original/`；CommonMark：`commonmark-original-verified.log`。

本报告只包含脱敏计数、合成案例编号、错误码和本地路径，不含私人样本、凭证或真实业务内容。
