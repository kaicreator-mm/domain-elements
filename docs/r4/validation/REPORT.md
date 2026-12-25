# Domain Elements R4 文件交换 · 分离验证报告（最终消费锁 c0b03c7）

本报告与配套文件为 E01–E04 及 P1 overwrite 线性修复完成后的分离验证证据。本目录自包含于仓库内，只含脱敏报告、结构化结果、经验 JSONL、源码锁、脱敏证据与 `SHA256SUMS`。

**不自引用声明**：本报告及目录内文件**不内嵌**本证据提交自身的 commit SHA、tree SHA 或 `EVIDENCE_SHA`，也不内嵌 `SHA256SUMS` 文件自身摘要。证据推送后的 `EVIDENCE_SHA` / commit / tree 由主会话在对应 Issue 回执给出。目录内除 `SHA256SUMS` 自身以外的全部文件均由 `SHA256SUMS` 逐项 SHA-256 覆盖，可用独立脚本重算核验。

## 1. 源码、计划与历史提交 SHA / tree 链

| 节点 | 角色 | Commit SHA | Tree SHA | Parent |
| --- | --- | --- | --- | --- |
| R4 baseline | R4 计划前基线（`docs/r4/tasks.json` 登记） | `b0a047437a0cc9efb9d621861cffa2593d8a2e81` | `aac0cc9a02f0932ae3d7e9dc82b22bfb2ad761b2` | `231cffae591a0380c5b26d6faab9a722c309f4ee` |
| R4 plan | 固定计划提交 `31ae40b`（`docs/r4/{README,WIRE,L3,tasks}.json` 等） | `31ae40b61fe39d686f549cf43ab23e975c6c569c` | `087cc937b0c3bcf677a3cecf5dd2975c7f72fd0b` | `b0a047437a0cc9efb9d621861cffa2593d8a2e81` |
| E01 | `storage.rclone` 有界计划与解析 | `a7a914051e84b0102b0f6a12abfe3d6460578206` | `001f517996f01a1d641e3f65d9cbe3eff74b62cb` | `31ae40b61fe39d686f549cf43ab23e975c6c569c` |
| E02 | `artifact.manifest` 清单与完整性 | `289bb4b67bc75845ded9eb3040f3bdd1f8d46851` | `077ba6c480cebd14adad45654734969512f03e6b` | `a7a914051e84b0102b0f6a12abfe3d6460578206` |
| E03 | `artifact.exchange` 纯收发状态归约 | `eb6610ed0610a1f6faf5e6b8c85e3e66b8c53747` | `7288097bd7de5381213cd5fe04dc102dc3860d83` | `289bb4b67bc75845ded9eb3040f3bdd1f8d46851` |
| E04 注册提交 | 四 ID 注册、CLI 契约/绑定、离线闭包与测试适配 | `752486f875518efb5f90f484184af7568d8a6487` | `4639efdc9a64a023e2e6bd067c421583504e0557` | `eb6610ed0610a1f6faf5e6b8c85e3e66b8c53747` |
| **最终消费源（P1 overwrite 线性修复）** | **`copyto` 改 `--ignore-existing` + Host 回读闭环** | **`c0b03c7362f665f5b3ec2837173e9ea341631660`** | **`4d540012d87e3aa8bc4f06650a5b8ff5c3dd1fcc`** | `752486f875518efb5f90f484184af7568d8a6487` |

最终源码锁 `source-lock.json` 与离线消费者验证全部锁定在 **`c0b03c7362f665f5b3ec2837173e9ea341631660`**（tree `4d540012d87e3aa8bc4f06650a5b8ff5c3dd1fcc`），**不使用**此前 E04 注册提交 `752486f...` 作为最终消费锁。`c0b03c7` 是线性子提交（parent `752486f`），未 amend 历史。

## 2. 写集、工具偏差与测试适配原因（附 Issue 授权）

### 2.1 原任务写集与各节点实际 git 改动清单

各提交的精确 `git diff-tree` 文件清单见 `evidence/write-sets.json`（由 `git` 只读命令生成）。概要：

- **E01（`a7a9140`）**：严格为 L3 E01 写集 `packages/exchange/{package.json,index.mjs,rclone.mjs,SKILL.md,elements.json}`、`tests/exchange-E01.test.mjs`、`package-lock.json`。
- **E02（`289bb4b`）**：严格为 `packages/exchange/manifest.mjs`、`tests/exchange-E02.test.mjs`。
- **E03（`eb6610e` + 审查修复）**：严格为 `packages/exchange/exchange.mjs`、`tests/exchange-E03.test.mjs`（含审查补强反例，均在同一提交前收敛后入库）。
- **E04 注册（`752486f`）与 P1 线性修复（`c0b03c7`）**：
  - E04 原写集覆盖：`packages/exchange/{handoff.mjs,index.mjs,elements.json,SKILL.md}`、`tests/exchange-E04.test.mjs`、`packages/cli/{contracts.mjs,bindings.mjs,catalog.json,package.json}`、`package-lock.json`、`.agents/skills/domain-elements/SKILL.md`。
  - `packages/cli/registry.mjs` 曾短暂改过过滤逻辑，最终恢复与 E03 的 HEAD **逐字节一致**（未进入最终 diff）。
  - P1 修复（`c0b03c7`）严格只改 4 个文件：`packages/exchange/rclone.mjs`（2 行 argv flag）、`tests/exchange-E01.test.mjs`、`tests/exchange-E04.test.mjs`、`packages/exchange/SKILL.md`；`elements.json`、`catalog.json`、E03 `exchange.mjs` 均未改，`npm run catalog` 后目录检查新鲜。

### 2.2 工具写集扩展（Issue 评论 8075393113 预先记录，仅这 3 个 tools）

实际只改了 `tools/validate.mjs`、`tools/catalog.mjs`、`tools/packages.mjs`，未改 `tools/bundle.mjs` 等其他工具：

1. `tools/packages.mjs`：在唯一 `PACKAGE_SOURCES` 中直接增加 `exchange`（`domains:['storage','artifact','agent']`、4 个 `exports`），不新增第二份来源列表。`npm run catalog` 与官方离线 `tools/bundle.mjs export` 共用同一 `PACKAGE_SOURCES`，bundle 为 6 个能力包 + CLI 共 **7 个归档**。
2. `tools/validate.mjs`：仅 `ID_PATTERN` 段数从 3 段扩到 2 或 3 段（`{1,2}`），以容纳 WIRE 规定的两段 ID `storage.rclone`、`artifact.manifest`、`artifact.exchange`。`FIELDS`、未知字段拒绝、`fn.name === symbol`、输入输出 schema 检查、`fn(example)` 与 `expected` 深比较及 bindings 全闭合检查均未放松。
3. `tools/catalog.mjs`：
   - `buildCatalog` 支持显式 `source.domains` 多命名空间，避免跨包前缀串扰（如 `agent.handoff.package` 与 R3 `agent` 包首段同为 `agent`）；`packageBindings` 按本包 manifest `elementIds` 精确配对，同时保留 `validateManifest` 全量校验与最终 `ids.size === allBindings.size` 全局 bindings 闭包校验（ghost binding、重复 ID、domain 不符仍按原错误码拒绝，`multi-catalog` 负例全过）。
   - `renderCatalog` 默认 `loadSources(PACKAGE_SOURCES), bindings`，无任何过滤分支。
   - CLI 版本校验只从 `cli.dependencies` 校验精确版本，无 peer fallback。

### 2.3 CLI `package.json`、绑定与合同边界

- `packages/cli/package.json`：`@kaicreator/de-exchange: 0.1.0-alpha.4` 在正式 `dependencies`，无 `peerDependencies`/`peerDependenciesMeta`；`package-lock.json` 同步仅增加该依赖记录。
- `packages/cli/bindings.mjs`：静态 `import {rclone, manifest, exchange, handoffPackage} from '@kaicreator/de-exchange'` 并在 `Map` 字面量直列全部 18 个显式绑定；缺包即 import 失败，无动态 import/try-catch/可选降级。
- `packages/cli/contracts.mjs`：8 个 R4 合同以 `Object.assign` **正常可枚举**登记在 `CONTRACTS`（共 29 个），所有 R4 object 节点 `additionalProperties:false`；`matchesSchema` 收紧为对所有出现的声明字段值做类型检查（原为只查 `required` 键值）。`rclone` 等纯函数的输出 schema 与 `argv` 字段验证支持 `--ignore-existing`（argv 元素为通用字符串项，无需改目录 schema，`catalog.mjs --check` 仍新鲜）。

### 2.4 测试适配清单与原因（全部有 Issue 记录，旧负例与原 R3 行为断言未删）

| 授权依据（Issue 评论 ID） | 文件 | 适配性质（仅限） |
| --- | --- | --- |
| 8075648486 | `tests/exchange-E01.test.mjs` | `storage.rclone` 改为按 ID 查找（4 条 manifest 后不再断言 `length===1`）；P1 时仅把 copyto 期望 flag 同步为 `--ignore-existing` |
| 8075752898 | `tests/io-contracts.test.mjs` | 原 21 名快照按排序追加 8 个 R4 合同名（29 名），独立加载断言保留 |
| 8075812974、8075912707 | `tests/accumulation.test.mjs`、`tests/agent-offline.test.mjs`、`tests/multi-catalog.test.mjs`、`tests/pairs.test.mjs`、`tests/suite-v2.test.mjs` | `verify` 期望改为真实 18 ID（`accumulation` 派生副本真实 19 ID 数组与计数），`multi-catalog` 裸 render 14→18，`suite-v2` 标题改七包 |
| 8075912707、8075983521 及七包闭包指令 | `tests/consumer.test.mjs`、`tests/journey.test.mjs`、`tests/bundle.test.mjs`、`tests/installed-feedback.test.mjs` | 真实打包 tgz 列表 6→7 加入 `exchange`（使离线消费者确实安装 exchange 并运行真实 R4 代码）及 `verify` 18 / 七归档计数；`core.test.mjs` 仅 `verify` 数组改 18（原多行单引号格式） |
| 8075648486 | `tests/fix-gate.test.mjs`、`tests/npm-cli.test.mjs` | bundle 归档计数 6→7 |

这些适配都不是降低断言：相反，`verify` 现在真实执行更多（18 个示例而非 14 个），离线安装归档更多（7 个而非 6 个），合同名检查更多（29 个而非 21 个）。全部 RED/GREEN 与负例保留在 `evidence/`。

## 3. 验证分层结果（严格区分，绝不混用冒充）

完整结构化数据见 `results.json`。关键数字均取自真实运行日志（`evidence/` 内）。

### 3.1 `pure`（纯函数与契约层）

- `validateManifest` 对全部 18 个 catalog 条目校验 `fn.name`、输入输出 schema 和 `fn(example)` 深比较通过；`de verify` 对全部 **18** 个条目真实执行 `run(example)`（含输入/输出 `assertContract`）并返回 **18** 个 ID（`registry.mjs` 无任何过滤）。
- 纯测试组件：E01 `rclone` 计划/解析纯函数（31 项内含 fake runner）、E02 `manifest` 纯构建/解析/摘要（23/23 通过）、E03 纯状态归约（31/31 通过）、E04 `handoffPackage` 纯 render/inspect 与合同检查。
- 全仓 `npm run check`（在 `c0b03c7` 上全新运行）：**226 tests / 226 pass / 0 fail**，exit 0（`evidence/npm-check.txt`）。`node tools/catalog.mjs --check` 通过。

### 3.2 `fake-runner`（注入 fake runner / 模拟远端）

- E01 fake runner 验证：空格/中文/Windows argv 逐元素透传、`shell:false`、`--` 终止选项；只读 staging `pull` 在 runner 调用前以 `DENIED` 拒绝（调用计数 0）；预取消 `AbortSignal` 不调用 runner；运行中 abort 触发内部 `signal.aborted` 并返回 `CANCELLED` 且不清理远端；假 runner 永久挂起时外层限时仍按时返回 `TIMEOUT`（`retryable:true`），合作型 runner 因超时抛 `AbortError` 仍归类 `TIMEOUT` 而非 `CANCELLED`；exit/stderr 分类与敏感字符串零泄露断言通过。
- E03 模拟远端打断重放：**发件 12 组 + 收件 12 组**（cut 0..3 × `response-lost`/`timeout`/`crash-before`）全部形成一份有效包；远端已存在文件重复上传次数 0、`READY.json` 只写 1 次、本地 apply 去重键不变。
- E03 四项审查 RED/GREEN：`evidence/review-red-E03.txt` 为 **31 tests / 27 pass / 4 fail**（4 个新审查测试失败），修复后 31/31 PASS；最终 E03 在聚焦套件中 31/31 PASS。

### 3.3 `real-rclone-local`（真实本地 rclone 二进制，仅本地文件系统，无网络、无 Drive）

运行环境：本机真实 rclone **v1.75.1**（amd64），经 E01 `executeRclone` 内置默认 runner（`child_process.spawn`、`shell:false`）启动；在 OS 临时目录自建 `rclone.conf`（local `type=alias` 指向隔离临时目录），`RCLONE_CONFIG` 指向该隔离配置，**不读取用户配置**，所有临时目录运行后删除。这里记录的是本地真实二进制证据，不是 Drive 或外部协作。

1. **中文/空格往返 SHA 一致（在最终源码 `c0b03c7` 上全新运行）**（`evidence/real-rclone-roundtrip.json`）：
   - 相对路径：`中文 往返目录/交付 样本 文件.txt`（101 字节合成 UTF-8 内容）。
   - `put` 后 Host 读远端真实字节、`lsjson` 解析与纯解析器解析真实 `lsjson --stat` stdout、`pull` 到全新 staging 后 Host 读回字节：三者 SHA-256 完全相同，均为 **`c0da0cb0373028ee9f91a14179465ba8d1f6ed1b6ef947742a5a477047274313`**；rclone 后端 `lsjson` 报告的 `sha256` 也与 Host 计算一致。local 后端无稳定对象 ID，正确标 `weakIdentity:true`。

2. **P1 overwrite：真实 `--immutable` 覆盖 RED（源码 `752486f`）→ `--ignore-existing` GREEN（源码 `c0b03c7`）**：
   - RED（`evidence/overwrite-red.txt`，exit 1）：
     - 第一笔 put A 后远端 SHA-256 = `6469e5a41909e019eac17bbc6031d0718645d80da238ab9b4aca537939e4c87`（记为 `shaA`）；
     - 第二笔写入不同长度的 B（`shaB` = `961055dddf9a79eaf70dd4a09730e6d9b7312acb590b23bca826dd8c290e68bb`）在旧 `--immutable` 参数下**仍返回 exit 0，并把远端内容替换成了 B**（远端 SHA 变成 `shaB`，`overwrittenByB:true`）；
     - 测试断言远端应仍为 `shaA` 失败，产生 `AssertionError`（actual `shaB`、expected `shaA`）。这是真实本地复现，不是推测。
   - 官方 help 核对：`rclone copyto --help` 写明 `--ignore-existing` 为 "Skip all files that exist on destination"。
   - 修复：pull/put `copyto` 用 `--ignore-existing` 替换 `--immutable`（`c0b03c7`），保留 `--max-transfer` 与 `shell:false`。
   - GREEN（`evidence/overwrite-green.json` 内结构化真实结果 + 测试日志 `evidence/focused-e01-e04.txt`、`evidence/npm-check.txt`，在 `c0b03c7` 上重跑真实二进制）：
     - 第一笔 put A 成功，远端 SHA 为 `shaA`；
     - 第二笔 put B 因 `--ignore-existing` 跳过而**仍返回 exit 0**，但远端 SHA **仍为 `shaA`（远端逐字节保持为 A，未被 B 覆盖）**；
     - 第二笔 exit 0 回执的 **`transfer.hashChecked` 为 `false`**（且即使新写入 exit 0 回执也不会自动核内容哈希），Host 回读远端实际字节重算 SHA-256：`hostReadbackMatchesB` 为 **false**、`hostReadbackDetectsConflictForB` 为 **true**（Host 能凭回读识别 B 并未生效、B 不能冒充成功）；
     - 同字节 A 再次 put 被跳过，远端仍保持 A（同字节去重成立）；
     - `pull` 首次到空目标成功且拉取 SHA 等于 `shaA`；第二次 `pull` 到同一既有本地目标被 E01 默认 runner 的 `lstat` 预检在调起 rclone 前以 **`CONFLICT`** 拒绝，本地文件保持不变。
     - 语义闭环：**`--ignore-existing` 提供“跳过已存在目标”而非内容核验**。相同字节靠跳过幂等去重；不同字节远端保持不被覆盖，但不同字节 B 必须由后续 Host SHA-256 readback 检出冲突。发件绝不能只凭 `copyto` exit 0 进入 `READY`——E03 reducer 强制 `readback-verified` 且 E02 `verified:true` 后才写 `READY.json`。

3. **聚焦与全量回归（均在最终源码 `c0b03c7` 上重跑）**：
   - E01–E04 聚焦测试：**104 tests / 104 pass / 0 fail**（E01 31 + E02 23 + E03 31 + E04 19），exit 0（`evidence/focused-e01-e04.txt`）。
   - 全仓 `npm run check`：**226/226 PASS**，exit 0（`evidence/npm-check.txt`）。

### 3.4 `offline-consumer`（全新空 npm 缓存离线打包安装与真实 import/CLI）

在 `c0b03c7` 上重新完整执行（`evidence/offline.json`、`evidence/offline-steps.txt`）：

- 官方 `tools/bundle.mjs export` 与 `verify`：导出并闭包校验 **7 个归档**（6 个能力包 `@kaicreator/de-*` + `@kaicreator/domain-elements-cli`），format 2；CLI 正式依赖含 `@kaicreator/de-exchange: 0.1.0-alpha.4`。
- **消费者 1（单装 exchange 包）**：全新空 `--cache` 目录 + `--offline --ignore-scripts` 安装 exchange tgz；未安装 CLI（断言成立）；真实 ESM `import {rclone, manifest, exchange, handoffPackage}` 并调用四个函数全部成功；安装后 8 个包文件 SHA-256 与 `source-lock.json` 逐项一致。
- **消费者 2（七归档 bundle）**：全新空 `--cache` 目录 + `--offline` 安装 7 个归档：
  - 安装后 `de verify` 返回 **18** 个 ID（真实执行全部 18 个 `example`，含全部 14 个 R3 与 4 个 R4）；
  - 四条 `de describe` 全部 exit 0 且包名版本正确；四条 `de run` 正例结果与 `describe.expected` 深比较完全一致；四条 `de run` 反例均 exit 2、stdout 单行 JSON `{ok:false,error:{code:'OUT_OF_SCOPE'}}`；
  - `de search`（`rclone`/`清单`/`状态机`/`handoff`）首位分别命中四个 R4 ID；`de resolve` 单 ID 全过，混合不兼容契约 `resolve` 以 exit 2 `INCOMPATIBLE_CONTRACT` 拒绝；
  - 直接 `import` 四能力均为 function；安装后的 exchange 与 CLI 运行文件逐项 SHA-256 与 `source-lock.json` 一致。
- 打包归档内逐文件 SHA-256 与 `git show c0b03c7:<path>` 提交的 blob 字节 SHA-256 一致（`source-lock.json` 交叉记录并断言）。所有临时 tgz 与 `node_modules` 均在临时目录并于脚本 `finally` 删除，未写入本证据目录。

### 3.5 四条真实 CLI `describe` 正负例（源码 `c0b03c7`）

`evidence/` 下 4 个正例 `describe-<id>.json` 与 4 个反例 `describe-<id>-negative.json` 均为真实 `packages/cli/de.mjs describe` 输出（stdout 单行 JSON envelope）：

| ID | 正例结果 | input → output 合同 | 负例 ID | 负例结果 |
| --- | --- | --- | --- | --- |
| `storage.rclone` | exit 0，`ok:true`，`package` `@kaicreator/de-exchange@0.1.0-alpha.4` | `rclone-request-v1` → `rclone-result-v1` | `storage.rclone.missing` | exit 2 `{ok:false,error:{code:'UNKNOWN_ELEMENT'}}` |
| `artifact.manifest` | 同上 | `manifest-request-v1` → `manifest-result-v1` | `artifact.unknown` | 同上 |
| `artifact.exchange` | 同上 | `exchange-request-v1` → `exchange-result-v1` | `artifact.exchange.missing` | 同上 |
| `agent.handoff.package` | 同上 | `handoff-request-v1` → `handoff-result-v1` | `agent.handoff.missing` | 同上 |

## 4. TDD 与审查 RED/GREEN 台账

- E01 TDD：`evidence/red-E01.txt`（1/0/1，缺模块）→ E01 31/31（含于 `focused-e01-e04.txt` 与 `npm-check.txt`）。
- E02 TDD：`evidence/red-E02.txt`（1/0/1，缺模块）→ E02 23/23（含于全量与聚焦套件）。
- E03 TDD 与四项审查：`evidence/red-E03.txt`（1/0/1）→ 初版 27/27 → 四项审查 `evidence/review-red-E03.txt`（31 项中 27 过 4 败）→ 审查 GREEN 31/31（E03 在最终聚焦套件仍 31/31）。
- E04 初版 TDD 与 replyPath 审查：`evidence/red-E04.txt`（1/0/1）→ 原 17 项通过 → replyPath 审查 `evidence/review-red-E04.txt`（18 项中 17 过 1 败）→ 修复后 E04 19/19（含 replyPath 审查与合同审查，见 `evidence/green-e04.txt`）。
- P1 真实 overwrite：`evidence/overwrite-red.txt`（exit 1，`--immutable` 被 B 覆盖）→ `--ignore-existing` 修复后真实本地 GREEN（`evidence/overwrite-green.json`）+ E01–E04 104/104 + 全量 226/226。

## 5. 经验与错误方向记录

完整逐条经验在 `experience.jsonl`（JSON Lines，每行一个对象，字段含 `id/category/layer/title` 及具体问题、错误方向、根因、修复、RED/GREEN 数字与教训）。覆盖：

- 基线 pnpm 链接环境（未跟踪 `pnpm-lock.yaml` 缺 `exchange` importer 与根 `de-exchange` 链接）的隔离与修复事实；
- E03 四项审查 RED/GREEN；
- E04 `replyPath` 越界 RED/GREEN；
- 四类主要错误方向：`non-enumerable` 隐藏合同、`CATALOG_SOURCES`/`R4_EXTRA_ELEMENTS` 双清单来源、`verify`/`renderCatalog` 过滤隐藏 R4 的假绿、`optional peer` + 动态 import 静默降级——均已彻底移除并以真实输出改快照；
- 合同审查四项与 `matchesSchema` 可选字段收紧；
- E01 manifest 元数据恢复；
- 真实本地 rclone 中文/空格往返 SHA 一致及 `--immutable` 覆盖 RED → `--ignore-existing` + `hashChecked:false` + Host 回读冲突闭环 GREEN。

## 6. 未运行与范围边界（严禁合成冒名）

以下项目明确为 **`NOT_RUN`**：

- **真实 Drive / Google Drive 远端读写或共享**：`NOT_RUN`。本仓 R4 范围禁止真实 Drive、真实账号凭据与外部远端访问；本地 local alias 文件系统测试不等同于 Drive。
- **真实 Gemini / 外部对端协作或真实模型调用**：`NOT_RUN`。READY 语义只表示包完整发布并经摘要核对，不表示对端已读或已执行；离线消费者与本地回环不构成真实外部协作采用。
- **Tally 真实业务采用回执与生产发布/部署/合入主干**：`NOT_RUN`；本报告生成代理未自行 commit/push，实施分支提交推送由主会话按指令完成；真实发布/部署/合并未执行。Tally 侧采用须由 Tally #781 等对应消费者回执单独证明；合成 fixture 与离线安装结果不冒充真实外部采用。

## 7. 复现命令与完整性核验方法

以下模板中的 `<...>` 均为占位符，不含本机路径：

```text
npm run catalog
node tools/catalog.mjs --check
node --test tests/exchange-E01.test.mjs tests/exchange-E02.test.mjs tests/exchange-E03.test.mjs tests/exchange-E04.test.mjs
npm run check
node tools/bundle.mjs export <fresh-empty-dir>
node tools/bundle.mjs verify <bundle-dir>
npm install <7 个 bundle .tgz 路径> --offline --ignore-scripts --no-audit --no-fund --loglevel=error --cache <fresh-empty-cache-dir>
```

- **逐文件源码哈希**：`source-lock.json` 中每个文件同时给出 `sha256`（内容 SHA-256）、`gitBlobSha1` 与字节数，计算自 `git show c0b03c7362f665f5b3ec2837173e9ea341631660:<path>` 的提交 blob 字节，并与工作树、`offline.json` 记录的官方 tgz 内条目哈希及两个离线安装消费者安装后的文件哈希逐一断言相等。
- **SHA256SUMS**：`SHA256SUMS` 每行格式为 `<64位十六进制SHA-256><两个空格><POSIX 相对路径>`，覆盖 `docs/r4/validation/` 内除 `SHA256SUMS` 自身以外的全部文件（含 `evidence/` 全部文件），不多列不漏列。生成后已通过独立脚本从磁盘重新读取所有文件重算比对并确认目录无未列入文件。`SHA256SUMS` 与证据提交的 `EVIDENCE_SHA` 对应关系由主会话推送后在 Issue 回执给出。
- **脱敏与敏感扫描**：所有归档文本与 JSON 在写入前统一去除/替换本机绝对路径（Windows 盘符路径、Git Bash `/d/` 路径、OS 临时目录路径）、用户名路径段、外部 URL、token/cookie 赋值等；结构化 JSON 本身在构造时就不写入机器绝对路径、用户名或凭据。最终对目录内全部文件做了规则扫描（Windows 绝对路径、本机 POSIX 绝对路径、用户目录名、邮箱/账号、常见 token 前缀、`token`/`password` 赋值、`Cookie` 头、外部 URL、Google Drive/Docs 域、私钥头），结果 **0 命中**；目录内不含 `.tgz`、`node_modules` 或私有数据文件。
