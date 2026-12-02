# Mega UX and Session runtime analysis — 2026-12-01

## Method

Read the two user-named Sessions through the official JSONL Session persistence API, in a separate Cordis Context with read-only handles. Inspect Mega's JSON storage records. No model request, task creation, DSH core modification, or current-session intervention was used.

## UX findings

The New Session switch alone does not provide continuing evidence inside an existing Session. The global board requires users to leave the conversation and manually associate tasks with the Session.

Recommended model:

- Keep the independent base Preset × executionMode choice.
- Add a Session-scoped **Mega** view after Chat and Trajectory using the public `conversation.view` Slot (`order: 20`; Chat is 0 and Trajectory 10).
- Filter only with exact `tree.bossSessionId === props.sessionId`; unknown or ordinary Sessions must never fall back to the first global tree.
- Reuse the same Remote watch/snapshot and scheduler; do not create a second task state.
- Add a compact global-board action that calls public `ctx.uiWorkspace.openSession(tree.bossSessionId)`. Never pass a child executionEntityId.
- `openSession` opens the Conversation but has no view parameter. It may restore that Session's previous view; do not misuse data-assembly activation as a Chat-tab switch.

Native Slot registration caveat: `conversation.view` contributions are globally registered even though their rendering scope is a Session. A component returning `null` for ordinary Sessions does not remove the Tab itself. The preferred per-Session-only Tab cannot be reliably implemented through this public registry.

The user explicitly accepted the native fallback: every Session may show the Mega Tab, ordinary Sessions show an empty/off state, and a compact Mega badge appears only when the authoritative executionMode binding is `mega`. Session filtering and badge behavior are covered by pure-function tests.

## Session `bd838b3f-605f-4a89-8790-13fc94900595`

Observed evidence:

- 235 Session events, 18 steps, 70 tool calls/results.
- Two `spawn_teammate` calls were rejected by Mega's intentional out-of-band delegation guard.
- `mega_delegate` failed with `cannot get property "agents" without inject`.
- Two subsequent native `subagent` calls were rejected by the same guard.
- The model therefore completed the repository review serially; this was not a successful dynamic Mega organization.
- The persisted tree has only a revision-1 Boss container with `status: pending`, `childIds: []`, no result and no execution ID.
- The root Turn ultimately ended `aborted` with `kind: user`.

Additional probes in that Session exposed two semantic defects in the then-running code:

1. A structured result with non-empty `error` and `unresolved` could still persist as `succeeded` with `result.ok: true`.
2. Finalization could produce a failed parent while another descendant was still running, leaving a tree whose root could no longer be cancelled through the normal terminal-state controls.

## Session `19323ca2-46a0-406a-98c7-a0ab231398a6`

Observed evidence:

- The user objective was simply `回复ok`, with Standard as the base Preset and Mega enabled independently.
- `mega_status` failed once with `cannot get property "agents" without inject`.
- `mega_finalize` failed twice with the same error.
- The model eventually explained that the actual response was complete but Mega finalization remained unresolved.
- The native Turn ended `completed`; there was no perpetual native execution.
- The persisted tree has only a revision-1 Boss container with `status: pending`, `childIds: []`, no result and no execution ID.

The observed “cannot stop Mega” is therefore a finalization/UX failure: a pending root plus repeated corrective attempts. It is not evidence of hidden Admin/Worker processes still running.

## Root causes and local corrections

### Cross-fiber Cordis context narrowing

The isolated harness originally mounted the Host service and tools in one Context. Production loads them as separate plugin fibers. Reading `service.ctx` from the consumer narrows the Context to that consumer's injections, causing the observed `agents` error.

Correction:

- Capture the authoritative Host Context during Host plugin construction.
- Never use a consumer-facing `service.ctx` for native Agent/Session access.
- Validate exact live callers through a Host service method using the captured Context.
- Run the integration harness with separate Host and tool fibers.

A minimal cross-fiber test reproduced the exact production error before the correction and passes afterwards.

### Result semantics

The native result adapter now rejects `execution_incomplete` when a structured result has a non-empty error or unresolved item. It does not turn explicit failure into success.

### Parent terminal consistency

A parent cannot enter `failed` or `succeeded` while any descendant is unsettled. `finalize` rejects early while a descendant is running or otherwise nonterminal. A failed descendant is propagated only after all descendants reach terminal states.

### Scoped role guidance

Removing the old Mega Preset also removed its role prompt. The corrected implementation adds a Mega policy section through `agent.ctx.systemPrompt.section()` only for bound Mega Agents. It tells Boss/Admin to use `mega_delegate` rather than unrelated native team/delegation tools, without changing ordinary Session prompts.

### Internal supervision is not a human message

The original corrective steering used `source.kind: user`, so DSH correctly rendered it as a user bubble. Mega now uses the native non-user `mega` source with `form: notice` and a one-line status summary. The model still receives the corrective content, but Chat presents a collapsed context notice instead of attributing internal rules to the user. The durable content remains auditable; no DOM/CSS hiding or renderer change is used.

### Replacement-native parent and event-race repair

A follow-up inspection found two running replacement Admins whose three Workers still targeted the disposed creation Admin. Their durable errors were `parent_unavailable`; the root was blocked by incomplete descendants. This was an actual parent-identity defect, not only a stale board.

The adapter now resolves the parent task's latest native execution rather than permanently using its creation parent. If the Admin is being replaced, admission waits for the real execution event. An in-memory latest-event tombstone covers a bind/end racing the asynchronous parent-task read, so a late listener rejects instead of waiting forever.

A real native integration test replaced a running Admin, re-dispatched its failed Worker, and verified that the new Worker's durable `parentSession` equals the new Admin ID. No automatic retry was applied to the user's historical tree. After applying the fix, that old tree settled as `descendant_failed`: both Admins had exhausted their three attempts after timeouts, and all Workers retained explicit failure records. There is no active execution; use a fresh Mega Session for clean acceptance.

### Per-tree budgets and live Mega settings

The original global lifetime token cap caused the three Admin failures: actual usage crossed 500,000, while one later admission saw `used=2293238` against that same global cap. The replacement design accounts usage per Boss `sessionId`, defaults to no budget limit, and stores a default tree budget plus per-tree overrides in the existing storageDomain. The global panel is now Mega settings with Board and Budget settings tabs. Hot changes affect admission and settlement immediately, do not forcibly interrupt active model calls, and do not silently retry failed tasks.

## Regression evidence

Final local results:

- **68 unit tests, 0 failures**.
- **19 isolated native integration tests, 0 failures**, including Admin survival across Worker timeout/replacement, no-child direct delivery without corrective notices, strict Host and Client budget-action payloads, isolated hot tree budgets, persisted settings, Boss interactivity while descendants run, native supervision-source classification and Worker re-dispatch under a replacement Admin.
- Coverage includes cross-fiber access, ordinary-mode isolation, first-turn lock, native Boss→Admin→Worker execution, real parallel Workers, explicit result errors, terminal consistency, retries, timeout, cancellation, restart recovery, Host Remote and Client mounting.

These tests do not prove that the already-running old Host module has been replaced, and do not replace the required real-browser visual/interaction pass. No screenshot or real-model success claim is made.
