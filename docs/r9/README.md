# R9 · Engineering Foundation

基于 R8 验收提交 `96fe157ba286a542c910e54f5f86b1769190240c`，版本 0.1.0-alpha.12。见[设计七原则](../design-principles.md)和[任务依赖](tasks.json)。分支只交付源码与验证记录。

## 能力与实现选择

| 节点 | 场景与入口 | 复用范围和限制 |
|---|---|---|
| A01 | 项目原则、固定合同与负例 | R8 Host 描述、权限归宿主、按需加载 |
| A02 | artifact.create / inspect / resolve / verify，固定跨项目成果 | R4 Manifest、R8 File、Node Crypto。首版适用带 Git 来源和交接信息的工件。仓库与持久化由宿主负责 |
| G01 | git.status / diff / log / resolve / worktree，隔离复核 | Git CLI 负责版本语义，R8 Executor 绑定本机或远端。只接受明确的版本和宿主指定的工作树位置 |
| N01 | net.http.request / stream，获取外部数据 | Node 24 原生 Fetch 与 AbortSignal。固定源、显式方法、无自动跟随重定向或业务重试 |
| J01 | job.submit / status / logs / cancel / result，跨连接管理 Linux 作业 | systemd-run、systemctl、journalctl 和 R8 Executor。任务在用户管理器存活期间独立于调用进程 |
| I01 | 发现、导出、Skill 和离线消费 | 13 包、92 个描述符、18 项同步执行白名单。新增 16 项仅供 Host 调用 |
| V01 | 单元、临时消费者、跨能力组合及真实工具验证 | 见[验证记录](validation.md) |

四包无新增第三方 npm 运行依赖。外部命令由宿主安装和管理，不捆绑分发；缺少 systemd 不影响 Git、文件、网络和工件。Git 与 Job 只依赖注入的 run 合同，Net 可绑定兼容 Fetch。需要操作隔离时由宿主选择目标、限制输入、保护凭据并检查实际副作用。静态描述仅用于发现。

## 组合示例

在已有 Git 提交的可信工作区中执行。示例的 host.lookup 使用内存，生产消费者应分开保存可信引用和清单。

~~~js
import {local as executor} from '@kaicreator/de-executor'
import {local as disk} from '@kaicreator/de-file'
import * as git from '@kaicreator/de-git'
import * as artifact from '@kaicreator/de-artifact'

const cwd = process.cwd()
const source = await git.resolve({executor:executor(),cwd})
const records = new Map()
const host = {
  endpoints:new Map([['work',disk(cwd)]]), endpoint:'work',
  lookup:digest => records.get(digest)
}
const header = {
  packageId:'readme',direction:'outbox',peer:'consumer',handoffId:'delivery-1',
  scope:{projectId:'docs',versionId:'v1',repoId:'demo',ref:'HEAD'},
  source:{repository:'local/demo',...source}
}
const {manifest,ref} = await artifact.create(host,{header,files:[{path:'README.md'}]})
records.set(ref.sha256,manifest)
const pinned = await artifact.resolve(host,ref)
const proof = await artifact.verify(host,pinned)
if (!proof.verified) throw Error('INTEGRITY')
~~~

create 和 verify 对清单所列字节进行流式摘要。inspect 与 resolve 只证明元数据和规范化清单引用匹配。来源由宿主提供，工作区字节可能包含未提交更改。核对版本时需使用宿主可信的 project、id、version、sha256 四元组。不会扫描清单以外的文件。

## 边界与失败处理

- Git 需要支持 porcelain -z、--end-of-options 和 worktree 的 Git CLI。宿主绑定仓库、配置、钩子和独占 slots。使用 UTF-8 路径。仅新增分离工作树，移除时拒绝主树、非分离树和 Git 判定为脏的工作树，不强制删除。提交范围用 from、to 固定。树变更丢失回执后先 list。
- Net 默认 GET、4 MiB、30 秒。请求体及读取后的响应体分别计量。流式调用需消费完毕、提前退出迭代或在未读取时调用 cancel。检查 ok/status，网络失败不表示远端写入未发生。源、凭据、路径授权及网络出口策略由 Host 约束。
- Job 需要 Linux 用户管理器、用户 journal 和支持 --expand-environment=no 的 systemd-run。用户服务继承管理器环境，和 SSH 登录 shell 的 cwd、env 可以不同。宿主配置 recipes 及参数授权，保存目标与任务 ID 并隔离不同用户的作业。使用随机单元名、固定参数和 InvocationID 日志过滤，取最近 1–1000 行。成功的短作业以 RemainAfterExit 保留状态。取消使用 systemctl kill 向单元全部进程发送 SIGTERM 并有限等待；stopped 带 signal 且 terminal=true，只表示观测到信号终态，不证明由取消触发或业务成功。程序处理 SIGTERM 后正常退出可为 completed。CANCEL_PENDING 或 unknown 先查证，禁止自动重新提交。日志轮转、管理器退出或主机重启可能丢失记录。保留最终回执后由 Host 清理自己的终态单元。首版不承诺跨重启恢复。
- 各包用法见 packages 下的 SKILL.md。复用 R8 的小接口，不新增调度、数据库、动态加载或领域决策。

## R9.1 · Job 取消复核

优先传入已保存的运行回执 `cancel(host,{id,invocation})`。旧调用只传 id 仍可用，此时以首次查询到的实例为准。已知实例不一致时，发送信号前停止；信号发出后每次回读均在接受终态前核对实例。变化时返回 `unknown / INVOCATION_CHANGED / terminal=false`，invocation 保留原值，observedInvocation 记录新值，不转用新实例的成功、失败或停止结果。

systemctl 按单元名发送信号。首次核对与发送信号是两次调用，Host 仍须串行化同一单元的重启与取消，避免其间发生替换。没有单元记录时按未知处理。调用方保留原始回执，禁止盲重试。

收到 SIGTERM 命令成功回执后，所有轮询与间隔共享单调时钟的 3000 ms 窗口。首次查询和信号调用仍各用 Host 超时。每次查证取剩余时间与 Host 超时的较小值，窗口到期中止探针并返回 CANCEL_PENDING，不等待忽略信号的异步实现。调用方中止返回 CANCELLED。较短的 Host 查询超时保留 TIMEOUT。事件循环负载可能影响实际返回时刻。
