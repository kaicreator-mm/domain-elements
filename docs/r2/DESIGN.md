# Domain Elements v0.1.0 R2 · Multi-domain Element Accumulation

状态为实施设计，尚无 R2 实现或通过结论。面向编码 Agent。先完成 FIX01–05，再执行 R2。入口见 [本地执行提示](LOCAL_AGENT.md)、[任务图](DAG.md)、[逐任务 L3](L3.md)。机器源为 [tasks.json](tasks.json)，历史 docs/tasks.json 和 DE01–10 保留。

## 1. 目标与交付边界

从只支持 data 的四个组件发展到两个独立能力包、至少六个可执行组件。一个没有源码仓库的 Node 消费者应能离线完成检索、按需读合同、规划、调用、校验和反馈。第二个消费者接收经验证的衍生组件，旧版本仍能重装。以这两条旅程衡量积累是否生效。

| 依据 | 决定 |
|---|---|
| [交付基线](https://github.com/kaicreator-mm/domain-elements/commit/a16ef5275b79e97e444571b6ceb7f284af63f674) · Tree c73f6baffe7fc927cfbb76b2e6f6a9aa60ee7ab5 | 保护现有四 ID、导出、真实 SDK 可选入口、单行 JSON、离线上限、53 个历史测试场景 |
| [Tally R7 semantic.ts](https://github.com/kaicreator-mm/tally/blob/44908465a8a9662380d40bfca7d03e42908d86ba/packages/tally-engineering-business/src/semantic.ts) | 只读参考 CounterexampleElement.select 和 BoundaryCaseElement.generate。提取通用计算，规则编译、项目绑定、提示、评分和宿主操作留在 Tally |
| [DomainHarness SDK 模板](https://github.com/kaicreator-mm/domain-harness/blob/7775242a0f7fd9ddcd3a7f6b0b88f94b22b7ccd5/consumer-kit/templates/shared/sdk-only.mjs) | 保持 0.11.11 公开 ABI，复用 WorkflowElement 和 StandardWorkflowSession，禁止引入第二套调度器 |
| 用户目标 | 默认无模型、无网络、无遥测。首轮不建 Web、MCP、远端服务、向量库、多语言执行桥或自动发布机制 |

## 2. 结构与依赖

~~~mermaid
flowchart TD
  A[Agent 入口 Skill] --> B[已安装 de CLI 与 JS API]
  B --> C[只读 Catalog 与合同]
  B --> D[静态执行绑定]
  D --> E[de-data]
  D --> F[de-engineering]
  B --> G[消费项目本地反馈]
  G --> H[离线复用建议]
  H --> I[草稿与候选检查]
  I --> J[显式登记与构建]
  J --> C
  J --> D
~~~

- packages/data 和 packages/engineering 各拥有自己的 package.json、index.mjs、elements.json、SKILL.md。普通函数可单包使用，不引用 CLI、Tally、Host 或对方包。已有 data/workflow 子路径保留。工程包名称为 @kaicreator/de-engineering。
- packages/cli 提供 de、旧 JS API 和新增 feedback。首版 CLI 精确依赖两能力包，随三包离线套件安装。普通消费者只装所需单包。工程包不引入新的运行依赖。npm workspace 锁文件随依赖更新。
- packages/cli/contracts.mjs 统一定义可序列化合同和受限校验器，供构建、CLI 和测试复用。单包自行做输入防御，以同一组合同样例约束行为。工具可引用包，已安装包禁止引用 tools、tests、仓库相对路径。
- tools/packages.mjs 为构建期显式包清单。记录 package 目录、预期包名、domain、版本来源及导出清单。按域合并并生成 catalog.json。packages/cli/bindings.mjs 手写静态 import，校验 ID、包、symbol 和实际函数一一对应。任何描述文件或搜索结果均不得决定运行时模块路径。

## 3. 身份、目录与升级

| 项目 | R2 决策 |
|---|---|
| ID | domain.family.action 三段，正则 `^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2}$`。同一目录一个 ID 仅有一个激活版本。公开 ID 不重用 |
| 版本 | 组件版本跟随所属 npm 包。CLI 按精确版本锁包。R2 默认使用 0.1.0-alpha.2 作为工作版本，FIX 独立留存 git tree 和套件摘要。禁止将不同内容覆盖到同一路径。无发布动作 |
| 元数据 | 保留 id、symbol、summary、terms、avoid、example、expected。新增 inputContract、outputContract、capabilities、origin。既有 contract 简写映射到同名输入输出，若混写不一致则拒绝 |
| 来源 | origin 至少有 kind、sourceRef。派生还需 parentId、parentVersion、change、evidenceRef。跨仓来源精确到仓库、SHA、路径和符号，使用合成向量。不得搬入私有依赖或历史原始输入 |
| 派生目录 | schema 2，保留 entries、旧字段与顺序规则。同型保留 contract，异型仅给出两个方向。发布边界仅为本地 pack。包版本来自各自 package.json，不能假设版本永远相同 |
| 生命周期 | local 草稿不参与检索，candidate 仅在隔离区验证，显式接入后为 experimental。外部项目实际消费及回归证据齐全后才可记录 verified。反馈统计不能自动升级成熟度 |

默认查找只读小摘要，search 维持四字段、最多 5 条和 512 字符上限。排序按精确 ID、明确输入形状、能力词、得分和 ID。先排除冲突，缺乏有效证据返回空。支持 search --input-contract NAME，未知合同拒绝。详细 Schema、来源、适用限制、示例和包内 Skill 仅在 describe 按需读取。不得根据示例编造业务数据。

## 4. 工程能力与合同

所有示例为合成值。行是由字符串键和 string、boolean、安全整数值组成的非空普通对象。最多 16 键，键按代码单元序排序比较，缺失值与 false 不等。每个工程输入数组最多 4096 行。工程合同拒绝额外记录字段、非有限数、错误类型。输入不可变。

| ID / symbol | 输入 → 输出 | 语义 |
|---|---|---|
| engineering.testing.counterexamples / selectCounterexamples | observations-v1 → observations-v1 | 每项 {row,expected:boolean,observed:boolean或字符串 NON_BOOLEAN}。跳过正确项，按输入顺序先保留每类 expected/observed 的首例，再按规范行补不同反例，最多三条。首轮同一行不同错误类型仍按类别保留 |
| engineering.testing.boundaries / selectBoundaries | decisions-v1 → boundary-pairs-v1 | 输入为 {row,accept:boolean} 数组，列集合一致。逐列按原行序，其他列相同且本列不同且结果翻转时取首对。输出为 {field,left,right} 数组，left/right 为完整决策记录。重复行同结论折叠，矛盾拒绝，空输入或无翻转返回空数组。至多每列一对 |

对照样例：n 为 1、2、3，结论依次 false、true、true，另列 active 全为 true，只产出 n 的 1→2 一对。反例样例：连续两个漏判 A、B，随后误判 C，期望顺序 A、C、B。键顺序变化不制造新反例。边界组件只接受已求值的决策表，按字段名排序，输出显式列名。此处与 Tally 的规则输入、投影格式不同，不宣称直接替换。

## 5. 组合、分发与反馈

1. resolve 在执行前验证全部 ID 和前一步 outputContract 等于后一步 inputContract。最长 12 步。run 检查每一步输入输出。完整保留结构化错误，含稳定 code，允许附 step 和 id，不输出原文。错配不得执行任何一步。跨域通过相同合同组合，无隐式强转。
2. 保持 de search、describe、resolve、run、verify 和旧 JS API。新增 de feedback record 从 stdin 接收单个 JSON，de feedback stats 输出 byVersion 与 byElement[id][version]。默认消费项目 cwd/.local/feedback.jsonl。仅显式记录，保持本地，拒绝自由文本。旧工具只是兼容入口。
3. bundle export 生成包清单、VERSION、SHA256SUMS，校验精确文件集合、实际包名版本及闭合依赖。保留 v1 两包 verify 能力，v2 不允许降级成缺包 v1。消费项目在新目录安装验证，通过后自行切换。回退使用原套件和锁，不自动读取最新版。
4. 经验按 ID 与版本归因，ok、reject、unconfirmed 分开。只输出人工可查的改进建议。Agent 检索后可选 reuse、compose、extend、derive、create。派生不修改父实现，候选通过本地检查后仍需显式登记。失败与未采用结果同样保留。
5. 通过临时仓库副本演示从草稿到登记再到另一消费者复用。测试实例不进入正式目录。真实 Tally 接入留给其独立任务，禁止将临时实验称为生产采用。

## 6. 验收与例外

FIX05 以前不开始 R2 产品改动。原 53 场景保留，目录数量变化要改为精确 ID 集合并解释。Linux 单独从 shell 调用，Windows 从 PowerShell 调用，均清除 npm_execpath 后复验。缺少第二平台时可先在当前平台完成 FIX05，并标注限定平台；另一平台成为 R2 最终验收缺口。真实 SDK 为已有安装包，摘要见 docs/sdk.md，缺包保留 BLOCKED，不以 mock 填补。仅 SDK 实测或第二平台待补且其余 FIX 验收通过时，可按本方案限定继续独立 R2 开发，最终不得签发完整 PASS。任何实际代码失败不适用此例外。

每次尝试记入 .local/r2，保留原命令、结果摘要、原因、改动与复验；最终只交付脱敏摘要。若历史 Windows 结果和当前改动树不同，明确分开。npm run check 不能替代直接入口、外部安装及真实 SDK 测试。不得更改原证据来消除差异。
