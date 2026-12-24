# 双独立消费者黑盒旅程

`tests/agent-offline.test.mjs` 先导出并校验三包套件，再在仓库外两个独立临时目录安装。消费阶段只调用各目录 `node_modules/@kaicreator/domain-elements-cli/de.mjs`，不 import 源仓文件或工具。

## 中文消费者

自然需求「中缅翻译数据去重」→ 从 search 结果取 ID → describe 核对 `parallel-pairs-v1` → resolve → run 合成中缅句对 → 记录 ok、EXPECTED_PAIRS_ARRAY reject 和 unconfirmed → stats 检查 ID/版本归因 → 删除 node_modules 后用同套件离线重装 → verify 六 ID 并重跑。

## 英文消费者

`counterexamples` 与 `decision boundary pairs` 分别动态发现两个工程组件，核对合同并运行；A/B/C 反例结果固定为 A/C/B，n=1/2/3 边界只产生 n 的 1→2 一对。跨域错配返回 INCOMPATIBLE_CONTRACT。成功与未确认经验独立统计，不出现中文消费者的句对日志。离线重装后边界结果不变。

## 证据与边界

- 测试对每个实际安装 tgz 重算 SHA-256，并与套件 SHA256SUMS 对照；平台与摘要以 test diagnostic 输出。
- 两个消费者版本均为 0.1.0-alpha.2，日志分别位于各自 `.local/feedback.jsonl`。
- 这是自动化、合成数据旅程，不是模型选择，也不代表真实业务采用。真实项目仍需自身数据与不变量验收。
