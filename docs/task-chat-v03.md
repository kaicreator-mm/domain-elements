# 统一 Task 与 Task Chat v0.3 · R5.1 实现边界


最新增量见 [R5.1 对抗审核与接入修订](task-chat-audit.md)。
2026-12-29 · 组件层设计基线，0.1.0-alpha.7。上游为 R5 490309b。旧文本 Chat 和 18 个 CLI 函数兼容。

## 定案

Chat 和 DAG 引用同一份 Task 定义与实例。Task 的逻辑身份由 definitionId 和 version 组成，业务实例以 id 唯一标识。nodeId 只是 DAG 位置。一个实例可独立完成，也可在 DAG 内完成。Conversation 是交互记录，Run 是一次执行尝试，二者都不等于任务实例。宿主保存它们的关联。查看历史不创建实例，继续修订时才创建新的实例和会话，禁止把原执行授权复制给后继。

| 组件 | R5.1 公共 API | 边界 |
|---|---|---|
| Task | de-core/task 的 defineTask、structuredTask | 同一任务允许 Chat 或 API 编辑。结构字段由 Schema 限定，结果由 checkResult 再验 |
| 数据流 | de-core/task 的 flowTask | 受信函数的计算子组件，无调度权；生成 DAG 和执行 DAG 分开 |
| Task Chat | taskProcessor、taskCard、applySubmission | 按绑定处理文本或标量，模型仅返回有归属和字段范围的候选 |
| Chat | de-ui/messages 的 mountMessages、mountForm、mountEditor | IM 展示、输入编辑、卡片、修改状态和通道。不得在前端实现业务授权 |
| 展示缓存 | de-ui/messages 的 messageStore | 旧名保留。新 after 参数支持窗口基线，继续使用宿主原始序号 |
| 消息历史 | de-core/history 的 memoryHistory、sqliteHistory | 同步 append 和 list，按会话去重，SQLite 可加入外部事务 |
| 宿主 | Tally / xModel-Ext | 持久化任务、场景进入上下文、权限、外部调用、调用预算、业务结果和执行 |

以上包名均加 @kaicreator/ 前缀。node packages/cli/de.mjs components 可列出 13 个入口。

## 最短接入路径

~~~js
import {defineTask, structuredTask} from '@kaicreator/de-core/task'
import {sqliteHistory} from '@kaicreator/de-core/history'
import {DatabaseSync} from 'node:sqlite'

const task=defineTask({
  id:'estimate',version:'1',goal:'确认预算',
  implementation:structuredTask({fields:[{name:'budget',type:'number',min:0,required:true}]}),
  checkResult:v=>Number.isFinite(v.budget)
})
const initial=task.start({id:'work-1',nodeId:'N1',contextVersion:'inputs-v1'})
const {state}=task.advance(initial,{...task.snapshot(initial),kind:'edit',values:{budget:80}})
const shown=task.preview(state)
// 保存用户实际看到的 shown。确认时从宿主重新取得 current 并比较。
const current=state
const accepted=task.confirm(current,shown)
const revision=task.follow(accepted.state,{id:'work-2',nodeId:'N1',contextVersion:'inputs-v2',values:accepted.result})
const db=new DatabaseSync(':memory:')
const log=sqliteHistory(db)
log.append({id:'m1',v:1,conversationId:'chat-1',senderId:'host',type:'text',payload:{text:'已确认预算'}})
console.log(revision.relation,log.list('chat-1',{after:0,limit:50}))
db.close()
~~~

1. 由可信宿主分配不可复用实例 ID，验证 definition、project、node、操作者、上下文和当前版本。上下文变化要更新 contextVersion 并撤销旧交互。快照仅用于乐观并发，不能代替鉴权。业务值或规则发生变化必须改变相关版本。
2. taskCard 只把 message 发往 UI，服务端保管 binding。根据身份、动作和令牌验证后在同一事务中比较业务版本、消费交互、记录回执、保存新状态。不要把任意客户端 JSON 直接传给 advance。模型回执须走服务端调用记录、取消检查、字段复核和用户求证。
3. 默认预算是每实例 100 次被接受的用户输入。一个 edit 或一条单独记录的 message 各占一次，单轮不能重复计数。工具回执、模型响应、系统消息和重放不计。未知文本由宿主决定是否接纳并计数，不能把该预算作为模型调用上限。用尽时仍允许确认或接续。新实例重新计数，宿主应另控关联链总预算。
4. mountMessages.isDirty() 汇总编辑器、表单、发送中和卡片等待状态。宿主确认前先检查，再用已显示快照确认。明确拒绝用 error.definitive=true，未知结果保留请求号；同挂载内可用原消息 ID 回送或用 receipt.payload.requestId 关联。跨刷新待决请求仍需宿主保存和重放。
5. 消息存储只保存可信、脱敏后的 JSON，凭据、令牌和业务回执指纹不入历史。按会话从 1 递增，list 按 after 排他补读。原始消息历史不承担草案写入、待发队列或任务授权。窗口切换需重挂载并提供 after；跨页卡片必须由宿主恢复终态，状态不明只能读。
6. accepted 与 cancelled 不接受新编辑。follow 生成 revises、retries 或 continues，仅传递显式给定的字段。宿主应封存已接续的旧任务并防止并发重复创建。执行重试仍由原工作流负责。

## 纠错与放行

- A1：示例阻止未提交时确认或用文本替换卡片，提交后确认绑定已展示版本。已确认历史可读，可新建关联修订。
- A2：editDraft 保留同一草案之前的顶层变更，再覆盖当前补丁。xModel-Ext 的真实模型迟到写入仍需在其存储事务内修复。
- A3：解释请求保留可写集，候选绑定任务及修订。撤权、调用去重和项目隔离仍由宿主执行。
- A4、A7：已支持当前挂载内请求补认与 after 窗口。跨进程发件箱、断线恢复、跨页回执需消费端验证。
- A5、A6：未接入真实派发、训练、审批或任意图编辑。示例只预览图，确认结果不触发执行。

核对了 domain-harness 0.11.11 提交 7775242 的 consumer-kit/templates/shared/sdk-only.mjs 与 workflow-development 指南。工作流执行仍应走 WorkflowElement、StandardWorkflowSession 和结果分发接口。defineTask 为本地组合层契约，未修改上游 SDK，未验证真实 SDK 包联调。

## 复验

按 docs/task-chat.md 的命令执行 npm run check 和浏览器 smoke。测试文件 tests/task-session.test.mjs 包含多轮字段、模型候选、旧确认、关联实例、预算、两种历史、SQLite 事务回滚和跨窗口补读。演示使用内存合成数据，刷新即清空。切换旧版本时仅回读已保存数据，不要让两个版本同时写入。

本轮本地验证：Node 24 全量 245/245。新增的 A2、A3 测试先失败后通过。组件目录从 9 个扩至 13 个，更新了条目数与唯一 ID 数两项断言。Chromium 143 在 1280 和 390 宽度通过。七包空缓存离线安装后，本文示例、13 项组件导入和 18 项 CLI 校验通过。未在真实宿主完成并发验收。
