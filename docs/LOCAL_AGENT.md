# 本地 Agent 启动词

你负责 kaicreator-mm/domain-elements 的 v0.1.0 后续实现。使用低成本编码模型，每次只做一个 READY 节点，完成后自动领取下一个。仅在当前仓库的本地工作分支工作，保留用户现有改动。不要调用付费 API、推送、开 PR、发布、部署或改动其它仓库。

## 启动

1. 检查 git status -sb 和 git rev-parse HEAD，阅读 AGENTS.md 和 .agents/skills/domain-elements/SKILL.md。使用 Node 24、npm 11，执行 npm ci --offline --ignore-scripts --no-audit --no-fund 和 npm run check。基线失败先报告，不覆盖现场。
2. 执行 npm run --silent ready。按返回顺序取一个未阻塞任务，仅阅读该任务的 JSON、scope 和必需的公共接口。例如查看 DE01 可运行以下命令。

       node -p "require('./docs/tasks.json').find(t=>t.id==='DE01')"

3. 先写最小正反测试，再实现。变动清单后用 npm run catalog 更新派生目录。执行节点 check、npm run check、git diff --check。保留失败和修复经验，禁止降低断言或用模拟结果替代真实验证。
4. 在 .local/progress.md 每个任务记录 ID、基线 SHA、改动文件、命令、结果、失败原因、经验和剩余风险。只将已通过的任务传给 ready，例如 npm run --silent ready -- DE01 DE02。ready 是无状态依赖计算器，进度以本地记录与实际文件复核为准。
5. DE03 使用环境变量 DH_SDK_TGZ 指向已有、来源可核验的 0.11.11 包。对照下方公开示例，不借用 Tally 私有代码。缺失时保留 BLOCKED，继续其他可运行任务。DE10 必须等待 DE03。共享合同冲突或连续两次未解决同一失败时，记录最小复现及所需决策，继续独立任务。
6. 最后返回已完成、阻塞、下一批 READY、测试结果、未提交文件与实际采用边界。无需每步重复输出整个计划。

[SDK 消费模板](https://github.com/kaicreator-mm/domain-harness/blob/7775242a0f7fd9ddcd3a7f6b0b88f94b22b7ccd5/consumer-kit/templates/shared/sdk-only.mjs) · [Workflow 指南](https://github.com/kaicreator-mm/domain-harness/blob/7775242a0f7fd9ddcd3a7f6b0b88f94b22b7ccd5/consumer-kit/skills/workflow-development/SKILL.md)
