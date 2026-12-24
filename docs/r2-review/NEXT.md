# R2.1 定向整改与首个消费试点

## 本地 Agent 提示词

执行 DOMAIN_ELEMENTS_R21_DELTA。仓库 kaicreator-mm/domain-elements。直接读取 GitHub 分支 plan/domain-elements-v010-r2-review，在全新本地工位从该规划提交创建 task/domain-elements-v010-r21。核对父提交 9fda0eca7f2584d477043f09441c9b21a3e50513，规划增量只能在 docs/r2-review。保留原工位、Alpha 套件和历史验收。按 AGENTS.md 及以下任务执行，不重做 DE01–10 或 R2 设计。使用低成本模型，每次一个节点，完成后自动继续。所有尝试记入 .local/r21/，记录原因、修复、命令、结果、提交与风险。不发布、不部署、不合并、不调用模型 API，不改其它仓库。默认本地提交，未经另行授权不推送。

~~~mermaid
flowchart TD
 D01[离线包兼容] --> D05[增量验收]
 D02[边界顺序] --> D04[错误分类]
 D04 --> D05
 D03[历史经验] --> D05
 D05 --> C01[Tally 只读消费试点]
~~~

先运行 npm ci --offline --ignore-scripts --no-audit --no-fund、npm run check、node --test docs/r2-review/regression.mjs。期望基线原 102 项通过、四条探针失败。定向命令如下，替换 D01 即可。保留独立探针不改，各节点另将场景纳入 tests 自动门。

    node --test --test-name-pattern=D01 docs/r2-review/regression.mjs

### D01 · P1 · READY

- 文件为 tools/bundle.mjs、tests/suite-v2.test.mjs、tests/bundle.test.mjs 和 docs/offline.md。
- 旧布局也须核对实际包名、版本、精确文件集合、两包依赖闭合，拒绝 CLI 依赖未包含的工程包。不要仅用版本字符串区分。保留现有 v2 不同包版本处理。
- 将现有伪旧版成功断言改为明确拒绝，并补上真正可安装的正例，禁止直接删测试。优先本地 FIX05 套件；缺失时从本仓 FIX05 提交在独立目录重新打包。不要提交 tgz。常规 CI 可用已知最小两包独立夹具，交付时另做真实 FIX05 对照。
- 验收为旧版 4 ID、新版 6 ID 都可空缓存安装；残缺新版在安装前拒绝，D01 转绿。若既有测试使用文本冒充 tgz，改成实包验证并记录断言迁移。

### D02 · P1 · READY

- 文件为 packages/engineering/boundaries.mjs、packages/engineering/SKILL.md、tests/boundaries.test.mjs。
- 每列按输入行顺序在线检查其它列相同的组，最早出现的右端点决定首对，左端点取该组最早的相反结论。先全表校验冲突，保持字段顺序、去重、冻结输入和资源上限。
- 增补交错组、尾部矛盾、多个可选左端点，使用小表朴素枚举与优化实现逐字段比对。D02 转绿。

### D03 · P1 · READY

- 文件为 packages/cli/feedback.mjs、tests/feedback*.test.mjs、tests/accumulation.test.mjs 和 docs/feedback.md。
- 写入只允许当前已登记 ID。读取旧日志独立验证 ID 语法、版本、字段白名单、耗时与错误码，合规的已移除 ID 保留在原版本统计，可标记非活动。禁止删除、改写、静默忽略记录或把未知 ID 注册为可执行能力。
- 在真实 6→7→6 的同一消费目录中混写父子日志，确认回退后 stats 可用、旧子记录仍可查、新写子记录拒绝、坏日志仍拒绝。D03 转绿。

### D04 · P2 · 依赖 D02

- 文件为 packages/engineering/boundaries.mjs、packages/cli/de.mjs、tests/cli-domain-errors.test.mjs。
- 使用稳定 error.code 标记已知矛盾和列不一致，CLI 保持单行 JSON、输入错误退出 2。未知异常保留 INTERNAL、退出 1。不要直接输出异常内容。
- 直接函数和安装后的 CLI 各测一次，D04 转绿。

### D05 · 依赖 D01、D03、D04

- 只新增 docs/r2-review/delta-acceptance.md，记录精确代码 SHA/Tree 与版本。先跑完整 npm run check、node docs/r2/plan.mjs check、node --test docs/r2-review/regression.mjs 和 git diff --check。核对原场景未减少，新增断言确实执行。再清除 npm_execpath，实测含空格路径导出、独立空缓存安装和反馈回退。
- 本机用 docs/r2/sdk-replay.md 的固定摘要和真实 SDK 执行 node tools/sdk-smoke.mjs，传入 DH_SDK_TGZ、DH_SDK_SHA256。缺失记 BLOCKED，保留可独立完成的结果。Windows 与 Linux 证据分别绑定代码树，不能把本次 Linux 原版通过迁为整改版通过。
- 四项未清不进入 C01。只有纯环境缺口时可标记 SCOPED 后继续，最终复核由云端在收到新分支后执行。

### C01 · 依赖 D05 · 单一真实需求，先证明可替换范围

- 文件限定 examples/tally-consumer/、tests/tally-consumer.test.mjs 和 docs/r2-review/pilot.md。以 Tally 44908465a8a9662380d40bfca7d03e42908d86ba 的 CounterexampleElement.select 为首个对照，读取其公开可用的实际调用点、输入结构和现有开发测试，禁止访问题库盲测、真实用户内容或调用供应商。
- 在本仓之外的临时消费者只安装工程包，用同一批非敏感开发样例对照原始实现与包输出。实际原版不能运行时明确记录阻塞，手写替身不能作为对照通过。对照顺序、分类、最多三条、重复行和 NON_BOOLEAN，保留不一致及适配成本。源码与数据均不得回写 Tally。
- 返回可直接替换、需适配或暂缓的实测结论。隔离试点不授予生产采用资格。后续再决定是否在 Tally 自身接入，暂不扩充新领域数量。

回交时列出本地分支、源码及证据提交、Tree、平台、逐项结果、未解决问题和未推送状态。需要云端复核时提供脱敏 bundle 或由用户授权推送独立交付分支。
