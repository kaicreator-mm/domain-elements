# 草稿与派生候选

## 生成

旧文本草稿保持：

    node tools/scaffold.mjs data.text.reverse <空目录>

从任一正式组件派生：

    node tools/scaffold.mjs --from data.text.dedup data.text.reverse <空目录>
    node tools/scaffold.mjs --from data.pairs.dedup data.pairs.compact <空目录>
    node tools/scaffold.mjs --from engineering.testing.boundaries engineering.testing.first-boundary <空目录>

生成五个固定文件，不导入父实现、不改父目录、不自动登记。合同、父版本、来源、变更与证据模板进入 `elements.draft.json`；占位实现只用于运行草稿样例和拒绝测试。所有 TODO 必须补齐。

## 静态候选检查

    node tools/candidate.mjs <目录>

只读 `elements.draft.json`，不导入或执行候选代码。检查封闭元数据、合同、来源、父 ID 与当前父版本、ID 冲突、TODO 和派生合同兼容性。输出状态仅为 `candidate`，不表示可采用，更不会修改正式清单、绑定或 Catalog。

函数验证是后续独立步骤：在临时仓库副本中显式接入真实实现，重新生成 Catalog 并跑全量回归。静态候选通过不能替代这些步骤，也不能自动提升成熟度。
