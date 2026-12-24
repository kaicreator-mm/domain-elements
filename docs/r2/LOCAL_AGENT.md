# 给本地编码 Agent 的执行提示词

任务 DOMAIN_ELEMENTS_V010_FIX_THEN_R2，仓库 kaicreator-mm/domain-elements。请使用低成本编码模型连续完成修复和 R2 实施。仅操作本仓库，不改 Tally、DomainHarness、原交付工位或其他项目。默认只作本地提交，不推送、开 PR、合并、部署、发布或使用付费服务。

## 取得正确基线

规划分支为 plan/domain-elements-v010-r2。原交付提交 a16ef5275b79e97e444571b6ceb7f284af63f674。以下读取 GitHub 公开 URL，避免旧 origin 镜像滞后。在已有仓库根目录执行，使用新的本地工作分支和空工位。若名称已被占用，检查原工位，续作或换名，不强制覆盖。

    git fetch https://github.com/kaicreator-mm/domain-elements.git refs/heads/plan/domain-elements-v010-r2
    git rev-parse FETCH_HEAD
    git merge-base --is-ancestor a16ef5275b79e97e444571b6ceb7f284af63f674 FETCH_HEAD
    git diff --name-only a16ef5275b79e97e444571b6ceb7f284af63f674 FETCH_HEAD
    git worktree add -b task/domain-elements-v010-r2 ../de-v010-r2 FETCH_HEAD
    cd ../de-v010-r2
    git status -sb

先比对交接给你的规划 SHA，检查规划增量仅 docs/r2/，任何差异先查原因再执行。不得从落后的 main 起步。保留已做改动。当前规划使用独立 DAG，原 docs/tasks.json 与 npm run ready 属于 DE01–10，勿当成本轮进度。

## 运行方式

1. 阅读 AGENTS.md、.agents/skills/domain-elements/SKILL.md、docs/r2/DESIGN.md 一次。执行以下命令，记录 Node 24、npm 11、平台、基线测试和已知失败。基线应为 53 个通过。不要混用外部仓库工具或调用真实模型。

       node docs/r2/plan.mjs check
       npm ci --offline --ignore-scripts --no-audit --no-fund
       npm run check
       node docs/r2/plan.mjs ready
       node docs/r2/plan.mjs show FIX01

2. 每次只做一个 ready 节点，默认按编号取最小的未阻塞项。show 只返回当前 L3，无需重复读取全部文档。默认顺序执行。若使用并行工位，先整合所有父提交，合流后必须重跑测试。scope 是允许变更的文件，read 仅为阅读提示。不要把历史 DE 文件当作本轮任务修改。对于遗漏的直接关联测试，记录原因，做最小兼容性调整，不降低验收条件。

3. FIX01 至 FIX04 先用反例重现，修复后执行 L3.check。每节点完成前再跑 npm run check、node docs/r2/plan.mjs check 和 git diff --check。新文件纳入暂存后补 git diff --cached --check。生成目录只用 npm run catalog。不可通过跳过、过滤、替换断言或伪造 SDK 结果达标。每个通过节点做独立本地提交，仅暂存本节点已核对文件，保留 git SHA 和 Tree。

4. 在已忽略的 .local/r2/progress.jsonl 每次尝试追加一行，字段为 id、attempt、base、head、tree、commands、pass、fail、skip、outcome、cause、lesson、next。失败和重试都要保留，不写原始语料、绝对用户路径或密钥。新会话先对照记录和 git log，确认已合入当前分支的节点。ready 是无状态拓扑计算，不能验证测试结论，手工传递全部已通过节点。例如：

       node docs/r2/plan.mjs ready FIX01 FIX02 FIX03 FIX04
       node docs/r2/plan.mjs show FIX05
       node docs/r2/plan.mjs ready FIX01 FIX02 FIX03 FIX04 FIX05

5. 四个修复全部通过且 FIX05 有验收记录后才进入 R201。只有 DESIGN 第 6 节的环境缺口允许 FIX05 记 SCOPED 后继续。代码失败仍为 HOLD。SDK 包优先复用上轮本机副本，按 docs/sdk.md 复算 SHA256，SDK 正向执行时同时传 DH_SDK_TGZ 和 DH_SDK_SHA256。不要将包复制到跟踪目录。连续两次同因失败，保留最小复现并先处理独立节点。没有其它 READY 时明确报告缺口。

6. 集成时验证真实安装的 de 命令、源码外独立消费者、版本回退和完整派生流程。不得用源仓 tools 代替已安装组件。若受平台限制无法完成全部验收，保留已完成实现和限定证据，明确需要另一平台复跑的命令。原仓库 docs/acceptance.md 保持不变。

## 回交

返回本地工作分支、起始和最终 SHA/Tree、逐节点状态、实测平台与测试计数、失败修复经验、两版套件摘要、真实 SDK 状态、未覆盖事项和下一批 READY。若仅完成本地提交，明确标记未推送。需要云端验收时由用户另行授权交付分支或提供脱敏 Git bundle。发布、合并和真实业务采用不在本轮范围。
