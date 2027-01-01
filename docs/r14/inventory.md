# R14 复用与证据

2027-01-01，v0.1.0-alpha.12 工作区。GitHub 分支比较和源码检查优先于目录命中。main 746289f 仍是 bootstrap。R10 256af86 → R11 61e116f → feat/domain-elements-r12-discovery b84a64c134219387b4496ec2d9b4d25d4e72b432 包含 R12.4 和之后补录的 R12.3.1 报告。以此为父提交。另有 [xLearn R13](https://github.com/kaicreator-mm/domain-elements/tree/8e69e05adc4e6cef93f31c88146704eddbbca687) 相对本父提交 ahead 10 / behind 15，未合入。保留 R13 编号与其独立消费路径。未发现更高编号分支。未修改版本、引导 DAG、R10 roadmap 或生成目录。

## 证据分层

- [R5.1](../task-chat-audit.md) A1–A7 已有同修订异分支、旧候选、失联、预算、事务、历史窗口保护。[R6](../task-dag-r6.md) 的图位置与业务身份分离。R7 draft、scope、candidate 见 tests/r7.test.mjs。R8/9 绑定文件、进程、工件和作业，读 [R8](../r8.md) 和 [R9](../r9/validation.md)。
- [R10](../r10/inventory.md) 104 项分类，[R11](../r11/README.md) 补 61 项双向描述，[R11.2](../r11/R112_LOCAL_VALIDATION.md) 首次调用复验，[R12](../r12/README.md) 改善检索与错误合同。[配对结果](../r12/R1231_LOCAL_VALIDATION.md) 绑定 5275f37。[R12.4](../r12/R124.md) 验证 Tally 计划投影，R7 browser 与新 index 混装曾触发 BAD_MESSAGE。禁止只换共享文件。discover router 及 components router 未命中，discover memory 有历史和图事务，inspect taskProcessor 为 portable factory。逐项核对实现后才确定缺口。
- [City Atlas 6813cd9](https://github.com/kaicreator-mm/city-atlas/tree/6813cd9a29c9469b767d7d93c69e8c8c57b79c43/docs/prototypes) 的 README、router/domain-elements.md、acceptance.md 和 router.probe.mjs 区分了设计、原型、组件探针。User R19 的 route12 在默认路径调用 route19 后可直接返回，专项正则命中会吞掉并列意图（T02）。enter12 通过 uid 复用，send17 有独立分支，handle18 直接改安排。应统一进入分段与版本预览，保留草稿。Factory R7 的 talk6 生成可编辑图，evaluate7 按必需工具和依赖校验，publish7 登记价格版本。两个 HTML 是独立模拟，价格发布不能证明模板已发布或前端已同步。T13 的事实核实、外部承诺和完成证据必须分开。
- R13 分支 packages/core/source-evidence.mjs 按行号核对片段，data/registry.mjs 按 scope + version 隔离副本，data/offline.mjs 提供 RecordIndexElement、StagedActivationElement、SingleFlightElement、PrerequisiteElement。分别用于引用、激活失败清理、进程内合并、学习达标。不能替代事实审核、跨进程唯一键或业务发布。agent/chat-content.mjs 校验响应，data/review.mjs 处理复习选择与记忆保持率，后者不负责 Router 记忆。核查 tests/{source-response,version-registry,offline,review-policy}.test.mjs。通过可选消费端映射对接，未合流前不硬引入、复制或重写这些类。

## 复用矩阵

路径以 packages/ 为根，测试以 tests/*.test.mjs 的文件名为索引。增强均采用可选组合或新子路径，现有调用和错误码不变。

|分类|实际入口或归属|可用部分与缺口|证据|
|---|---|---|---|
|直接|core/task.mjs defineTask、snapshot、preview、confirm、follow|所见结果与完整快照绑定，同定义后继要求不同 ID，draft 仅预算耗尽可接续|task-session、task-audit|
|直接|structuredTask、flowTask|前者 1–128 个标量字段，后者按依赖组合可信函数，拒绝缺引用和环|task-chat|
|增强|taskProcessor、taskCard、applySubmission|parse 未命中产生 interpret，adopt 复核候选。卡需 draft 和绑定，previous 可重放字段回执。外层补分段、提议和业务终态检查|task-chat、task-audit|
|直接|core/history.mjs memoryHistory、sqliteHistory，storage.mjs scopedHistory|会话内 ID 去重、after 排他分页、SQLite 可加入事务，scope 逐次授权。无语义摘要与清除接口|task-session、r7|
|组合|ui/messages.mjs mountMessages、mountForm、mountEditor、elementRegistry、messageStore|版本化渲染、输入、游标、冲突与待决恢复。用 mountCollection、mountProgress 组成 IM，Host 保存跨刷新 journal|task-chat、task-session、r105、examples/task-chat/audit.py|
|直接|core/dag、task-dag、graph-change、graph-store|validateDag、bindTask、projectTasks、runCursor、graphService 处理图与修订，排期冲突另查|r6、r6-store、r124|
|组合|core/fields、draft、ui/form|validateSchema 嵌套校验，draftJournal.slot、draftController 保留编辑和冲突，mountFields 需受信控件。嵌套对象不直接塞入标量卡|r104、r7、draft-contract|
|直接|core/kv、record、config、localization|memoryStorage / sqliteStorage、sqliteRecords 版本与分页、config 来源、localization 回退。Config 仅限允许的偏好|r104、r105、r106|
|增强|core/search sqliteSearch、agent/index fitHistory|临时 FTS5 trigram 索引按记录回查，短词另处理。fitHistory 按实测 cost 保留连续尾部，不能对摘要做来源排序|r106、r3、agent-offline|
|组合|agent/index selectModel、parseReply，agent/model generate|选择模型与限定字段解析，生成经 Host 绑定，解析异常退回澄清。模型选择与任务路由职责不同|r3、r107|
|组合|core/dataset importJsonl、documentBlocks、artifact create/resolve/verify|流式校验、行号、提交失败回滚、版本和字节证据。来源真实度另验|r106、r107、r9|
|Host|file read/hash/verify、executor check/run、job|可信端点、路径与进程，未知结果先核对。工具不从模板加载|r8、r91-job|
|新增|planRoutes、reduceProposal、guardTransition|多段归属、实例前卡片、跨入口业务写守卫|T02/T06/T10，A–C|
|新增|planMemory、assessData、validateTemplate|来源失效闭包与预算、按需求得出缺口、发布前跨引用约束|T09/T12/T14，C/D|
|领域项目|意图词典、正反例、模板、完成证据、补采规则|City 的日切与通信、Tally 构建、训练参数、学习复习规则各自持有|消费假设|
|Domain Harness Runtime|WorkflowElement、StandardWorkflowSession、结果分发|调度、执行尝试、恢复和取消走现有公开 SDK，Element 只交付计划|../sdk.md、../task-chat-v03.md|
|Host|身份、权限、时间、日分区、持久化、绑定、收发、幂等与审计|SQLite 仅为可替换参考，实际消费者单独验收|examples/task-chat/transaction.mjs|
|暂不需要|独立联系人聊天、通用聊天平台、向量库、新状态机引擎、独立 IM 包|先以现有组合验证第二个真实消费端|无新增依赖|

优先使用仓库现有 Node 24、Map/Set、Intl 和可选 node:sqlite。Intl 可确定字词边界，不能判断独立意图。FTS 适于可解释的字面召回，语义漏召回先记录合成反例。通用图检查足够处理依赖，自定义有界循环保留在模板转移表。新增向量检索或外部工作流库会带来索引同步、删除和部署成本，目前无消费证据。后续引入前另核许可证、维护、离线包、版本和数据出界风险。
