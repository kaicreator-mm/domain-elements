# R11 · 面向 LLM 的输入输出合同

当前版本详见 [R11.2 首次调用与复验](R112.md)。上一轮见 [R11.1 调用方法、事件与示例](R111.md)。以下保留 R11 基线。

以 R10 的 256af86 为基线。104 个描述符都有输入和输出引用。已补齐原先两侧为空的 61 项，包括 44 个 factory、13 个 mount、4 个 host-only。只增加发现元数据和工具，包版本、宿主授权、业务实现和 18 项 CLI 执行白名单保持原样。

## 从需求找到可用入口

在仓库根目录可将下方的 `de` 替换为 `node packages/cli/de.mjs`。安装 CLI 包后可直接用 `de`。每次调用只返回一个 JSON 信封。程序接口从 `@kaicreator/domain-elements-cli` 导入同名函数，直接返回结果。

~~~sh
de discover 检索
de discover record-store
de contract core.record.sqliteRecords
de contract core.search.sqliteSearch
de connect core.record.sqliteRecords core.search.sqliteSearch
~~~

1. discover 用单个子串查询名称、标识符、别名、合同引用、签名字段、类型或返回方法。省略查询列出全部 104 项。先用短词缩小候选，再查详情。搜索没有语义推断。
2. contract 接受精确 ID。先检查 entry、symbol、use、runtime、effects 和 requires。61 个新增签名见 signature。其余 43 项保留已有引用，signature 为 null。18 个同步入口继续用 describe、resolve 和 run。25 个原有宿主入口查对应包的 SKILL.md 和公开绑定。
3. connect 接受来源 ID 和可选目标 ID。只返回显式审核过的单步候选。未知 ID 报 UNKNOWN_ELEMENT，已知但未覆盖的组合返回空数组。空数组表示缺少已审核的路径。禁止推断可直接执行。
4. 宿主独立选择受信任的实现，提供授权、剩余参数和清理。命令不会根据查询导入模块、安装依赖、打开数据库、挂载页面或调用模型。模型不能决定凭据、权限或自动提交。

## 如何读合同

| 信息 | 含义 |
|---|---|
| inputs | 一个带 revision 的参数列表引用，ID 为入口 ID 加 .args。保留位置顺序，六个零参工厂的 parameters 为 [] |
| outputs | 一个带 revision 的结果类型引用。同一类型代表相同用途的值或接口，仍需检查运行环境、作用域及语义 |
| signature.mode | 55 个 sync、5 个 promise、1 个 async-iterable。后两者的 result 分别描述等待后的值和每次产出的事件 |
| parameters | 数组下标是 JS 参数位置。name 是调用说明中的名称。required 表示是否必须由调用方提供，省略中间参数须保留 undefined 位置 |
| fields | 对象属性或数组元素属性，亦有独立 required。requiredWhen 描述条件必填项，例如 Markdown 需要 parser、COMPLETE 需要 value |
| constraints | 补充跨字段静态约束。when 为条件，exactlyOneOf 为二选一，forbidden 为禁止字段，nonEmpty 为非空对象，nonBlank 为非空白字符串；仍不是可执行校验器 |
| type | 名义类型。竖线分隔候选，方括号后缀表示数组。true 和 false 表示字面量。callback、HTMLElement、Map、DatabaseSync、AbortSignal 均由宿主提供 |
| result | 结果类型及可用的 fields、methods、variants 或 conformsTo。方法名描述可用能力；R11.1 的 calls/invoke 展开具体方法参数和返回语义 |
| definitions | R11.1 追加的名义类型定义。用于展开 object-schema、graph-v1/port/endpoint 等嵌套结构，不改写旧参数或结果路径 |
| sameAs / bindFrom / greaterThan | R11.1 的身份与游标约束：与同名字段绑定、由指定 snapshot 构造事件、序号严格大于基线 |
| safe / nonBlank / requiresTrue / onGap | 安全整数、非空白文本、回调必须严格返回 true，以及游标缺口后的 reload 策略 |
| callbacks.direction | host-option 是宿主工厂选项；subscribe-argument 是挂载器传给宿主 subscribe 的回调参数。unsubscribe 为取消订阅函数，host-result 保留宿主结果 |
| result.semantics | R11.1 区分 newly-accepted-only 与 full-window；messageStore.merge 返回本次新接受消息，messages 返回完整窗口 |
| failures | 常见错误码或失败类别，包括后续调用返回接口时可能产生的错误。校验失败也可能通过结果分支返回 |
| additionalFailures | R11.1 对旧签名追加的错误码，保留既有 failures 不变；implementation 委托错误原样传播 |

这是供选择和绑定使用的静态说明。对象字段列出关键结构，领域自定义类型、回调行为、范围约束和条件关系仍由对应实现校验。不能把签名当成可直接交给 JSON Schema 校验器的完整规则。复用 core.fields.validateSchema 处理符合其字段规范的 JSON 值。任务绑定、回执、数据库、DOM 和函数不可作为任意 JSON 在进程间传递。

## 如何使用组合建议

Record → Search 返回 position 0、path records、type record-store、remaining 包含 fields。runtime 为 node，effects 包含 storage 和 host-callback。下面的宿主代码使用可信静态导入。db、scope、authorize、schema 和 query 由宿主提供，schema 须声明字符串字段 title。

~~~js
import {sqliteRecords} from '@kaicreator/de-core/record'
import {sqliteSearch} from '@kaicreator/de-core/search'

export function findTitles(db,scope,authorize,schema,query){
  const records=sqliteRecords(db,scope,authorize,schema)
  const search=sqliteSearch(records,['title'])
  try{
    search.refresh()
    return search.find(query)
  }finally{search.close()}
}
~~~

| 已核对路径 | 数量 | 宿主动作 |
|---|---:|---|
| 两种 KV → Config | 2 | 绑定偏好定义和默认值，保持同一身份 |
| Record → Search | 1 | 指定字段，刷新索引并关闭 |
| 两种 History → scopedHistory | 2 | 提供专用存储、作用域和授权回调 |
| 两种 GraphStore → graphService | 2 | 提供授权与基准回调，保持事务同步 |
| applyChanges → analyzeDag / validateDag，graphIndex → analyzeDag，validateDag → layeredLayout | 4 | project 为 graph 或 layers 时先取相应字段 |
| structuredTask → definition / processor | 2 | 分别绑定 options.implementation 或 task |
| 字段注册、草稿、消息注册 → 对应 UI | 3 | 绑定 DOM 和回调，负责解除订阅及销毁 |
| File.read → Document / Dataset | 2 | 每次消费重新打开字节流。JSONL 导入另需来源、字段规则和事务接收器 |

共 18 条。project 为 null 时使用完整返回值。position 是目标参数下标，path 是其逻辑路径。remaining 只列本次绑定后目标仍需的必填参数或同级字段，来源参数、可选项和领域条件需另查合同。运行环境取交集，副作用通过已有 resolveEffects 合并必需依赖。候选不代表已授权或已执行。不要把非同步入口交给 de run。模型输出到任务提交没有自动连线。

## 维护与验收

- [签名源](../../tools/signatures.mjs) 通过 [索引构建器](../../tools/components.mjs) 写入 CLI 的 index.json。[发现与组合](../../packages/cli/discovery.mjs) 使用固定路径表。修改后运行 `npm run catalog` 和 `npm run r108:render`，禁止手工修改产物。
- [历史兼容检查](../../tools/r10-inventory.mjs) 先核对新增引用，只在历史投影中移除新增签名、恢复对应空列表及 R11 修正前的四项保守副作用声明，再对照 R10、R10.6、R10.5、R10.4 和 R9.1 的固定摘要。实际用户和分类工具收到完整的新引用与修正后的直接副作用。
- [专项测试](../../tests/r11.test.mjs) 复核导出、调用类别、零参工厂、条件字段、分支、异常、CLI 边界和组合。直接测试 KV → Config、Record → Search 与 DAG → 布局。其余组合在下述独立示例中执行。
- `npm run r108:accept` 使用离线安装的 13 个包检查 104 个描述符、61 个签名、18 条建议并执行原有五条合成流程。无需模型、用户数据或真实业务系统。媒体示例需本地 FFmpeg 和 ffprobe。
- 经验：JS 函数的 length 在首个默认参数前停止。distinctBatches 虽有默认对象，缺少 kind 仍会失败。selectionIndex 可省略 locators，mountForm 可省略 onSubmit 进入锁定状态。不要只凭 arity 或相同方法名推断可替换性。

## 独立消费记录

- Node 24.24.0 下 `npm run check` 通过 396/396，其中 R11 专项 9/9，失败、跳过和取消均为 0。空缓存安装、五条参考流程及历史摘要门禁通过。
- 运行 `node examples/r11/compose.mjs`。[Node 消费示例](../../examples/r11/compose.mjs) 静态导入组件，用临时 SQLite、本地文件和合成数据实际执行全部 15 条支持 Node 的组合，再按连接描述逐项对账。
- 用仅监听回环地址的静态服务器从仓库根目录打开 [浏览器消费页面](../../examples/r11/index.html)。首次载入后再点九次“再次验证”。Chromium 131.0.6778.0 下 10 轮均通过三条仅浏览器支持的组合，包含输入事件、草稿回读、过期卡片拒绝和挂载销毁。另回归 R10.8 页面的合成 WAV 播放、进度和表单状态 10 轮。未出现控制台、页面或请求错误。
- 合计执行 18 条不同路径。没有调用在线模型、真实产品服务或业务数据。Windows 原生浏览器、Windows 离线包以及实际 LLM 对入口的选择质量未在本环境验证。

后续独立 Windows、合同整改与 LLM 消费复审见 [独立增量审核与本地验证](INDEPENDENT_VALIDATION.md)。该轮合同与运行时门禁通过，LLM 消费为 PARTIAL。R11.1 的同题集复验、12 例泛化与后续整改见 [R11.1 本地独立验证记录](R111_LOCAL_VALIDATION.md)。
