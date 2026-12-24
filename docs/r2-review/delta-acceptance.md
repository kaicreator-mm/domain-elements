# R2.1 D01–D05 增量验收

结论：**Windows 整改验收通过，等待云端独立复核**。REVIEW 中 Linux 结果绑定原 R2 树，不能迁移为本次整改树结论。本文件为 D05 证据节点，不代表真实业务采用或跨平台完整 PASS。

## 精确代码与环境

- 验收源码：`7c4f6e3f15afdaceb305a4d196560151b036570a`
- Tree：`227ced7c28b68e388ac52406981dcf36dbec6e2d`
- 工作版本：0.1.0-alpha.2；分支 `task/domain-elements-v010-r21`
- 平台：Windows x64，Node 24、npm 11。D05 仅新增本文件，不改变上述源码或测试。

## 自动化结果

- `npm run check`：**109/109，0 失败，0 跳过**。原 R2 的 102 个场景保留，新增正式测试 7 个：D01 +1、D02 +3、D03 +1、D04 +2。
- `node --test docs/r2-review/regression.mjs`：独立探针原文未改，**4/4 通过**。
- `node docs/r2/plan.mjs check`：原 17 节点、20 边一致。
- `git diff --check`：通过。

| 节点 | 结果 | 证据 |
| --- | --- | --- |
| D01 | PASS | 残缺 alpha.2 两包按 DEPENDENCY_NOT_CLOSED 拒绝；真实闭合 v1 夹具空缓存安装四 ID；v2 六 ID不变 |
| D02 | PASS | 交错组最早右端点 B1→B2；多个左端点、尾部矛盾及 16 种 accept mask 与朴素枚举一致 |
| D03 | PASS | 同一 6→7→6 消费目录保留 trimmed 与 nonempty 跨版本日志；回退 stats 可读，新写移除 ID 拒绝 |
| D04 | PASS | 直接函数和安装 CLI 均返回 CONTRADICTORY_DECISION、INCONSISTENT_DECISION_COLUMNS；未知异常仍 INTERNAL |
| D05 | PASS（当前平台） | 本文件所列直接命令、真实 FIX05 对照、反馈回退和 SDK 均执行 |

## 直接分发、安装与回退

清除 `npm_execpath` 后，在含空格目录导出并 verify 三包成功。使用独立空 npm cache：

- alpha.2 三包安装成功，verify 为六 ID。
- 原 FIX05 保存的真实 alpha.1 两包通过新版 v1 元数据与依赖闭合校验，空缓存安装成功，verify 为四旧 ID。
- `node --test tests/accumulation.test.mjs` 在无 npm_execpath 时通过：6→7→6、父子跨版本反馈、回退后 stats、新写移除 ID 拒绝均实测。

本次 alpha.2 套件摘要（仅绑定本次导出）：

- data `73228ce4b174bb7f18dd9ee4efe1051176d46690c4bbf4fc563351608b6ad801`
- engineering `f037bc10a8a47d352d8d4916c98d041f79b369c4815b9cc6f1f9001178d54897`
- CLI `dd07ddb5fc022e3e5eb77c2affe8c8db9f6749b002752d3dc991cf01cc5d5673`

一次手工安装命令把含空格路径展开为未引用字符串，npm 错读到 `alpha2/package.json`；改用 Bash 数组逐项 realpath 并引用展开后，新旧安装均成功。该失败保留在 `.local/r21/progress.jsonl`，没有修改产品来掩盖命令错误。

## 真实 SDK

使用真实 DomainHarness 0.11.11 和固定 SHA-256 `5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`，同时传入 DH_SDK_TGZ、DH_SDK_SHA256 并清除 npm_execpath。`node tools/sdk-smoke.mjs` exit 0：包名、版本、摘要、COMPLETE、REJECT、FAILED、StandardWorkflowSession、路由及核心一致性全部通过。无 mock、无 SDK 文件入库。

## 剩余限制

- 本次整改只有 Windows 实证；需云端在新分支重新执行独立验收。
- C01 仅是隔离消费试点，不授予 Tally 生产采用资格。
- 套件摘要仍绑定当次打包产物，不承诺跨次字节复现。
