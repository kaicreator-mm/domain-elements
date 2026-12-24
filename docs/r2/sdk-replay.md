# R211 · DomainHarness 真实 SDK 重放

## 固定来源与预检

- 包名：`@kaicreator/domain-harness`；版本：0.11.11。
- 固定 SHA-256：`5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`，大小 1412226 字节。
- 使用本机既有、来源可核验的真包；来源链见 `docs/sdk.md`。不把 SDK 复制到仓库，不用假包作正例。
- `tools/sdk-smoke.mjs` 同时检查包名、版本、摘要，并通过 `tools/npm-cli.mjs` 查找真实 npm 入口；`npm_execpath` 可完全移除。
- `tests/sdk-preflight.test.mjs` 独立覆盖缺包 BLOCKED、摘要错、版本错和包名错；临时伪造包仅用于这些负例。

## 正向重放

在清除 `npm_execpath` 的环境同时设置 DH_SDK_TGZ 和上述 DH_SDK_SHA256，运行：

    node tools/sdk-smoke.mjs

临时消费项目离线安装真实 SDK 与 de-data，执行 CleanTextElement 和 StandardWorkflowSession：有效结果 COMPLETE 且与纯核心一致；非法输入 REJECT/EXPECTED_TEXT_ARRAY；completion policy REJECT；抛错被真实 session 吸收为 FAILED/WORKFLOW_COMPLETION_REQUIRED；routeWorkflowOutcome 路由保持一致。R2 实测平台为 Windows x64、Node 24、npm 11。

## 缓存与边界

SDK 传递依赖需要本机 npm cache 已有 `@photostructure/sqlite` 与 `yaml`（xstate 随包捆绑）。冷缓存导致 ENOTCACHED 时只返回 BLOCKED（exit 2），不把它伪装为代码通过或失败；其他安装/执行错误仍按代码失败报告。工程包无 dependencies、无 peerDependencies，不需要 SDK，也不增加适配器。

本记录不包含 SDK 本地路径、用户数据或私有样例。真实 SDK 通过不等于真实业务项目采用。
