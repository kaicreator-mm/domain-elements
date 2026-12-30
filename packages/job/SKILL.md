---
name: de-job
description: Submit and reconcile a systemd user service through a bound local or SSH executor.
---

Use de inspect job. Import submit, status, logs, result and cancel from @kaicreator/de-job.
Bind host = {executor,recipes} with R8 Executor and a Map of recipe IDs to authorized absolute programs on the target. Host validates args and job ownership.
Call submit(host,{recipe,args}), persist the returned id with its target, then call status, logs, result or cancel with {id}. Logs accepts lines up to 1000.
Requires a running user manager, systemd-run supporting --expand-environment=no and user journal access.
Only completed with exit 0 confirms success. A stopped result records a terminal signal, not business success. Cancel sends SIGTERM to all unit processes and waits briefly; CANCEL_PENDING or unknown states require reconciliation, never blind resubmission.
The Host owns retention and cleanup of terminal user units. Do not place secrets in argv or logs.

R9.1: pass a prior running status receipt to cancel(host,{id,invocation}) when available.
A mismatched invocation returns unknown/INVOCATION_CHANGED with the original invocation,
observedInvocation and terminal=false. Reconcile against the saved receipt. Never treat the
new invocation's exit code as the original result. After SIGTERM acknowledgement, polls
share a 3000 ms budget. CANCEL_PENDING is inconclusive. The initial lookup and signal
command keep their own transport limits. Host must serialize restarts and cancellation.
