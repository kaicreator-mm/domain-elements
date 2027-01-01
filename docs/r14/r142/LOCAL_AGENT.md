# DOMAIN_ELEMENTS_V010_R142_LOCAL_IMPLEMENTATION

在 kaicreator-mm/domain-elements 接手 R14.2。规划分支 plan/domain-elements-r142-l3，父提交 56d4586f0138cd0371809190dddf1bbca05c08e3。使用交接消息的精确 PLAN_HEAD 和 PLAN_TREE 核对远端，从该提交创建 task/domain-elements-r142-fix 独立工作树。已有实施分支先检查 ancestry，保留有效提交与用户改动。检查原 R14 分支增量，不覆盖、不强推、不改其它仓库。

先读 AGENTS.md、.agents/skills/domain-elements/SKILL.md、docs/LOCAL_AGENT.md、docs/design-principles.md、docs/r14/contracts.md、docs/r14/R141_ACCEPTANCE.md，以及 docs/r14/r142 下 README.md、L3.md、tasks.json、cases.json。按已有 ADS 约定实施，不重新规划。Node 24、npm 11，先执行 git status -sb、git rev-parse HEAD HEAD^{tree}、npm ci --offline --ignore-scripts --no-audit --no-fund、npm run --silent ready 和 npm run check。基线 582 项。bootstrap ready 仅作历史检查。

执行 node docs/r14/r142/check.mjs。首个 READY 为 A01。把所有已验证完成 ID 作为独立参数传入，例如 node docs/r14/r142/check.mjs A01。A01 交付真实失败测试及正向对照。测试标题同时包含 RED142 和用例 ID。A02、A03 独立，A04 在 A02 后，A05 汇合，A06 收口。持续推进至全部可执行节点完成。中间节点执行聚焦及全量回归，A01 冻结后仅允许尚未到达修复节点的已知红测暂存，逐项登记。不得跳过、移除或弱化断言。汇合及最终候选必须全绿。

只处理 P0-03、P1-04、P1-05。不得调用真实模型、发送消息、发起训练、合并、部署或发布包。按 L3 记录首次失败、修复、复验和剩余风险。完成后仅推送本轮独立实施分支，回读远端。无须逐节点等待确认。

返回 DOMAIN_ELEMENTS_V010_R142_DELTA_FOR_REACCEPTANCE。包含 REPO、BRANCH、PLAN_HEAD/TREE、RED_HEAD、IMPLEMENTATION_HEAD/TREE、FINAL_HEAD/TREE、A01–A06、三项 finding 裁决、22 组用例证据、基线/新增/通过/失败/跳过数、浏览器、离线安装、外部兼容性、P0/P1/P2 未决项、经验与报告链接、候选至最终差异、git status 和远端核对。明确区分模拟、独立工作树实测和未验外部项。
