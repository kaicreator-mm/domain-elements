# FIX01–FIX05 修复累计验收

结论：**SCOPED（Windows 实测通过；第二平台待补）**。这不是跨平台完整 PASS。四项修复均先保留反例或非复现证据，再修复并复验，原 53 个历史测试场景未删改跳过。

## 环境与门

- Node 24 / npm 11，Windows x64；全程离线，无模型、无网络服务。
- `npm ci --offline --ignore-scripts --no-audit --no-fund`、`npm run check`、`node docs/r2/plan.mjs check` 通过。
- 新增 `tests/fix-gate.test.mjs`：所有子进程清除 `npm_execpath`，直接导出并校验含空格路径套件，在干净消费者安装两包，再调用安装后的 `de feedback record/stats`。
- 回归计数：历史 53 + FIX01 5 + FIX02 2 + FIX03 4 + FIX04 1 + FIX05 1 = 66。
- `.local/r2/fix-bundle` 保存 FIX 两包、`VERSION`、`SHA256SUMS` 与代码树记录，供 R2 旧版本回滚；该目录按规则不纳入 git。

## 缺陷 → 修复 → 复验

| 节点 | 原始证据 | 修复与复验 |
| --- | --- | --- |
| FIX01 | 当前 Windows 清除 `npm_execpath` 后实际导出成功，未复现；旧解析缺少 Unix/PATH 路径 | 共用 `tools/npm-cli.mjs`，校验环境、Node 相邻、Unix `../lib` 与 PATH 真实入口；模拟布局单测 + 真实含空格导出/verify 通过 |
| FIX02 | `data.text.reverse` 草稿交正式校验得到 `UNKNOWN_CONTRACT` | 草稿显式 `text-lines-v1`；动态导入、样例执行、生成测试、正式校验全通过；`validate/eval/arguments` 在写入前拒绝 |
| FIX03 | `deduplicate pairs` 首选文本；中缅翻译数据漏句对；通用 `dedup` 受字典序误选 | 显式句对与通用去重形态证据；精确 ID 唯一；原双语场景及语义/无匹配路径全部保留 |
| FIX04 | 安装后的 `de feedback stats` 返回 `USAGE` | 核心移入 CLI，默认消费项目 cwd 日志；旧工具兼容转发；两个干净消费者隔离，byVersion/byElement 一致 |

## 真实 SDK

使用本机既有 DomainHarness 0.11.11 真包，同时设置 `DH_SDK_TGZ` 与 `DH_SDK_SHA256=5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`，清除 `npm_execpath` 执行 `node tools/sdk-smoke.mjs`。版本、摘要、有效、拒绝、异常终态、路由及核心一致性均为真实执行结果；无 mock、未复制或提交 SDK 包。缺包仍单独返回 BLOCKED，不与代码失败混淆。

## 限定与未实测

- 仅 Windows 当前树实测；Linux shell 与 macOS 未执行，第二平台需重跑同一门与 SDK 命令。
- FIX01 的 Windows 非复现保留为事实，Unix/PATH 布局靠解析单测覆盖，不宣称 Linux 真实子进程已通过。
- 本验收不替代后续 R2 多包、外部消费者、派生组件和旧版回滚验收。
