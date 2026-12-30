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

可用 DE_SSH_CONFIG 指向已核验主机的绝对配置路径。脚本只使用 echo、false 和 sleep 的随机 de- 用户服务。验证成功终态、日志字面量、失败退出、重新绑定与取消。最后核对本次单元已停止，脚本尝试清理已确认创建的单元。若提交状态未知，使用返回 ID 先查证，避免盲目重跑。不得将系统级服务替代用户级验证。
