# 离线分发包

`tools/bundle.mjs` 以 `npm pack` 导出可核验的本地套件。不发布、不联网、不覆盖。R2 使用三包 v2，原 FIX 两包 v1 仍可校验和回滚。

## 导出 v2

    node tools/bundle.mjs export <空目录>

要求目录已存在且为空。产出：

- `kaicreator-de-data-<version>.tgz`、`kaicreator-de-engineering-<version>.tgz`、`kaicreator-domain-elements-cli-<version>.tgz`
- `packages.json`：`format:2`、套件版本及每包的名称、版本、文件和运行依赖
- `VERSION`：套件工作版本（各包版本仍分别取自自己的 package.json）
- `SHA256SUMS`：覆盖 `packages.json`、`VERSION` 和全部 tgz

## 校验

    node tools/bundle.mjs verify <目录>

有 `packages.json` 时按 v2 校验，否则按旧两包 v1 校验。v2 读取每个 tgz 内真实 package.json，核对名称、版本与依赖闭集；精确三包不可降级成缺工程包的 v1。v1 同样核对包内真实名称、版本、精确两包文件集合和依赖闭合：CLI 若声明未随附的工程包，按 `DEPENDENCY_NOT_CLOSED` 在安装前拒绝，不再仅凭文件名或数量接受残缺新版。拒绝码包括：

| 拒绝码 | 含义 |
| --- | --- |
| `DIR_MISSING` / `NOT_EMPTY` | 目录缺失或导出目标非空 |
| `MISSING_PACKAGE` / `EXTRA_PACKAGE` / `DUPLICATE_PACKAGE` | 缺包、额外包/摘要或重复条目 |
| `MISSING_SUMS` / `MISSING_VERSION` / `MALFORMED_SUMS` | 元数据缺失或格式错误 |
| `PATH_ESCAPE` | 文件名含路径分隔符或 `..` |
| `CHECKSUM_MISMATCH` | 包或元数据摘要漂移 |
| `VERSION_MISMATCH` / `PACKAGE_METADATA` | 套件版本或包内元数据不一致 |
| `DEPENDENCY_NOT_CLOSED` | 依赖未声明、版本不闭合或与包内实际依赖不符 |

## 安装与回滚

    npm install --offline --ignore-scripts --no-audit --no-fund ./kaicreator-de-data-<version>.tgz ./kaicreator-de-engineering-<version>.tgz ./kaicreator-domain-elements-cli-<version>.tgz

只需普通函数时可分别只装 data 或 engineering 单包，二者互不依赖。CLI 安装需要完整三包。安装前先 `verify`；消费者在新目录验证通过后自行切换。回滚必须显式选择旧套件及其校验清单，不自动读取最新版。FIX05 的 v1 归档用于旧版回退验证。

## 边界

- 只导出、校验和本地安装；无发布、注册表或遥测。
- 负例由 `tests/bundle.test.mjs` 与 `tests/suite-v2.test.mjs` 在临时目录执行，不触碰生产目录。
- tgz 与元数据一旦导出即视为不可变；任何改动都需要在新目录重新导出。
