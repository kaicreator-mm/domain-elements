# 本地经验记录

`packages/cli/feedback.mjs` 是安装后反馈核心；`tools/feedback.mjs` 只是仓库内兼容入口。安装后的 `de` 把组件使用经验记到当前消费项目的 `.local/feedback.jsonl`。只在显式 `record` 命令时写入，默认不写、不上传、无网络，也不依赖源仓 tools。

## 命令

    echo '{"id":"data.text.dedup","version":"0.1.0-alpha.1","result":"ok","ms":12}' | de feedback record
    de feedback stats

旧仓库入口仍兼容：`node tools/feedback.mjs record '<json>' [文件]` 与 `node tools/feedback.mjs stats [文件]`，默认写仓库 `.local/feedback.jsonl`。

## 记录字段（封闭白名单）

| 字段 | 约束 |
| --- | --- |
| `id` | 新写入必填，必须是当前 catalog 活动 ID，否则 `UNKNOWN_ELEMENT`；历史读取只要求合法三段 ID 语法 |
| `version` | 必填，`主.次.补[-预发布]` 格式，否则 `INVALID_VERSION` |
| `result` | 必填，枚举 `ok` / `reject` / `unconfirmed`，否则 `INVALID_RESULT` |
| `ms` | 必填，非负安全整数耗时，否则 `INVALID_MS` |
| `code` | `reject` 时必填（`CODE_REQUIRED`），只能是 `[A-Z][A-Z0-9_]{0,31}` 错误码，否则 `INVALID_CODE` |

任何额外字段（原文、样例、备注、消息）一律 `UNKNOWN_FIELD` 拒绝 —— 日志结构上不可能携带用户数据或私有语料。已移除 ID 无法新记录，避免为已下架组件积累经验；但回退后读取历史日志不会因当前目录缺少该 ID 而失败，旧记录仍保留在原 ID+版本统计中。历史 ID 不会因此注册为可执行能力。

## 统计

    de feedback stats

输出 `{byVersion:{"<版本>":{ok,reject,unconfirmed,total}},byElement:{"<ID>":{"<版本>":{...}}},suggestions:[...]}`，ID 与版本均按升序。缺文件返回空统计与空建议且不创建文件；某行损坏报 `MALFORMED_RECORD` 而不是静默丢弃。

每条建议包含 `id/version/action/confirmed/unconfirmed/rejectCodes`。`confirmed=ok+reject`，unconfirmed 不进入分母；确认样本少于 3 为 `insufficient`，同码拒绝至少 2 次且确认至少 3 次为 `review`，其余为 `observe`。错误码仅计数，不保存自由文本。阈值只做人工分流，不改变检索排序、不自动升级成熟度、不发布组件。

## 边界

- `ok`=运行成功；`reject`=被合同/校验拒绝（附错误码）；`unconfirmed`=已执行但消费方未核对业务结果。
- 文件在 `.local/`（git 忽略），只在本机；没有同步、上报或后台进程。
- 记录含义由调用方（Agent）负责；本工具只保证格式封闭与本地化。
