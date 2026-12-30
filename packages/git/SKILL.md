---
name: de-git
description: Inspect a trusted Git repository and manage explicitly bound detached worktrees.
---

Use de inspect git. Import status, diff, log, resolve and worktree from @kaicreator/de-git.
Bind host = {executor,cwd,slots}, using a trusted R8 executor, absolute repository root and optional Map of dedicated slot names to absolute paths.
Read with status(host), log(host,{ref,limit}), resolve(host,{ref}) or diff(host,{from,to}) or diff(host,{staged:true}).
worktree(host,{action,slot,ref}) accepts list, add or remove. Removal normalizes Windows and trailing path spelling, and only targets detached secondary slots, without force.
Use trusted repositories, configuration and hooks. Unknown results require listing and reconciliation. No automatic fetch, push or merge.
