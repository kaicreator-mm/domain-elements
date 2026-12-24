# 组件积累：从候选到下一消费者

`tests/accumulation.test.mjs` 在临时目录复制受控源码（排除 .git、node_modules、.local），演示第七个组件的完整派生流程。生产目录和正式 Catalog 始终只有六 ID。

## 派生与登记

- 父组件：`data.text.nonempty@0.1.0-alpha.2`；派生：`data.text.trimmed`。
- 行为差异：先去空，再 trim；保留顺序与重复。真实使用应优先组合已有组件，本实验只验证派生机制。
- 未登记时精确检索无新 ID；TODO、父版本不符、错误形状样例均被候选检查拒绝。
- 静态候选通过后，仅在副本显式修改实现、Manifest 与静态绑定，升试验版本到 alpha.3，精确更新 CLI 依赖与 lock，重建 Catalog 和三包套件。禁止递归执行副本 `npm run check`，改为直接 `de verify`、新消费者运行与全量生产回归。

## 新消费者与回退

新消费者离线安装 alpha.3，通过 `search trimmed` 发现第七 ID，用此前未用输入验证新结果 `['first','second','first']`，父组件仍保留原空格行为。记录新旧套件各包实际 SHA-256（test diagnostic）及父子关系。

恢复 alpha.2 旧套件后，`search trimmed` 为空、verify 回到六 ID，旧输出不变。测试结束复核生产 Catalog 字节未变。该实验不写入外部项目，不代表真实业务采用，也不自动提升组件成熟度。
