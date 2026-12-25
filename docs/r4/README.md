# Domain Elements v0.1.0 R4 · 文件交换

[工作单 #1](https://github.com/kaicreator-mm/domain-elements/issues/1) · [首用方 Tally #781](https://github.com/kaicreator-mm/tally/issues/781)

L1 目标是让编码 Agent 离线发现、理解和组合四个能力。L2 以 [WIRE](WIRE.md) 为准，消费端拥有执行器，通用包只做确定性工作。每个 ID 的约束、用例、avoid、输入输出、失败和回退都要能在 describe 和 SKILL 中查到。新包 packages/exchange 采用现有 npm workspace 命名及 Node 24 ESM。对 CLI 能力依赖需显式登记，不把网络或 rclone 变成其他包的安装前置。合成 fixture 不算真实采用。

## LOCAL_AGENT · DOMAIN_ELEMENTS_R4_EXCHANGE

1. 读 AGENTS.md、.agents/skills/domain-elements/SKILL.md、docs/r3/CONTRIBUTE.md。核对 #1 所列计划 SHA 与 [基线](tasks.json)。在 task/domain-elements-r4-exchange 独立工位开工，#1 留 Claim。无需等待 Tally #780。npm run ready 用于检查原任务，原 docs/tasks.json 保留，新增任务按本目录 [DAG](DAG.md) 与 [L3](L3.md)。
2. 先 npm run check 建基线，逐项 de search、describe。每个 E 节点都提交源码与测试并推送，使用 Refs: #1。只写当前仓库。生成目录通过 npm run catalog，不手改，无 stage 期间自动网络请求。E04 交付前跑 npm run check 和四个真实 CLI 正负例，检查 stdout 单 JSON，空缓存离线安装，验证 Windows 与 POSIX 的路径和 LF。禁止真实 Drive、真实模型及发布。
3. docs/r4/validation/ 单独提交报告、结果、失败经验及 SHA256SUMS。将可复现的消费锁交回 #1，须给出代码 SHA/tree、包名与版本、入口、运行文件逐项 SHA-256、构建命令、依赖清单和证据 SHA/tree。不可只用不稳定的 tgz 摘要，不提交 tgz、node_modules 或私有数据。真实 Tally 采用结果由 #781 回执关联。完成 E04 后继续读取 #781 的 LOCAL_AGENT.md。