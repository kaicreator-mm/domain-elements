# R2 累计验收证据

结论：**SCOPED（Windows 全量实测通过；第二平台未覆盖）**。不签发跨平台完整 PASS，不代表真实业务采用。原 `docs/acceptance.md` 与 FIX 验收保持原样。

## 精确源码与环境

- 规划基线：`c8ebf5a1526732adf51f810ae05e6064646f9756`，Tree `35f584b5e4492af9ede519e6b3a3f24285487d28`。
- 本轮干净重放的 R211 源码：`d27669fe564b4be349c69688371b795e2e86bb0f`，Tree `388d9df6279c59c93aaa9e1c9e0e9ce83c5d7b6a`。R212 仅新增证据文档和 README，不改源码或测试；文档不写自身未来提交 SHA。
- 工作分支：`task/domain-elements-v010-r2`；本地提交，未推送、未合并、未发布、未部署。
- 实测：Windows 10.0.26300 x64，Node v24.21.0，npm 11.19.0。Linux 与 macOS 未实测。

## 干净副本重放

在 R211 精确提交的 detached 干净工作树执行：

1. `npm ci --offline --ignore-scripts --no-audit --no-fund`：三包工作区安装成功。
2. `npm run check`：**102/102，0 失败**，包括原门、新门、双独立消费者、派生第七组件和回退。
3. 清除 `npm_execpath` 后直接 `bundle export/verify`：v2 三包及元数据校验通过。
4. 同时设置固定 DH_SDK_TGZ 与 DH_SDK_SHA256 后运行 `tools/sdk-smoke.mjs`：真实 SDK 通过，exit 0。
5. `node docs/r2/plan.mjs check` 与 `git diff --check` 通过。

## 测试统计与追溯

历史 53 个场景均可追溯，未通过过滤、跳过或替换断言消除失败。计数演进：FIX05 66；R201 +4=70；R202 +4=74；R203 +5=79；R204 +5=84；R205 +2=86；R206 +4=90；R207 +3=93；R208 +3=96；R209 +2=98；R210 +1=99；R211 +3=102。

| 节点 | 结论 | 实证摘要 |
| --- | --- | --- |
| FIX01 | PASS（Windows） | 无 npm_execpath 的真实含空格导出/verify；Unix/PATH 为解析单测，不冒充 Linux 实测 |
| FIX02 | PASS | UNKNOWN_CONTRACT 反例转绿；草稿导入、执行、正式校验贯通 |
| FIX03 | PASS | 句对、通用去重和精确 ID 的误选复现后修复；原双语场景保留 |
| FIX04 | PASS | 安装后 USAGE 反例转绿；双消费者独立反馈与 byElement |
| FIX05 | SCOPED | 66/66、干净重放、PowerShell、真实 SDK；第二平台待补 |
| R201 | PASS | 单一双向合同模块、逐步输入输出校验、异型零调用 |
| R202 | PASS | schema 2 多包源、版本/域/导出/来源校验、乱序逐字一致 |
| R203 | PASS | 反例 A/C/B、类别上限、规范行、4097 拒绝、独立工程包 |
| R204 | PASS | n=1→2 精确边界、多列首对、矛盾/缺列/嵌套拒绝 |
| R205 | PASS | 86/86、三包空缓存安装、闭合依赖、v1 可读、真实 alpha.1 回滚 |
| R206 | PASS | 多领域双语检索、input-contract 过滤、FIX03 防退化 |
| R207 | PASS | 三类父组件派生草稿；TODO/父版/合同拒绝；静态检查不执行候选 |
| R208 | PASS | ID+版本归因、2/3 阈值、reject 错误码、旧日志兼容 |
| R209 | PASS | 中文句对与英文工程双源码外消费者、日志隔离、离线重装 |
| R210 | PASS | 隔离副本第七组件 alpha.3，新消费者发现复用，恢复 alpha.2 六组件 |
| R211 | PASS | 真实 0.11.11 SDK 名称/版本/摘要与终态；冷缓存 BLOCKED 分离 |
| R212 | SCOPED | 本证据与干净重放；未覆盖平台不标通过 |

## 两版套件与回退

FIX v1（0.1.0-alpha.1，两包、四 ID）保留于本地忽略归档，实测回滚后版本为 alpha.1、verify 为四旧 ID：

- data `3202e67bcfd3f01e14275a1725725cf0f7ddff23389e5365b02d335c1317a7fb`
- CLI `903701a43545bf86aeabd46078641e14d53b581534c14f5b2ca58b5891d869a7`

R211 干净源码导出的 R2 v2（0.1.0-alpha.2，三包、六 ID）实测摘要：

- data `73228ce4b174bb7f18dd9ee4efe1051176d46690c4bbf4fc563351608b6ad801`
- engineering `49c4604ea241908704c2ed667bda4e2b7e081a5597fcc1742a7468fdb2a8862c`
- CLI `d0a1c6fd0d5dd5c5210742e32ff2a2d9a9d551392c82a20356cc02f5efae9311`

派生实验的 alpha.3 第七组件只在临时副本；新消费者可发现 `data.text.trimmed`，恢复 alpha.2 后检索为空并回到六 ID。生产正式目录始终六 ID。摘要对应本地打包产物，不声称跨时间可复现字节。

## 真实 SDK 证据

包名 @kaicreator/domain-harness，版本 0.11.11，SHA-256 `5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`，大小 1412226 字节。真实临时安装验证 COMPLETE、REJECT、FAILED/WORKFLOW_COMPLETION_REQUIRED、StandardWorkflowSession、routeWorkflowOutcome 和核心结果一致。冷空缓存实测 @photostructure/sqlite ENOTCACHED，返回 BLOCKED/exit 2；无 mock、无 SDK 文件入库。详见 `docs/r2/sdk-replay.md`。

## 未核实与后续建议

- 第二平台：在 Linux shell 重跑 npm ci、npm run check、bundle export/verify 与同一摘要 SDK 命令；当前不能把 Unix 解析单测当作 Linux 实证。
- 真实业务采用未做；自动化合成旅程不代表模型选择或生产接入。
- Tally 仅保持只读精确来源。后续若要接入，应在 Tally 独立任务中先以 observations-v1/decisions-v1 适配已求值数据，验证字段映射、反例/边界业务不变量和回归；不得搬入规则编译、提示、评分或宿主操作。
- 临时派生组件只是机制证据，真实 trim 需求优先组合 nonempty 与 normalize，不建议未经业务验收直接登记第七组件。
