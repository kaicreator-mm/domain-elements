# v0.1.0 累计验收与交接（DE10）

## 验收范围与方法

从干净检出（detached worktree，无 node_modules）重跑三件事：离线安装、全量检查、SDK 验收。全部本地完成：无网络、无付费 API、无真实模型、未发布。

## 精确提交与环境

- 基线提交：`746289f6d037ef3f54f15e2f5a4a4b70564327cb`（DE01 起点）
- 内容提交：`711025a72ae1138823c4e0f5975c55786efab746`（DE09 完成点，DE10 验收与干净检出重放的对象）
- DE10 验收提交：`4a8a62966ddc4672f51d23d12aa27baf86bc7d9a`（加入本验收文件与 README 更新，未改动任何被验收的源码与测试；内容树 `b3e21218ddaa60b379637fd94240bed6f512c1a4`）
- 交付分支：`task/domain-elements-v010-local-completion`（基于上述全部提交；本文件的逐节点补充作为交付证据提交推送，供独立验收；不合并、不发布、不部署）
- 平台：Windows 10.0.26300 x64，Git Bash；Node v24.21.0（fnm），npm 11.19.0
- 全程离线：`--offline` 安装，无付费 API，无真实模型；SDK 验收使用本地可核验的 0.11.11 真包（来源链见 `docs/sdk.md`），未提交任何压缩包

## 逐节点结果与经验（DE01–DE10 实际执行记录）

| 节点 | 结果 | 新增测试 | 关键产出与经验 |
| --- | --- | --- | --- |
| DE01 校验 Manifest | 通过 | 8 | 校验提为纯函数（7 种拒绝码：重复 ID/未知字段/空标签/错误导出/样例不匹配等）；catalog 逐字节不变，负例全走内存副本 |
| DE02 降低检索误选 | 通过 | 7 | 22 条双语查询先红后绿；双语意图词法守卫 + id 命名空间 STOP 词 + 单一弱命中不算证据 + 同分按 id 显式固定；未引入模型 |
| DE03 核验 SDK 0.11.11 | 通过（真包，非 BLOCKED） | tools 验收 | 真实 tgz 摘要/版本预检 + 临时目录离线安装 + session 级验收；BLOCKED/DIGEST_MISMATCH/VERSION_MISMATCH 负例全部实测 |
| DE04 锁定离线分发包 | 通过 | 7 | export/verify 双命令；拒绝摘要漂移、路径逃逸、覆盖、缺包；SHA256SUMS 兼容 `sha256sum -c` |
| DE05 生成本地组件草稿 | 通过 | 5 | 5 文件草稿（核心/Manifest/Skill/正反测试/接入清单）；生成测试真跑；生产文件快照比对证明零自动注册 |
| DE06 支持第二类合同 | 通过 | 5 | `parallel-pairs-v1` 合同注册；plan 相邻步骤合同名不等即 `INCOMPATIBLE_CONTRACT`；run 运行时输入输出双向校验；合成负例仅内存 |
| DE07 双语句对精确去重 | 通过 | 9 | 一对多/多对一/顺序保留；`JSON.stringify([source,target])` 结构键免疫分隔符冲突；缅文与组合字符精确不归一化；verify 升级为四项 ID 集合 |
| DE08 本地经验记录 | 通过 | 4 | 封闭字段白名单（id/version/结果枚举/耗时/错误码），结构上不可能携带原文；默认不写不上传；按版本统计成功/失败/未确认 |
| DE09 Agent 离线复用旅程 | 通过 | 2 | 双独立消费者；错选由 describe.avoid 在消费方拒绝；运行时拒绝计入经验（reject+错误码）；删 node_modules 同 tgz 离线重装成功 |
| DE10 累计验证与交接 | 通过 | 文档 | 干净检出重放（离线安装 + 53/53 + SDK exit 0）；失败经验全部保留；未实测平台与真实业务采用明确标注为未通过 |

各节点全程留有失败与修复记录（见下节），未降低任何断言，未用模拟结果替代真实验证。

## 实测结果

| 项目 | 结果 |
| --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund`（干净检出） | 通过，2 包 |
| `npm run check`（catalog 一致性 + DAG 一致性 + 全部测试） | 通过，53/53 |
| `node tools/sdk-smoke.mjs`（DH_SDK_TGZ 指向 0.11.11） | 通过，exit 0 |
| README 一分钟验证（search/describe/resolve/run/verify） | 通过 |
| DE04 bundle 导出+校验+离线安装 | 通过（bundle 测试内实测） |
| DE09 双消费者旅程（含错选拒绝、运行时拒绝、离线重装） | 通过 |

- 测试数从基线 6 增至 53：DE01+8、DE02+7、DE04+7、DE05+5、DE06+5、DE07+9、DE08+4、DE09+2（含对既有测试的断言升级）。
- SDK tgz 来源：SHA-256 `5ea2a438f891cd7302b5e0764afa6bb35f341444166907e63ca48a233334e4d3`（1412226 字节），与 npm cache integrity 及另一份独立副本逐字节一致；构建源为 domain-harness 提交 `7775242a`。详见 `docs/sdk.md`。

## 失败与修复经验（全部保留，未降低断言）

1. `node --test` 直跑时 `npm_execpath` 缺失 → 统一 `npmCli()` 回退（`tools/bundle.mjs` 导出，bundle/consumer/pairs/journey 复用）。
2. feedback CLI `stats` 的文件参数错位到 payload 槽位，静默落到默认路径返回空统计 → 修复 `stats({file: payload ?? file})`。
3. Git Bash `tar` 把 `D:` 当远程主机 → `--force-local`。
4. harness `prepack` 需要 workspace 构建，伪造负例 tgz 必须 `npm pack --ignore-scripts`。
5. DE02 检索负例钉死"空结果"与 DE07 注册 `data.pairs.dedup` 冲突 → 按 DAG 祖先所有权规则最小修改：语义类词抑制整个 dedup 家族，语料类词只抑制 text 行去重；断言升级为"corpus 意图下 text.dedup 缺席且 pairs.dedup 居首"，目标不变量未放松。
6. 句对分隔符冲突测试的期望值自摆乌龙（样例故意含真重复）→ 修正后同时证明 join 键会碰撞而结构键不会。

## 缺口与兼容性（如实标注）

- **平台**：仅 Windows 本机实测。Linux（Woodpecker）只在 main push 触发，本次未推送、未验证；macOS 未测试。
- **真实业务采用**：未验证。自动化旅程使用固定测试值，只证明机制链路（catalog/CLI/合同/分发/日志），不代表任何真实项目已采用。
- **未实测项不得标记通过**：远程安装路径（npm registry 发布）、多消费项目并发、大型语料（5 万行上限只有构造性负例）。
- npm pack 产物含 mtime，不保证跨次可复现字节；bundle 校验只锁定"导出目录内一致"。
- `tools/validate.mjs` 的 CONTRACTS（schema）与 `packages/cli/registry.mjs` 的 CONTRACT_CHECKS（谓词）是发布边界导致的双份镜像，新合同需两处同步。
- SDK 离线安装依赖 npm cache 已含 `@photostructure/sqlite`、`yaml`；冷缓存环境先准备缓存再验收（属环境准备，非验收失败）。
- 检索的中英近义覆盖靠手工维护 terms 与 MISSELECT_CUES，新词族需同步。

## 交接

- 已完成：DE01–DE10 全部节点；DAG 无剩余 READY 任务（`npm run --silent ready -- DE01…DE10` → `[]`）。
- 交付：分支 `task/domain-elements-v010-local-completion` 推送到 GitHub 供独立验收；推送后以 `git ls-remote` 复核远端 HEAD 与本地一致。不合并、不发布、不部署、未改动其它仓库。
- 脱敏声明：本仓库不含密钥、令牌、node_modules、SDK 压缩包或任何用户数据/私有样例；`docs/sdk.md` 只记录摘要、大小与提交号等可核验事实；本地过程留档 `.local/progress.md`（git 忽略）不随交付推送。
- 后续建议：独立验收后由维护者决定是否合并并触发 Linux CI 全量门禁；在真实业务数据上按 consumer-kit 指南做首次采用验证；如需第三个合同（如表格行），复用 DE06 的合同注册模式。
