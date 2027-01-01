# R14 / v1 候选合同

仅设计。以下函数均为同步、确定性、无 IO 的候选，输入输出为有界 JSON 快照，不修改入参。使用现有校验和错误惯例。非法形状、重复键、坏引用抛带 code 的 TypeError，预期拒绝返回带 reason 的决策或问题列表。时间由调用方注入 UTC 毫秒，区间左闭右开，版本均精确匹配。Host 从已认证上下文提供 scope、当前事实、可用能力和时间，拒绝客户端覆盖。模型输出仅填候选槽。所有 ID 在 scope 内唯一，纯函数不分配持久 ID。

## 身份与责任

|对象|主键与约束|
|---|---|
|TaskDefinition|definitionId + version，指向不可变的已发布模板与绑定的 defineTask|
|TaskInstance|taskId + revision，含 definitionRef、phase、contextVersion、valuesRef、resultRef、relations、交互状态引用。业务版本独立于字段编辑 revision|
|Conversation|conversationId，kind 为 router 或 task。前者关联 routerId + partitionKey，后者以 taskId 唯一约束主会话。非 Chat 创建可在首次打开时幂等绑定|
|ExecutionRun|runId → taskId + attempt + inputRevision + outcome，重试追加记录|
|DAGNode|graphRef + nodeId → taskId，图修订独立，依赖变化不改任务身份|
|ScheduleEvent|eventId + revision → taskId + stepRef + interval + zone，仅投影实际占用时段|
|Actor / Participant / Channel / Model|actorId 是虚拟主体。ParticipantBinding(taskId, participantId, channelId, visibility) 为多对多。modelRef 是生成来源，channelId 是传输位置，均不能证明真人身份|

同一 TaskInstance 经 Chat、表单、DAG、API、后台访问同一命令端口。入口只决定展示和输入方式。会话行按 taskId 映射 rowKey、actor{name,avatar}、lastSummary、unread、phase、progress、draftRef、cursor、relatedIds、participantRefs、resultRef、nextActions。未读按用户与会话已读序号计算。切换前保存草稿、滚动锚点、未决请求。终态只给查看与派生，旧卡锁定。Web 组合 mountCollection + mountMessages，原生仅复用 JSON 和事件。无渲染器时显示只读摘要与缺件原因，禁用提交。Contact 是带绑定的 task，私下建议、待发、已发送、收到回复分列。外发需独立确认收件人、通道、正文、附件摘要与版本，任一变化撤销确认。

## 1 · 统一 Router

入口顺序固定为认证及重放查询 → 规范化 → 全文分段 → 对每段检索可见目标和定义 → planRoutes → 全部段校验完毕 → 按段展示或交给处理器 → 独立确认与提交。禁止在分段回调中调用业务工具。Router Chat、Task Chat、联系模板、快捷回复、卡片、历史恢复同一接口。带服务端绑定的结构化动作可合成一个 action 段，验证 actor、conversation、interaction、目标、版本、有效期与动作范围。附带自由文本必须另做覆盖检查。无模型时规则和显式选择仍可用。

~~~ts
type Part = { key:string, span?:[number,number], actionRef?:string,
  op:'answer'|'continue'|'resume'|'update'|'new'|'follow'|'read'|'relation'|'replan'|'unknown',
  ids:string[], targetResolution?:'EXPLICIT_CURRENT'|'EXPLICIT_TARGET'|'MATCHED_TARGET'|'NO_MATCH'|'AMBIGUOUS'|'UNKNOWN'|'INCOMPATIBLE'|'NONE',
  definitionRef?:string, patchRef?:string, evidenceRefs:string[] }
type Input = { v:1, messageId:string, origin:string, text:string, currentId?:string,
  visible:{id:string,revision:number,phase:string,allowedOps:string[]}[],
  definitions:string[], parts:Part[] }
type Row = {key:string, decision:string, target?:string, expectedRevision?:number,
  definitionRef?:string, patchRef?:string, reason:string}
type Plan = {v:1,messageId:string,kind:string,rows:Row[]}
declare function planRoutes(input:Input):Plan
~~~

- 原文偏移采用 JS UTF-16，不能切断代理对。按序无重叠，非空连续覆盖 [0,text.length)，连接词和标点归邻段。Host 先为遗漏区间补 unknown，函数对仍有缺口、重叠、乱序、重复 key 或非法 action 抛 SEGMENT，整条回退澄清，零派发。显式 action 不占文本区间。稳定 key 绑定 messageId 与位置或动作序号。限制数量与字节，超限拒绝并引导拆分，禁止截断后执行。覆盖检查无法发现单段吞掉两个意图，必须额外测原文到预期段数。
- 可信适配器用领域正反例、显式引用和已授权索引独立核对候选。ids 是匹配集合，不能把模型声称的 ID 直接变成唯一命中。证据不符置 unknown，越权、不唯一或无匹配返回 CLARIFY，隐藏不可见 ID。当前页仅在语义兼容时帮助消歧。多个操作作用同一目标时先合并兼容预览，冲突追问，不能按旧版本连续写。
- 每段一个 Row，顺序不变。单段 kind 等于 decision，多段为 MULTI_TASK，禁止嵌套。unknown 不影响其他段。输出无原文、令牌、工具或授权。处理器只收到获分配的片段与必要上下文。

|优先条件|决策与下游上限|
|---|---|
|未知、矛盾、无证据或不允许|CLARIFY，提供可见选择，不写|
|无目标通用问答|DIRECT_ANSWER，仅返回答复|
|明确新建，已发布定义唯一|NEW_TASK，生成候选卡，允许明确再办同类|
|唯一目标，明确派生且允许|FOLLOW_CARD，只生成白名单预填卡|
|只查或已完成 / 取消的原任务写请求|READ_ONLY，禁止调用编辑器和工具，可提示派生|
|当前继续 / 其它任务继续或显式恢复|PASS_THROUGH / EXISTING_TASK，后者加载原 ID|
|修改已有且可编辑|UPDATE_EXISTING，呈现修订前后差异，用户确认后重读|
|修改关系 / 重排图|UPDATE_RELATION / REPLAN_DAG，另验全部端点、graphRef、无环、资源冲突与用户确认|

终态写请求优先于一般 allowedOps 拒绝，未授权读取的目标始终视为不可见。问当前任务具体问题用 continue。图变更尤其不得通过模型直接调用 graphService。相同 scope + actor + messageId 以规范化原始请求指纹查询，先复核读权，同内容返回原决策引用与分段回执，重放不再推理、不再计数、不重复执行，变体 REQUEST_CONFLICT。段执行唯一键加 key 和动作类型。多个同任务片段合成一次输入记账，沿用已有预算，模型费用另计。

## 2 · 候选与业务状态

reduceProposal({proposal,event,now,policy}) → {next,issues,createIntent?}。proposal 包含 id、revision、definitionRef、schemaVersion、source{messageId,key}、values、fieldSources、expiresAt、status、derivedFrom?、contextVersion。事件携带 expectedRevision、kind、requestId、patch?、reviewRef?。提议 ID 命名空间与正式 taskId 隔离。

|起点|事件 → 结果|
|---|---|
|候选 draft / deferred|edit → draft，合并允许字段、保留未修改值，标出缺失与错误。defer → deferred，resume → draft。修订递增，撤销旧 review|
|draft|preview → 展示精确值、模板、来源及差异。confirm 仅在字段齐全且与保存的预览一致时输出 createIntent，持久状态待事务提交|
|任一未消费候选|cancel → cancelled，now ≥ expiresAt → expired，拒绝旧交互，刷新另发新卡|
|已消费、失效或取消|禁止编辑与再次创建，读取已提交回执走 Host 查询|

动态字段来自已发布 Schema，预填优先级为用户本次确认值、有效且获准继承值、模板默认。保留 null、false、0 和缺失差异。标量卡可用临时 draft 状态与 taskCard/applySubmission，嵌套字段组合 mountFields + validateSchema。字段提交不创建业务对象。

Host 事务参考顺序（对提交到既有任务同样执行当前版本和终态检查）：

1. 认证、核对作用域与读取权。以 actor + scope + requestId 查不可变回执，比对动作、提议 ID、修订和内容指纹。同键同内容返回授权可读结果，异内容拒绝。不同键并发由 proposalId 唯一消费约束兜底，已消费只能返回同意图既有结果或 ALREADY_CONSUMED。
2. 锁定或 CAS 重读 proposal、模板有效性、身份、绑定、时效、字段、contextVersion、已展示快照、必要数据版本。失败返回 STALE / EXPIRED / INVALID_FIELDS / DENIED，无新对象。
3. 同一事务消费提议、写实例、主会话、主体、后继边及回执。任一步异常全部回滚。响应丢失先查询原回执。单独批准的派发才允许进入现有 Host outbox，网络调用不在事务内。执行端按命令 ID 去重，未知结果先对账。

guardTransition({instance,event,template,evidence,now}) → {allowed,reason,nextPhase?,expectedRevision}，只判断业务转移。事件含 kind、taskId、expectedRevision、runRef?、evidenceRefs。模板自定义子状态映射到以下阶段，未声明转移默认拒绝。

|阶段|允许事件及去向|
|---|---|
|active|ask / dispatchAcknowledged / blocked → waitingUser / waitingExternal / waitingPrerequisite。recoverableError → failedRecoverable。满足模板成功证据的 finish → completed|
|三类 waiting|对应用户确认、绑定的外部回执、全部前置满足 → active。超时 → failedRecoverable，不能伪造成功|
|failedRecoverable|检查预算和重试策略后 retry → active，同一任务新 runId|
|所有非终态|模板允许的 cancel → cancelled。编辑只在声明可编辑的阶段内，必要时撤销旧预览|
|completed / cancelled|任何原任务写入均 CLOSED，包括消息、API、深链、旧卡、重试、工具及迟到回调。查看与派生在外部处理|

每次业务写入重新鉴权和 CAS。字段 accepted 不自动完成任务，也不允许把原 draft 解锁，下一次收集用新的交互版本。终态历史拒绝 append。外部回复按回执、参与方、通道和尝试归属，歧义或迟到保留在独立 inbox，按外部事件 ID 去重。派生重新确认后分配新 ID 和会话，关系仅写新侧。兼容同定义时使用 follow，其他情况用 start 和显式 derivedFrom。只传可见白名单参数与仍有效经验引用，重验时效与约束，禁止复制消息、令牌、授权、外发许可或未决动作。

## 3 · 长期 Router 与 Memory

routerId 绑定租户、用户和领域范围。partitionPolicy 给出 zone、cutover、period、policyVersion。Host 按可信时钟派生 partitionKey 并做唯一插入，冲突重读。City 可选 Asia/Yangon 自然日，其它应用可按会话、周期或持续分区。历史分区封存只读，未完 taskId 和 proposalId 仍指向当前记录。旧卡只能在当前入口重验后重发。断线重传沿用原 messageId。策略改变不重写旧键。

|层|内容与更新|
|---|---|
|working|当前轮、待决动作、最新任务引用，切换时重建|
|episodic / daily|分区内已归档的序号范围、事件摘要、未决引用|
|task|任务决策、结果证据、下一步提示。打开时以 Instance 最新版本替换历史提示|
|semantic / user|可核实事实和用户明确偏好分开记录，覆盖范围与有效期独立|
|experience|可复用的条件、做法、失败、结果和适用限制，跨域共享前另行脱敏审核|

MemoryRecord = {id,version,scope,layer,subject,key,kind,valueRef,sourceRefs,parentRefs,observedAt,validUntil?,confidence,status,cost}。kind 为 fact / explicitPreference / inference / candidate，status 为 pending / active / disputed / invalid / deleted。原始引用含 conversationId、sequence 区间或 artifactRef 和精确版本。confidence 不能提升 kind 或产生授权。

1. Host 按分区水位和压缩策略版本处理新增区间。L0 原始引用 → L1 区间摘要 → L2 分区摘要 → 可选跨日主题。先保存来源边与摘要再推进水位，按区间及版本幂等。离线提取结构化事件和引用即可。模型压缩保留原始证据且默认 pending，验证失败保持旧水位。晚到更正生成新版本。
2. planMemory({records,revokedRefs,query,liveTasks,now,budget,reserved,turns}) → {selectedRefs,invalidRefs,turns,used,omitted,reasons}。Host 提供已授权候选及完整依赖闭包，缺源、越域、过期、循环或版本不符默认不可用。检索先精确 ID、再 scoped Record 字面搜索。跨任务需显式引用和双向读权，加载前复核来源，历史不得覆盖 liveTasks。候选与推断只作明确标注的提示，禁止写入事实槽或自动预填敏感字段。
3. 按 scope + subject + key + kind + 规范值合并同义已验证记录的来源，规范规则由领域提供。冲突隔离，用户更正显式 supersedes 旧版本，不能按模型分数覆盖。删除、撤权或更正通过反向边遍历使所有派生摘要、索引、缓存与视图失效；多来源合并项也先隔离，按剩余有效来源重建。Host 先封锁读取再异步清理物理副本，原始 history 无删除 API，按存储策略另行清除，避免旧水位重建已删内容。
4. reserved 含指令、输出余量、当前输入与权威任务快照。超过预算返回 CONTEXT_INSUFFICIENT，保留手工入口。按显式引用、当前任务、相关偏好、事件、经验排序，同级按相关性、时间降序和 ID 升序。逐项按 Host 实测 cost 选择可容纳记录，再用 fitHistory 以新增预留截取完整轮次。不得按字符串长度猜 token，不得截断结构化动作。记录选择原因与剔除数量，日志不含原文。

## 4 · Task Factory

validateTemplate({template,catalog,bindings,fixtures}) → {valid,issues:[{path,code}],requiredRefs}。catalog 只含静态可用版本和效果，bindings 仅含受信能力 ID、用途、输入输出合同和环境声明。模板不携带函数、路径、凭据或命令。领域持有内容和规则。

|字段组|发布校验|
|---|---|
|definitionId、version、intent、examples±、reuseRule、ambiguity|相同输入多定义冲突必须澄清。检查正例、反例、复合输入和显式再办|
|schema、card、prefill、inherit、actor、participants|字段可表示，预填符合类型，继承与外发白名单无越界，卡与定义版本一致|
|initial、states、transitions、guards、completion、recovery|唯一初态，全状态可达且能到终态，等待有退出和超时，终态无写边，自动循环必须有界，成功有证据|
|graph、knowledgeRefs、tools、elements、memoryPolicy、dataRequirements|validateDag 无环，引用和端口兼容，必需组件缺失拒绝发布，可选项指定降级。模型不可用仍有规则 / 表单路径|
|author、reviewer、simulationRef、releaseScope、digest|审核与模拟针对精确内容，发布不可变，新修订重验|

人工说明 + 可选 LLM 候选 → 人工修订 → 静态校验 → 隔离模拟 → 复核 → Host 发布版本并切换新建指针 → 用户确认提议 → 实例化 → 既有 Workflow 执行。回滚只切新建指针，旧实例固定原版本，撤销版本的未提交卡必须刷新。验证器不发布、不执行。例：核实可用性 → 收到证据 → 完成核实；预约为独立确认动作。相同规则适用于评测结果与批准训练。

## 5 · Task-driven Data

Task Factory 声明消费需求，Data Factory 按多个模板合并需求，维护共享领域事实。采集、分类、加工、校验、复核、更新均可复用普通任务。维护节奏由领域控制。禁止为每一任务复制原始数据。

- Raw Data 为不可变来源版本、采集时间、许可范围、摘要与行号。Domain Data 为规范化事实、适用范围、verifiedAt、有效区间、审核证据和原始谱系。Task Data View 只投影所需字段、引用和版本，键含 taskId、revision、requirementVersion 与 sourceVersions。
- Requirement = {id,contractRef,selectors,fields,required,maxAgeMs,verificationPolicy,onGap}。Data Contract = {id,version,schema,units,scope,allowedSources,verificationRule}。候选事实含 id、version、value、observedAt、verifiedAt、validUntil、sourceRefs、verification。年龄从 observedAt 计算，复核不能重置采集时间。
- assessData({requirements,contracts,facts,invalidRefs,now,scope}) → {availability,view,gaps,proposals}。先过滤权限，再核来源闭包、Schema、单位和选择器，检查 verified 状态、冲突和时效。未来采集、未知时间、过期或 age ≥ maxAgeMs 不可作新鲜事实。无值 missing，来源失效 invalid，冲突 disputed，未核实 unverified，超期 stale。必需项任一缺口 blocked，可选缺口 partial，全部可用 ready。只返回有效字段，禁止用摘要填补缺失。
- gap = {requirementId,reason,sourceRefs,blocking,next}。按策略提示、等待或提议 collect / verify / refresh，经同一 Proposal 入口确认。按 scope、contractRef、规范选择器和缺口类型查已有工作，发现自身依赖、环或深度超限则停止并人工处理。禁止自动外发。新事实审核通过后重算受影响视图，提交前再次校验，历史结果保留原版本并提示失效，不改旧安排。
- 合成例：两项任务共享同一条报价。新版冲突先隔离，批准后新推荐引用 v2，原结果仍指 v1。撤销来源时两份活动视图和相关记忆同时失效。训练数据同理，字节校验通过不代表允许训练，准入由领域规则单独提供。


## R14.1 集中整改补充（不改变 R14 纯函数签名与既有兼容边界）

1. **目标解析（`targetResolution`）**：可选字段表达目标解析原因。`NO_MATCH` / `INCOMPATIBLE` / `UNKNOWN` / `AMBIGUOUS` 且无可确认唯一目标时返回 `CLARIFY`，绝不回退 `currentId`。当前任务回退仅允许：`EXPLICIT_CURRENT`、经 Host/适配器验证的结构化 `actionRef` 绑定（`ids=[]` 且非 `NO_MATCH`）或语义兼容的 `continue` 续办。模型提供的 `ids` 只在适配器匹配集合内作子集验证，最终 `ids` 仍来自适配器匹配结果，模型不能凭 ID 建立绑定。缺 `targetResolution` 的旧 Part：`update` 等可变更操作不再推断当前任务（仅只读终态上下文可给 `READ_ONLY`）。
2. **外发身份与参与方**：参考 Host 的 `createConfirmation` 和 `requestSend` 要求 `recipient` + `channelId` 在 `ParticipantBinding` 中存在且 `visibility` 为 `contact` 或 `shared`（`private` 不可外发）。确认者默认必须等于提交者（`confirmation.approved_by === actor`）；代理策略不在本轮建设。`requestSend` 先核身份与授权再读改 confirmation 状态，未授权失败不污染确认记录。重复 `commandId` 返回历史 outbox 前复核提交者、确认者、`canAccessTask` 与 `authorizeOutbound`/`authorizeRead`。`getConfirmation(id, {scope, actor})` 与 `getOutbox(commandId, {scope, actor})` 支持鉴权读取；Host 端点应向调用方暴露带 `auth` 的形式（不传 `auth` 的单参形式是可信 Host 内部接口）。
3. **预期版本**：`transitionTask` 外部入口不再以数据库 `row.revision` 补齐 `expectedRevision`；缺失、`null`、负数、非安全整数抛 `REVISION_REQUIRED`（纯函数 `guardTransition` 对非法形状抛 `SHAPE`），不一致抛 `STALE`，终态仍优先 `CLOSED`。SQL `UPDATE ... WHERE task_id=? AND revision=?` 做 CAS 复核。内部入口须携带 `internalCommand{commandId,runRef,attempt,inputRevision}` 并与持久化 `r14_run` 行及当前版本核对，否则拒绝。
4. **外发状态与两阶段**：outbox 状态含 `pending`、`dispatching`（已领取）、`sent`、`failed`、`unknown`、`cancelled`（未派发即失效）。`claimOutbound({commandId,now,workerId?})` 在 `BEGIN IMMEDIATE` 内做 CAS 领取（`pending→dispatching`，`attempts+1`，发放 `dispatchToken`）。`recordOutboundResult({commandId,dispatchToken,result,receipt?,now})` 只记录已领取命令的真实结果（`sent/unknown/failed`），不要求任务仍非终态、不重开任务。`dispatchOutbound` 无 `dispatchToken` 时在同一事务内完成原子领取与单次进程内结果记录（保持原参考调用），带 `dispatchToken` 时等价于 `recordOutboundResult`。`transitionTask` 在同一事务内把未领取的 `pending` 命令置为 `cancelled`；`dispatching`/`unknown` 不受终态影响，继续按结果回写或对账。`unknown` 必须先 `reconcileOutbound`，不得直接重发。
5. **核验证据**：`verification.status`、`method`、`ruleRef`、`approved`、`verifiedAt` 分别核验。合同 `verificationRule` 或策略 `ruleRef` 指定 `expectedRule` 时，事实必须提供匹配的 `verification.ruleRef`（不能只靠 method/status/approved）。提供的 `verifiedAt` 必须是 `[observedAt, now]` 内的非负安全整数；`verification.factVersion`/`version`（如提供）须等于事实 `version`。`verificationPolicy.requireVerifiedAt:true` 或合同 `verificationRule.requireVerifiedAt:true` 要求必须存在 `verifiedAt`；不要求时间的旧策略允许省略。显式 `invalid/failed/disputed` 核验即使在免核验策略下也不进入有效视图；`approved` 仅在均已达 `ready` 的事实的选择中用于隔离冲突。
