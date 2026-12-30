# 应用覆盖与建设 DAG

由 [roadmap.json](roadmap.json) 生成。以下为 R10.3 规划时的缺口基线，未宣称已接入任何应用。S01、S02 的当前交付见 [R10.4 验证记录](r104.md)，S03、APP01、U01 见 [R10.5 验证记录](r105.md)，APP02、D01、C01、O01 见 [R10.6 验证记录](r106.md)，I01、D02、C02 见 [R10.7 验证记录](r107.md)，V01 见 [R10.8 组合验收](r108.md)。

## A08 · 五类参考流程

- **Tally** 填写任务字段 → 保存记录 → 检索项目 → 在任务图中复核
- **xLearn** 切换界面语言 → 查词并播放例句 → 提交练习 → 离线保存进度
- **Model** 导入样本 → 校验配方 → 执行作业 → 固定模型与评价报告
- **Media** 导入素材 → 探测媒体属性 → 处理并展示进度 → 保存输出
- **Knowledge** 导入资料 → 解析文档 → 建索引并检索 → 引用来源

D 表示当前合同直接覆盖该步骤，P 表示可复用部分能力，M 表示缺该项通用合同，— 表示所选流程不要求。判断针对指定操作，不能推导整个产品已完成。复用线索可在 [入口清单](inventory.md) 查阅。

| 操作 | Tally | xLearn | Model | Media | Knowledge | 可复用入口或前置机制 |
| --- | --- | --- | --- | --- | --- | --- |
| 单文件读写及内容校验 | D | D | D | D | D | file.read、file.write、file.verify |
| 表单字段展示与回复 | D | D | D | D | D | ui.form.mountFields、core.fields.interactionReply |
| 文本规范化与去重 | D | D | D | — | D | data.text.normalize、data.text.dedup |
| 有向依赖分析 | D | — | D | D | — | core.dag.analyzeDag |
| Linux 用户作业与查证 | D | — | D | D | D | job.submit、job.result |
| HTTP 有界请求与读取 | D | D | D | D | D | net.http.request、net.http.stream |
| S01 Schema · 结构校验 | P | P | P | P | P | core.fields.validateFields |
| S02 Storage · 作用域键值存储 | P | P | P | P | P | core.history.memory、core.history.sqlite、core.storage.scopedHistory |
| S03 Record · 记录与分页 | M | M | M | M | M | S01、S02 |
| APP01 Config · 配置和偏好 | M | M | M | M | M | S01、S02 |
| U01 Progress · 进度与反馈 | P | P | P | P | P | ui.messages、ui.lifecycle.controlledMount |
| APP02 Localization · 本地化 | M | M | — | M | M | APP01 |
| D01 Search · 文本检索 | M | M | — | M | M | S03 |
| C01 Document · 文本与 Markdown 导入 | M | M | M | — | M | file.read |
| O01 Artifact · 非 Git 来源 | — | P | P | P | P | artifact.create、artifact.resolve、artifact.verify |
| I01 Model · 结构化生成 | P | P | P | — | P | agent.llm.fields、net.http.stream |
| D02 Dataset · JSONL 批次导入 | — | P | P | — | P | data.batch.distinctBatches、file.read |
| C02 Media · 音视频属性 | — | M | — | M | — | executor.run |
| V01 组合消费验证 | M | M | M | M | M | ui.form.mountFields、file.verify |

## A09 · 缺口和优先级

优先按所选场景中有缺口的数量、可解锁的后继和实装成本排序。R10.4 只做结构校验与作用域存取。配置和记录复用它们，进度单独验证。模型、数据集和媒体放在后面，避免依赖专用产品。覆盖来自场景推演，未测量调用频率。

身份、访问策略、密钥及模型选择先沿用宿主。跨端同步、缓存、服务管理、通用统计和原生客户端适配等待明确的消费需求，未列入当前建设承诺。

| 批次 | 节点 | 缺口场景数 | 差距 | 优先复用候选 |
| --- | --- | --- | --- | --- |
| R10.4 | S01 | 5 | 现有字段合同缺少可移植的错误定位 | 现有字段校验器，评估 JSON Schema 适配 |
| R10.4 | S02 | 5 | 历史和图存储绑定专用结构，缺通用存取合同 | Map、node:sqlite |
| R10.5 | S03 | 5 | 缺可校验的通用记录集合 | S02 与 SQLite 索引 |
| R10.5 | APP01 | 5 | 缺分层配置与偏好覆盖 | S01 与 S02 |
| R10.5 | U01 | 5 | 缺独立进度交互 | 原生 progress 与既有 UI 生命周期 |
| R10.6 | APP02 | 4 | 缺语言回退和格式化合同 | Intl 与宿主词典 |
| R10.6 | D01 | 4 | 组件检索不能直接用于用户资料 | SQLite FTS5 与分词适配 |
| R10.6 | C01 | 4 | 只有字节流，缺可引用内容块 | TextDecoder 与 CommonMark 解析库 |
| R10.6 | O01 | 4 | 现有来源要求 Git commit/tree | R4 清单与 File，新增独立来源版本 |
| R10.7 | I01 | 4 | 已有路由及结果解析，缺推理后端统一调用 | 成熟模型 SDK 或兼容 HTTP 接口 |
| R10.7 | D02 | 3 | 当前仅覆盖去重，缺流式记录解析与出处 | Node 流和 JSON.parse |
| R10.7 | C02 | 2 | 缺媒体格式、流与时长元数据 | ffprobe CLI |
| R10.8 | V01 | 5 | 需验证跨领域应用可替换性 | 独立消费项目与离线打包 |

## A10 · 分批建设与验收

批次表示建议交付顺序，前驱表示硬依赖。节点均从待实施开始。V01 汇总验证，不新增运行时接口。每批同时核对原 ID、正反例、离线消费及领域边界。

| 节点 | 主类 | 范围 | 前驱 | 验收条件 |
| --- | --- | --- | --- | --- |
| S01 | Data | Schema · 结构校验 | 无 | 任务与练习同用嵌套对象和数组，缺字段、越界及未知字段返回路径和错误码 |
| S02 | Infrastructure | Storage · 作用域键值存储 | 无 | 两个后端通过相同读写、删除、缺键、跨空间隔离测试，数据库重开后可读 |
| S03 | Data | Record · 记录与分页 | S01、S02 | 学习记录与任务条目共用稳定排序分页，重复 ID 和过期更新被拒绝 |
| APP01 | Application | Config · 配置和偏好 | S01、S02 | 默认值、应用值与用户覆盖可追溯，验证重置和用户隔离，不持久化凭据 |
| U01 | Interaction | Progress · 进度与反馈 | S01 | 学习与作业均可显示未知进度、取消和失败，卸载后无残余订阅 |
| APP02 | Application | Localization · 本地化 | APP01 | 中缅英缺词回退可预测，验证数字、日期与用户语言切换 |
| D01 | Data | Search · 文本检索 | S03 | 任务、词典与资料库可按作用域查找，报告中文及缅文召回与漏检，验证空结果 |
| C01 | Content | Document · 文本与 Markdown 导入 | S01 | 资料与课程保留段落定位，异常编码和超限输入不发布部分内容 |
| O01 | Operation | Artifact · 非 Git 来源 | S01 | 本地资料和媒体成果无需伪造 Git 来源，摘要篡改拒绝，旧引用仍可验真 |
| I01 | Intelligence | Model · 结构化生成 | S01、APP01 | 两个应用共用同一结构合同，拒绝截断和无效结果，模型选择交给宿主与 Workflow |
| D02 | Data | Dataset · JSONL 批次导入 | S01、O01 | 跨块中文、错误行号、取消、中断不发布与数据来源校验通过 |
| C02 | Content | Media · 音视频属性 | S01 | 课程音频和视频素材共用合同，缺工具或损坏文件明确失败 |
| V01 | Application | 组合消费验证 | APP02、D01、C01、O01、I01、U01、D02、C02 | 五条参考流程分别记录调用、失败与归属，至少两种领域验证同一基础合同，未验证项单列 |

依赖层由现有 core.dag.validateDag 计算。可直接使用 [graph.v1 数据](graph.json) 复核。

- 第 1 层　S01、S02
- 第 2 层　S03、APP01、C01、O01、U01、C02
- 第 3 层　APP02、D01、I01、D02
- 第 4 层　V01

运行 npm run --silent r10:ready 获取下一批；在参数中提供所有已经验收的节点，例如 npm run --silent r10:ready -- S01 S02。此命令仅计算，不写入通过状态。
