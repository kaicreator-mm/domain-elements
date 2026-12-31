# R12 · Domain App Integration & Discovery

基线为 R11.2 的 61e116f。范围限于 domain-elements。复用 de discover、现有合同生成器、Node Intl.Segmenter、Map、SQLite 与 R10.8 的离线消费环境。没有引入模型、网络查询或新的运行时依赖。仅供集成测试的 MarkdownIt 由宿主提供。

## R11.2 第 9 节逐项处理

| P2 | 改动与边界 | 验证 |
|---|---|---|
| 01 | validateSchema 保留旧类型标识，补 boolean 常量和 segment 联合定义；validateFields 补 SCHEMA | 嵌套对象与数组的键和整数索引 |
| 02 | Dataset 补预检、字节块、解码、空行和空数据集失败码。errorFields.line 只用于处理具体行的错误 | 既有导入回滚用例，新增字段核对 |
| 03 | Config 补 SCHEMA、DEFAULT；Search.refresh 补 CLOSED、TEXT、DENIED、LIMIT | 实测枚举字符串设置 maxLength 后仍可抛 LENGTH，故保留该码 |
| 04 | graphIndex、GraphDiff、DAG 补图结构、端口、基数和引用错误；distinctBatches 标明 CONFIG/LIMIT 的 message | 普通 Error 与 coded error 分开断言 |
| 05 | 所有 29 个 host-only 入口显式 usage.requiresHost=true，kind 保留原有导入方式 | plan 仍拒绝，宿主负责授权 |
| 06 | Draft 六个方法的参数、快照、返回值和 Graph 的四个 Map、walk、subgraph | 真实编辑、确认与图遍历 |
| 07 | ICU 分词、汉字相邻双字、英文复数、标识符分词、逆文档频率加权和最多 8 个非字面候选 | 精确 ID 保留，重名符号用完整 ID 消歧，排序仍有局限 |
| 08 | memoryStorage 明确宿主持有 Map，同一作用域重开保留内容 | Map 重开读取 |
| 09 | Layout 拒绝稀疏数组、空白或超长 ID、非法选项及非有限坐标 | invalid-layers、invalid-options 和合法零间距 |
| 10 | 本地记录和 local records 同时召回记录存储与列表，明确分页意图时列表优先 | 短查询 20 例无指标下降，不保证所有模糊词排名不变 |
| 11 | 真实 MarkdownIt CommonMark 模式，宿主将令牌行号适配到 documentBlocks 的 walker；Linux 重跑 | 标题、正文、围栏代码、CRLF、跨块 UTF-8。只验证这些节点 |
| 12 | 复用 r112-score 做多轮独立计分，原句排名与改写最佳排名分别输出 | 合成计分正反例已验，真实重复盲测待本地 |

## 复现与限制

- Node 24 运行 `npm run check` 和 `npm run r12:accept`。后者用空 npm 缓存安装 13 包，执行 5 条组合流程及 R11.1、R11.2、R12 离线专项。Tally 样例覆盖记录版本冲突、检索和 DAG；xLearn 覆盖学习偏好、权限与离线重开；xModel-Ext 覆盖导入、截断处理和工件。这些是仓内合成流程，实际应用接入仍需在各应用验证。
- 有 markdown-it-py 的宿主运行 `node examples/r12/commonmark.mjs /usr/bin/python3`。在 Linux 的系统 Python 3 中使用 markdown-it-py 3.0.0，默认 Python 环境没有该包。没有从请求或清单加载程序。
- `node examples/r12/lookup.mjs` 每行按原文仅调用一次。公开 16 题基线 Top1、Top3、found 均为 4；当前分别为 15、15、16。文件完整性题的 file.verify 排第 4。开发者可见样本不能替代独立盲测。历史短查询仍为 15、19、20。保留 256 个 UTF-16 单元的输入上限。
- 首批五组测试在基线失败。发现 graphIndex 新增 calls 时旧消费端同时要求 methods，已同步补齐。使用宿主标记和静态绑定，禁止直接执行发现结果。原 104 描述符、18 条连接、18 项同步执行保持一致，86 项仍禁止同步执行。
- 控制器私下准备 pairs.json，按 C01 至 C28 顺序每行为 [原始需求,目标ID]，使用 JSON 数组，冻结历史目标和原文。运行 `node tools/r12-review.mjs pairs.json round1.json round2.json`。后两份为不同全新上下文实跑的 40 例摘要，格式见 ../r11/R112.md。超过长度上限记为未命中。脚本只复算，不证明两个文件独立，控制器须核查来源、代码、退出码和断言。合成正例及禁止目标被执行的反例分别退出 0、1。
- 报告每轮原始和泛化成绩、最小值与最大值，不取最好轮次。原句首查对照 R11.2 的 11/28，超限和无匹配保留分母。原 28 题与公开 16 题严格分开。每轮维持 R11.2 验收目标和泛化最终 10/10。复验前不对原题提升作结论。

实施方在 Linux x64、Node 24.24.0 实测全仓 422/422，跳过 0，R11–R12 专项 35/35，离线专项 10+7+5，Node 组合 15/15。104 个精确 ID 及 216 个 ID.method、symbol.method 查询均命中首位。Windows、原生浏览器和原题多轮消费待复验。

[R12.4 · Tally 消费侧兼容性与升级边界](R124.md)
