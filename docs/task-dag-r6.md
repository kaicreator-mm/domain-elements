# R6 Task DAG · 0.1.0-alpha.9

范围为独立组件、参考端口与离线验收。旧版 ui.dag.page、mountDag、ui.dag@1、Task Chat 和 18 个 de run 目标继续保留。R6 采用原生 DOM 和 SVG，编辑先走表单。未引入第三方画布、调度器、模型调用或网络依赖。

## 使用入口

在仓库根目录运行 Node 24 和 npm 11。浏览器示例通过本机静态服务器提供，页面地址为 [交付计划](http://127.0.0.1:8276/examples/task-dag/)。

~~~sh
npm ci --offline --ignore-scripts --no-audit --no-fund
node packages/cli/de.mjs components DAG
node --input-type=module -e "import {graph} from './examples/task-dag/fixtures.mjs'; console.log(JSON.stringify(graph))" | node packages/cli/de.mjs dag
python3 -m http.server 8276 --bind 127.0.0.1
~~~

在示例中点击历史卡片节点可定位计划。添加 B→C 可查看影响；添加 D→A 会诊断 CYCLE。撤销后重新预览。演示只在本地保存草案，完整提交路径参见 [事务测试](../tests/r6-store.test.mjs)。

| 项目 | 入口与交付 | 验证 |
|---|---|---|
| R6-01 | 合成样例、旧入口兼容、CLI 组件登记 | 原有用例与新增 v1 对照，de components 全部可解析 |
| R6-02 | de-core/graph、de-core/dag | 索引、上下游、只读子图、端口、非递归强连通分量与稳定层级 |
| R6-03 | de-core/task-dag、de-core/graph-change | 作用域、尝试、数据版本、旧图删除影响、控制依赖重查、事件缺口 |
| R6-04 | de-ui/graph | 图与列表、键盘、受控选择、搜索、缩放、适宽和降级 |
| R6-05 | de-core/graph-store | 候选重算、内存和 SQLite 事务、审核占用、重放与事件 |
| R6-06 | de-ui/graph-editor、de-ui/task-dag | 设计、监控、详情、部分重审、ui.dag@2 导航 |
| R6-07 | [参考适配](../examples/task-dag/ports.mjs)、[契约回放](../examples/task-dag/replay.mjs) | 两宿主实际契约隔离回放。完整应用单独签收 |
| R6-08 | [核心回归](../tests/r6.test.mjs)、[浏览器回归](../examples/task-dag/smoke.py)及事务测试 | 独立反例复核、离线安装、性能与兼容性 |

表中入口均加 @kaicreator/ 前缀。浏览器可按示例直接导入相对 ESM 文件。graph-store 在 Node 使用内置模块，不随浏览器模块加载。

## 结构与任务

~~~js
import {analyzeDag} from '@kaicreator/de-core/dag'
import {mountGraph} from '@kaicreator/de-ui/graph'

export function view(host,graph) {
  const model={graph,...analyzeDag(graph),complete:true,selection:null,mode:'设计'}
  if(!model.valid)model.diagnostics=['存在环，当前仅供排查']
  const ui=mountGraph(host,model,{select(selection){
    model.selection=selection
    ui.update(model)
  }})
  return ui
}
~~~

- graph.v1 的字段可对照 [最小夹具](../examples/task-dag/fixtures.mjs)。ref 的 host、scope、graphId、revision 都是非空字符串。sourceDigest 由宿主固定。节点和边只用图内 ID。通用图允许环，validateDag 对环抛错，analyzeDag 返回 valid、layers、cycles 和 blocked。blocked 只列环以外的受阻后代。规则引用由宿主展开全部依赖，reference 边仅供导航。
- 结构上限为一万节点、四万边、每节点 256 个端口。另有 JSON 深度 32、访问值数量和约 4 Mi 字符限制，CLI 输入为 4 MiB。端口使用方向、typeRef 和 many 校验。普通 control 边只绑定节点，data 边必须指明端口。graphIndex.walk 包含起点，subgraph 缺少写入所需的完整结构。
- bindTask 的第四参数须来自服务端实例登记，不能从客户端绑定复制。自动节点无需实例。Task.confirm 得到的结果仅能作为提案来源。follow 必须使用新实例、同目标的合法上下文和新权限。逻辑轮次与物理 thread 分开。
- selectionIndex(graph, locators) 用宿主授权名单建立严格解码器。省略名单只用于完整、可见的源图，显式空名单不允许任何选择。run 需 runId、attemptId，expanded 需 sourceRef、baseId、cellId，diff 需 reviewId、side。服务端按主体校验每个目标。
- projectTasks 消费绑定 ref、sourceDigest 的可信 overlay。rows 按 nodeId 关联。outputs[port] 提供 artifact 和 version；inputs[port][edgeId] 另含 node、port、bindingVersion。来源缺失或过期时禁用运行。只有明确的 ready、satisfied、current、授权、非观察、空阻断、在线完整监控和运行尝试绑定才保留 run。暂停和取消分别检查。执行端必须重新鉴权和核验当前事实。runCursor 返回 apply、duplicate 或 reload，缺口后必须回读并重建。
- graphDiff 比较新旧图并标记直接变化、潜在数据影响和门禁重查。保留宿主实际失效判断。applyChanges 支持 add、replace、remove 与 Node 或 Edge 组成的六种操作。删除节点时需一并处理关联边。预检针对整个候选。业务顺序变更交给宿主翻译。

## 审核、重放与存储

~~~js
import {graphService,sqliteGraphStore} from '@kaicreator/de-core/graph-store'

export function service(db,authorize,basis) {
  return graphService(sqliteGraphStore(db),{authorize,basis})
}
~~~

authorize(actor, action, ref) 只有明确返回 true 才放行。actor 来自可信会话。basis(ref) 同步读取权威输入、策略、上下文和草案组合版本。两者不得依赖客户端提供的判断。可注入 dialect、translate、validate、impact。回调只处理同步纯数据，外部业务事实须纳入 basis。SQLite 使用独占本次工作单元的连接和 BEGIN IMMEDIATE，默认 busy_timeout 3000ms。锁等待超时由宿主使用同一请求 ID 有界重试。内存实现只在进程内有效。

1. initialize(actor,graph) 仅用于可信初始化且目标必须不存在。正常增量操作从 read 或 head 读取基线。
2. preview(actor,proposal) 接收 graph.proposal.v1，必填 proposalId、base、basisRef、origin、dialect、payload。服务端保存候选、影响和过期时间，返回 review、candidate、diff、effects。宿主只向用户展示经授权的脱敏内容。
3. commit(actor,base,reviewId,requestId) 重新检查主体、权限、版本、撤销、有效期和完整候选。一次审核只有一份原回执。相同请求键更换审核会冲突。部分接受先重建候选，再走新审核。单机参考实现限定由同一主体预览与确认；多人职责分离由宿主管理。
4. events(actor,ref,after) 每次最多返回 100 条持久化事件，随版本和回执原子提交。消费方保存游标、按原请求去重。applied 仅代表图版本写入。外部执行、对账和补偿由宿主负责。revoke 可撤回未受理审核。
5. 存储在服务端持有完整提案，宿主负责访问控制、留存和清理。不能把 SQLite 文件作为公开静态资源。已有宿主采用自身事务和 outbox，避免第二份权威数据。

## 交互边界

- mountGraph 返回 update、focus、fitView、destroy。模型包含 graph、layers、complete、selection，可注入 locators、status 映射与 diagnostics。选择变化由宿主更新，失效通知 selectionInvalidated。超过 1000 节点、4000 边或单节点 128 个前置改用列表。不会截断源图。小屏默认列表。应用可以通过 layout 和 registry 替换布局与节点、端口、边和组渲染。
- mountTaskDag 通过 details(selection,signal) 与 inspector 插槽查看详情，丢弃迟到结果。根据完整运行定位器与同版本状态发送 intent。跨范围切换前可用 leave 保留未提交输入。切换主体必须清除旧订阅、授权名单和草案控制器。
- draftJournal 按主体、选择和逻辑会话维护内存草案。begin 在请求发送时绑定编辑代次；settle 只清除对应代次已应用的草案。跨页面或进程恢复依赖宿主持久化。mountGraphEditor 只接受完整可编辑源图，preflight 必须同步返回 true 才发出意图。使用 invalidate 清除旧预览。
- mountReview 要求服务端审核对象、base、完整授权视图、canConfirm 和可信 authorizedReview(review,diff,ref) 回查。选取一部分仅触发 preview，不能提交原审核。业务 effects 必须由宿主在确认前展示。registerDagCard 将 ui.dag@2 注册到 R5.1 registry。按会话解析 cardId，核对历史 ref，只导航，不发送表单或执行消息。

## 独立审核与复验

核对 R01–R12。核心和界面分别独立审查并复测，发现的问题已直接修改。

| 反例 | 结果 |
|---|---|
| R01、R05 缺身份、删除输入、上游换版、未知执行状态 | 不授予运行，保留独立的停止权限 |
| R02、R03、R08 丢边、截断、错误操作类型、非法展开和顺序变化 | 原图校验，超限降级；拒绝数组伪装的操作，顺序变化单列 |
| R04、R11 跨项目、跨运行关联、旧状态、空映射、缺失差异侧 | 严格校验完整定位与服务端绑定；旧状态不显示 |
| R06、R10 同审核竞争、撤权回放、事务句柄逃逸、进程中断 | 双 worker 返回同一回执且仅一条事件。失效句柄报 TX_CLOSED，中断重开无残留 |
| R07、R09、R12 选择删除、失效卡片、乱序详情、重复请求、部分确认、旧预览 | 失效清空；仅导航；新编辑保留；部分变更重新预览；撤销清理旧结果 |

复现命令在仓库根目录执行。浏览器测试另开终端运行，需要上文静态服务、Python Playwright 和本机 Chromium。

~~~sh
npm run check
node --test tests/r6.test.mjs tests/r6-store.test.mjs
python3 examples/task-dag/smoke.py /path/to/chromium
python3 examples/task-chat/audit.py /path/to/chromium
python3 examples/task-chat/smoke.py /path/to/chromium
node tools/bundle.mjs export /path/to/empty-dir
node tools/bundle.mjs verify /path/to/empty-dir
~~~

本轮 Linux、Node 24.24.0 实测 276 项通过，0 跳过。七个包从本地 tgz 和空 npm 缓存安装，33 个组件可解析，de dag 输出与 SDK 一致。浏览器两种宽度均通过新旧回归。合成 200 节点、400 边，预热 3 次后取 30 次。下表为同步挂载并强制布局、选择更新并强制布局的毫秒数，非真实设备整页加载时间。采样 JS 堆各约 8 MiB，卸载后组件根无残留子节点。

| 视口 | 布局 p50 / p95 | 初次挂载 p50 / p95 | 选择 p50 / p95 |
|---|---|---|---|
| 1280 × 850 图 | 0 / 0.2 | 12.1 / 22.7 | 12.8 / 26.4 |
| 390 × 850 列表 | 0 / 0.1 | 9.1 / 14.0 | 9.1 / 17.5 |

## 两宿主验证范围

使用可信本地源码和合成夹具执行以下命令。外部契约和测试数据不随本仓库分发。

~~~sh
node examples/task-dag/replay.mjs /path/to/teams/graph.ts /path/to/matrix-validation.json
~~~

- 阶段宿主基线 666dd24d。使用真实 parseGraph 与 parsePatch 回放七类补丁和越界拒绝。statusRef、statusDigest 由宿主固定；observe 未明确为 false 时保守禁用。需另行验证完整审批、冻结、checkpoint、outbox、派发与对账。
- 模板宿主基线 bc00afe9。使用真实 validate_template 对测试矩阵编译，将其 JSON 输出传入回放。三个基础节点对应 13 个展开单元、12 条依赖。拒绝未知映射和过期摘要。展开图只读。模板写入由宿主执行 expected_revision 条件检查，另行验证真实草案并发、服务端预检和撤销。
- 组件与参考适配器复核通过。没有修改其他仓库、触发外部执行或进行生产环境验收。接入时先读后写，保留旧入口；回退先关闭新写入，保留版本、事件和待对账记录。
