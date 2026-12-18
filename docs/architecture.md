# Mega architecture

## Scope and version

Mega requires DSH **>=0.2.2-rc.5**. It is a persistent Host + Web Client bundle, not a DSH fork. No DSH core file is changed. The public API evidence was recorded against DSH `0.2.2-rc.5` in [api-evidence.md](api-evidence.md); satisfying the minimum-version range does not by itself verify a newer runtime.

## Research basis and scope

Mega is based on **MegaAgent: A Large-Scale Autonomous LLM-based Multi-Agent System Without Predefined SOPs** by Wang et al., published in *Findings of the Association for Computational Linguistics: ACL 2025* ([canonical publication](https://aclanthology.org/2025.findings-acl.259/), [arXiv:2408.09955](https://arxiv.org/abs/2408.09955)). The research provides the dynamic no-predefined-SOP organization, Boss/Admin task decomposition, parallel agent groups, and hierarchical monitoring that this project adapts to native DSH execution.

This is not the authors' official implementation or a complete reproduction of the paper. In particular, the paper permits recursive multi-level recruitment, while this implementation currently bounds execution to Boss depth 0, Admin depth 1, and Worker depth 2. The persistent scheduler, WAL recovery, per-tree budgets, native DSH mapping, and Web board are implementation-specific additions and adaptations. See [research-attribution.md](research-attribution.md) for the full citation, mechanism mapping, differences, and license/attribution scope.

## Native mapping

| Role | Execution entity | How it is created | Context |
| --- | --- | --- | --- |
| Boss | The user's ordinary root Session and its existing root Agent | User creates a root Session, independently chooses a base Preset and enables the **Mega** switch before the first turn, then sends the objective | Original base Preset and root conversation; finalization requires scheduler validation |
| Admin | Native continuable `spawn` Subagent at absolute depth 1 | Boss's `mega_delegate` → scheduler → `subagents.startActivation()` | Fresh Session and self-contained task prompt; no parent transcript |
| Worker | Native continuable `spawn` Subagent at absolute depth 2 | Admin's `mega_delegate` → same scheduler → `startActivation()` with the live Admin as parent | Only the bounded task and already-satisfied dependency results |

Mega has **no entry in the Agent Preset roster**. The existing Standard/PTC/Minimal selector remains independent. Native spawn inherits the parent's actual base Preset revision, while Mega's tools are conditionally exposed by the persisted execution-mode binding and native origin/depth. The Host repeats authorization checks during execution.

Mega-scoped `ctx.tools.restrict()` removes unrelated `subagent`, `subagent_fork`, `workflow`, and `spawn_teammate` tools from the model-facing set. A Mega-only `ctx.tools.guard()` remains the final bypass backstop. Ordinary Sessions retain their native tools.

## First-turn binding

1. An additive `conversation.hero.options` control exposes **Mega 动态组织** beside, not inside, the existing base-Preset selector.
2. Before the first turn, `megaBoard.selectMode()` durably records `{ executionMode: 'normal' | 'mega', locked: false }` under the root Session ID. The choice is independent of `agent-preset/selected`.
3. Mega's awaited `agent/pre-step` listener locks that binding, without rewriting the prompt. It does not create a Boss before knowing whether actual Mega work is requested.
4. A normal root records and locks `normal`, then calls unchanged `next()`. No Mega task, child Agent, or additional model request is created.
5. A Session with an open/completed turn cannot change execution mode; the Host rejects late conversion even if the Client state changes. No child is created at Session creation or selection time.

The first pre-step locks the mode without creating a root. `mega_delegate` and `mega_finalize` lazily adopt the current user objective into the root Boss container. Plain answers and clarification questions therefore create no empty Mega task and no corrective context noise. The root Boss container never enters the native executor, preventing a second Boss under the same user Session.

## Dynamic scheduling

The Host service owns one scheduler across all trees:

- `mega_delegate` supplies model-decided task goals, optional plan-local keys, sibling dependencies, completion criteria, deadlines and token reservations. The number of tasks is not fixed.
- Every child gets a stable task ID and a pre-reserved native child ID. Reserving before publication prevents tool-availability races.
- The scheduler maintains `pending`, `ready`, `running`, `blocked`, `succeeded`, `failed`, and `cancelled`, with parent/child relations, dependency DAG, retries, execution history, artifacts and event history.
- Independent ready tasks all enter the executor in one pass, parents before their own children and then by priority; dependencies must succeed first. Mega has no concurrency cap of its own. DSH admits a bounded number of live native children per root Session (`subagent.maxActiveSubagents`, default 8); a start beyond it waits for a slot and is shown as queued, never failed. A child whose parent is still queued to start waits for the parent's native Agent instead of failing. Admin coordination has no total subtree deadline by default, while Workers hold a renewable execution lease.
- Depth, direct children, live Agents per tree and attempts are bounded. Tokens are accounted per tree; optional limits are configured independently.
- A parent Agent is always the exact live calling Agent from `ToolRunContext.agent`; a caller-supplied ID cannot substitute for it.

## Tree budgets and live settings

Budget accounting is scoped by the Boss **root task ID**, so sequential objectives in one Session have independent usage and limits. The durable settings tables hold a default tree budget and per-tree overrides; an absent override inherits the default, while an explicit `null` override means unlimited. Legacy Session-keyed overrides apply only to the original `boss:<session>` tree and migrate to that root when next saved.

The global **Mega settings** panel edits both values through the same Typert action API. Changes persist, publish a new snapshot, and rescan ready work without restarting DSH. Updated limits apply immediately to admission. Existing model calls are not forcibly interrupted by a budget edit; cancellation remains a separate explicit action. Failed tasks are never retried merely because a limit increased.

A budget is an admission gate, never a retroactive verdict. When an execution that already produced a valid result pushes the tree past its limit, the result is retained, `budget.overrun` records the scope and limit, the task shows a budget flag, and that tree admits no further executions because its usage now exceeds the limit. Discarding finished work as `failed` would report a failure that did not happen; the earlier settlement check did exactly that.

Per-task token budgets are not model-settable. `mega_delegate` accepts no budget fields, and the Host ignores any budget supplied by a caller. An Agent cannot estimate its own consumption, and a guessed limit previously marked completed Admins as `budget_exhausted`.

## Per-tree live Agent ceiling

`maxTreeAgents` bounds how many Agents one Boss tree may hold at once. A live Agent is an unsettled Admin or Worker (`pending`, `ready`, `running`, `blocked`); the Boss container and settled tasks never occupy a slot, and another tree's history is irrelevant. The ceiling therefore protects a tree from unbounded fan-out without ever blocking a later objective. It is a Mega settings field: the saved value persists, publishes a new snapshot, and gates the next expansion immediately, while running executions are never interrupted by a lowered limit.

## Board snapshots are scoped and coalesced

`snapshot` and `watch` take an optional `sessionId` and an optional tree window. Without a window they keep the previous full-scope snapshot. The global board asks for `{ latestPerSession: true }`, which keeps only the latest Boss tree of every Session — the active objective when one exists, otherwise the newest — newest Session first. A Session view asks for its own root Session and `{ history: n }`, which keeps the latest objective plus the n newest historical ones; a child conversation additionally names `memberSession` so the Host returns the tree that actually contains it. `treeCount` reports the number of trees in the requested scope before windowing, so the Client can count the hidden history. Trees outside the window are still grouped in one O(n) pass over stored records, but they are never turned into task views, copied, serialized, or read for actual model routes. One publication builds one snapshot per distinct watcher scope (scope plus window). Scheduler events coalesce into one publication per 80 ms, and route changes or cold session reads into one per 500 ms, so a burst of cold reads no longer pushes one full snapshot per read. The Client keeps the last snapshot per scope, so returning to the board paints the known state immediately instead of showing a connecting placeholder.

## Execution leases and renewal

`taskTimeoutMs` is a lease, not a kill switch. When a Worker execution reaches it, the scheduler records `execution_deadline_reached` and the Host steers the executing Agent: report stage progress now. A `mega_report` made inside the window renews the lease for another full period (`execution_renewed`), and the stage progress is delivered to the live parent Agent as an internal Mega notice; a parent held in the Admin child barrier wakes for it. Only an unrenewed window ends in `execution_timeout` after `renewalGraceMs`, with the existing bounded retry. A report before the deadline is ordinary progress and extends nothing. An execution still waiting for a native child slot cannot report, so its lease is renewed silently. Every report of one execution is its own durable entry, so a stage report never replays the first one.

An Admin has no total deadline by default, but a Boss-supplied `timeoutMs` gives it a lease too. While the Admin is held in its child barrier it cannot read its own deadline notice, so the barrier releases once for that notice (only when the Admin is actually waiting) and the Admin renews for itself; an Admin that is not waiting needs no release.

## Task and role model routing

Admin and Worker routes resolve in this order:

1. The optional durable `tasks[].model` supplied to `mega_delegate` for that exact child.
2. The role default configured in **Mega 设置**.
3. Native inheritance of the parent's live route when neither override exists.

A user can therefore ask the Boss in natural language to create a specialized Admin with a particular model. The Boss must translate that request into a complete `{ provider, model, reasoningEffort? }` in the task's `model` field; naming a model only in `objective` or `input` never changes execution. The same mechanism lets an Admin assign a Worker route, and sibling tasks can use different models.

The Host validates every task route against the live LLM registry before lazy Boss adoption or child persistence: the provider must be registered, the model must be advertised, and `resolveCallConfig` must accept the effort for that exact model. An invalid route creates no Boss or child task. Accepted routes are persisted on the task, so retries and restart recovery do not silently drift to a later role default. Completed delegation commands replay their original response before catalog revalidation, even if a provider later disappears. Before native publication the task details show the selected task/role route; once a native execution record exists, its submitted route (including inherited `null`) remains the historical value.

**Mega 设置** still stores one default per role (`boss`, `admin`, `worker`): either `null` (inherit) or a complete route. Role defaults are global user settings, persisted separately from task overrides.

- **Admin / Worker** receive the winning task/role route as the flattened `agentOptions` field of the native `spawn` activation. With neither override, no `agentOptions` override is sent. A different route without an explicit effort deliberately drops the parent's effort, so the selected model resolves its own default.
- **Boss** is the user's own root Agent, so its default is applied through the public `agent.model.select()` as an ordinary `model/selection` event. It applies only to a Mega Session that has not started its first turn and has never recorded a model selection: an explicit Session choice always wins, and a later settings change never re-routes a started Session. Per-task delegation does not re-route the existing Boss.
- Saving a role default uses the same catalog validation as a task override. A rejected settings update changes nothing.
- The board exposes `megaBoard.models()` (provider-grouped models with their advertised efforts) for the settings UI. Role defaults apply to roles created after the change; a running child keeps the route it started with.

### What the board shows for each agent

The board's model line is read from the authoritative native Session log, not from Mega's own record of what it requested:

- The route is the Session's latest resolved `request/context` (the provider/model that actually served a request), with the reasoning effort of the `request/header` in force when that header describes the same provider/model. A route never mixes fields from the two events.
- A live Session folds its own log, so the line is current. A Session that is no longer live (a settled child, a tree from another Host process) is read once through the Host `sessionQuery.inspectSession` and then cached; a finished log cannot change. Reads never resume or attach a cold Session, and the board snapshot stays synchronous: an unresolved cold route is read in the background and republished once it is known.
- Until a real route exists, the line shows Mega's selected task/role route (marked as selected, not actual), and a child with neither route shows that it inherits its parent. A real route that differs from the selected one is flagged; a differently resolved effort is not a mismatch.
- The Boss is the user's own root Session, so its line is that Session's latest route and it has no selected child route. Every tree of one Session therefore shows the same Boss route, including a historical tree whose work ran before a later model change.
- `request/header` and `request/context` events of a Session the board already shows republish the board once per change; unrelated Sessions never do.
- The model-visible `mega_status` keeps its existing shape and does not carry the actual route.

## Reporting and final delivery

1. `mega_report` stores a self-contained report, evidence and artifact previews through `recordProgress`. It deliberately does **not** mark the task successful.
2. The child calls native `structured_output`; DSH validates the output schema. DSH seals the run at that moment and rejects every later tool, so an Admin's `structured_output` is denied as an ordinary tool error while any direct child is not `succeeded`: the final result of a supervisor that could no longer recover a failed Worker is never accepted. A denial costs no attempt. Once every direct child has succeeded and the run is not sealed yet, the turn-stopping barrier steers the Admin to submit.
3. The native Activation settles its own execution. Mega separately waits for durable child state and cleans up any remaining descendants by exact parent generation before the executor submits the validated result and real Session usage.
4. Admin results return through native parent delivery. The same process applies to Boss.
5. `mega_finalize` requires `verified: true`, checks every descendant and preserves per-task results, failures and artifact entries. Failed or unfinished descendants cannot become overall success.

A retry is a fresh Agent, so its prompt carries why the previous attempt was rejected: the error code, the reported `unresolved` items and the last message of that attempt. `unresolved` means only assigned work that was not finished, and a non-empty value fails the attempt; verification limits the Agent could not remove are `caveats`, and discovered project defects are `findings`. Report payloads are asked to stay compact, with long content in files listed as artifacts.

`agent/turn-stopping` supplies bounded corrective steering. DSH `0.2.2-rc.5` no longer holds an Admin Activation until its creation descendants settle, so Mega owns an event-driven barrier over the Scheduler's persisted `pending`/`ready`/`running` child states. Native notices addressed to the current Admin drive aggregation; only a replaced or unpublished parent receives a bounded fallback steer. Admin teardown disposes remaining descendants by exact native parent generation, without touching replacement executions.

## Cancellation, pause, and recovery

- After publication, cancellation uses native Activation disposal, not the creation-only signal. Recursive task cancellation is combined with native descendant cleanup.
- Board cancellation/pause waits for native Activation settlement before returning, so task state and native activity converge before the next snapshot.
- Pause/resume is a new bounded execution with persisted progress, not a process memory checkpoint.
- A write-ahead batch journal covers dynamic expansion because native KV has no multi-record transaction. Intent records are reconciled before scheduling resumes after restart.
- Running work found after restart is marked interrupted. Native Activations are process-local and are never shown as still running without a live handle.
- Accepted-but-unlogged native input and unknown external side effects are not assumed replayable. They require explicit review/retry rather than blind exactly-once claims.

## Objective lifecycle

A Mega Session owns one active conversational objective at a time. While its Boss root is non-terminal, follow-up questions, corrections and delegation remain attached to that root. After a root reaches `succeeded`, `failed` or `cancelled`, a later real user message plans a fresh objective tree instead of expanding the historical root.

The first root retains the legacy ID `boss:<session>`; each later root uses the deterministic ID `boss:<session>:<user-message-seq>` and persists that sequence in root metadata. Legacy roots without the sequence use their creation timestamp to distinguish their original message from later work. The same planned root ID scopes delegation idempotency and model validation before lazy adoption, preventing duplicate or cross-objective replay.

Status, finalization, supervision, retry authorization, dependencies, snapshot membership and budgets are scoped to the actual root rather than merely the Session ID. Historical results and native execution records are never rewritten to admit new work. A terminal call belonging only to the historical objective can still return `session_objective_finished`; a genuinely new objective no longer needs a new Session.

## Nonblocking aggregation

Normal descendant progress is **pending**, not blocked. Containers present “waiting for children” while descendants run and “ready to aggregate” after they succeed. `blocked` is reserved for actionable causes such as failed dependencies. The root Session remains interactive: a native integration test submits a second user message while a Worker is held running and receives a fresh Boss response. Child completion events drive later aggregation; there is no polling loop that occupies the root Session.

## Board consistency

The Web Client mounts the explicit Typert Remote contribution. Host methods are:

- `megaBoard.snapshot()` — authoritative point-in-time read;
- `megaBoard.action()` — validated, idempotent scheduler command;
- `megaBoard.watch()` — cancellable snapshot stream with an initial frame.
- `megaBoard.mode()` / `megaBoard.selectMode()` — one root Session's execution-mode binding.

The board does not mutate task records locally. Tree selection and expanded details are presentation-only state. All pause/resume/cancel/retry/reassign/add operations go through the same Host scheduler as model tools.

A snapshot is built synchronously on the Host, so it reads stored records instead of copying storage: a Session scope filters records before anything is copied, tree membership is computed in one pass over its records rather than rescanning the Session for every root, each included task is detached exactly once by its view, and a per-tree budget override is resolved from that one root record. The idempotency table is never part of a snapshot. A snapshot is therefore proportional to the trees its window includes, and a Session with no Mega tree costs a filtered scan.

Only a surface that shows trees subscribes to `megaBoard.watch()`: the global panel and the Session Mega view. The always-present composer pill and the hero switch read `megaBoard.mode()` for their own Session and share that binding in the Client, so switching conversations never makes the Host build or send the global board.

## Session board and navigation

The same `MegaBoard` component is registered as a Session view at `conversation.view` with `id: mega` and `order: 20`, after Chat and Trajectory. When its public props contain `sessionId`, the board shows only the trees that contain that Session — `tree.bossSessionId === sessionId` for the Boss Session, or the tree of the task whose latest native child is that Session; unknown Sessions never fall back to another tree. The Session view shows only the latest objective by default — the active objective first, otherwise the newest. A **查看历史任务 / View history (x)** button counts the hidden historical Boss trees and loads the three newest older objectives per click; the expansion is presentation-only state and resets to the latest objective when the view is left or the conversation changes. The global board shows only the latest Boss tree of every Session, newest Session first, and has no history control; older objectives are reached from that Session's own Mega view.

The scoped snapshot contract names a root Session, so a child conversation first resolves its Boss root Session from DSH's own lineage (`ctx.sessions.subagentAddress()`, re-read on every Session-list change: a retained address, a loaded parent catalog, or a listed subagent header) and asks Mega for that root's trees, also naming its own `memberSession` so the Host can return only the tree containing it without loading every objective of that Boss Session. The lineage is only a lookup hint: membership is verified against the authoritative tasks, so a wrong or missing hint yields the honest empty state instead of another Session's tree.

The public Slot registry is global, so the accepted fallback allows the Mega Tab on all Sessions. Ordinary Sessions show an explicit off/empty state. A compact pill in `conversation.input.left` (the composer tool row, right after the permission control) renders only when the authoritative `executionMode` binding is `mega`, including before the first task is created. The pill and the `conversation.hero.options` switch share one Client-side binding per Session, read through `megaBoard.mode()`.

The global selected-tree action calls public `ctx.uiWorkspace.openSession()` with `tree.bossSessionId`. This opens the Conversation and preserves the Session's existing view selection rather than claiming to force Chat.

## Organization tree and conversation linkage

In a Session board the organization tree is the Agent switcher, and the main conversation follows it in both directions.

- Clicking a node selects the task and opens that Agent's conversation through public `ctx.uiWorkspace.openSession()`: the Boss node opens `tree.bossSessionId`, a child node opens its native child's durable direct-parent address. The Session Controller's own address wins; a child it has not discovered yet is addressed from Mega's task graph (the Boss Session for an Admin, the Admin's native child for a Worker) with Mega's continuable spawn mode. A task without a native child only selects, and the Agent already shown is left alone.
- The node whose Agent's conversation is open carries a current-conversation mark in both the compact chart and the detailed list. A conversation change selects that node, so navigating with DSH's own breadcrumb or subagent catalog moves the tree with it.
- The global board has no conversation to switch, so its nodes only select.
- DSH stores the selected view per Session, so opening a child shows that child's own saved view (Chat until it has one) and returning to the Boss restores the Boss's view.

## Docked top block and return to top

Everything above the selected tree — the board header, any notice, the main tabs and the Boss list — is one docked block at the top of whichever box scrolls the board, so a long execution log scrolls beneath it instead of over it. The global panel scrolls the board itself. A Session's Mega view is scrolled by DSH's own view area, so the session-scoped board deliberately does not become a scrollport of its own: a sticky box would then be pinned to a box that never scrolls. Inside the block the Boss list is capped at `min(24vh, 260px)` and scrolls its own list when more Boss tasks exist than fit.

Picking a Boss task switches the organization tree and returns the board to the top. The scroll is imperative, so the task that is already selected returns to the top as well. A panel brought into view — the task details after an organization-tree click, a keyboard focus move — stops below the docked block instead of behind it: the dock publishes the height it covers as `--mega-dock-height`, which every panel uses as its `scroll-margin-top`.

## Sidebar visibility

Native child creation writes `origin: 'subagent'` before Session publication. DSH's Workspace browser excludes that origin from ordinary-sidebar rendering. Mega does not assign the origin itself, apply CSS hiding, or rewrite a display field.

A child remains a durable Session with Host catalog metadata and an internal Client list entry. The guarantee is **never rendered as an ordinary sidebar Session**, not absence from persistence or all administrative APIs. A child is opened only as an addressed subagent conversation from the organization tree, never as an ordinary sidebar Session.
