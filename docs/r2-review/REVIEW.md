# Domain Elements v0.1.0 R2 独立验收 · HOLD

[交付](https://github.com/kaicreator-mm/domain-elements/commit/9fda0eca7f2584d477043f09441c9b21a3e50513) 的 Tree 为 39050a9f8dff977f49782c55e32fc8f34fb72e14。规划 c8ebf5a1 起增加 17 个提交，61 个文件变化。R211 为 d27669fe564b4be349c69688371b795e2e86bb0f，最后一个提交仅含 README 与两份证据文档。R212 的未推送说明属于交付前快照。

## 复核结果

从 GitHub 逐文件重建 84 个文件，git write-tree 与交付一致。Linux Node 24.24.0、npm 11.21.3。node docs/r2/plan.mjs check 返回 17 节点、20 条边。npm ci --offline --ignore-scripts --no-audit --no-fund 和 npm run check 成功，102/102、0 跳过。独立探针 4 项均复现缺口，见 [回归脚本](regression.mjs)。未改产品或历史断言。

| 节点 | 独立结论 |
|---|---|
| FIX01–05 | 四项原缺陷通过 Linux 回归。无 npm_execpath 且含空格目录导出成功；草稿、符号冲突、检索和消费端反馈通过。继承 Windows SDK 记录 |
| R201、R202、R203 | 逐步合同、目录和反例选择通过 |
| R204 | HOLD · D02 首对顺序，D04 错误表达 |
| R205 | HOLD · D01。正常三包在空缓存安装成功，旧两包也成功，残缺新版被接受 |
| R206、R207 | 限定通过。中英查询和派生草稿通过；词法检索仍需 describe 复核 |
| R208 | HOLD · D03 旧日志兼容 |
| R209 | 双独立消费者合成旅程通过，未验证真实业务采用 |
| R210 | 第七组件创建、安装、移除与父能力恢复通过，反馈回退失败 |
| R211 | Windows SDK 正向结果来自 [交付记录](../r2/sdk-replay.md)。Linux 负例通过，无 DH_SDK_TGZ，正向返回 BLOCKED，未声称独立通过 |
| R212 | HOLD，先复核 D01–04，后做消费试点。GitHub 查询时无该 HEAD 的 CI 状态回执 |

## 新发现与证据

1. **D01 / P1**。tools/bundle.mjs 的 verifyV1 只按文件名、数量和摘要验证旧布局。tests/suite-v2.test.mjs 末尾恰好把 alpha.2 的 data 与 CLI 两包当作合法 v1。独立重建同一布局，verify 返回 format 1、exit 0；空缓存离线安装缺 de-engineering，报 ENOTCACHED。对照从 FIX05 51f0d3a1f01f9d0eb7232d390013ca778778f562 的实际包源导出 alpha.1，校验、空缓存安装、verify 四项全通过。必须保留这个正例。
2. **D02 / P1**。按 [设计第 4 节](../r2/DESIGN.md) 和 Tally 的原始逐行顺序，选择最早完成翻转的行对。观察 A1、B1、B2、A2，1 拒绝且 2 接受。n 应选第 2、3 行 B。packages/engineering/boundaries.mjs 先逐组再选首对，实际返回第 1、4 行 A，虽有效但并非首次翻转。
3. **D03 / P1**。在隔离测试副本为原 tests/accumulation.test.mjs 回退后加一次 feedback stats。alpha.3 写入 data.text.trimmed，原目录重装 alpha.2 后 verify 恢复六项，stats 却以 UNKNOWN_ELEMENT 退出 2。历史记录与写入共用当前目录 ID 校验，整个项目历史统计不可读。原始文件仍在。
4. **D04 / P2**。向已安装 CLI 输入同一行两种结论，核心拒绝正确。de run 返回 INTERNAL、exit 1，丢失 CONTRADICTORY_DECISION，Agent 无法准确区分输入冲突与程序故障。

本轮 Linux 复算三包 SHA-256，限本次导出，跨次以本次套件清单为准。

| alpha.2 | SHA-256 |
|---|---|
| data | 73228ce4b174bb7f18dd9ee4efe1051176d46690c4bbf4fc563351608b6ad801 |
| engineering | 49c4604ea241908704c2ed667bda4e2b7e081a5597fcc1742a7468fdb2a8862c |
| CLI | d0a1c6fd0d5dd5c5210742e32ff2a2d9a9d551392c82a20356cc02f5efae9311 |

执行入口见 [后续任务](NEXT.md)。不触发合并、发布或跨仓写入。
