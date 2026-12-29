> 当前优先使用 [v0.3 设计与 R5.1 接入说明](task-chat-v03.md)。下文保留 R5 原始接口与验证记录。

# R5 · Task Chat 与可组合 Element

基于 R4 de32a60b。工作版本 0.1.0-alpha.6，alpha.5 留给既有离线派生测试。使用 Node 24 / npm 11。新增能力通过子路径导入，旧 mountChat、chatPage 和 18 个可序列化函数沿用原有契约。

## 快速体验

仓库根目录执行以下命令。浏览器打开 http://127.0.0.1:8276/examples/task-chat/ 。仅使用本地合成数据，切换场景会重置。

    npm ci --offline --ignore-scripts --no-audit --no-fund
    node packages/cli/de.mjs components
    python3 -m http.server 8276 --bind 127.0.0.1

微调样例支持输入“预算 80”并在新卡片中修改 Rank。任务拆解样例允许修改节点和验收选项，提交后显示 DAG。确认按钮只返回内存结果。普通文本未匹配时示例提示手工填写，未接模型。

## 复用接口

| 导入 | 接口 | 约定 |
|---|---|---|
| @kaicreator/de-ui/messages | mountMessages | 同一个会话挂载一次，提供 conversationId、selfId、messages、channel 和可选 registry。返回 update(batch)、cursor()、destroy() |
| 同上 | mountForm | 独立挂载或作为 ui.form 消息，fields 定义字符串、布尔、整数和数值，可设 enum、min、max、nullable、required。onSubmit 接收有类型的值 |
| 同上 | elementRegistry | 每个实例有独立注册表。内置 ui.form、ui.dag、ui.list v1，后两项复用只读视图。register(name,version,mount) 注册宿主受信函数 |
| 同上 | messageStore | 每个窗口最多 5000 条，从序号 1 起，以消息 ID 去重，重复 ID 冲突或序号碰撞整批拒绝 |
| @kaicreator/de-core/task | structuredTask | start 载入上下文与初值。advance 接收 edit、accept 事件，校验字段及业务规则，接受时才产生结果 |
| 同上 | flowTask | 将受信纯函数按依赖顺序组合，拒绝缺失引用和环。不调度外部工作、不执行清单内代码 |
| 同上 | taskProcessor | 对结构消息直接解码，文本先由注入的确定性 parse 解析。返回 null 则发出 interpret 请求，由宿主决定澄清、拒绝或选择模型 |
| 同上 | taskCard | 依据 allow 投影可见字段，返回 message 和仅服务端保存的 binding |
| 同上 | applySubmission | 校验绑定和修订，返回候选新状态及内部回执；相同请求重放保留最新状态。底层 submission 可用于编写宿主适配器 |

CLI 的 components [查询词] 只列出注册的组合入口。组件需要回调、上下文或 DOM，不能通过 de run 执行。

## 数据与交互

~~~js
import {structuredTask, taskCard, applySubmission} from '@kaicreator/de-core/task'

const task = structuredTask({
  fields: [{name:'rank', type:'integer', required:true, enum:[16,32]}],
  output: (values, ctx) => ({...ctx.proposal, ...values})
})
const state = task.start({id:'t1', values:{rank:16}, context:{proposal:{method:'example'}}})
const {message, binding} = taskCard(task, state, {
  actor:'user1', conversationId:'c1', messageId:'m1', interactionId:'i1',
  token:crypto.randomUUID(), sequence:1, allow:['rank']
})
// Send only message. Store binding on the server.
const incoming = {
  v:1, id:'r1', type:'element.submit', conversationId:'c1', replyTo:'m1',
  payload:{interactionId:'i1', token:binding.token, action:'submit_fields', values:{rank:32}}
}
const next = applySubmission(task, state, incoming, binding)
// After explicit host validation and confirmation of the current revision:
const accepted = task.advance(next.state, {kind:'accept', revision:next.state.revision})
console.log(accepted.result)
~~~

- channel.send(outgoing,{signal}) 只表示传输接收。channel.subscribe(push) 推送已提交数组并返回注销函数。出站消息不授予身份。宿主鉴权后补充 senderId 和 sequence，再通过 push 或 update 回送。连接恢复后从 cursor() 之后补读，序列必须是会话内连续序号。更大历史由宿主切窗，使用 after 保留原始序号再挂载。
- 每条入站消息有 v:1、id、senderId、sequence、conversationId、type、payload。文本使用 payload.text。组件通过 payload.element、version、props 选择本地挂载器。回执使用 type=receipt、replyTo=原卡片 ID、payload.status=accepted/rejected/replaced/expired。终结旧卡片后用新 ID 重新求证。只允许受信服务生成交互卡片或回执。
- 自定义 mount(host,props,emit) 可返回 lock 和 destroy。emit 缺失时只读。未知组件降级文本。组件不得将消息当 HTML 或可执行代码。可信服务应过滤字段、长度、属性、组件与消息范围。标量字段只处理顶层名称，不展开点号路径。
- 宿主负责把身份、当前任务定义版本、有效期、目标修订和 token 绑定。在同一事务内鉴权，按 actor、taskId、conversationId、请求 ID 检索 previous，调用 applySubmission，首次成功时持久化新状态与内部回执并消费交互。重放不重复写入。回执指纹包含原值，只可在受控存储中保留，不应写入日志。网络未确认时沿用原内容和请求 ID。
- suggest 只接收可信调用回执。宿主验证调用记录、取消状态和可写范围，过期建议不进入当前草案。用户复核后再用最新状态应用 candidate，第二次检查修订。上下文更换须由宿主使旧绑定和待决请求失效。模型选择、预算和授权沿用宿主规则，可复用 de-agent 的 selectModel 和 fitHistory。
- validate(values,context) 返回错误数组，编辑时也会调用，需容许中间态。必填完整性在 accept 检查。禁止把 accept 暴露为任意客户端命令。宿主另行核验结果契约，持久化、交付和外部执行分开处理。

## 两端接入与回退

[示例适配器](../examples/task-chat/ports.mjs) 仅生成命令数据，不发送请求。

- Tally 通过 appendForm 映射至 schemaVersion 1 的 formPatch。保留宿主字段白名单、敏感信息过滤、after、当前目标修订检查。不调用 complete。结束本轮、请求改图和派发走原有独立操作。
- xModel-Ext 通过 editDraft 生成 expected_revision 和完整 proposal。修订取自服务端当前草案快照，不复用聊天序号。示例仅适用顶层替换。手工编辑成功后重新载入草案并作废旧卡片。模型写回仍需在原宿主事务内拒绝过期结果，不能靠浏览器保证。确认草案和启动训练各自独立。
- 接入按只读、卡片提交、宿主确认逐步开启。切回旧入口时重新加载服务端记录，未完成卡片仅展示摘要。不要同时用两条写入路径提交同一动作。
- 本仓库不包含两端业务代码、私有样本或第二个运行时。尚未接入两端实际服务、真实模型或训练作业。

## 验证记录

基线 npm run check 为 226 项。R5 首次新增测试因尚未导出子路径失败。实现后全量 237 项通过，其中 11 项为新增 Node 用例。导出七包并离线空缓存安装，9 个组件入口可导入，18 个历史示例通过。另以 Chromium 143、Playwright 跑通 1280 和 390 宽度。复验时在启动上述静态服务器后另开终端执行以下命令。

    npm run check
    python3 examples/task-chat/smoke.py /path/to/chromium

本地额外比对了 Tally 666dd24d 的消息解析器和 xModel-Ext bc00afe9 的隔离 ChatStore 片段。前者接受表单事件，后者保留原目标并追加草案、拒绝旧修订，未启动执行。此项不属于仓库自带自动测试。未做两款完整安装应用的端到端回归。
