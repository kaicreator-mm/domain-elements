# Domain Elements

Agent-first capability library. Use Node 24 and npm workspaces. Read .agents/skills/domain-elements/SKILL.md before adding capabilities. Start with npm run ready and docs/LOCAL_AGENT.md. Use docs/tasks.json as the task dependency source.

- Search before implementing. Keep callable cores independent of Tally and Host. For SDK integration use only public DomainHarness contracts. Never introduce a second runtime.
- Keep stdout one JSON envelope. No tool execution from manifests, no hidden downloads, no live models. No user data, secrets or private project samples in this public repo.
- Change only the assigned task scope. Keep tests for failure and no-match paths. Never edit generated catalogs manually.
- Run npm run check before handing off. Record evidence and limits. Do not publish, merge, deploy or change other repositories without explicit instructions.

## Capability design and review

Apply [DE-P01–DE-P10](docs/design-principles.md) to new or changed Elements.
Record the existing capability search, mature backend choice, contracts, host effects,
failure probes and adoption evidence. Keep optional Host operations outside de run.

Use [the Domain App reference model](docs/r10/README.md) for classification.
Start from application journeys across domains. Keep business decisions in the domain package.
Use docs/r10/roadmap.json for R10 follow-up work. The original docs/tasks.json remains the bootstrap DAG.
