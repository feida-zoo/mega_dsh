# DSH API evidence

Target runtime: **DSH 0.2.2-rc.1**, from `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/package.json`.
No DSH source or core file is modified by this project.

## Official contracts used

| Capability | Public API | Evidence |
| --- | --- | --- |
| Persistent bundle | `dsh.bundle.patch`, Host `apply(ctx, config)` | `dsh-agent-preset/skills/cordis-plugin-development/references/host-plugin.md` |
| Client plugin | `window.__ModuleLoader__.load`, `ctx.slots.inject/register` | Same skill, `references/ui-plugin.md` and `templates/decoration/` |
| First-turn selection | `@deepseek-ai/dsh-agent-preset` declaration and native Agent Preset selector | `dsh-agent-preset/README.md`; `dsh-client-ui-agent-preset/lib/types/client/AgentPresetSeat.d.ts` |
| Selection lock | `agentPresets.select()`, durable `agent-preset/selected`; rejects an open or completed turn | `dsh-agent-preset-registry/lib/index.js:759-786` |
| Dynamic child execution | `ctx.subagents.startActivation({ provider: 'spawn', ... })` | `dsh-subagent/README.md:59-73`; Inspect Host Service `subagents` |
| Child result and lifecycle | `SubagentActivation.result/dispose`, `subagent/start/end`, `sendMessage`, `interrupt` | Inspect Host Service/Event; `dsh-subagent/lib/types/types.d.ts` |
| Fresh task context | spawn starts an empty child conversation and accepts a self-contained prompt | `dsh-subagent-spawn-in-process/README.md:52-56,103-113` |
| Native sidebar exclusion | child creation writes `origin: 'subagent'`; Workspace browser rejects that origin | `dsh-subagent/lib/index.js:347-357`; `dsh-client-ui-workspace/lib/client.js:958-966` |
| Durable plugin state | `ctx.storageDomain.open()`, schema-validated KV tables and serial writes | `dsh-storage-domain/README.md:28-58,71-90`; Inspect Host Service `storageDomain` |
| Agent-scoped tools | `ctx.tools.register(defineTool(...))`; execution carries the exact `agent` | `dsh-tools/lib/types/contracts.d.ts`; `dsh-tool-todo/lib/index.js` |
| Cancellation and wake | `agent.cancel/followup/steer/inject`; `agent/turn-stopping` may steer before close | `dsh-agent/lib/types/runtime-types.d.ts:177-236`; Inspect Host Event |
| Board page | `main` keyed Slot plus matching `sidebar.panellist` id | Inspect Client Slots; `dsh-client-ui-layout/lib/types/client/index.d.ts` |
| Remote operations | `TypertRemoteService`, `Remote`, explicit Typert registration | `dsh-typert-protocol/lib/types/index.d.ts:97-157`; `dsh-typert-loader/README.md` |

## Visibility boundary

A local spawn child is a durable Session and appears in Host catalog metadata and the Client list store. It is excluded from the ordinary Workspace/sidebar rendering from creation by the native origin rule. Mega does not set this origin itself, use CSS hiding, or alter DSH persistence. The guarantee is **ordinary-sidebar exclusion**, not absence from storage or administrative APIs.

## Lifecycle limitations

- `startActivation`'s signal covers unpublished creation; after publication, use `interrupt()` or `dispose()`.
- `SubagentManager` and `dsh-subagent/internal` are private implementation surfaces and are not used.
- `ctx.sessions.create/prepare()` only manages Session log state; it does not start an Agent and is not a headless execution mechanism.
- `sessionController.wait(timeoutMs)` bounds waiting only; Mega implements execution deadlines separately.
- Arbitrary Host events are not automatically forwarded to Client Remote `$on`; board transport is explicitly verified before use.
- Native Subagent recovery does not replay every accepted-but-unlogged message and cold resume does not restore an old Activation's structured-output guard. Mega persists explicit result reports and marks uncertain work rather than pretending it is running.
