# R11 独立增量审核与本地验证

## 范围与结论

- BASE：`256af868685c7f1c97ff86e5ba825b3fc678d448`
- ORIGINAL_HEAD：`fafb3170bdd858baa76655efc88bcb60eb03e59f`
- FINAL_CODE_HEAD：`3f096f47aa3c3013c539bd11f366ef9a8b9dda89`
- 环境：Windows x64、Node `v24.21.0`、本机 Chrome `159.0.8154.113`。
- 静态合同、历史兼容、CLI 安全边界、Node/浏览器组合和离线包验证为 PASS。
- LLM 实际消费为 PARTIAL：发现质量较高，但 24 个正向案例最终 17 个执行通过，5 个未完成、1 个受外部资源阻塞、1 个未在该代理中执行。
- 最终独立复审：ACCEPT；最终 P0/P1/P2 开放数均为 0（Node 24 R11+R7 22/22，独立 probe 通过）。

本记录区分原始实现、合同整改和最终文档提交。原始 396 项测试与整改后的 399 项测试不是同一个 HEAD 的结果。

## 独立合同审核

两名只读审核员分别核对 33 和 28 个新增签名，另一名审核员检查 discovery、connect、历史投影与 CLI 执行边界。随后由全新上下文的非 Writer 复审员检查整改。

- 104/104 描述符均有一个输入和一个输出引用。
- 61/61 新增签名与真实公开导出、参数顺序、调用模式及结果接口核对。
- 历史 43 项描述符与 BASE 逐项保持一致。
- 18 条组合建议均为显式审核路径；15 条支持 Node，3 条仅浏览器，7 条同时支持 portable Node/browser。
- 13 个 npm 包、12 个包级 Skill、18 个同步 CLI 操作保持不变。
- `catalog.json`、`bindings.mjs`、`contracts.mjs` 相对 BASE 未改变；其余 86 个描述符不能进入 `de run`。
- 恶意临时清单只改变返回元数据时，`discover/contract/connect` 不导入其入口，`run` 仍 fail-closed；未执行标记载荷。

## 实证问题与整改

| 级别 | 问题 | 最小整改与回归 |
|---|---|---|
| P1 | `interactionReply` 未声明 action 对 text/values 的必填、互斥与禁止规则 | 增加 `requiredWhen` 和静态 `constraints`，覆盖 text/submit/revise/no-fit/reject/cancel |
| P1 | 省略 `prompt.fields` 时值提交路径抛出原生迭代异常 | 只对 `undefined` 使用空字段 Schema，复用现有验证流程；显式 `null` 继续拒绝 |
| P1 | `mapOutcome` 未声明 `COMPLETE.value` 条件必填 | 增加 `requiredWhen:{status:'COMPLETE'}` |
| P1 | 复审发现合同未表达 text 必须非空白 | 增加 `nonBlank` 静态约束及空白文本反例 |
| P2 | 4 个纯入口过度声明 `host-callback` | `validateFields`、`interactionReply`、`collection`、`sampleEvidence` 改为 `effects:[]` |
| P2 | 首轮 `?? []` 修复额外接受显式 `fields:null`，且非 values 分支未触及字段校验 | 在 action 分支前统一要求 fields 为数组，仅省略/undefined 时取空数组；7 种 action/null 及 non-array 均返回 FIELDS |

新增测试先在 ORIGINAL_HEAD 得到 3 组失败，复审新增对抗断言在中间整改 HEAD 得到 2 组失败，最终复审的全 action/null 矩阵再次先失败；统一校验后 R11 专项 12/12、R11+R7 22/22 通过。没有修改或放宽原有九组断言。

历史指纹工具只在历史投影中恢复 R11 前的四项保守副作用声明，当前消费者收到修正后的直接副作用。R10、R10.6、R10.5、R10.4、R9.1 摘要门禁保持通过。

## Windows / Node 验证

原始 HEAD：

```text
npm ci --offline --ignore-scripts --no-audit --no-fund  EXIT=0
npm run check                                           EXIT=0; 396/396
node --test tests/r11.test.mjs                          EXIT=0; 9/9
npm run r108:accept                                     EXIT=0
npm run r10:check                                       EXIT=0
node examples/r11/compose.mjs                           EXIT=0; nodeRoutes=15
git diff --check                                        EXIT=0
```

最终代码 HEAD：

```text
npm run check                                           EXIT=0; 399/399
node --test tests/r11.test.mjs                          EXIT=0; 12/12
npm run r108:accept                                     EXIT=0; entries=104,sync=18,skills=12
npm run r10:check                                       EXIT=0
node examples/r11/compose.mjs                           EXIT=0; nodeRoutes=15
```

R10.8 accept 每次使用 13 个本地包在空临时消费目录离线安装，并执行五条合成流程。依赖锁未变化。

另以包含中文、空格和单引号的临时 worktree 复验：离线 `npm ci`、R11 9/9、15 条 Node 组合、R10.8 accept 和 `git diff --check` 全部通过。临时 worktree、错误路径空目录和浏览器 profile 均已清理。

## Windows 原生浏览器

Playwright 启动独立临时 Chrome profile，静态服务器只监听 `127.0.0.1`，不连接已有浏览器控制桥。

- R11 连续 10 轮：`fieldRegistry → mountFields`、`draftController → mountDraftEditor`、`elementRegistry → registerDagCard` 全部通过。
- 每轮覆盖输入事件、状态回读、过期卡片拒绝、重新挂载与销毁；每轮结束后 `#stage.childElementCount=0`。
- R10.8 使用临时合成 0.25 秒静音 WAV 连续 10 轮，表单、真实播放结束、进度 completed 和重载状态清除均通过。
- 最终代码 HEAD 上重复上述双 10 轮仍全部通过。
- 控制台错误、页面异常、请求失败均为 0。

## LLM 独立消费

全新上下文消费代理只使用 `de discover`、`de contract`、`de connect` 和发现包的 SKILL.md；发现阶段未读取 R11 参考实现、实现源码或签名生成源。所有调用代码均实际执行，未调用收费外部模型、真实网络、真实模型或业务私有数据。

| 指标 | 结果 |
|---|---:|
| 自然语言案例 | 28（24 正向 + 4 拒绝） |
| Top1 | 26/28；正向 23/24 |
| Top3 | 28/28；正向 24/24 |
| 首次调用成功 | 13/24 |
| 整改后最终调用成功 | 17/24 |
| 接受错误组合 | 0 |
| 正确拒绝 | 4/4 |

最终正向状态为 `PASS=17 / PARTIAL=5 / BLOCKED=1 / NOT_RUN=1`。所有 28 例在 FINAL_CODE_HEAD 重新执行；原始首轮与最终重跑分开记录，未把跨版本工作树状态伪装成单一 Exact-SHA 结果。

未解决项：

- C01 `defineTask.start`：返回方法的绑定参数未在签名中展开，最终 `TASK`。
- C03 `runCursor`：工厂成功，第一次 consume 的事件载荷不完整，最终 `JSON`；不是工厂构造失败。
- C21 `messageStore.merge`：committed message 形状不足，最终 `MESSAGE`。
- C23 `artifact.manifest`：历史 `signature=null`，在禁止 `describe` 的测试边界内无法确定完整 header，最终 `INVALID_REQUEST`。
- C24 `agent.llm.route`：历史 `signature=null`，policy-v1 形状不足，最终 `BAD_POLICY`。
- C15 真实 FFprobe/进程未授权，保持 BLOCKED；C17 消费代理不启动浏览器，保持 NOT_RUN。二者均未计入执行通过。

这些剩余项反映方法/事件载荷和历史入口在受限发现面内的消费限制，不作为合同准确性 PASS 的替代证据，也不通过人工指定结果掩盖。

## 尝试经验

1. 仓库默认 shell 会选择 Node 26；所有正式 Node 门禁均显式前置 fnm Node 24.21.0 的 PATH，并记录 `node -v`。
2. Windows `git worktree add` 直接接收 `/c/...` 时曾生成错误的 `C:/c/...` 路径；改用 `C:/...` 后通过，错误空目录和注册项已清理。
3. 审核辅助脚本最初把“支持 browser 的 portable 路由”误作“仅 browser 路由”；修正审核脚本为 runtime 单元素分类，未改产品代码。
4. 消费代理跨越原始与整改工作树，因此保留原始首轮日志，并在最终代码 HEAD 全量重跑；上一 HEAD 的最终日志另行归档。
5. 非 Writer 复审进一步发现 nonBlank、null 及非 values 分支覆盖边界，说明仅通过作者自测不足以证明机器合同完整。

## 剩余限制与建议

- `discover` 是子串检索，不是语义检索；长自然语言需求需要先提取短关键词。
- 返回接口的方法参数、事件载荷及部分领域自定义类型仍需包说明；历史 43 项中的 `signature=null` 入口在禁止 `describe` 时尤其受限。
- 未调用真实外部模型、网络服务或 FFprobe；R10.8 媒体流程使用合成数据。
- 合同和运行时门禁为 PASS，但 LLM 实际消费仅 PARTIAL，因此本轮最终验收建议为 **PARTIAL**，保留上述消费改进项。
