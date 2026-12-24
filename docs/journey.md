# Agent 离线复用旅程

`tests/journey.test.mjs` 用两个完全独立的临时消费者复演一次 Agent 复用旅程，覆盖中英文自然需求、错选拒绝、离线重装与本地反馈。全程无网络、无模型、无发布。

## 旅程一（中文 · 文本行）

需求「移除重复行」→ `search` 命中 `data.text.dedup`（只含 id/summary/avoid/score）→ `describe` 核对 contract=`text-lines-v1` 与 avoid 边界（数据是普通文本行，不冲突）→ `resolve` → 离线安装两包 → `run` 得 `["b","a"]` → `verify` 覆盖 4 个 ID → `feedback record` 记 ok 经验 → `stats` 按版本聚合。

## 旅程二（英文 · 句对 + 错选拒绝 + 重装）

1. 先看通用候选 `data.text.dedup`：其 avoid 明确禁止 paired or structured records —— 句对数据触发边界，拒绝该候选（错选拒绝发生在消费方，依据 describe，而非搜索排序）。
2. 换语料措辞 `parallel corpus dedup`：`data.pairs.dedup` 居首且 `data.text.dedup` 缺席（检索层守卫）。
3. `describe` 得 contract=`parallel-pairs-v1`；`resolve` 拒绝 text+pairs 混用（`INCOMPATIBLE_CONTRACT`）。
4. 离线安装 → `run` 句对去重成功；坏输入得 `EXPECTED_PAIRS_ARRAY` 信封（运行时拒绝也是旅程经验的一部分）。
5. 反馈记一条 ok、一条 reject（附错误码），`stats` 得 ok=1/reject=1。
6. 离线重装：删除 `node_modules`，用同一组 tgz 重新 `npm install --offline`，`run` 与 `verify` 结果不变。

## 边界（必须区分）

- **自动化旅程 ≠ 真实项目采用。** 旅程证明的是 catalog、CLI、合同校验、离线分发与本地日志的机制链路；样例数据是固定测试值。
- 真实业务采用要在业务数据上按 consumer-kit 指南单独验证，并用 `docs/feedback.md` 的封闭字段记录经验。
- 反馈日志只落在本机 `.local/`，无上传；错误路径被记录为经验（reject+错误码），不算旅程失败。
