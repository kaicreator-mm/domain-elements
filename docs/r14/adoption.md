# R14 消费采用与经验反馈

只读分析 + 隔离消费验证；**未修改任何消费者仓库**。真实宿主同版采用证据不足，下列外部采用状态统一标记为 **PENDING_EXTERNAL**；该状态不阻断已通过的 D12。

## 复核对象与固定证据

| 对象 | 固定版本/位置 | 本轮只读核验 |
|---|---|---|
| City Atlas 设计参考 | `design/task-router-chat-v1` @ `6813cd9a29c9469b767d7d93c69e8c8c57b79c43`，`docs/prototypes/{README.md,router/*,consumer/City-Atlas-User-R19.html,factory/City-Atlas-Factory-R7.html}` | 通过 gh API 读取原始文档；未落地到工作区、未修改仓库 |
| City Atlas 原始探针 | 同提交 `docs/prototypes/router/router.probe.mjs` | 只读副本运行 **7/7 pass**（4 真实 Task/History 合同 + 3 预分段候选决策表） |
| Tally（当前 main） | `52e99678ed3decef8ea6cee3f49da9beaa8549a3` | 源码/文档检索未发现 `planRoutes/guardTransition/reduceProposal/planMemory/assessData/validateTemplate/task-router` 调用；存在自身 engineering/go 审批与任务治理实现 |
| Tally（R12 集成固定提交） | `ce70e8a34c08682703aaae137365db73de92e089` | `node tools/r124.mjs /d/xDev/tally/main` EXIT 0：104 descriptors、基线 6 + 候选 4 测试、9 layouts、61 新合同投影一致 |
| xModel-Ext（当前 main） | `96615c70ccf16347f4e1473b79da7b6131c5d3f4` | 当前仓库为产品规划/文档，无可运行训练程序或 R14 接入 |
| xLearn / R13 独立分支 | `task/xlearn-r13-learning` @ `8e69e05adc4e6cef93f31c88146704eddbbca687`，父 `b84a64c` | 仍未合流：相对 R14 代码候选 `10 ahead / 27 behind`；R14 未复制或重写其类，保持独立消费路径 |

## 新合同可直接采用性

| 消费方 | 可直接采用 | 需宿主/领域适配 | 尚未验证（PENDING_EXTERNAL） |
|---|---|---|---|
| City Atlas User R19 / Factory R7 | `planRoutes` 的预分段归属、`reduceProposal` 前后差异与确认、`guardTransition` 终态/等待/重试守卫、`validateTemplate` 的 DAG/引用/摘要检查、`assessData` 价格来源版本与冲突隔离 | 领域分词规则、时间/时区分区、联系任务参与方与通道、预约/交车等业务副作用；R19 `route19` 提前返回必须替换为分段+Router；Factory 发布指针/回滚仍由宿主 | 真实 City 宿主固定提交上的 T01–T16、真实消息投递、真实商户回执与跨端发布 |
| Tally | 现有 104 描述符/18 CLI 合同完全兼容；可新增导入 `@kaicreator/de-core/{router,task-policy,proposal,task-memory,task-template}` 与 `@kaicreator/de-data/task-view` 而不改旧调用 | Tally 现有 Claim/DAG/审批/知识构建规则保留在业务包；Task 模板/卡片若接入需宿主事务与 ACL 绑定 | Tally 真实工作台同版采用 `routeProposal/guard` 的提交证据；当前仅固定 R12 兼容 |
| xModel-Ext | 未来训练/评测任务卡可用 `planRoutes`/`reduceProposal`/`guardTransition`，训练模板可用 `validateTemplate` 分离“核实/批准/启动训练/完成证据” | 当前无运行实现；需未来宿主新增任务命令端口、训练启动器与证据回执 | 真实 xModel-Ext 实现与任务卡/训练 Run 对接 |
| xLearn | R14 的 `assessData` 可投影共享学习来源事实，`planMemory` 可做来源闭包与预算；D12 已证明共享来源撤销会同时关闭两活动视图与摘要 | 复习策略/达标率由领域规则（R13 `review.mjs` 等）提供；不写入通用 Task View/Memory 事实槽 | 真实 xLearn 宿主采用；R13 合流后需重新核对导出与目录计数 |

## 重复实现与边界判断

- **没有建设第二套 Runtime、独立聊天平台、数据库或向量库**：六个新函数均为纯函数；D10 仅组合既有 UI Elements，D06 为可替换 SQLite 参考事务。
- **联系人/任务投影**：City R19 原型已有本地日期/任务列表投影。R14 在 `examples/r14/inbox.mjs` 提供纯函数 `buildConversationRows`/`contactTaskView` 作为组合证明，尚未提升为公共 Element。判断：**当前不需要独立会话投影 Element**；两份原型是独立模拟，真实第二宿主未出现，先保留为组合示例，若第二个真实消费端重复实现相同投影与未读/终态规则，再从示例抽取最小纯合同并走 R11/R12 注册流程，避免先造平台。
- **Memory vs Data**：`planMemory` 只选引用/失效/预算，不存储原始历史，不做物理删除；`assessData` 只做共享事实投影、验证与缺口候选，不采集/联网。Tally/xModel 现有历史、记录和 R13 版本注册表保持各自领域实现，不互相复制。
- **模板与业务完成**：`validateTemplate` 只做数据校验与 digest，不发布、不执行模拟；City Factory R7 的 `talk6/evaluate7/publish7` 应映射为“生成候选→人工修订→validateTemplate→隔离模拟→复核→宿主发布指针”，R7 的价格发布与前端同步仍属于消费端。

## R13 可复用能力评估

R13 分支（`8e69e05`）相对父 `b84a64c` 的独有内容仍保持未合流；本轮未直接合并，以免把 15 个缺失的 R12 修复带回。可安全按可选消费映射使用的能力：

- `core/source-evidence.mjs`：按行号核对原文片段，可用于数据/记忆原始引用的行级 provenance；R14 的 `sourceRefs` 已保留 artifactRef/version 摘要位置，二者可组合而非替换。
- `data/registry.mjs` `VersionRegistryElement`：按 scope+version 隔离副本，适合 Data Contract 发布版本/已批准事实版本索引；R14 `assessData` 只接收静态快照，不承担注册中心。
- `data/offline.mjs` `RecordIndexElement`、`StagedActivationElement`、`SingleFlightElement`、`PrerequisiteElement`：分别适合引用存在性检查、失败清理、进程内合并与学习前置阈值；不替代跨进程事务唯一键、事实核实或达标业务规则。
- `data/review.mjs` / `data/learning.mjs`：复习间隔、连续达标、知识追踪与精确答案/选项；这些是 D12 场景 D“领域规则提供复习策略与达标”的具体复用候选，不应进入通用 `assessData`/`planMemory`。
- `agent/chat-content.mjs` 与 `ui/table.mjs`：响应内容校验与表格渲染可选复用；不改变 Router/Task Chat 收件箱合同。

## 后续迁移建议

1. **单写入路径切换**：宿主先固定本候选（或其后继修复）提交，离线安装/本地工作区映射；在只读影子模式用脱敏合成用例对照旧实现决策与写入次数。
2. **分域接入**：用户入口按“原始文本→外部注入规则/模型候选→分段覆盖检查→planRoutes→领域处理器”接入；确认与提交走 `reduceProposal` + Host 事务；所有既有任务写入口接 `guardTransition` 终态检查。Factory 在发布前调用 `validateTemplate` 并保存 digest；Data 用 `assessData` 视图和缺口候选，不自动执行采集/外发。
3. **联系/记忆**：Host 保留身份、真实收发、重试对账与物理删除；`planMemory` 仅使用宿主过滤后的候选与成本预算；`liveTasks` 始终覆盖旧摘要。
4. **xLearn/R13**：待单独评审合流后，优先以消费端适配映射接入 `VersionRegistryElement`/`SourceEvidenceElement`/`review` 规则；禁止整分支覆盖或硬复制以绕过 R12 回归。
5. **退出/回滚**：回滚先停新入口并使未决交互失效，再切回旧读取路径；不得双写或重新派发已提交命令。R14 旧 104 描述符与 18 CLI 白名单不变，旧消费端可继续只读兼容。

## 外部采用状态

- City Atlas：**PENDING_EXTERNAL**（真实宿主同版运行缺失；仅原型/探针与文档核对）。
- Tally：**PENDING_EXTERNAL**（R12 固定提交兼容已复验，R14 生产采用无证据）。
- xModel-Ext：**PENDING_EXTERNAL**（当前为规划文档仓库，无运行实现）。
- xLearn：**PENDING_EXTERNAL**（R13 分支独立未合流；无真实宿主采用运行）。
