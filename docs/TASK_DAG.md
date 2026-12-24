# v0.1.0 · 本地实现 DAG

由 docs/tasks.json 生成。执行说明见 [LOCAL_AGENT.md](LOCAL_AGENT.md)。

```mermaid
flowchart TD
  DE01["DE01 校验 Manifest"]
  DE02["DE02 降低检索误选"]
  DE03["DE03 核验 SDK 0.11.11"]
  DE04["DE04 锁定离线分发包"]
  DE05["DE05 生成本地组件草稿"]
  DE06["DE06 支持第二类合同"]
  DE07["DE07 双语句对精确去重"]
  DE08["DE08 本地经验记录"]
  DE09["DE09 Agent 离线复用旅程"]
  DE10["DE10 累计验证与交接"]
  DE01 --> DE05
  DE01 --> DE06
  DE02 --> DE06
  DE05 --> DE07
  DE06 --> DE07
  DE06 --> DE08
  DE04 --> DE09
  DE07 --> DE09
  DE08 --> DE09
  DE03 --> DE10
  DE09 --> DE10
```

## DE01 校验 Manifest

依赖 无

将元数据校验提为纯函数。拒绝重复 ID、未知字段、空标签、错误导出、样例不匹配。保持现有 catalog 逐字节不变，负例只用内存副本。

可改文件 `tools/catalog.mjs`、`tools/validate.mjs`、`tests/manifest.test.mjs`

    node --test tests/manifest.test.mjs

## DE02 降低检索误选

依赖 无

维护 12 条以上中英查询，含精确 ID、无匹配、近义和反例。不要将语义去重、平行语料按列去重推荐为精确行去重。固定同分顺序，不引入模型。

可改文件 `packages/cli/registry.mjs`、`tests/search.test.mjs`

    node --test tests/search.test.mjs

## DE03 核验 SDK 0.11.11

依赖 无

读取指定本地 SDK tgz，校验版本和来源摘要，临时目录离线安装真实包和 de-data。参考 consumer-kit 的 StandardWorkflowSession，验证有效、拒绝、异常终态和核心结果一致。缺包报 BLOCKED，禁止 mock 或提交 tgz。

可改文件 `packages/data/workflow.mjs`、`tools/sdk-smoke.mjs`、`docs/sdk.md`

    node tools/sdk-smoke.mjs

## DE04 锁定离线分发包

依赖 无

基于 tests/consumer.test.mjs 的 npm pack 方式在指定空目录导出两包、版本与 SHA256SUMS。校验后离线安装，拒绝摘要漂移、路径逃逸、覆盖和缺包。不发布。

可改文件 `tools/bundle.mjs`、`tests/bundle.test.mjs`、`docs/offline.md`

    node --test tests/bundle.test.mjs

## DE05 生成本地组件草稿

依赖 DE01

输入 Element ID 和空目录，生成核心函数、Manifest 草稿、Skill、正反测试和接入清单。禁止覆盖、路径逃逸与自动注册。用临时目录验证。

可改文件 `tools/scaffold.mjs`、`tests/scaffold.test.mjs`

    node --test tests/scaffold.test.mjs

## DE06 支持第二类合同

依赖 DE01, DE02

为现有条目显式指定 text-lines-v1，新增 parallel-pairs-v1 合同，使用 {source,target} 字符串记录数组。保留原有 text 输入输出，计划阶段拒绝混用，运行时对输入输出均校验，合成负例不放入生产目录。

可改文件 `tools/catalog.mjs`、`tools/validate.mjs`、`packages/cli/registry.mjs`、`packages/data/elements.json`、`packages/cli/catalog.json`、`tests/contracts.test.mjs`

    node --test tests/contracts.test.mjs

## DE07 双语句对精确去重

依赖 DE05, DE06

实现 data.pairs.dedup，使用 DE06 合同，按完整句对去重。保留一对多、多对一和顺序。覆盖分隔符冲突、缅文、空值拒绝和外部安装。将原有精确三项断言更新为四项 ID 集合。

可改文件 `packages/data/index.mjs`、`packages/data/elements.json`、`packages/data/SKILL.md`、`packages/cli/bindings.mjs`、`packages/cli/catalog.json`、`tests/pairs.test.mjs`、`tests/core.test.mjs`、`tests/consumer.test.mjs`

    node --test tests/pairs.test.mjs

## DE08 本地经验记录

依赖 DE06

仅按显式命令记录到 .local/feedback.jsonl。限定 ID、版本、结果枚举、耗时和错误码，拒绝任意原文。按版本统计成功、失败、未确认。默认不写，不上传。

可改文件 `tools/feedback.mjs`、`tests/feedback.test.mjs`、`docs/feedback.md`

    node --test tests/feedback.test.mjs

## DE09 Agent 离线复用旅程

依赖 DE04, DE07, DE08

在两个独立临时消费者中分别用中英文自然需求查找文本、句对组件，经 describe、resolve、安装、run、verify 和反馈。验证错选拒绝和离线重装。明确区分自动化旅程与真实项目采用。

可改文件 `tests/journey.test.mjs`、`.agents/skills/domain-elements/SKILL.md`、`docs/journey.md`

    node --test tests/journey.test.mjs

## DE10 累计验证与交接

依赖 DE03, DE09

从干净检出重跑离线安装、npm run check 和 SDK 验证。记录精确提交、环境、通过数、失败经验、缺口及兼容性。未实测的平台和实际业务采用不得标记通过。不得发布。

可改文件 `docs/acceptance.md`、`README.md`

    npm run check && node tools/sdk-smoke.mjs
