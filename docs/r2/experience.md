# R2 失败、修复与限制经验

完整逐次命令记录保留在本地忽略的 `.local/r2/progress.jsonl`；本文件是脱敏摘要，不含原始语料、绝对用户路径、密钥或 SDK 包。

## 规划与工位

- 直连 GitHub 核对规划 HEAD/Tree 与交付祖先，规划增量仅 docs/r2。工位工具曾把本地分支显示为规划名；在同一精确提交上改成指定实施分支，未改规划内容。
- 基线 53/53。历史 docs/tasks.json 与本轮 docs/r2/tasks.json 始终分开，ready 只用本轮 17 节点。

## FIX

1. FIX01：当前 Windows 清除 npm_execpath 未复现导出问题，保留非复现事实；以 Unix/PATH 布局单测补缺口，真实含空格导出继续作门。只执行 realpath 验证的 npm-cli.js。
2. FIX02：reverse 草稿被正式校验 UNKNOWN_CONTRACT 拒绝；默认合同写入草稿，并拒绝 validate/eval/arguments，避免重复声明与无效 ESM。
3. FIX03：deduplicate pairs 错选文本、中缅句对漏检、通用 dedup 受字典序影响；加入显式数据形态证据，精确 ID 唯一，不调整字典序“碰运气”。
4. FIX04：安装后 feedback 为 USAGE；核心迁入 CLI，旧工具只做兼容转发。默认 cwd 日志让两个消费者天然隔离。
5. FIX05：真实 SDK 与 PowerShell 门通过，但只有 Windows，因此记 SCOPED 而非完整 PASS；保留可校验 v1 回滚套件。

## R2

- R201：测试有效链时误用了上一步的坏输出 spy，得到 []；恢复所有内存绑定后复验，没有为测试夹具错误修改实现。
- R205：首次回归 84/86。v1 空目录错误优先级变化、data-only manifest 收到六个全局绑定；恢复 sums-first，并让直接单测按域过滤，构建仍做全局幽灵检查。一次回滚命令因嵌套转义失败，改用共享 npmCli 后完成 alpha.2→alpha.1 实测。
- R206：把 lines/v1 当合同词后，历史 `sort lines` 误中三个文本组件；过滤通用 schema 片段，保留领域合同词，15 个相关测试与全量回归转绿。
- R207：静态候选与函数验证必须分层。 hostile core 在静态检查中不会执行；TODO 或父版不符不能宣称可采用。
- R210：首次隔离登记 WRONG_EXPORT，因为只改 Manifest/绑定而漏掉显式包导出表；仅在副本补 tools/packages.mjs 后通过。说明新组件没有隐式导出发现。
- R211：两个负例假包版本 sanitize 到同目录导致 EEXIST；目录名加入版本。真实 SDK 正向成功，冷缓存 ENOTCACHED 单独返回 BLOCKED，未把环境问题当代码结果。
- R202/R203/R204/R208/R209：按 L3 一次通过；仍保留重复 ID、跨包域、非法行、决策矛盾、阈值边界、错配和离线重装等负例，不把“一次通过”写成无风险。

## 持续限制

- 只有 Windows 实证；Unix/PATH 布局由模拟单测覆盖，第二平台必须复跑。
- npm pack 含打包元数据，套件摘要绑定当次产物，不承诺跨次字节复现。
- 静态候选只能证明资料与样例形状完整，真实函数需在隔离登记后验证；第七组件不作为正式生产成果。
- 反馈阈值只是人工分流，不自动改变排序、成熟度或发布状态；无自由文本和上传。
