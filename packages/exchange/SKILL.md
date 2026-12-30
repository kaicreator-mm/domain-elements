# @kaicreator/de-exchange · R4 文件交换能力包

Node >= 24、纯 ESM、零 npm 运行时依赖、无 Domain Harness 依赖。四个可调用元素全部为纯函数；`de run` 只执行纯计划/解析/清单/状态归约/渲染检视，不 spawn 外部程序、不读写文件、不联网。

| ID | symbol（包根导出） | inputContract | outputContract |
| --- | --- | --- | --- |
| `storage.rclone` | `rclone` | `rclone-request-v1` | `rclone-result-v1` |
| `artifact.manifest` | `manifest` | `manifest-request-v1` | `manifest-result-v1` |
| `artifact.exchange` | `exchange` | `exchange-request-v1` | `exchange-result-v1` |
| `agent.handoff.package` | `handoffPackage` | `handoff-request-v1` | `handoff-result-v1` |

包根导入：`import {rclone, manifest, exchange, handoffPackage, ...} from "@kaicreator/de-exchange"`。`packages/exchange/elements.json` 是四个 ID 的唯一 manifest 来源，`tools/packages.mjs` 的 `PACKAGE_SOURCES` 同时驱动 `npm run catalog` 与离线 `exportBundle`（七包闭包）。`de` stdout 恒为单行 JSON envelope（`{ok:true,result}` 或 `{ok:false,error:{code}}`）；契约层不匹配返回 `CONTRACT_INPUT`/`OUTPUT_CONTRACT`，领域错误返回稳定 `code`。`de verify` 对 catalog 全部 18 个条目执行 `run(example) === expected`（含四个 R4 示例），返回全部 18 个已验证 ID。

---

<!-- 以下为 E01 SKILL.md 原文，逐字保留不删减 -->
# @kaicreator/de-exchange · storage.rclone (E01)

Bounded `rclone` planning and result parsing for Node >= 24. Pure ESM, zero npm runtime dependencies, no Domain Harness dependency, no rclone installation requirement. Importing this package or calling its pure functions never spawns a process, never touches the network and never executes anything described by `elements.json`.

E01 owns this package only. It does **not** edit `packages/cli/*` or `tools/packages.mjs`: E04 registers `storage.rclone` (symbol `rclone`, input contract `rclone-request-v1`, output contract `rclone-result-v1`) in CLI contracts, explicit bindings and generated catalog.

## Entry points

- `import {rclone, planRclone, parseRcloneResult, executeRclone, ERROR_CATALOG, DEFAULT_LIMITS} from '@kaicreator/de-exchange'` (also `export ... from './index.mjs'`; `./rclone` subpath exports the same symbols).
- `rclone(input, host?)` (the catalog element function): synchronous, pure. Without `input.outcome` it returns the plan data object; with `input.outcome` it returns the parsed `entries`/`entry`/`transfer` data object. On failure it **throws** an `Error` with static `message`, plus enumerable `code`, `retryable`, `next`. All text comes from frozen `ERROR_CATALOG`, never from user input, paths or stderr.
- `planRclone(request, host?)` -> plan object (rejects `request.outcome` with `INVALID_REQUEST`).
- `parseRcloneResult(request, outcome, host?)` -> parsed `data` (validates the same request/limits/staging rules as planning).
- `executeRclone(request, host, {runner?, signal?}?)` -> async `Promise` resolving to `{ok:true, result: data}` or `{ok:false, error: {code, retryable, next}}`. Never throws operational errors and never cleans up remote objects after failure, timeout or cancel.

## Host bindings vs caller request

Two callers layers are intentionally separated:

1. **Host bindings** (second argument `host`, trusted programmatic config):
   - `executable`: Host-chosen **absolute** rclone binary path (e.g. `C:\\tools\\rclone.exe` or `/usr/local/bin/rclone`). Relative names (`rclone` from PATH), drive-relative (`C:rclone.exe`), `.`/`..` segments, `\\?\` or `\\.\` device namespaces, ambiguous `//...` prefixes, control characters and script wrappers (`.cmd`, `.bat`, `.ps1`, `.com`, `.lnk`, `.vbs`, etc.) are rejected.
   - `remotes`: map from logical `remoteKey` to canonical rclone target `"<alias>:<basePath>"` (root target `"<alias>:"`). Alias matches `^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$` and must contain at least two characters; one-letter aliases are rejected because Windows treats `a:`-style names as drives. basePath has no leading/trailing slash, no `..`, no backslashes, no control characters. Lookup uses `Object.hasOwn` (prototype keys never resolve).
   - `staging`: map from logical `stagingKey` to `{root: '<absolute dir>', readOnly?: boolean}` (or string root shorthand). Roots must be absolute Windows (`C:\\...`, UNC `\\\\server\\share\\dir`) or single-slash POSIX paths without `.`/`..`/device prefixes.
2. **Request JSON** (`request` / `input`): allowlisted keys only: `operation`, `remoteKey`, `relativePath`, `stagingKey`, `timeoutMs`, `limits`, `expect`. For single-argument/JSON envelope invocation (e.g. CLI `run` in E04) Host may inject `executable`, `remotes`, `staging` into `input` or pass them via `host` (explicit `host` fields win).

`remoteKey` and `stagingKey` must match `^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$` and must not be `__proto__`/`constructor`/`prototype`. They never contain `:`, `/`, drive letters or absolute paths. `relativePath` uses `/` separators only, must be relative (no leading/trailing `/`, no empty segments, no `\` or `:`/NTFS ADS, no `.`/`..` segments, no control characters or Windows-invalid `<>?"|*`, no leading/trailing space in a segment, no trailing `.`, no Windows reserved names such as `CON`, `NUL`, `COM1`, `LPT1` even with extensions like `CON.txt`, max 1024 chars total and 255 per segment). Internal spaces and CJK/Unicode names are allowed.

Rejected request keys: any unknown top-level key (`flags`, `args`, `extraArgs`, `command`, `shell`, `cwd`, `env`, ...) fails with `OUT_OF_SCOPE`; `stagingKey` on `probe`/`list` fails `INVALID_REQUEST`. `planRclone` rejects embedded `outcome` (`INVALID_REQUEST`).

## Operations and argv snapshots

`argv` is the **argument array after `executable`** (pass to `execFile`/`spawn`/`runner` as `runner(plan.executable, plan.argv, opts)`). `shell` is always `false`, and `--` terminates rclone flag parsing before positional paths so even a leading-dash segment cannot become a flag.

| operation | argv | local / stagingRoot | notes |
| --- | --- | --- | --- |
| `probe` | `['lsjson','--stat','--hash','--', remote]` | `null` | read-only, `--stat` single-object metadata check |
| `list` | `['lsjson','--hash','--', remote]` | `null` | read-only, non-recursive layered listing (no `-R`/`--fast-list`) |
| `pull` | `['copyto','--ignore-existing','--max-transfer', String(maxBytes), '--', remote, local]` | `<staging.root>/<relativePath>` (separator matching root style) | requires writable staging (`readOnly:true` -> `DENIED`) |
| `put` | `['copyto','--ignore-existing','--max-transfer', String(maxBytes), '--', local, remote]` | `<staging.root>/<relativePath>` | reads staging; read-only staging allowed |

`remote` joins `<alias>:<basePath>` and `relativePath` with `/`. `copyto` uses `--ignore-existing`（官方 `rclone copyto --help`："Skip all files that exist on destination"）与 `--max-transfer <bytes>`（hard byte cap -> exit 8 -> `LIMIT`）。Parent local directories on `pull` are created by rclone itself. Minimum rclone flag set uses long-standing flags（`lsjson --stat/--hash`、`copyto --ignore-existing/--max-transfer`、global `--`）。

**`--ignore-existing` 跳过与回读闭环（重要，P1 实测修正）**：已存在的目标文件会被跳过且 rclone 跳过也返回 **exit 0**；因此不能仅凭 `copyto` exit 0 判断本次内容已写入或直接进入 `READY`。
- 相同字节时目标被跳过，可用于幂等去重（相同字节摘要保持一致）；
- 不同字节时目标保持原内容不被覆盖，必须**由后续 Host SHA-256 readback 检出为冲突**（Host 回读实际远端字节比对期望 SHA-256，E02 `verifyManifest` / E03 `readback-verified` 报告不符即不得写 `READY`）；
- 发件 `READY.json` 只在 `readback-verified` 且 E02 校验 `verified:true` 后才写并复读（E03 reducer 强制），不是由单次 `copyto` exit 0 触发；
- 为什么不用 `--immutable` 单独保证：真实本地实测（rclone v1.75.1 Windows local backend，`copyto --immutable`）中，第二笔不同字节 `put` 返回 exit 0 并**替换了**目标内容（不可覆盖失效）；改用 `--ignore-existing` 后第二笔不同字节写入被跳过、远端保持 A 字节不变，而不同字节 B 由 Host 回读摘要比对识别。本地 `pull` 还另有 E01 默认 runner 的 `lstat` 目标已存在预检（`CONFLICT`），双重保护本地不落重复文件。

Plan data keys (exact):
`operation`, `executable`, `argv`, `shell:false`, `timeoutMs` (default 30000, range 1..600000), `maxStdoutBytes` (default 4194304, range 1024..16777216), `maxStderrBytes` (65536), `limits:{maxBytes,maxEntries,maxStdoutBytes}` (`maxBytes` default 104857600 = 100 MiB, range 1..17179869184; `maxEntries` default 100, range 1..10000), `remote`, `local`, `stagingRoot`.

## Result parsing (`outcome` or `parseRcloneResult`)

`outcome` allowlisted keys: `exitCode` (required safe integer unless `aborted`/`timedOut`/`spawnCode` is given), `stdout` (string, default `''`), `stderr` (string, default `''`, used **only internally** for classification, truncated to 64 KiB and never returned), `timedOut` (bool), `aborted` (bool), `spawnCode` (string e.g. `'ENOENT'`), `outputLimit` (bool), `bytes` (non-negative safe integer from Host measurement), `sha256` (64 hex from Host streaming readback).

Parsed `data` shapes:

- `probe`: `{operation:'probe', entry}` — parses the single JSON object emitted by `lsjson --stat` (an array or invalid JSON is `PARTIAL`). Root directory stat may have `name: ''`.
- `list`: `{operation:'list', entries, total, truncated}` — parses non-recursive `lsjson` JSON array. If `total > maxEntries`, `entries` is capped to `maxEntries` and `truncated: true` (bounded metadata to narrow scope). Entries larger than `maxBytes` still appear in `list` metadata; `pull` enforces `maxBytes`.
- `pull` / `put`: `{operation, transfer: {relativePath, completed: true, hashChecked, bytes?, sha256?}}`. `copyto` exit 0 with empty stdout yields no fabricated `bytes` or hashes. `bytes` appears only when supplied by Host (checked against `maxBytes`). `hashChecked` becomes `true` and `sha256` is echoed (lowercase) **only** when `expect.sha256` was given and matched `outcome.sha256`; the package itself does not read remote/local bytes to independently verify content. Host must stream and verify SHA-256 of real readback bytes.

Each entry has exact keys:
`id` (string or `null`), `name` (single-segment string), `type` (`'file'|'dir'` from `IsDir`), `size` (safe integer; `-1` or backend value for dirs, `>=0` required for files), `modTime` (original ISO string or `null` if absent, never `now`), `hashes` (subset of `{md5, sha1, sha256}` in fixed key order, lowercase hex), `weakIdentity` (`true` when `id === null`; Host must ask user to confirm duplicate names on weak identity per WIRE).

Hash rules: `Hashes` keys map case- and hyphen-insensitively (`MD5`->`md5`, `SHA-1`/`sha1`->`sha1`, `SHA256`/`sha-256`->`sha256`) with exact hex lengths (32/40/64). Missing hashes stay missing (`hashes:{}` or fewer keys) — never invented. Unknown hash names are ignored. Malformed or conflicting known hashes fail `INTEGRITY`. An expected SHA-256 is only ever compared to `sha256` — MD5 is never substituted.

Precondition `expect` (`probe` and `pull` only; keys `id`, `size`, `modTime`, `sha256`): `size`/`modTime`/`id` mismatch -> `STALE`; `sha256` missing or mismatch (including only MD5 available) -> `INTEGRITY`. On `pull` `expect.size > maxBytes` fails early at plan time with `LIMIT`.

List collision and name safety rules: duplicate non-null `id`, duplicate `name`, or Unicode NFC + lowercase case-fold collision between names fails `CONFLICT`. Entry `Name` must be a safe single segment (no `/`, `\`, `..`, control chars, trailing dot/space, Windows reserved names) else `OUT_OF_SCOPE`. Malformed entry fields (`IsDir` non-boolean, missing/bad `Size`, bad `ModTime`, non-object `Hashes`, non-string `ID`) fail `PARTIAL`.

## Outcome / exit / stderr classification

Checked in order: `aborted` -> `CANCELLED`; `timedOut` -> `TIMEOUT`; `spawnCode` (`EACCES`/`EPERM` -> `DENIED`, else `UNCONFIGURED`); missing/non-integer `exitCode` -> `INVALID_REQUEST`; `outputLimit` or `stdout` UTF-8 bytes > `maxStdoutBytes` -> `LIMIT`; non-zero exit -> exit/stderr table; `exitCode === 0` -> parse.

Non-zero exit classification:
- Exit `8` (`--max-transfer`) or `11` (disk space) -> `LIMIT`.
- Exit `10` (`--max-duration`) -> `TIMEOUT`.
- Exit `3` or `4` -> `NOT_FOUND`. Exit `9` (`--error-on-no-transfer` semantics) -> `PARTIAL`.
- `stderr` internal regex (never returned): permission/auth (`permission denied`, `access is denied`, `forbidden`, `401`, `403`, `unauthorized`, `invalid credentials`) -> `DENIED`; integrity (`checksum`, `corrupted on transfer`, `hash(es) differ/mismatch`) -> `INTEGRITY`; `immutable` -> `CONFLICT`; config/remote section missing -> `UNCONFIGURED`.
- Exit `1` (syntax/usage or unsupported flags/version) -> `UNCONFIGURED`.
- `stderr` network patterns (`connection refused`, `connection reset`, `network is unreachable`, `no such host`, `i/o timeout`, `tls handshake timeout`, `dial tcp`) or exit `5` (temporary) -> `UNKNOWN_REMOTE` (`retryable:true`); all other non-zero exits -> `UNKNOWN_REMOTE`.

## `executeRclone` runner contract, timeout and AbortSignal

`options.runner` defaults to a built-in `child_process.spawn` runner; tests/Hosts may inject `runner(executable, argv, runOptions, context)` returning (or resolving to) an `outcome` object:

- `runOptions` = `{shell:false, windowsHide:true, timeoutMs, signal: AbortSignal, maxStdoutBytes, maxStderrBytes}`. `context` = `{operation, relativePath, local, stagingRoot, maxBytes}`.
- Default runner preflight on local paths (`pull`/`put`): rejects staging root `..` escapes, symlink/junction/reparse ancestors (`lstatSync` `isSymbolicLink()`) and non-directory intermediates with `OUT_OF_SCOPE`; missing staging root -> `UNCONFIGURED`; `put` source must exist (`NOT_FOUND`) and be a non-symlink regular file (`OUT_OF_SCOPE`); `pull` destination must **not already exist** (`CONFLICT`, client-side no-overwrite). Then spawns with `shell:false`, `stdio:['ignore','pipe','pipe']`, `windowsHide:true`, bounds stdout/stderr collection and kills child on stdout overflow or abort. Spawn `ENOENT` -> `UNCONFIGURED`.
- Timeout and cancellation are guaranteed by `executeRclone` itself via `Promise.race`, even if an injected runner hangs forever or ignores signals:
  - External `options.signal` already aborted before start: runner is never called; result `CANCELLED`.
  - External `options.signal` aborts mid-flight: internal `controller.signal` is aborted immediately and result is `CANCELLED` (remote is not cleaned up).
  - `plan.timeoutMs` timer fires: internal `controller.signal` is aborted and result is `TIMEOUT` (`retryable:true`, `next` advises probing remote state before retrying writes). Settlement is awaited for at most one second so a cooperative child can close before the Host removes staging; an uncooperative injected runner cannot delay the bounded result indefinitely. A runner rejecting with `AbortError` after our timeout still classifies as `TIMEOUT`, not `CANCELLED`.
- Thrown runner errors map `code:'ENOENT'` -> `UNCONFIGURED`, `EACCES`/`EPERM` -> `DENIED`, known catalog `code` preserved, other exceptions -> `UNKNOWN_REMOTE`. All error envelopes are rebuilt from `ERROR_CATALOG` (`{code, retryable, next}` only), so raw exception messages, stderr, local paths and credentials never leak. Non-object runner return values yield `UNKNOWN_REMOTE`.

## Default limits and error catalog

Defaults (`DEFAULT_LIMITS`, frozen): `maxBytes: 104857600` (100 MiB), `maxEntries: 100`, `maxStdoutBytes: 4194304` (4 MiB); default `timeoutMs` 30000 ms.

| code | retryable | meaning / Host next step |
| --- | --- | --- |
| `UNCONFIGURED` | false | rclone binary missing (ENOENT), malformed config section, unbound `remoteKey`/`stagingKey` or missing `executable`; bind Host paths/targets |
| `DENIED` | false | write to read-only staging, OS `EACCES`/`EPERM`, permission/HTTP 401/403 stderr; pick writable staging or least-privilege access |
| `OUT_OF_SCOPE` | false | non-`probe/list/pull/put` op (incl. `sync`/`bisync`/`delete`/`purge`), free flags/unknown keys, unsafe `relativePath`/`remoteKey`/`executable`/entry name, symlink escape |
| `LIMIT` | false | `timeoutMs`/limit outside hard bounds, `max-transfer` exit 8, disk exit 11, `stdout` byte cap, `bytes > maxBytes` or `expect.size > maxBytes` |
| `PARTIAL` | true | exit 0 `lsjson` invalid/wrong JSON shape, malformed entry fields, exit 9 |
| `STALE` | true | `expect` `id`/`size`/`modTime` no longer matches probe/pull observation; re-list and refresh |
| `CONFLICT` | false | duplicate `id`/`name`, case-fold/NFC name collision, existing pull target, immutable stderr refusal, or Host readback conflict surfaced by state layer |
| `INTEGRITY` | true | malformed hash metadata, expected SHA-256 missing/mismatch (MD5 never accepted), checksum error |
| `TIMEOUT` | true | timer elapsed, `timedOut` outcome or exit 10 `--max-duration`; probe remote before retrying writes |
| `UNKNOWN_REMOTE` | true | network/unclassified non-zero exit, runner transport exception or invalid runner return; run `probe`/`list` first |
| `CANCELLED` | false | caller `AbortSignal` or `aborted` outcome; no remote cleanup performed |
| `NOT_FOUND` | false | exit 3/4 missing remote directory/file, or missing local `put` source |
| `INVALID_REQUEST` | false | non-object request/outcome, wrong field type, missing required field for operation, field not applicable to operation |

## Boundaries (avoid)

No shell, no free flags, no `sync`/`bisync`/`delete`/`purge`/`move`/`rmdir`, no recursive listing (`-R`/`--fast-list`), no public sharing, no automatic download of executables, no daemon/watch mode (manual refresh only; polling off by default), no overwrite of conflicting local or remote files, no remote cleanup after cancel, no network call from planning/parsing. Not a substitute for Host approval, idempotency persistence, manifest verification (E02) or exchange state reduction (E03).


---

## 附录 · E02 artifact.manifest

纯函数 `manifest({operation:"build"|"verify", ...})`（同模块导出 `buildManifest`、`parseManifest`、`serializeManifest`、`verifyManifest`、`verifyManifestHash`）：只 import `node:crypto` 与 `node:buffer`，只处理注入字节或 Host 描述符，不自行读写文件。

- `build`：`header` 八键（`schema` 默认 `agent-exchange/v1`、`replyTo` 默认 `null`、`direction` `outbox|inbox`、`scope` 四键、`source` 的 `repository/commit/tree`）+ `files`（`data` string/Uint8Array 实算 sha256，或 `{bytes, sha256}` 描述符；矛盾报 `INTEGRITY`；32 hex MD5 拒绝）。输出 `{manifest, json, manifestSha256, byteLength, fileCount, totalBytes}`；`manifest.files` 按 `path` 的 **UTF-8 字节序**排序，每项 `{path, kind, bytes, sha256}`（`kind` 默认 `binary`）；`json` 为紧凑 JSON + 单个 LF（无 BOM、纯 LF），`manifestSha256` 为其 UTF-8 字节真实 SHA-256。零字节文件与空包均可验。
- `verify`：默认返回 `{verified, verifiedFrom, manifestSha256, manifestHashMatched, headerMismatch, controlFiles, missing, unexpected, mismatch}`；`manifest` 传字符串/原始字节时按**实际原始字节**算外部摘要，`strict:true` 遇差异抛稳定码（摘要/字节 `INTEGRITY`、缺文件 `PARTIAL`、额外文件 `OUT_OF_SCOPE`、header 不符 `STALE`）。可选 `header` 预期比对、可选 `expectedManifestHash`（必须 64 hex）。
- 防自引用：根级 `manifest.json`/`READY.json`（大小写变体）不得列进清单或 `build` `files`（`OUT_OF_SCOPE`）；`verify` 输入中的这两个根级控制文件归入 `controlFiles` 不算 `unexpected`。
- 拒绝：重复、大小写折叠或 NFC 路径碰撞 `CONFLICT`；穿越/绝对/盘符/反斜杠/控制字符/Windows 非法 `<>?"|*`/Windows 保留名 `OUT_OF_SCOPE`；软链/junction/reparse/目录描述 `OUT_OF_SCOPE`；数量/字节超限 `LIMIT`（默认每包 100 件、100 MiB）。自带严格 JSON 解析拒绝重复键/BOM/坏 UTF-8/孤立代理项（`PARTIAL`）与 `__proto__`/`constructor`/`prototype` 键（`OUT_OF_SCOPE`）。`verifyManifestHash` 对实际字节独立重算 SHA-256 常量时间比对；`verifiedFrom:"descriptors"` 表示未独立读字节，Host 仍须流式核 SHA-256，MD5/mtime 永不当作 SHA-256。

## 附录 · E03 artifact.exchange

纯 reducer `exchange({state, event, identity, attempt})`（别名 `reduceExchange`）-> `{newState, nextState, status, effects, effect, retryable, reason, receipt}`：`newState`/`nextState` 一致，`effects` 长度恒为 0 或 1，`effect` 为 `effects[0] ?? null`，每个 effect 都带 `idempotencyKey`。无 fs/spawn/网络/时钟/随机数。

- 幂等键含 `tenant + principal + scope{projectId,versionId,repoId,ref} + mappingVersion + direction + peer + packageId`（规范 JSON 元组）：同键同 `manifestSha256` 重放原回执（`committedReceipt`/`ledger` 原回执保留），异摘要进 `CONFLICT`（`IDEMPOTENT_DIGEST_CONFLICT`）；跨身份事件 `CROSS_IDENTITY_IGNORED`；旧 `attempt` `STALE_ATTEMPT_IGNORED`。
- 发件 `DRAFT → APPROVED → UPLOADING → VERIFYING → READY → WAITING_REPLY`：`approve` 进 `APPROVED` -> `start-upload` emit `upload`（`no-overwrite`、`writeReady:false`）进 `UPLOADING` -> `uploaded` 进 `VERIFYING` emit `readback-verify` -> `readback-verified`（`report.verified:true` 且摘要匹配）才进 `READY` emit `write-ready`（`control:"READY.json"`，最后写）-> `ready-written` emit `readback-ready` -> `ready-verified`（摘要与 `packageId` 匹配）进 `WAITING_REPLY`。部分缺失只补缺失项。
- 收件 `DISCOVERED → STAGED → CHECKED → PREVIEWED → APPLIED`：`stage` emit `download` 到私有 `private-staging`（`stagingId` 随 `attempt` 变化）-> `downloaded` 进 `STAGED` emit `verify-staged` -> `verified`（缺 READY 或 READY 缺 `manifestSha256` 停 `PARTIAL` 不降级散件；损坏 `report.verified:false` 进 `RETRYABLE`；匹配进 `CHECKED` emit `preview`，`maxTextBytes:65536`）-> `previewed` 进 `PREVIEWED` 待批准 -> `apply`（须 `approved:true`）emit `apply-staged`（稳定 `dedupeKey = idempotencyKey`）-> `applied` 进 `APPLIED`。
- 恢复与去重：`requestId` 绑定请求体（忽略时间戳/投递 attempt，`manifestSha256` 统一小写比较），同体重放 `DUPLICATE_REQUEST_REPLAY` 原 `receipt` 无 effect，异体 `REQUEST_ID_BODY_CONFLICT`；崩溃后可用 `dispatch-pending` 取持久化的 `pendingEffect`。超时/响应丢失/E01 `TIMEOUT`/`UNKNOWN_REMOTE`/`PARTIAL` 结果进 `UNKNOWN_REMOTE` 且首个 effect 只读 `inspect-remote`；`remote-inspected` 只信 SHA-256（仅 MD5/size 安排 readback 验证），异 SHA 远端项冲突不覆盖，`remote-inspected` 对账补齐缺失项或已完整跳过重写；提供 `packageId`/`ready.packageId` 异值报 `CONFLICT`（`PACKAGE_ID_CONFLICT`）。损坏重试用新私有 `stagingId`；本地 apply 中断重试复用同一 `dedupeKey`。`cancel` 进 `CANCELLED` 不清理远端；`invalidate` 使旧预览失效不改写 `APPLIED` 历史；`loose-item` 须 `explicitSelection:true`，按 `sourceId+revision+contentSha256` 判重复用/新修订，无来源 ID 走路径+摘要降级并标 `weakIdentity:true`、限制说明与 `trust:"unverified"`。`readback-verified`/`verified` 缺 `report` 或 `report.verified` 非 boolean 稳定抛 `INVALID_REQUEST`；`manifestSha256` 大小写变体统一小写不制造假冲突。未知事件返回 `UNKNOWN_EVENT` 无 effect 不改状态。有界容量：`files`<=1000、`receipts`/`ledger`<=512、`history` 末 64 条。

## 附录 · E04 agent.handoff.package

纯函数 `handoffPackage({operation:"render"|"inspect", ...})`（另导出 `renderHandoff`、`inspectHandoff`、`DEFAULT_HANDOFF_LIMITS`、`HANDOFF_ERRORS`）：只 import `node:crypto` 与纯 `./manifest.mjs`，不读写文件、不执行命令、不联网，`inspect` 恒 `trust:"unverified"`、`executable:false`。

- `render`：生成固定 `START-HERE.md`（入口与阅读顺序、安全声明）、`prompt.md`（目标/验收/允许范围/回交位置/不可信材料声明）、`task.json`（含 `goal/acceptance/allowedScope/unfinished/replyPath/taskKey` 及 `packageId/handoffId/replyTo/scope/source/peer/direction/locale` 绑定，UTF-8 无 BOM、LF、固定键序）与 `expected-output.md`；`background` 或 `notes` 非空时可选生成 `context.md`；纯文本附件按给定相对路径随附，`files` 按 UTF-8 路径字节排序（每项 `{path,kind:"text",bytes,sha256,content}`）。同时返回 `launchText`（自然语言说明非 shell 命令）、`manifestInput`（`{header, files}`，绑定完整时可直接传 E02 `buildManifest`）、`references`、`warnings` 与 `bindings`（完整保留 `replyPath/handoffId/replyTo/scope/source`）。`locale` 支持 `zh-CN`/`zh` 与 `en`。
- 警告与不可信文本：缺上下文/目标/验收/允许范围/scope/source/replyPath 分别给固定 warning 码（`MISSING_CONTEXT`/`MISSING_GOAL`/`UNBOUND_SOURCE`/`MISSING_SCOPE`/`MISSING_REPLY_PATH` 等），未绑定 `scope`/`source` 在 `manifestInput.header` 中保持 `null` 不伪造。提示、背景或附件中的命令和链接原样作为不可信文本保留，绝不执行，并附 `EMBEDDED_COMMAND_OR_LINK_TEXT` warning。
- 默认 `replyPath` 与路径安全：显式 `replyPath` 校验为安全相对目录后原值保留；省略时从 `scope.projectId/versionId` 推导——每个插值键必须是合法单路径段且拼接后的默认路径再过 `validateReplyDir`，`../escape`、`a/b`、反斜杠、盘符等恶意键抛 `OUT_OF_SCOPE`，中英文与 UUID 正常生成 `AgentExchange/...` 相对路径并附 `MISSING_REPLY_PATH`。
- 附件限制与种类：只接受纯文本（非字符串 `INVALID_REQUEST`、`kind` 非 `text` 或含 NUL `OUT_OF_SCOPE`）；不得覆盖固定文档或控制文件（`OUT_OF_SCOPE`）；重复/大小写碰撞 `CONFLICT`；越界路径 `OUT_OF_SCOPE`；默认限额 `maxArtifacts:16`、`maxArtifactBytes:65536`、`maxTotalBytes:262144`、`maxContextBytes:65536`（超限 `LIMIT`）。
- `inspect`：用 E02 `parseManifest`/`verifyManifest` 校验 `manifest` 与 `files`，独立核对 `expectedManifestHash` 外部摘要和 `ready`（`READY.json` 的 `packageId` 与 `manifestSha256` 须匹配实际 manifest 字节摘要）；返回 `{operation:"inspect", references, warnings, trust:"unverified", executable:false, verified, verifiedFrom, manifestSha256, manifestHashMatched, readyPresent, readyMatched, missing, unexpected, mismatchCount, bindings}`；从收到的 `task.json` 恢复 `replyPath`，其余绑定取自 `manifest`；`warnings` 恒含 `TRUST_UNVERIFIED`，即使全部摘要匹配也不提升信任。

R10.6 leaves the default R4 manifest and exchange operations on agent-exchange/v1.
Use @kaicreator/de-artifact for domain-artifact/v2. The manifest subpath exposes
artifactCodec to that adapter only. No automatic exchange or handoff conversion.

## Public entries (generated by tools/r108.mjs)

Use inspect for aliases and full contracts. Only json-sync supports de run. Optional dependencies end in ?. Host policy controls effects.

V01 evidence covers CLI examples, direct consumer calls, browser fixtures (DOM), or export checks only (import). A dash means no declared reference. All entries remain alpha.

| ID | Import / symbol | V01 | Use | Input → output | Runtime / direct effects | Requires |
|---|---|---|---|---|---|---|
| agent.handoff.package | @kaicreator/de-exchange · handoffPackage | CLI | json-sync | handoff-request-v1@1 → handoff-result-v1@1 | node / – | – |
| artifact.exchange | @kaicreator/de-exchange · exchange | CLI | json-sync | exchange-request-v1@1 → exchange-result-v1@1 | node / – | – |
| artifact.manifest | @kaicreator/de-exchange · manifest | CLI | json-sync | manifest-request-v1@1 → manifest-result-v1@1 | node / – | – |
| storage.rclone | @kaicreator/de-exchange · rclone | CLI | json-sync | rclone-request-v1@1 → rclone-result-v1@1 | node / – | – |
| exchange.transport.deliverArtifact | @kaicreator/de-exchange/transport · deliverArtifact | import | host-only | exchange.transport.deliverArtifact.args@1 → delivery-result@1 | node / storage, network, process, host-callback | – |
