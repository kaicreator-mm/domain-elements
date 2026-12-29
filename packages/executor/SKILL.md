---
name: de-executor
description: Run bounded foreground programs using host-defined local and SSH targets.
---

Discover with de inspect executor. Import local, ssh, check and run from @kaicreator/de-executor.
Pass a trusted Map of target names to providers, followed by {target,program,args,cwd,env,stdin,timeoutMs} and optional AbortSignal.
Only target is required for check. Only target and program are required for run.
The Host must authorize commands, environment and working directories. Never dispatch raw catalog or model output.
Use SSH config aliases with pinned known hosts and a POSIX shell with env --. Keep secrets out of command arguments and receipts.
Only completed confirms exit 0. Local failure statuses include failed, timeout, cancelled and limit; signal exits use code SIGNAL. SSH timeout, cancellation or 255 means unknown. Reconcile before retry.
Local inherits process.env and applies request env as overrides; Windows names merge case-insensitively and duplicate casing is rejected. The Host must authorize inherited variables too. SSH env values are visible in local/remote command arguments, never use them for secrets.
No durable jobs, process tree guarantees or automatic retries. The optional workflow export needs DomainHarness 0.11.11.
