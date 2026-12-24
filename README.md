# Domain Elements

面向 LLM 与编码 Agent 的离线能力库。当前工作版本 0.1.0-alpha.2，未发布。Node 24、npm 11、ESM；两个能力包均无第三方运行依赖，无需 Tally、模型或网络服务。

[Agent 入口](.agents/skills/domain-elements/SKILL.md) · [R2 设计](docs/r2/DESIGN.md) · [R2 执行提示](docs/r2/LOCAL_AGENT.md) · [R2 验收](docs/r2/acceptance.md)

## 正式组件

| ID | 能力 |
| --- | --- |
| `data.text.normalize` | Unicode NFC 与首尾 trim |
| `data.text.nonempty` | 移除空行 |
| `data.text.dedup` | 文本行精确去重 |
| `data.pairs.dedup` | 双语句对精确去重 |
| `engineering.testing.counterexamples` | 反例类别首例与规范行补位 |
| `engineering.testing.boundaries` | 决策表逐字段首个边界翻转对 |

## 一分钟验证

    npm ci --offline --ignore-scripts --no-audit --no-fund
    npm run check
    node packages/cli/de.mjs search "精确去重"
    node packages/cli/de.mjs search --input-contract observations-v1 "testing"
    node packages/cli/de.mjs describe data.pairs.dedup
    node packages/cli/de.mjs resolve data.text.normalize data.text.nonempty data.text.dedup
    echo '[" a ","a"," ","b"]' | node packages/cli/de.mjs run data.text.normalize data.text.nonempty data.text.dedup
    echo '[{"source":"x","target":"y"},{"source":"x","target":"y"}]' | node packages/cli/de.mjs run data.pairs.dedup
    node packages/cli/de.mjs verify

预期文本结果为 {"ok":true,"result":["a","b"]}，句对结果为 {"ok":true,"result":[{"source":"x","target":"y"}]}，verify 返回上述六个精确 ID。CLI stdout 始终一行 JSON；输入或计划错误退出 2，内部异常退出 1。

## 离线安装与调用

    node tools/bundle.mjs export <空目录>
    node tools/bundle.mjs verify <目录>

v2 套件包含 data、engineering、CLI 三包、packages.json、VERSION 和覆盖全部元数据及 tgz 的 SHA256SUMS。只需普通函数时可单独安装 data 或 engineering；使用 de 时安装完整三包：

    npm install --offline --ignore-scripts --no-audit --no-fund ./kaicreator-de-data-0.1.0-alpha.2.tgz ./kaicreator-de-engineering-0.1.0-alpha.2.tgz ./kaicreator-domain-elements-cli-0.1.0-alpha.2.tgz
    npm exec --offline -- de search "decision boundary pairs"
    echo '{"id":"data.text.dedup","version":"0.1.0-alpha.2","result":"ok","ms":1}' | npm exec --offline -- de feedback record
    npm exec --offline -- de feedback stats

~~~js
import {deduplicate, deduplicatePairs} from '@kaicreator/de-data'
import {selectCounterexamples, selectBoundaries} from '@kaicreator/de-engineering'
import {search, describe, plan, run} from '@kaicreator/domain-elements-cli'
console.log(deduplicate(['A','A']))
console.log(deduplicatePairs([{source:'x',target:'y'},{source:'x',target:'y'}]))
console.log(selectCounterexamples([]))
console.log(selectBoundaries([]))
console.log(search('重复行'))
console.log(run(['data.text.nonempty','data.text.dedup'],['a','','a']))
~~~

## 合同、反馈与派生

- 共享合同：text-lines-v1、parallel-pairs-v1、observations-v1、decisions-v1、boundary-pairs-v1。resolve 预先拒绝异型混用，run 逐步检查输入输出。
- search 只返回 id/summary/avoid/score，最多五项；需要详情再 describe。反馈仅含封闭字段，stats 输出 byVersion、byElement 与人工建议，不上传、不自动升级成熟度。
- 派生先经 tools/scaffold.mjs 和 tools/candidate.mjs；候选通过不等于可采纳。显式登记、Catalog 重建、独立消费者和回退实验见 docs/r2/accumulation.md。
- @kaicreator/de-data/workflow 保留实验性 CleanTextElement，仅该子路径需要真实 DomainHarness 0.11.11；工程包不依赖 SDK。SDK 重放见 docs/r2/sdk-replay.md。

## 边界与维护

源数据位于各能力包 elements.json，包源在 tools/packages.mjs，执行入口是 packages/cli/bindings.mjs 显式白名单。更新后只通过 npm run catalog 生成目录。npm run check 覆盖原门、新门、独立消费者和派生回退。当前 R2 为 Windows 限定验收，Linux/macOS、真实业务采用、发布、Web UI、独立服务、远程注册、模型推荐和遥测均未交付。
