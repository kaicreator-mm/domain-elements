# R8-09 至 R8-11 只读与故障验证

从仓库根执行 `node --test tests/r8-host*.test.mjs`。十个测试均使用合成数据。真实停机、发布、模板保存及训练权限的业务验收另行执行。

- 临时 SQLite 只模拟已验证命令与宿主 outbox。actor 与 commandId 绑定原始输入，重放先鉴权，变更输入拒绝。首次完成才生成 requestId。头指针、回执、outbox 在同一事务内。WAITING 保有请求但不可占用，NOT_EXECUTED 无请求。故障演练关闭再打开数据库，丢失传输响应后只读回。
- Tally 预览覆盖同快照的页序与双计数、文件基线、历史回合和七类补丁。写操作留给原宿主。
- xModel 四页签保留各自的修订与父引用规则。只读验证绑定主体、目标、项目代次、确认代次和编辑序号，由宿主提供 snapshot 与权限查询。切项目、撤权、迟到时丢弃结果。模板要求 valid 及 template_digest，方法和预设要求 config_valid，评估还要求 protocol_digest。展开单元只供导航。

## 外部对照

使用经核验的本地源文件。Tally 固定 666dd24d7a9403940a1729968891763960bba7cb，xModel-Ext 固定 bc00afe937bce8901194864bbfea9f16b0b75a23。用 xModel 的 tests/contracts/test_r6_template_graph.py 中的 matrix_template() 输入 contracts.template_graph.validate_template，输出 JSON 至 MATRIX。将 apps/web/src/templates/types.ts 第 211 至 213 行的 isObj 和 controller.ts 第 505 至 554 行的 targetSavePlan 原样放入隔离的 SAVE_TS 文件。无需执行网页控制器。

```sh
node examples/r7/replay.mjs "$TALLY/apps/tally-web/src/features/v220/editor/index.ts"
node examples/task-dag/replay.mjs "$TALLY/packages/tally-contracts/src/teams/graph.ts" "$MATRIX"
node examples/r8/host-replay.mjs "$SAVE_TS"
```

固定版本实测文件预览 6 项、补丁 7 类、编译矩阵 13 个单元与 3 个基础节点及 12 条边、修订计划 96 个组合。回退时禁用只读观察，保留原写方、原草案与未决回执。
