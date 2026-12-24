# 本地经验记录

`tools/feedback.mjs` 把组件使用经验记到 `.local/feedback.jsonl`（已在 .gitignore）。只在显式 `record` 命令时写入，默认不写、不上传、无网络。

## 命令

    node tools/feedback.mjs record '{"id":"data.text.dedup","version":"0.1.0-alpha.1","result":"ok","ms":12}'
    node tools/feedback.mjs record '<json>' [文件]    # 可选文件参数，缺省为仓库 .local/feedback.jsonl
    node tools/feedback.mjs stats [文件]

`record` 输出单行 JSON 信封；`stats` 按版本聚合输出。PowerShell 引号规则不同，可用文件参数与 `--%` 或改用测试里的 Node 调用方式。

## 记录字段（封闭白名单）

| 字段 | 约束 |
| --- | --- |
| `id` | 必填，必须是 catalog 中已注册元素 ID，否则 `UNKNOWN_ELEMENT` |
| `version` | 必填，`主.次.补[-预发布]` 格式，否则 `INVALID_VERSION` |
| `result` | 必填，枚举 `ok` / `reject` / `unconfirmed`，否则 `INVALID_RESULT` |
| `ms` | 必填，非负安全整数耗时，否则 `INVALID_MS` |
| `code` | `reject` 时必填（`CODE_REQUIRED`），只能是 `[A-Z][A-Z0-9_]{0,31}` 错误码，否则 `INVALID_CODE` |

任何额外字段（原文、样例、备注、消息）一律 `UNKNOWN_FIELD` 拒绝 —— 日志结构上不可能携带用户数据或私有语料。未知元素 ID 无法记录，避免为已下架组件积累经验。

## 统计

    node tools/feedback.mjs stats

输出 `{byVersion:{"<版本>":{ok,reject,unconfirmed,total}}}`，按版本升序。缺文件返回空统计且不创建文件；某行损坏报 `MALFORMED_RECORD` 而不是静默丢弃。

## 边界

- `ok`=运行成功；`reject`=被合同/校验拒绝（附错误码）；`unconfirmed`=已执行但消费方未核对业务结果。
- 文件在 `.local/`（git 忽略），只在本机；没有同步、上报或后台进程。
- 记录含义由调用方（Agent）负责；本工具只保证格式封闭与本地化。
