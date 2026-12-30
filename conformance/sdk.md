# R8-07 已安装工件验收

本目录的 Python 脚本仅用于验收。DE 产品不启动 Python、安装包或子进程。验收针对 DH BoundedQueryElement.select 的受限整数查询。

## 复验

准备独立、可信的空白消费目录与 Python 虚拟环境，从已经核验的 SDK 工件安装。使用 Node 24 和 Python 3.12。离线模式需要对应的 npm 缓存及 Python wheelhouse。本轮忽略 npm 安装脚本，有界查询无需调用原生 SQLite 操作。

~~~sh
(cd "$CONSUMER" && npm install --offline --ignore-scripts --no-audit --no-fund "$TS_TGZ")
"$DE_SDK_PYTHON" -m pip install --no-index --find-links "$WHEELHOUSE" "$PY_WHEEL"
node conformance/sdk.mjs --measure "$CONSUMER"
export DE_SDK_PYTHON
node conformance/sdk.mjs "$CONSUMER" "$TREE_SHA256" "$TS_TGZ" "$TGZ_SHA256" "$PY_WHEEL"
~~~

DE_SDK_PYTHON 必须是绝对路径。验收传入的 TGZ_SHA256 与 TREE_SHA256 必须来自独立可信的构建和安装记录。--measure 只供安装方登记，不能在验收时把待验环境的自报值当成授权。安装树覆盖 package.json、package-lock.json 与 node_modules 普通文件，忽略 .bin。移动包路径可能改变 package-lock.json，须重新核准安装锁。

## 本轮工件

- TS 0.11.11 基线 7775242a0f7fd9ddcd3a7f6b0b88f94b22b7ccd5，经官方 npm pack 流程，核验 XState 与能力目录。完整 tgz SHA-256 为 229a6e9e88768e785cef19af855e0a19517339c7fb29be25028e4e46b0b46692，消费安装树为 934d4e185c0bbe5515d5a82c826e6f5d6841f792a416e8b363c7e4549ab529ad。
- Python 0.1.0 内部交付 wheel SHA-256 为 18bcb111ba0c0dff86e7cf597ffbeb331c6505f4cd90e9c53e02a66cba0cf8e5。
- Node 24.24.0 通过已安装的公开根入口加载，Python 3.12.16 分别以隔离及隔离优化模式运行。588 条正例比较两端与固定样例，7 条负例涵盖两个负预算、两个布尔预算、非布尔返回、布尔源与未知谓词。工件错误或环境缺失返回 BLOCKED 并退出非零。
- 此项不涵盖真实模型、原生数据库、其他 SDK 能力及生产写入。验收包不附私有 SDK。
