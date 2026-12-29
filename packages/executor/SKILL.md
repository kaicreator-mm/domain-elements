---
name: de-executor
description: Run bounded foreground programs using host-defined local and SSH targets.
---

Discover with de inspect executor. Import local, ssh, check and run from @kaicreator/de-executor.
Pass a trusted Map of target names to providers, followed by {target,program,args,cwd,env,stdin,timeoutMs} and optional AbortSignal.
Only target is required for check. Only target and program are required for run.
The Host must authorize commands, environment and working directories. Never dispatch raw catalog or model output.
Use SSH config aliases with pinned known hosts and a POSIX shell with env --. Keep secrets out of command arguments and receipts.
Only completed confirms exit 0. SSH timeout, cancellation or 255 means unknown. Reconcile before retry.
No durable jobs, process tree guarantees or automatic retries. The optional workflow export needs DomainHarness 0.11.11.
