# R10 · 110 项入口逐项归类

来源为 [groups.json](groups.json) 与 当前 CLI 索引（R9.1 原有 92 项保持不变）。执行 npm run r10:render 更新。动作是后续建议，所有 ID 现阶段兼容。

| 主类 | 入口数 | 逻辑域 |
|---|---:|---|
| Infrastructure | 16 | File、Executor、Net、Storage |
| Data | 12 | Dataset、Search、Record、Schema、Serialization、Text、TaskView |
| Content | 2 | Media、Document |
| Intelligence | 9 | Model、Context、Candidate、Evaluation |
| Logic | 21 | Graph、DAG、Task、Draft、TaskRouting、TaskFactory |
| Application | 6 | Localization、Config、History、Memory |
| Interaction | 25 | Progress、Chat、Collection、Form、Editor、GraphView、TaskView、Lifecycle |
| Operation | 13 | Job、Artifact、Exchange |
| Integration | 6 | Git、Rclone |

## Infrastructure

### File · keep

访问、传输及校验文件字节

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `file.stat` | `host-only` | `@kaicreator/de-file` | `stat` |
| `file.list` | `host-only` | `@kaicreator/de-file` | `list` |
| `file.read` | `host-only` | `@kaicreator/de-file` | `read` |
| `file.write` | `host-only` | `@kaicreator/de-file` | `write` |
| `file.copy` | `host-only` | `@kaicreator/de-file` | `copy` |
| `file.hash` | `host-only` | `@kaicreator/de-file` | `hash` |
| `file.verify` | `host-only` | `@kaicreator/de-file` | `verify` |

### Executor · keep

前台执行与目标检查

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `executor.check` | `host-only` | `@kaicreator/de-executor` | `check` |
| `executor.run` | `host-only` | `@kaicreator/de-executor` | `run` |

### Net · keep

HTTP 有界请求及流式响应

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `net.http.request` | `host-only` | `@kaicreator/de-net` | `request` |
| `net.http.stream` | `host-only` | `@kaicreator/de-net` | `stream` |

### Storage · keep

按作用域授权存取 JSON 快照，宿主提供 Map 或 SQLite

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.kv.memoryStorage` | `factory` | `@kaicreator/de-core/kv` | `memoryStorage` |
| `core.kv.sqliteStorage` | `factory` | `@kaicreator/de-core/kv` | `sqliteStorage` |

### Storage · generalize

内存与 SQLite 的图持久化和宿主事务，尚非通用记录库

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.graph-store.memoryGraphStore` | `factory` | `@kaicreator/de-core/graph-store` | `memoryGraphStore` |
| `core.graph-store.sqliteGraphStore` | `factory` | `@kaicreator/de-core/graph-store` | `sqliteGraphStore` |
| `core.storage.borrowedGraphStore` | `factory` | `@kaicreator/de-core/storage` | `borrowedGraphStore` |


## Data

### Dataset · keep

JSONL 逐行校验、分批暂存与原始摘要核对

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.dataset.importJsonl` | `host-only` | `@kaicreator/de-core/dataset` | `importJsonl` |

### Search · keep

作用域内的 SQLite FTS5 字面子串匹配

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.search.sqliteSearch` | `factory` | `@kaicreator/de-core/search` | `sqliteSearch` |

### Record · keep

SQLite 记录校验、版本更新与游标分页

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.record.sqliteRecords` | `factory` | `@kaicreator/de-core/record` | `sqliteRecords` |

### Schema · keep

嵌套结构校验，返回首个错误的代码和字段路径

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.fields.validateSchema` | `factory` | `@kaicreator/de-core/fields` | `validateSchema` |

### Schema · generalize

嵌套字段校验，待分离表单约定

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.fields.validateFields` | `factory` | `@kaicreator/de-core/fields` | `validateFields` |

### Serialization · keep

规范化 JSON 记录

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.json.canonical` | `json-sync` | `@kaicreator/de-core` | `canonicalRowJson` |

### Text · keep

文本规范化、去空行、精确去重

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `data.text.normalize` | `json-sync` | `@kaicreator/de-data` | `normalize` |
| `data.text.nonempty` | `json-sync` | `@kaicreator/de-data` | `nonempty` |
| `data.text.dedup` | `json-sync` | `@kaicreator/de-data` | `deduplicate` |

### Dataset · keep

平行句对与跨批次去重

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `data.pairs.dedup` | `json-sync` | `@kaicreator/de-data` | `deduplicatePairs` |
| `data.batch.distinctBatches` | `factory` | `@kaicreator/de-data/batch` | `distinctBatches` |

### TaskView · keep

R14 任务驱动数据需求投影、时效核实与缺口候选

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `data.task-view.assessData` | `factory` | `@kaicreator/de-data/task-view` | `assessData` |


## Content

### Media · keep

通过 Executor 调用 ffprobe 读取音视频流属性

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.media.probeMedia` | `host-only` | `@kaicreator/de-core/media` | `probeMedia` |

### Document · keep

有界 UTF-8 和 Markdown 来源行块

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.document.documentBlocks` | `factory` | `@kaicreator/de-core/document` | `documentBlocks` |


## Intelligence

### Model · keep

由宿主绑定兼容 HTTP 后端，结构化生成并校验

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `agent.model.generate` | `host-only` | `@kaicreator/de-agent/model` | `generate` |

### Context · keep

上下文窗口和历史预算

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `agent.context.window` | `json-sync` | `@kaicreator/de-agent` | `fitHistory` |

### Model · generalize

路由及回复字段解析，不含推理

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `agent.llm.route` | `json-sync` | `@kaicreator/de-agent` | `selectModel` |
| `agent.llm.fields` | `json-sync` | `@kaicreator/de-agent` | `parseReply` |

### Candidate · generalize

候选身份与终态解释，保留跨请求隔离

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `agent.candidate.decodeCandidate` | `factory` | `@kaicreator/de-agent/candidate` | `decodeCandidate` |
| `agent.candidate.mapOutcome` | `factory` | `@kaicreator/de-agent/candidate` | `mapOutcome` |

### Evaluation · derive

从决策样本选择反例、边界及证据，按领域派生指标

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `engineering.testing.boundaries` | `json-sync` | `@kaicreator/de-engineering` | `selectBoundaries` |
| `engineering.testing.counterexamples` | `json-sync` | `@kaicreator/de-engineering` | `selectCounterexamples` |
| `engineering.evaluation.sampleEvidence` | `factory` | `@kaicreator/de-engineering/evaluation` | `sampleEvidence` |


## Logic

### Graph · keep

图索引、差异及变更

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.graph.graphIndex` | `factory` | `@kaicreator/de-core/graph` | `graphIndex` |
| `core.graph-change.graphDiff` | `factory` | `@kaicreator/de-core/graph-change` | `graphDiff` |
| `core.graph-change.applyChanges` | `factory` | `@kaicreator/de-core/graph-change` | `applyChanges` |

### Graph · generalize

图提案与审核服务需分离审核政策

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.graph-store.graphService` | `factory` | `@kaicreator/de-core/graph-store` | `graphService` |

### DAG · keep

环诊断、分层与合法性判断

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.dag.analyzeDag` | `factory` | `@kaicreator/de-core/dag` | `analyzeDag` |
| `core.dag.validateDag` | `factory` | `@kaicreator/de-core/dag` | `validateDag` |

### Task · keep

任务定义与结构化数据流

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.task.definition` | `factory` | `@kaicreator/de-core/task` | `defineTask` |
| `core.task.structured` | `factory` | `@kaicreator/de-core/task` | `structuredTask` |
| `core.task.flow` | `factory` | `@kaicreator/de-core/task` | `flowTask` |

### Task · generalize

任务输入、提交与运行投影，分离具体项目选择语义

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.task.processor` | `factory` | `@kaicreator/de-core/task` | `taskProcessor` |
| `core.task.submit` | `factory` | `@kaicreator/de-core/task` | `applySubmission` |
| `core.task-dag.bindTask` | `factory` | `@kaicreator/de-core/task-dag` | `bindTask` |
| `core.task-dag.selectionIndex` | `factory` | `@kaicreator/de-core/task-dag` | `selectionIndex` |
| `core.task-dag.projectTasks` | `factory` | `@kaicreator/de-core/task-dag` | `projectTasks` |
| `core.task-dag.runCursor` | `factory` | `@kaicreator/de-core/task-dag` | `runCursor` |

### Draft · keep

草稿同步及状态控制

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.draft.sync` | `json-sync` | `@kaicreator/de-core` | `reconcileDraft` |
| `core.draft.draftController` | `factory` | `@kaicreator/de-core/draft` | `draftController` |

### TaskRouting · generalize

R14 统一 Router 多意图分段归属、业务生命周期转移守卫与候选提议

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.router.planRoutes` | `factory` | `@kaicreator/de-core/router` | `planRoutes` |
| `core.task-policy.guardTransition` | `factory` | `@kaicreator/de-core/task-policy` | `guardTransition` |
| `core.proposal.reduceProposal` | `factory` | `@kaicreator/de-core/proposal` | `reduceProposal` |

### TaskFactory · keep

R14 声明式任务模板校验、版本摘要与引用闭合

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.task-template.validateTemplate` | `factory` | `@kaicreator/de-core/task-template` | `validateTemplate` |


## Application

### Localization · keep

语言回退与 Intl 格式化

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.localization.localization` | `factory` | `@kaicreator/de-core/localization` | `localization` |

### Config · keep

偏好分层、来源及重置

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.config.config` | `factory` | `@kaicreator/de-core/config` | `config` |

### History · generalize

对话历史与授权范围，提炼应用级历史合同

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.history.memory` | `factory` | `@kaicreator/de-core/history` | `memoryHistory` |
| `core.history.sqlite` | `factory` | `@kaicreator/de-core/history` | `sqliteHistory` |
| `core.storage.scopedHistory` | `factory` | `@kaicreator/de-core/storage` | `scopedHistory` |

### Memory · generalize

R14 分层记忆检索、合并、失效传播与上下文预算

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.task-memory.planMemory` | `factory` | `@kaicreator/de-core/task-memory` | `planMemory` |


## Interaction

### Progress · keep

原生进度与取消请求

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.progress.mountProgress` | `mount` | `@kaicreator/de-ui/progress` | `mountProgress` |

### Chat · keep

聊天页面、消息与交互历史

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.chat.page` | `json-sync` | `@kaicreator/de-ui` | `chatPage` |
| `ui.messages` | `mount` | `@kaicreator/de-ui/messages` | `mountMessages` |
| `ui.history` | `factory` | `@kaicreator/de-ui/messages` | `messageStore` |

### Collection · keep

列表、集合视图与状态

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.list.page` | `json-sync` | `@kaicreator/de-ui` | `listPage` |
| `ui.collection.collection` | `factory` | `@kaicreator/de-ui/collection` | `collection` |
| `ui.collection.mountCollection` | `mount` | `@kaicreator/de-ui/collection` | `mountCollection` |

### Form · keep

字段、表单、交互回复

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.form` | `mount` | `@kaicreator/de-ui/messages` | `mountForm` |
| `ui.form.mountFields` | `mount` | `@kaicreator/de-ui/form` | `mountFields` |
| `ui.form.fieldRegistry` | `factory` | `@kaicreator/de-ui/form` | `fieldRegistry` |
| `core.fields.interactionReply` | `factory` | `@kaicreator/de-core/fields` | `interactionReply` |

### Editor · keep

文本输入与草稿编辑

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.editor` | `mount` | `@kaicreator/de-ui/messages` | `mountEditor` |
| `ui.editor.mountDraftEditor` | `mount` | `@kaicreator/de-ui/editor` | `mountDraftEditor` |

### GraphView · keep

图布局、渲染与编辑

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.dag.page` | `json-sync` | `@kaicreator/de-ui` | `dagPage` |
| `ui.graph.mountGraph` | `mount` | `@kaicreator/de-ui/graph` | `mountGraph` |
| `ui.graph.renderers` | `factory` | `@kaicreator/de-ui/graph` | `renderers` |
| `ui.graph.layeredLayout` | `factory` | `@kaicreator/de-ui/graph` | `layeredLayout` |
| `ui.graph-editor.draftJournal` | `factory` | `@kaicreator/de-ui/graph-editor` | `draftJournal` |
| `ui.graph-editor.mountGraphEditor` | `mount` | `@kaicreator/de-ui/graph-editor` | `mountGraphEditor` |

### TaskView · derive

任务卡、任务图、审核交互可派生学习与研究视图

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `core.task.card` | `factory` | `@kaicreator/de-core/task` | `taskCard` |
| `ui.task-dag.mountTaskDag` | `mount` | `@kaicreator/de-ui/task-dag` | `mountTaskDag` |
| `ui.task-dag.mountReview` | `mount` | `@kaicreator/de-ui/task-dag` | `mountReview` |
| `ui.task-dag.registerDagCard` | `mount` | `@kaicreator/de-ui/task-dag` | `registerDagCard` |

### Lifecycle · keep

控件注册与挂载管理

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `ui.registry` | `factory` | `@kaicreator/de-ui/messages` | `elementRegistry` |
| `ui.lifecycle.controlledMount` | `mount` | `@kaicreator/de-ui/lifecycle` | `controlledMount` |


## Operation

### Job · keep

用户级作业与终态查证

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `job.submit` | `host-only` | `@kaicreator/de-job` | `submit` |
| `job.status` | `host-only` | `@kaicreator/de-job` | `status` |
| `job.logs` | `host-only` | `@kaicreator/de-job` | `logs` |
| `job.cancel` | `host-only` | `@kaicreator/de-job` | `cancel` |
| `job.result` | `host-only` | `@kaicreator/de-job` | `result` |

### Artifact · generalize

R4 Git 清单与 Artifact 独立版本的非 Git 来源

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `artifact.manifest` | `json-sync` | `@kaicreator/de-exchange` | `manifest` |
| `artifact.create` | `host-only` | `@kaicreator/de-artifact` | `create` |
| `artifact.inspect` | `host-only` | `@kaicreator/de-artifact` | `inspect` |
| `artifact.verify` | `host-only` | `@kaicreator/de-artifact` | `verify` |
| `artifact.resolve` | `host-only` | `@kaicreator/de-artifact` | `resolve` |

### Exchange · generalize

交接包、交换状态机与传输，分离 Agent 交接约定

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `artifact.exchange` | `json-sync` | `@kaicreator/de-exchange` | `exchange` |
| `agent.handoff.package` | `json-sync` | `@kaicreator/de-exchange` | `handoffPackage` |
| `exchange.transport.deliverArtifact` | `host-only` | `@kaicreator/de-exchange/transport` | `deliverArtifact` |


## Integration

### Git · keep

Git CLI 状态、版本与工作树

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `git.status` | `host-only` | `@kaicreator/de-git` | `status` |
| `git.diff` | `host-only` | `@kaicreator/de-git` | `diff` |
| `git.log` | `host-only` | `@kaicreator/de-git` | `log` |
| `git.resolve` | `host-only` | `@kaicreator/de-git` | `resolve` |
| `git.worktree` | `host-only` | `@kaicreator/de-git` | `worktree` |

### Rclone · keep

rclone 参数计划与结果解析

| 现有 ID | 使用形式 | 导入路径 | 导出符号 |
|---|---|---|---|
| `storage.rclone` | `json-sync` | `@kaicreator/de-exchange` | `rclone` |
