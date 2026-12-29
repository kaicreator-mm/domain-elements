# SDK 0.11.11 核验（DE03）

`@kaicreator/de-data/workflow` 的 `CleanTextElement`、`@kaicreator/de-executor/workflow` 与 `@kaicreator/de-file/workflow` 依赖真实 `@kaicreator/domain-harness`。本文件记录 0.11.11 SDK 的来源核验方式与实际验收结果。

## 输入契约

    DH_SDK_TGZ=<本地 0.11.11 tgz 路径> node tools/sdk-smoke.mjs
    DH_SDK_SHA256=<期望摘要> node tools/sdk-smoke.mjs   # 可选,二次锁定来源

- `DH_SDK_TGZ` 未设置或文件缺失 → 输出 `{ok:false,error:{code:"BLOCKED"}}`,退出码 2。缺包不猜测、不 mock、不提交 tgz。
- `DH_SDK_SHA256` 与实际摘要不符 → `DIGEST_MISMATCH`,退出码 1。
- tgz 内 `package/package.json` 版本 ≠ `@kaicreator/de-data` 声明的 peer 0.11.11 → `VERSION_MISMATCH`,退出码 1。

## 来源核验链

验收使用的 tgz 必须来源可核验。本仓核验过的副本:

- SHA-256 `5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`,大小 1412226 字节
- npm cache integrity `sha512-mr+zV53uoW/1//2s9bC000YUph9nHrrsZ1wQsHK+0OJ6LRtISC3IFbb13LZOdPQ0Y7Sw9GS5k8lkCT/+ThOX9w==`,与既有任务离线安装缓存条目一致
- 构建源:`kaicreator-mm/domain-harness` 提交 `7775242a0f7fd9ddcd3a7f6b0b88f94b22b7ccd5`(该提交 package.json 即 0.11.11,为 docs/LOCAL_AGENT.md 引用的 consumer-kit 来源)

两份独立副本字节一致;换用其它副本时先对照以上摘要。

## 验收内容

真实离线安装到临时目录(`--offline --ignore-scripts`),在消费项目内运行,全部使用真实包:

1. `CleanTextElement` 有效输入(含缅文、组合字符)→ `COMPLETE`,值与纯函数管线 `deduplicate(nonempty(normalize(input)))` 完全一致。
2. consumer-kit `StandardWorkflowSession` 模式:同一 outcome 经真实 session(`invokeOutcome` + completion policy)与 `routeWorkflowOutcome` 路由后值不变。
3. 拒绝路径:null、42、`['a',1]`、字符串、50001 行 → `REJECT`,reason.code 均为 `EXPECTED_TEXT_ARRAY`。
4. completion policy 业务拒绝 → `REJECT/NOT_TEXT_ARRAY`。
5. 异常终态:handler 抛错被 session 吸收为 `FAILED`,reason.code `WORKFLOW_COMPLETION_REQUIRED`,不向调用方逃逸。

## 实际结果(记录于交接)

- 未设 `DH_SDK_TGZ`:`BLOCKED`,退出码 2(已实测)
- 错误 `DH_SDK_SHA256`:`DIGEST_MISMATCH`,退出码 1(已实测)
- 伪造 0.11.10 tgz:`VERSION_MISMATCH`,退出码 1(已实测)
- 正确 tgz:安装 5 个包,全部检查通过,退出码 0(已实测)

## 边界

- SDK 验收通过不代表真实业务项目已采用;业务采用仍按 consumer-kit 指南单独验证。
- 依赖解析经 npm cache 离线完成;新环境若 cache 无 `@photostructure/sqlite`、`yaml`,离线安装会失败,属环境准备问题而非验收失败。
- 本文件不记录任何用户数据或私有样例。

## 2026-12-30 R8 独立复核

使用上述既有真实 0.11.11 tgz 并锁定同一 SHA-256，离线安装 data、exchange、executor、file 与 SDK。除上述 CleanText 和 session 检查外，Executor 与 File 的真实 `WorkflowElement`、文件写入/摘要/拒绝以及 `StandardWorkflowSession` 集成均通过，结果为 `{executor:true,file:true,valid:true,reject:true,exceptional:true,routing:true,coreEquality:true}`。未使用 mock，临时消费项目已清理。
