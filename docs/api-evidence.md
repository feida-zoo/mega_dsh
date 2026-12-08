# DSH API evidence

Target runtime: **DSH 0.2.2-rc.5**, from `/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/package.json`.
No DSH source or core file is modified by this project.

## Official contracts used

| Capability | Public API | Evidence |
| --- | --- | --- |
| Persistent bundle | `dsh.bundle.patch`, Host `apply(ctx, config)` | `dsh-agent-preset/skills/cordis-plugin-development/references/host-plugin.md` |
| Client plugin | `window.__ModuleLoader__.load`, `ctx.slots.inject/register` | Same skill, `references/ui-plugin.md` and `templates/decoration/` |
| Independent first-turn selection | Additive `conversation.hero.options` Slot and explicit `megaBoard.selectMode()`; base Agent Preset selector remains untouched | Inspect Client Slots; `dsh-client-ui-conversation/lib/client.js:20522-20553` |
| Selection lock | Plugin-owned durable `mode_bindings`; native `agents.turnBoundaryOf()` rejects changes after an open/completed turn | `dsh-agent/lib/types/index.d.ts`; Mega Host `modeView/selectMode/lockMode` |
| Base Preset remains independent | Existing `agentPresets.select()` and durable `agent-preset/selected` are not replaced or used as the Mega flag | `dsh-agent-preset-registry/lib/index.js:759-786` |
| Scoped tool policy | `ctx.tools.guard()` denies only Mega-bound out-of-band delegation tools | `dsh-tools/lib/types/contracts.d.ts`; plugin practices |
| Dynamic child execution | `ctx.subagents.startActivation({ provider: 'spawn', parent, prompt, ... })` with flattened task options | `dsh-subagent/README.md`; `dsh-subagent/lib/types/types.d.ts:23-40,133-180`; Inspect Host Service `subagents` |
| Pre-publication correlation | Local overload `startActivation({ childId, ... })` reserves a stable child identity | Inspect Host Service `subagents`; `dsh-subagent/lib/types/index.d.ts:131-146` |
| Absolute depth | flattened `maxDepth` 2 permits Boss 0 → Admin 1 → Worker 2; direct service calls pass it explicitly | `dsh-subagent/lib/types/types.d.ts:173-180`; `dsh-subagent/lib/types/child-agent.d.ts` |
| Exact tool caller | `ToolDefinition.execute(args, exec)` and `exec.agent`, with `exec.signal` | `dsh-tools/lib/types/contracts.d.ts:23-36,163-190,208-247` |
| Conditional tool visibility | `ctx.tools.register(tool, { when: ({ agent }) => ... })` | `dsh-tools/lib/types/contracts.d.ts:100-119` |
| Structured child result | `outputSchema`, native `structured_output`, and `SubagentResult` | `dsh-subagent/README.md:111-123`; `dsh-subagent/lib/types/structured.js` |
| Awaited first-turn hook | `agent/pre-step` waterfall can await binding and then call unchanged `next()` | Inspect Host Event `agent/pre-step`; plugin practices |
| Turn-close correction | serial `agent/turn-stopping` permits `agent.steer()` before close and can hold the turn for Mega's durable child barrier | Inspect Host Event; `dsh-agent/lib/types/runtime-types.d.ts:407-427` |
| Explicit custom Remote | `TypertRemoteService`, standard `Remote` marking, `./typert`, Client `ctx.remote.$mount()` | `dsh-api-gateway/README.md:27-41,53-74`; `dsh-typert-loader/README.md:39-53,113-118` |
| Path-safe durable keys | per-record JSON keys match `^[a-zA-Z0-9_-]+$`; Mega uses reversible Base64URL encoding | `dsh-storage-json/lib/index.js:606-612` |
| Child result and lifecycle | `SubagentActivation.result/dispose`, `subagent/start/end`, `sendMessage`, `interrupt` | Inspect Host Service/Event; `dsh-subagent/lib/types/types.d.ts` |
| Fresh task context | spawn starts an empty child conversation and accepts a self-contained prompt | `dsh-subagent-spawn-in-process/README.md:52-56,103-113` |
| Per-task and per-role model route | `SubagentStartRequest.agentOptions` overrides the inherited provider/model/effort; the spawn backend advertises `capabilities.agentOptions` | `dsh-subagent/lib/types/types.d.ts` (`SubagentStartRequest.agentOptions`); `dsh-subagent/lib/types/child-agent.js:63-92`; `dsh-subagent-spawn-in-process/lib/index.js:16-24` |
| Boss default selection | `agent.model.select()` records an ordinary `model/selection`; a running step keeps its captured choice | `dsh-agent/lib/types/runtime-types.d.ts:46-62,169-170`; `dsh-agent/lib/types/model-selection.js` |
| Pre-step preparation boundary | the step selection is captured before the `agent/pre-step` waterfall, and `agent/status` is emitted synchronously on wake | `dsh-agent-loop/lib/index.js:666-696,596-612` |
| Model catalog and validation | `ctx.llm.listProviders()`, `listModels()`, `resolveModelInfo()`, `resolveCallConfig()` | `dsh-llm/lib/types/index.d.ts:281,367-391`; `dsh-api-session-controller/lib/types/catalog.js` |
| Actual route of a Session | `Session.requestContext()` and `Session.requestHeader()` fold the live log; `ctx.sessionQuery.inspectSession(id, read, signal)` inspects a cold Session without attaching or resuming it | Inspect Host Service `sessions`, `sessionQuery`; `dsh-session/lib/types/index.d.ts:327-336`; `dsh-session-query/src/observation.ts:99-107` |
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
- DSH `0.2.2-rc.5` Activations do not naturally wait for or dispose their creation descendants. Mega uses its own Scheduler-backed Admin barrier and exact-parent-generation cleanup; private `SubagentManager` fields remain unused.
- `SubagentManager` and `dsh-subagent/internal` are private implementation surfaces and are not used.
- `ctx.sessions.create/prepare()` only manages Session log state; it does not start an Agent and is not a headless execution mechanism.
- `sessionController.wait(timeoutMs)` bounds waiting only; Mega implements execution deadlines separately.
- Arbitrary Host events are not automatically forwarded to Client Remote `$on`; board transport is explicitly verified before use.
- Native Subagent recovery does not replay every accepted-but-unlogged message and cold resume does not restore an old Activation's structured-output guard. Mega persists explicit result reports and marks uncertain work rather than pretending it is running.
