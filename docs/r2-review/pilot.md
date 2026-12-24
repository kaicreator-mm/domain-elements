# C01 · Tally 只读消费对照试点

结论：**需适配**。在已求值、符合 observations-v1 的开发样例上，包输出与精确 Tally 原版一致；但类方法到命名函数、输入防御和包接入仍有适配成本。本试点不授予生产采用资格。

## 精确来源与调用范围

- Tally 提交：`44908465a8a9662380d40bfca7d03e42908d86ba`。
- 原文件：`packages/tally-engineering-business/src/semantic.ts`，SHA-256 `9884677f21a125f2084496efe7531a99fc5e248335d6e2ba334cd69936ae6383`。
- 实际调用点：同文件 `SemanticAgentElement.prepare` 第 168 行，`new CounterexampleElement().select(w.examples)`。
- 输入为 `{row, expected, observed}`，observed 是 boolean 或 NON_BOOLEAN。`tests/v220/nodes/I01/r7.test.mjs` 第 56–61 行确认选择三条及 EXTRA_RESTRICTION、MISSING_RESTRICTION、TYPE 三类顺序。

## 原版运行方式

`examples/tally-consumer/original-counterexample.mjs` 原文抽取 `CounterexampleElement.select` 及其原始 `digest`、`canonicalJson`，只省略无关 Host/SDK imports。没有手写替代算法，没有调用供应商、题库盲测或真实用户内容，也没有回写 Tally。

`tests/tally-consumer.test.mjs` 在本仓外临时目录仅安装 `@kaicreator/de-engineering`，使用空 npm cache；未安装 data 或 CLI。同一消费者分别运行原版与安装包。

## 实测对照

| 样例 | 原版与包结果 |
| --- | --- |
| R7 开发输入 n=3/8/4/0，含 false/true/NON_BOOLEAN | 完全一致，顺序 n=3、8、0，对应三类错误 |
| 同类别重复行、键序变化、正确项跳过 | 完全一致，顺序 n=3、4、8，重复行不占新名额 |
| 四种 expected/observed 类别 | 完全一致，只保留前三类 A/B/C |

## 不能直接替换的部分与适配成本

- 原版是 `CounterexampleElement` 类方法，包是 `selectCounterexamples` 命名函数，调用点需要 import 与调用形式适配。
- 包执行 observations-v1 防御：最多 4096 条、行键/标量类型和安全整数限制；原版选择函数自身没有同等校验。接入前需确认上游始终满足合同并决定错误处理。
- 当前只证明选择语义，不包含规则编译、SemanticDiagnosisElement、证据生成、提示输入或宿主写入。
- 后续若在 Tally 自身接入，应在其独立任务运行原 R7 与业务回归，并先处理依赖与版本锁定。本试点不扩大领域数量、不改变生产目录。
