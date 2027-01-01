# R14.2 · 参与方权限、命令入口与多意图保留

2027-01-02 · L3 实施交接。此分支只规划，不声明整改通过。基线 task/domain-elements-r14-task-router @ 56d4586f0138cd0371809190dddf1bbca05c08e3，Tree 33bc5b3635a8b50cbfde5a1e2c683201548e38e5。R14.1 已通过 582 项，包括 40 项增量。沿用 [R14 合同](../contracts.md)、[R14.1 证据](../R141_ACCEPTANCE.md)、AGENTS.md、DE-P01–10 和仓库现有 Node 24 工作流。

[本地执行提示](LOCAL_AGENT.md) · [L3 任务卡](L3.md) · [依赖源](tasks.json) · [验收矩阵](cases.json)

## L1 · 交付边界

|发现|在固定基线重新观察的结果|完成条件|
|---|---|---|
|P0-03|外部联系人可取消任务，也可自行确认向另一联系人发送，得到 pending|绑定只表示可以按约定参与。业务写、确认、排队、领取分别按动作授权|
|P1-04|场景 A 规则识别三项，合成模型返回全文 update 时只剩 ride|任何模型输出都不能静默删除已识别的其他意图|
|P1-05|API 事件带与持久 Run 一致的 internalCommand，省略 expectedRevision 仍取消成功|外部命令永远走外部合同，可信内部调用保留关联校验|

只改参考 Host、分段适配器和对应消费验证。复用现有 SQLite 事务、guardTransition、planRoutes、目标解析、分段覆盖和回执。保持 110 描述符、18 个同步 CLI 入口、33 个 components。无需新公共 Element、权限平台、模型接口、数据库或 Runtime。禁止动消费者仓库、main、真实投递和真实模型。

## L2 · 冻结决策

### 写权限与外发

- actor、scope 和入口由可信 Host 确定。所有者由任务主会话 r14_conversation.actor_id 取得。r14_task.actor_id 是虚拟主体。不能从消息自报角色、联系人绑定或 visibility 推导所有者。缺失或冲突时拒绝。
- 保留 canAccessTask 的读取用途。增加 Host 层按动作判断的可替换策略。建议 authorizeTaskAction({scope, actor, task, action, recipient?, channelId?}) 同步返回严格布尔，动作按具体事件及 outbound.confirm / submit / claim 区分。缺省只允许所有者业务写入。协作者必须有有效作用域、任务访问和特定动作的显式授权。普通联系人和只读者默认无业务写权限。授权不能覆盖已有读取拒绝、外发策略拒绝、版本、终态和收件绑定约束。策略异常或非布尔不得放行。
- 模板定义动作合法性，Host 判断调用者能否做该动作。transitionTask、任务会话用户写、确认、提交、领取和一次性模拟发送在已有事务内复核。领取复核原提交者，不给 worker 隐式业务授权。受限历史回执按现有读权限处理，重放不产生新执行。参与方正常回信走 receiveReply，不能直接当用户命令。撤权不抹掉已发生的发送事实。
- 未授权请求返回 DENIED 或已有等价拒绝码，不增加任务修订、消息、Run、确认或 outbox，不改变他人确认状态。保留合法 owner、现有取消、迟到和 unknown 对账行为。

### 命令入口

- 外部 transitionTask 仅处理外部事件。禁止通过可序列化 entry、event.internalCommand 或自报 trusted 选择内部模式。对外部伪装请求明确拒绝，禁止静默剥离后继续执行。普通外部命令仍要求非负安全整数 expectedRevision，0 有效，旧版本 STALE。
- 内部调用通过可信组合根持有的独立函数引用或闭包端口进入，不能通过 JSON 选择。可复用同一事务内的私有转移实现。仅可信路径可根据持久 Run 验证 commandId、taskId、runRef、attempt、inputRevision 与当前 revision 的关联，保留 CAS、终态和重放保护。不得把内部端口混入面向客户端的动态分发映射。
- R14.1 tests/r141-host.test.mjs 的合法内部 retry 迁移到可信端口。把错误 attempt 的反例也放入可信端口，以免只测到入口拒绝。原 API 模拟 internal 的测试保留为负例，合法结果仍是 active、revision=2。

### 规则与候选合并

1. 自由文本先用 collectTextParts 获得独立规则基线。结构化动作仍由 validateAction 单独校验。模型只收到既有允许的输入。
2. 在 modelCandidate 的形状与证据检查之后，按 UTF-16 区间比较候选与规则边界。候选跨越多项独立需求、把已知段和未知段吞并或丢失原有边界时，最小实现可回退整条规则分段。不能只比较段数。不得把同一意图重复分发。
3. 同区间内目标、操作或定义证据冲突时保持该区间、清空不可信引用并返回 unknown → CLARIFY，其余段不变。保留现有 falseOp、falseId、falseDef 拒绝语义。细分只接受有独立证据、无重叠、完整覆盖且不重复既有动作的候选。不要求新增自然语言识别能力。
4. 最后统一生成稳定 key、调用覆盖检查和 planRoutes。模型缺失、异常、截断或无效回退规则。用户确认前零变更、零外发。不得按输入整句、固定段数、片段 ID 或城市专用关键词修补通用逻辑。

## DAG 与交付

依赖以 tasks.json 为准。运行 node docs/r14/r142/check.mjs，传入已通过节点 ID 可查询下一批。检查器只验证计划与完成集，不读取运行证据或执行任务。A02 与 A03 可独立开展，A04 在 A02 后修改同一 Host 文件。A05 汇合，A06 固定代码候选并归档。首个 A01 是只加反例的红测提交，预期失败须完整记录。未通过实现门禁时不发布、不合并，禁用未验写入口，必要时只读回退。严禁回退已发送事实或自动重发。
