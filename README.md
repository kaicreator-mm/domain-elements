# Domain Elements

面向领域应用、Workflow 和 Agent 的通用能力库，支持离线发现与按需集成。当前工作版本 0.1.0-alpha.12，未发布。Node 24、npm 11、ESM；十二个能力包均无第三方 npm 运行依赖，无需 Tally、模型或网络服务。

## R11.1 方法、事件和调用示例

[从发现到实际调用](docs/r11/R111.md) · 支持 `de discover messageStore.merge`。使用 `de contract ui.history` 查看消息批次，使用 `de contract artifact.manifest` 获取同步输入示例。

## R11 输入输出合同

[LLM 发现与组合指南](docs/r11/README.md) · 104 项输入输出引用，61 项新增调用签名，18 条静态组合建议。

~~~sh
node packages/cli/de.mjs discover 检索
node packages/cli/de.mjs contract core.search.sqliteSearch
node packages/cli/de.mjs connect core.record.sqliteRecords core.search.sqliteSearch
~~~

## R10 Domain App Element Architecture

[十项设计原则](docs/design-principles.md) · [参考模型](docs/r10/README.md) · [104 项分类](docs/r10/inventory.md) · [覆盖与建设 DAG](docs/r10/plan.md)

R10.1–R10.3 为设计与资产梳理。沿用 R9.1 接口、依赖和包版本。[R10.4 Schema 与 Storage](docs/r10/r104.md) 新增三个导入入口，原有 92 项描述符保持一致。
[R10.5 Record、Config 与 Progress](docs/r10/r105.md) 复用 Schema、Storage 和 UI 生命周期，增加三个代码导入入口。
[R10.6 本地化、检索、文档与工件](docs/r10/r106.md) 新增三个入口，Artifact 沿用原有四个操作。
[R10.7 Model、Dataset、Media](docs/r10/r107.md) 提供宿主绑定的结构化生成、JSONL 导入与音视频属性探测。
[R10.8 五类应用组合验收与收官](docs/r10/r108.md) 记录独立离线消费、逐项合同核对、SDK 与浏览器证据。

## R9 Engineering Foundation

[设计与评审原则](docs/design-principles.md) · [R9 合同与验收](docs/r9/README.md)
新增 Artifact、Git、Net HTTP、Job 共 16 项宿主操作，`de inspect` 共 92 个入口。同步 CLI 白名单保持 18 项。宿主按需提供 Git、Fetch 或 systemd，检索和离线安装不调用这些工具。

## R8 Executor 与 File

[接口、验证与适用边界](docs/r8.md) · `node packages/cli/de.mjs inspect executor` 或 `node packages/cli/de.mjs inspect file` 查找九个 Host 操作。R8 基线共 76 个入口。实际调用由宿主显式绑定，原有 18 个同步 CLI 操作不变。

## R7 组件体系

[组件归属、迁移与独立审核](docs/r7.md) · `node packages/cli/de.mjs inspect` 在 R7 基线查询 67 个入口。原 CLI 执行白名单保持 18 项。

## R6 Task DAG

[使用说明与验收记录](docs/task-dag-r6.md) · [浏览器示例](examples/task-dag/index.html) · 运行 `node packages/cli/de.mjs components DAG` 查看图、审核和任务组件。通过 `de dag` 从标准输入分析 graph.v1，不执行任务。

## R5.1 Task Chat

[R5.1 对抗审核、回归证据与升级说明](docs/task-chat-audit.md)

[统一 Task 接入](docs/task-chat-v03.md) · [组件接口、离线演示与采用边界](docs/task-chat.md) · 运行 `node packages/cli/de.mjs components` 查看 33 个可组合入口。原有 `mountChat` 和 18 项 CLI 函数保持独立。

[Agent 入口](.agents/skills/domain-elements/SKILL.md) · [R2 设计](docs/r2/DESIGN.md) · [R2 执行提示](docs/r2/LOCAL_AGENT.md) · [R2 验收](docs/r2/acceptance.md)

[R3 盘点与复用](docs/r3/README.md) · [浏览器接入](packages/ui/SKILL.md) · [跨项目贡献](docs/r3/CONTRIBUTE.md)

## 可调用组件（实验版）

| ID | 能力 |
| --- | --- |
| `data.text.normalize` | Unicode NFC 与首尾 trim |
| `data.text.nonempty` | 移除空行 |
| `data.text.dedup` | 文本行精确去重 |
| `data.pairs.dedup` | 双语句对精确去重 |
| `engineering.testing.counterexamples` | 反例类别首例与规范行补位 |
| `engineering.testing.boundaries` | 决策表逐字段首个边界翻转对 |

## 界面与 Agent

| ID | 能力 |
| --- | --- |
| ui.chat.page | 对话检索与 mountChat |
| ui.dag.page | 依赖分层、就绪判定与 mountDag |
| ui.list.page | 筛选排序分页与 mountList |
| core.json.canonical | 扁平记录稳定序列化 |
| core.draft.sync | 表单变更后的草稿保留 |
| agent.context.window | 完整轮次预算裁剪 |
| agent.llm.fields | 严格提取字符串字段 |
| agent.llm.route | 本地策略建议 |

运行 `node examples/workspace/build.mjs preview.html` 后直接打开生成的 HTML。

## 一分钟验证

    npm ci --offline --ignore-scripts --no-audit --no-fund
    npm run check
    node packages/cli/de.mjs search "精确去重"
    node packages/cli/de.mjs search --input-contract observations-v1 "testing"
    node packages/cli/de.mjs describe data.pairs.dedup
    node packages/cli/de.mjs resolve data.text.normalize data.text.nonempty data.text.dedup
    echo '[" a ","a"," ","b"]' | node packages/cli/de.mjs run data.text.normalize data.text.nonempty data.text.dedup
    echo '[{"source":"x","target":"y"},{"source":"x","target":"y"}]' | node packages/cli/de.mjs run data.pairs.dedup
    node packages/cli/de.mjs verify

预期文本结果为 {"ok":true,"result":["a","b"]}，句对结果为 {"ok":true,"result":[{"source":"x","target":"y"}]}，verify 返回上述十四个精确 ID。CLI stdout 始终一行 JSON；输入或计划错误退出 2，内部异常退出 1。

## 离线安装与调用

    node tools/bundle.mjs export <空目录>
    node tools/bundle.mjs verify <目录>

v2 套件包含 data、engineering、ui、core、agent、exchange、executor、file、artifact、git、net、job 和 CLI 十三包、packages.json、VERSION 和覆盖全部元数据及 tgz 的 SHA256SUMS。只需普通函数时可单独安装所需能力包；完整安装示例：

    npm install --offline --ignore-scripts --no-audit --no-fund ./kaicreator-de-data-0.1.0-alpha.12.tgz ./kaicreator-de-engineering-0.1.0-alpha.12.tgz ./kaicreator-de-ui-0.1.0-alpha.12.tgz ./kaicreator-de-core-0.1.0-alpha.12.tgz ./kaicreator-de-agent-0.1.0-alpha.12.tgz ./kaicreator-de-exchange-0.1.0-alpha.12.tgz ./kaicreator-de-executor-0.1.0-alpha.12.tgz ./kaicreator-de-file-0.1.0-alpha.12.tgz ./kaicreator-de-artifact-0.1.0-alpha.12.tgz ./kaicreator-de-git-0.1.0-alpha.12.tgz ./kaicreator-de-net-0.1.0-alpha.12.tgz ./kaicreator-de-job-0.1.0-alpha.12.tgz ./kaicreator-domain-elements-cli-0.1.0-alpha.12.tgz
    npm exec --offline -- de search "decision boundary pairs"
    echo '{"id":"data.text.dedup","version":"0.1.0-alpha.12","result":"ok","ms":1}' | npm exec --offline -- de feedback record
    npm exec --offline -- de feedback stats

~~~js
import {deduplicate, deduplicatePairs} from '@kaicreator/de-data'
import {selectCounterexamples, selectBoundaries} from '@kaicreator/de-engineering'
import {search, describe, plan, run} from '@kaicreator/domain-elements-cli'
console.log(deduplicate(['A','A']))
console.log(deduplicatePairs([{source:'x',target:'y'},{source:'x',target:'y'}]))
console.log(selectCounterexamples([]))
console.log(selectBoundaries([]))
console.log(search('重复行'))
console.log(run(['data.text.nonempty','data.text.dedup'],['a','','a']))
~~~

## 合同、反馈与派生

- 共享合同：text-lines-v1、parallel-pairs-v1、observations-v1、decisions-v1、boundary-pairs-v1。resolve 预先拒绝异型混用，run 逐步检查输入输出。
- search 只返回 id/summary/avoid/score，最多五项；需要详情再 describe。反馈仅含封闭字段，stats 输出 byVersion、byElement 与人工建议，不上传、不自动升级成熟度。
- 派生先经 tools/scaffold.mjs 和 tools/candidate.mjs；候选通过不等于可采纳。显式登记、Catalog 重建、独立消费者和回退实验见 docs/r2/accumulation.md。
- @kaicreator/de-data/workflow、@kaicreator/de-executor/workflow 与 @kaicreator/de-file/workflow 子路径需要真实 DomainHarness 0.11.11；工程包不依赖 SDK。SDK 核验见 docs/sdk.md。

## 边界与维护

源数据位于各能力包 elements.json，包源在 tools/packages.mjs，执行入口是 packages/cli/bindings.mjs 显式白名单。更新后只通过 npm run catalog 生成目录。npm run check 覆盖原门、新门、独立消费者和派生回退。R3 提供浏览器组件和离线示例。真实业务接入、模型调用、发布和服务部署均未执行。
