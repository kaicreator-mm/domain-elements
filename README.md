# Domain Elements

面向 LLM 与编码 Agent 的离线能力库。当前版本为 0.1.0-alpha.1 源码基线，未发布。Node 24、npm 11、ESM，无第三方运行依赖。无需 Tally 或模型。

[Agent 入口](.agents/skills/domain-elements/SKILL.md) · [任务 DAG](docs/TASK_DAG.md) · [本地执行提示词](docs/LOCAL_AGENT.md)

## 一分钟验证

在仓库根目录执行。Windows PowerShell 可以使用相同命令。

    npm ci --offline --ignore-scripts --no-audit --no-fund
    npm run check
    node packages/cli/de.mjs search "精确去重"
    node packages/cli/de.mjs describe data.text.dedup
    node packages/cli/de.mjs resolve data.text.normalize data.text.nonempty data.text.dedup
    echo '[" a ","a"," ","b"]' | node packages/cli/de.mjs run data.text.normalize data.text.nonempty data.text.dedup
    echo '[{"source":"x","target":"y"},{"source":"x","target":"y"}]' | node packages/cli/de.mjs run data.pairs.dedup
    node packages/cli/de.mjs verify

预期文本流水线结果为 {"ok":true,"result":["a","b"]}，句对去重结果为 {"ok":true,"result":[{"source":"x","target":"y"}]}。PowerShell 可用单引号，cmd.exe 请改用文件重定向。CLI stdout 每次一行 JSON。成功退出 0，输入或计划错误退出 2，内部异常退出 1。无匹配返回空数组。输入为 UTF-8 JSON，最多 4 MiB、50000 个条目（文本行或 {source,target} 句对）、12 步。

## 其它项目复用

    npm pack ./packages/data
    npm pack ./packages/cli

把生成的 tgz 放到消费项目本地，直接调用只装第一个包。需要 CLI 时，在消费项目同时安装两个包。

    npm install --offline --ignore-scripts --no-audit --no-fund ./kaicreator-de-data-0.1.0-alpha.1.tgz ./kaicreator-domain-elements-cli-0.1.0-alpha.1.tgz
    npm exec --offline -- de search "remove blank lines"

在有对应能力需求的 Agent 项目中按需引入本仓库的公共 Skill。无需复制全量 Catalog 到上下文。

~~~js
import {deduplicate, deduplicatePairs} from '@kaicreator/de-data'
import {search, describe, plan, run} from '@kaicreator/domain-elements-cli'
console.log(deduplicate(['A','A']))
console.log(deduplicatePairs([{source:'x',target:'y'},{source:'x',target:'y'}]))
console.log(search('重复行'))
console.log(run(['data.text.nonempty','data.text.dedup'],['a','','a']))
~~~

## 边界与维护

- 源数据在 packages/data/elements.json，执行入口为 packages/cli/bindings.mjs 显式白名单。更新后执行 npm run catalog。npm run check 检查派生目录、示例、DAG 一致性、测试及临时消费项目。测试须通过 npm test 启动。
- search 是中英文关键词匹配，必须核对 avoid。resolve 只解析已安装组件和接口顺序。绝不对双语平行语料分列去重。精确去重保留大小写。规范化和去空行仅按显式请求执行。
- @kaicreator/de-data/workflow 提供实验性 CleanTextElement。仅该子路径需要真实 @kaicreator/domain-harness 0.11.11。SDK 验收见 docs/sdk.md 与 tools/sdk-smoke.mjs，基础测试不代表 SDK 或真实业务项目已通过。
- 合同有两类：text-lines-v1（字符串数组）与 parallel-pairs-v1（{source,target} 记录数组）。计划阶段拒绝混用，运行时对输入输出均校验。离线分发与校验见 tools/bundle.mjs 与 docs/offline.md；本地经验记录见 tools/feedback.mjs 与 docs/feedback.md；复用旅程见 tests/journey.test.mjs 与 docs/journey.md；累计验收见 docs/acceptance.md。
- 修改 docs/tasks.json 后执行 npm run dag。npm run --silent ready 返回初始任务，带上全部已通过 ID 可计算下一批。当前未提供自动安装、远程注册、模型推荐或后台遥测。
