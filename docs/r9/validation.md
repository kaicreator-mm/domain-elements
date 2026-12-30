# R9 实施验证与复验

基线 96fe157，Linux x64，Node 24.24.0、npm 11.21.3、Git 2.56.1、systemd 工具 257。当前为实施方证据，待用户管理器实测。

| 项目 | 结果 | 范围 |
|---|---|---|
| A01、I01 | PASS | 7 项原则可查，92 个描述符，新增 16 项不可由 de run 执行。十三包离线打包安装及独立导出检查 |
| A02 | PASS | 精确四元组、清单来源修改、同长内容变更、越界路径、文件限额及缺失引用 |
| G01 | PASS | Git CLI 临时仓库、中文路径、差异和脏树保护。另以临时固定主机密钥的 OpenSSH 回环复验 status/log/resolve 和带引号路径的 worktree 创建移除 |
| N01 | PASS | 真实本机 HTTP 服务。流式、POST、取消、超时、限额、跨源路径拒绝和 302 不跟随 |
| J01 | PARTIAL | 受控 Executor 回执覆盖提交、重接、日志过滤、退出 7、停止、未知回执不重试。真实 systemd-run 用户总线不可用，未证实真实作业成功 |
| V01 | PARTIAL | npm ci --offline --ignore-scripts --no-audit --no-fund 成功，npm run check 最终 307/307，0 跳过。系统服务实测独立于离线套件 |

## 尝试与经验

1. 先查 R8 索引。已有 Artifact 交换、清单与 File，复用其合同和边界。添加包之前新增用例因模块未注册而失败，完成注册及实现后首轮 306/306。
2. systemctl --user is-system-running 显示 offline，systemd-run 返回无法连接用户总线。真实脚本保留提交 ID 和 MANAGER_UNAVAILABLE，不以模拟结果代签。用户管理器必须与执行目标属于同一账户。
3. 补充端到端用例后，Git 固定来源、HTTP 流、R8 临时文件发布、R4 清单与重新验真通过。超限时目标不存在。最终新增用例 7/7。README 组合示例已实跑。
4. Git 工作树比较兼容 Windows 盘符斜线，Windows 真机仍待验证。最终重跑 SSH 回环通过。验证未连接生产主机或外部业务服务。

## 本地复验

在可用 Linux 用户会话中检查 systemctl --user、systemd-run --help 中的 --expand-environment、journalctl --user。执行：

~~~sh
node --test tests/r9.test.mjs
node tools/r9-job-smoke.mjs local
DE_SSH_TARGET=已配置别名 node tools/r9-job-smoke.mjs ssh
~~~

可用 DE_SSH_CONFIG 指向已核验主机的绝对配置路径。脚本只使用 echo、false、sh 和 sleep 的随机 de- 用户服务。验证成功终态、日志字面量、失败退出、退出 7、重新绑定、取消及取消后的终态回读。最后核对本次单元已停止，脚本尝试清理已确认创建的单元。若提交状态未知，使用返回 ID 先查证，避免盲目重跑。不得将系统级服务替代用户级验证。

## 独立复验与整改（2026-12-30）

上文保留原实施方证据；其 J01/V01 PARTIAL 已被本节真实验证更新，不代表最终状态。本次从 GitHub `task/domain-elements-r9-foundation` 建立独立工位，原 HEAD `b857b1418a6b33d93f1d05d7ebea1c16d6cdd827`、TREE `47487e71ba9c8eb7a95b9d64bf5836196d151fc4` 和 BASE 均精确匹配。

### 最终环境与证据

| 项目 | 最终结果 | 实证与边界 |
|---|---|---|
| 基础与集成 | PASS | Windows Node 24.21.0、npm 11.19.0、Git 2.52.0；`npm ci --offline --ignore-scripts --no-audit --no-fund` 成功。原 HEAD `npm run check` 307/307、R9 7/7；整改后累计 311/311、R9 11/11，均 0 跳过。92 个描述符、16 个新增 host-only 操作、18 个旧同步 ID 验证通过；13 包离线 bundle 安装与旧 CLI 消费回归通过 |
| Artifact Windows | PASS | 中文、空格、单引号及跨项目目录；来源篡改、同长内容篡改、缺失/不完整发布拒绝。64 MiB 文件 Create/Verify 实际最大读取块 65,536 字节；GC 后 RSS 66,433,024 字节、基线 61,358,080 字节。RSS 峰值采样不是基准测试，流式结论以实际块边界为准 |
| Git Windows / SSH | PASS | 真实 Git CLI、空仓库、脏树、分离 HEAD、主树保护及 worktree 添加/移除。Windows 与 V100 SSH 均覆盖中文、空格、单引号和尾部分隔符；SSH 使用固定到 `192.168.100.200` 的临时 Host 配置。Windows 不允许双引号文件名，未虚构该用例 |
| Net Windows | PASS | 真实回环 HTTP 流、POST、超时、取消、限额、302 不跟随、503 响应分类和网络中断；中断写入目标不存在 |
| Job V100 local / SSH | PASS | V100 systemd 259、Node 24.24.0，用户管理器 running、linger=yes、journal 可读且支持 `--expand-environment`。最终 `node tools/r9-job-smoke.mjs local` 与配置 `DE_SSH_TARGET=V100 DE_SSH_CONFIG=<临时绝对配置>` 的 SSH 模式均通过退出 0/1/7、日志、运行中取消和取消后再查询 |
| Job 重接与清理 | PASS | 提交 Node 进程退出且 SSH 连接关闭后，新 Node 进程仅凭保存 ID 查询到 running；取消前后 InvocationID 不变，`stopped/signal=15/terminal=true` 一致回读。最终本次 `de-*.service` 列表为空 |
| 跨 Element 消费 | PASS | V100 独立临时目录：真实 Git commit/tree → HTTP 合成 CSV → File 发布 → systemd `/usr/bin/sha256sum` → journal 摘要 → Artifact Create/Verify → 另一项目 Resolve/Verify → File 回读。Job、Manifest 与回读摘要一致 |

### 失败、修复与可复用经验

1. **Git 路径合同复现失败。** 新增尾部分隔符 slot 移除和相对 root/slot 拒绝用例，分别得到 `NOT_DETACHED_SLOT` 和“未拒绝”。实现改为调用前校验绝对路径，只对 slot 身份做规范化，保持远端 POSIX 语义；Windows 盘符/UNC 做斜线、尾部分隔符和大小写归一。首次使用 `posix.normalize` 仍失败，因为其保留尾部 `/`；显式去除后 Windows 与 SSH 均通过。复审补充缺失 cwd 和 UNC 分支，错误统一为 `INVALID_ROOT`。
2. **取消后真实终态丢失。** 原实现 `cancel` 返回 stopped，但随后 `result` 为 `NO_RECORD/unknown/terminal=false`。真实 `systemctl show` 证明 `systemctl stop` 会卸载 transient unit。`CollectMode=none` 被 systemd 259 拒绝，未采用。改用原生 `systemctl kill --kill-whom=all --signal=SIGTERM`，保留 InvocationID 和 `ExecMainCode=2/ExecMainStatus=15`；Adapter 识别 stopped/signal 终态，有限等待并允许 `CANCEL_PENDING`，不推断业务成功。补充 failed 信号、重复 cancel 和取消后重查测试，local/SSH 与新进程重接均通过。
3. **SSH 别名是环境问题，不改 Adapter。** 首次 `V100` 只解析到不可达的 `v100`，submit 返回 `SSH_TRANSPORT`，未创建单元。按主机规范用临时配置固定 HostName/HostKeyAlias 到已核验 IP 后通过，不修改私有 SSH 配置。
4. **Git Bash 参数转换需显式处理。** POSIX 远程路径被改写成 Windows TEMP；禁止转换又使 `/d/...` 脚本路径失效。最终使用原生 Windows 脚本绝对路径，并仅对远程参数禁止 MSYS 改写，Git SSH 探针通过。
5. **临时探针自身的准备错误不计为产品缺陷。** 一次 JSON 路径被原生 Node 解释为 `D:\d\...`，两次 File 探针分别缺少端点目录和 truncate 目标文件；改为原生路径、预建目录并先创建空文件后通过。失败输出保留在会话工具记录中。
6. **内存结论必须有直接证据。** 初次 64 MiB 验证的采样 RSS 增量接近文件大小，不能据此判定整文件读取或泄漏。加入读取块计数和 GC 后 retained RSS，确认 64 KiB 流式块及约 4.84 MiB 保留增量。
7. **清理不能只做 reset-failed。** 手工 kill 探针在 `reset-failed` 后仍为 active/exited；补做 `systemctl --user stop` 后单元消失。最终所有本次单元均已停止并核对无残留。
8. **审核边界。** R4 Manifest、R8 File/Executor、Git CLI、Fetch、systemd/journal 均为成熟能力复用；未新增 npm 运行依赖、第二运行时、调度系统或协议实现。recipes 参数、作业所有权、HTTP 路径与凭据授权仍由 Host 包装层负责，Adapter 不接受清单动态绑定。

### 剩余限制

仅实测 Windows 与 V100 systemd 259，未承诺其他 systemd 版本或主机重启恢复。SIGTERM 被忽略时返回待查证状态，不自动升级 SIGKILL；starting 阶段 kill 失败同样保持 unknown。未做 Windows 原生 Job Provider，未访问外部业务网络、Tally、训练或 GPU 队列，未修改系统级服务和常驻任务。HTTP 均为合成回环数据。

## R9.1 · 取消身份与等待期限增量复验

基于 d601f2bba76cb7589a94f47a5e711dc1e592e8f1。保留 R9 历史验收范围，未改变其余能力、包版本或 CLI 白名单。使用 Node 24.24.0 原生计时器、AbortSignal、R8 Executor 与现有 systemd 接口。

- 红灯复现：先对原提交运行六项新增测试，0/6。轮询可将后续实例归入原取消请求，旧回执仍会触发 kill，子查询未收紧超时，慢查询在约 4 秒后错误返回成功，调用方中止也可能被忽略。
- 绿灯复验：六项通过后增加真实 R8 子进程超时和较短 Host 超时两项。执行 node --test tests/r9.test.mjs tests/r91-job.test.mjs 得到 19/19。模拟不配合中止的 4 秒查询在约 3.02 秒返回未知，晚到的成功无效。真实 Node 子进程的 6 秒等待被中断。
- 另以持续 running 的受控回执查证，约 3007 ms 后返回 CANCEL_PENDING、terminal=false，SIGTERM 一次，30 次状态轮询的请求上限由 3000 ms 降到 16 ms。时间是单次观测值。
- 用户管理器复验仍需 Linux 真机。本环境 systemctl --user is-system-running 为 offline，实际脚本在首次提交返回 MANAGER_UNAVAILABLE。未把历史 R9 设备验证计入 R9.1。工具新增本次临时 sleep 单元重启、旧回执拒绝、新实例存活及随后正确取消的检查。
- 本地执行 node tools/r9-job-smoke.mjs local 及指定 DE_SSH_TARGET 后的 ssh 模式。检查 stale 的两项身份不同，cancel 与 cancelResult 均属于替换后的实例。复核本次临时单元清理情况，禁止批量清理其它单元。
- 累计回归：npm ci --offline --ignore-scripts --no-audit --no-fund 与 npm run check 通过，319/319，0 失败、0 跳过。
