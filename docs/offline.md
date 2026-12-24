# 离线分发包

`tools/bundle.mjs` 基于与 `tests/consumer.test.mjs` 相同的 `npm pack` 方式，把两个可发布包锁定为可核验的本地目录。不发布、不联网、不覆盖。

## 导出

    node tools/bundle.mjs export <空目录>

要求目录已存在且为空。产出：

- `kaicreator-de-data-<version>.tgz` 与 `kaicreator-domain-elements-cli-<version>.tgz`
- `VERSION`（纯文本版本号）
- `SHA256SUMS`（`sha256sum -c` 兼容，两空格分隔）

版本取自 `@kaicreator/de-data`，并要求 CLI 依赖同一版本，防止两包漂移。

## 校验

    node tools/bundle.mjs verify <目录>

重新计算每个包的 SHA-256 并与 `SHA256SUMS` 对照。拒绝码：

| 拒绝码 | 含义 |
| --- | --- |
| `DIR_MISSING` | 目录不存在或不是目录 |
| `NOT_EMPTY` | 目录非空，拒绝覆盖已有产物 |
| `MISSING_PACKAGE` | 缺任一 tgz、文件名不符合预期或清单不完整 |
| `MISSING_SUMS` / `MISSING_VERSION` | 校验清单或版本文件缺失 |
| `MALFORMED_SUMS` | `SHA256SUMS` 行格式非法 |
| `PATH_ESCAPE` | 文件名含路径分隔符或 `..`，拒绝逃逸出目录 |
| `CHECKSUM_MISMATCH` | 摘要漂移 |
| `VERSION_MISMATCH` | 文件名版本与 `VERSION` 不一致 |

## 消费项目离线安装

    npm install --offline --ignore-scripts --no-audit --no-fund ./kaicreator-de-data-<version>.tgz ./kaicreator-domain-elements-cli-<version>.tgz

安装前先 `verify`；摘要不一致就丢弃重来。两包版本必须一致，CLI 包依赖 data 包同版本。

## 边界

- 只导出、只校验、只本地安装；无发布、无注册表、无遥测。
- 负例（漂移、缺包、逃逸、覆盖）由 `tests/bundle.test.mjs` 用临时目录固定，不触碰生产目录。
- tgz 一旦打包即视为不可变产物：改任何字节都会被 `verify` 拒绝，需要重新导出新目录。
