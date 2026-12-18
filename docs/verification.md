# Verification record

## Final local results

The final local commands are run in isolated test harnesses and do not trigger a Mega user task in the current Web Profile.

| Command | Result | Meaning |
| --- | --- | --- |
| `pnpm test` | **174 passed, 0 failed** | Deterministic scheduler, sequential-objective budget/dependency isolation, per-tree hot budgets, per-tree live Agent ceiling, execution lease renewal, parent-first admission, native parent replacement, durable Admin child barriers, the Admin final-result guard, retry prompts that carry the previous rejection, admission guards for terminal parents / retry limits / exhausted budgets, settlement that includes Admin descendant disposal, pre-publication fallback, result-semantics, Session filtering/history selection, organization-tree and conversation linkage, the docked Boss list and its return to the top, archive recovery, UI pure-function/view-structure, cross-Session anomaly isolation, pre-publication model-route projection and actual-route observer, board snapshots that never copy the whole repository, and mode switch/badge reads that never touch the board stream |
| `pnpm run test:integration` | **45 passed, 0 failed** | Real Cordis/AgentLoop/Session/Subagent/Remote runtime with scripted models on DSH `0.2.2-rc.5`, including nonblocking Boss interactivity, persisted budget and Agent-limit settings, native child capacity queueing, lease renewal with a stage report for a Worker and for an Admin waiting on a Worker, the Admin final-result guard, Session-scoped snapshots, cross-fiber injection, native Admin replacement and timeout cleanup, pre-publication fallback, supervision presentation, per-role defaults, durable per-task model overrides and actual-route reads from live and cold Session logs |
| `pnpm run build` | Browser bundle generated successfully | `client.js` is rebuilt from `src/client.js` and UI modules |
| `pnpm run check` | Syntax and minimum-version checks passed | Host, Client source, scripts and tests |
| `npm pack --dry-run --json` | Package dry run succeeded | Host/Client/core/UI/docs included; nothing published |

Integration coverage:

1. Ordinary base Preset with `executionMode=normal`: one ordinary model turn, zero Mega tasks, zero child Agents.
2. Orthogonal binding: Standard remains selected while Mega is toggled on/off before the first turn; selection alone creates no task or child.
3. First-turn lock: an already-started ordinary Session cannot be converted to Mega.
4. Mega activation: real tool calls dynamically create Boss container → Admin → two Workers.
5. Real parallel execution: both Worker model calls reach an explicit barrier before either proceeds.
6. Multi-tree isolation: two user-created Boss Sessions produce independent durable trees and board roots.
7. Native identity: Admin and Worker headers have `origin: subagent`, expected parent Session and absolute depths 1/2.
8. Results: structured output, evidence, artifacts and actual Session usage reach the same board snapshot.
9. Invalid Worker output: bounded replacement with a new native execution ID; no false overall success.
10. Worker timeout: deadline fires, a replacement completes, and execution history preserves the timeout.
11. Recursive cancellation: all descendants become cancelled and the board converges to native inactivity.
12. Restart: a second DSH Context restores the same persisted tree with no fake running Activation.
13. Admin replacement: a failed Worker is re-dispatched under the current native Admin and its durable parentSession is verified.
14. Nonblocking Boss: a second user message receives a fresh response while a Worker is still running.
15. Host Remote and budget settings: strict input, idempotent replay, snapshots, default/tree overrides and restart persistence.
16. Client Remote and lazy delivery: official `$mount`, a labelled in-process carrier, and same-Turn finalization with zero internal notices and no duplicate visible answer.
17. Strict budget actions: exact UI payloads for default/tree limits, explicit null and clear-override pass both Host and Client Typert boundaries.
18. Direct delivery: a no-child Boss calls finalize before its final answer, emits zero Mega corrective notices, and receives only a concise tool result.
19. Admin/Worker timeout separation: a Worker times out and succeeds on replacement while the same Admin remains alive and the tree succeeds.
20. Single-slot coordination: an Admin waiting on its Worker does not consume the only Worker-admission slot.
21. Scoped tools: unrelated native delegation tools are removed from the Mega model schema while ordinary Sessions retain them.
22. Budgets: no per-task token knob exists in the `mega_delegate` schema and a direct caller-supplied budget is ignored.
23. Blocked liveness: a failed Admin plus a dependency-blocked Admin steers the Boss once, finalizes the tree as `descendant_failed`, and never runs the blocked task.
24. Sequential objectives: a terminal first tree followed by a real new user message creates a distinct Boss root with real Admin/Worker executions, even when the delegation key is reused; the legacy root without `userMessageSeq` keeps its result and children, snapshots/finalization stay root-scoped, and tree budgets remain independent.
25. Role defaults: configured Admin and Worker routes reach the real child model calls through the flattened `agentOptions` activation field, while the Boss keeps its own Session route.
26. Boss default: the first Boss model call of a Mega Session without a recorded selection already uses the default, and unset children inherit it.
27. Explicit selection: a `model/selection` recorded in the Session before the first message is never overwritten by the Boss default.
28. Started Session: a later Boss default does not re-route a Mega Session that already began, and records no selection.
29. Role settings: an unknown provider, an unadvertised model, an unsupported effort, an unknown role and a malformed selection are all rejected without changing state; a valid update replays idempotently and survives restart.
30. Role payloads: `set_role_model` (with a selection and with `null`) and `megaBoard/models()` pass both the strict Host Typert boundary and the official Client `$mount` path.
31. Explicit Admin timeout: a held Worker is failed and its native execution is cleaned up, while the default Admin with no total deadline still survives a Worker timeout and bounded replacement.
32. Pre-publication failure: after an Admin enters its durable wait, a rejected Worker `startActivation` produces one fallback notice because no accepted Activation or native completion notice exists; a retry must prove its own accepted Activation separately.
33. Paused child barrier: pausing a running Worker keeps the Admin's native execution alive (status `running`, no stored result); resuming it re-dispatches the Worker and the same tree reaches `succeeded`.
34. Per-task model override: a Boss-supplied Admin route beats the configured Admin default in the real native model calls, the Worker default remains independent, and the requested task route survives a full runtime restart. A completed delegation replays its original response after the model leaves the catalog and the root is already finalized.
35. Task route validation: `mega_delegate` exposes a strict model object, and an unknown provider, unadvertised model, unsupported effort or unknown route field is rejected before lazy Boss adoption creates any tree. A separate unit projection verifies pre-publication task/role routes and preservation of historical native inheritance.
36. Actual routes: every task's board route equals the route its real model calls used, while the children are live, again after a full runtime restart reads their cold logs, and after a live Boss model change reaches the board without any task event.
37. Per-tree live Agent limit: `set_tree_agent_limit` passes the strict Host Typert boundary, rejects a null or zero ceiling, replays idempotently and survives restart; the model-visible `mega_delegate` rejects the next expansion with the tree's own live count, a raised ceiling admits the same command key, a cancelled Admin frees its slot, and a full tree never blocks a second Boss Session.
38. Native child capacity: with DSH's `maxActiveSubagents` at 2, the second Worker of a real Boss → Admin → 2 Workers tree waits for a slot (board `nativeActivity: queued`) and then succeeds on its first attempt; no task fails and no attempt is consumed.
39. Lease renewal: a Worker whose first model call outlives a 500 ms lease receives the deadline notice, renews with a stage `mega_report`, and finishes on the same attempt; the task records `execution_deadline_reached` before `execution_renewed`, keeps both reports as separate durable entries, and the Admin's own Session log contains the stage progress as an internal Mega notice.
40. Session-scoped board: `snapshot` and `watch` with `sessionId` return only that Session's trees and binding, an unscoped read still returns both Sessions, and a publication caused by another Session stays scoped on the wire.
41. Premature Admin final result: an Admin that calls `structured_output` while its Worker is running receives a tool error naming that Worker, keeps its tools, and the tree still succeeds on the Admin's first attempt; its Session log contains no sealed-tool rejection.
42. Failed Worker: every Admin attempt is denied while the Worker is failed, the Admin ends after three attempts as `subagent_error`, and the second and third attempts are prompted with the previous rejection and its last message.
43. Admin lease while waiting: an Admin held in its child barrier receives its own deadline notice, renews with a stage `mega_report`, and the tree succeeds with no timeout outcome.

The integration model is **scripted**, not an actual model provider. It verifies native DSH runtime behavior, not model planning quality. The test carrier is not presented as browser proof.

These checks verify only this DSH adaptation. They are not a reproduction of the MegaAgent paper's experiments and do not validate its reported benchmark, performance, or scalability results; see [research-attribution.md](research-attribution.md).

## Installation history and current state

An early development spike was installed in the `web` Profile. The first activation failed on the storage unit name; after correction the Host row became active. A later Bundle reinstall exposed missing Loader/Client injection defects in the development code. The Bundle was then removed through official `remove_bundle`, with the removal applied.

The defects were addressed in source and the isolated integration harness now mounts the same exported Host dependency list and the official Client child-injection pattern.

### User-requested installation smoke on 2026-11-29

After the user explicitly asked to install and try the plugin, the final committed build was rebuilt and installed through official `plugin_manager.install_bundle`. The result was `application: applied` with no warnings. Host `include:mega` and `include:preset-mega` both reported `fiberPhase: active`. The connected Client's live Slot inspection reported an active `main` occupant `key: mega` and an active `sidebar.panellist` occupant `id: mega`.

No Mega user task or real-model call was triggered by this installation smoke. Slot activation is evidence of registration, not proof of visual quality or real-model planning.

### Orthogonal execution-mode revision on 2026-11-29

Mega was removed from the Preset roster and reimplemented as an independent New Session switch with durable `executionMode` and Host first-turn locking. The revision passes 39 unit tests and 11 isolated native integration tests, including base-Preset coexistence and late-conversion rejection.

The official remove/reinstall operations returned `application: restart-required` with reason `unmanaged-plugin`: the earlier Preset-based composition is running outside the ordinary plugin list. The revised Bundle is saved as enabled, but **the running Host must be restarted before the orthogonal implementation replaces the old Preset-based runtime**. No forced process restart or new user task was performed.

### Session-level board fallback

After the user accepted the all-Sessions-Tab fallback, the Bundle remove/install completed with `application: applied` and no restart requirement. Live Client inspection showed `conversation.view` occupants in order: Chat `0`, Trajectory `10`, Mega `20`; `conversation.session.header.utilities` also contained the active Mega badge entry. The Host and global tool fibers were both active.

The Session view filters by exact Boss Session ID, ordinary Sessions receive an explicit empty/off state, and the global return action uses public `uiWorkspace.openSession()` with the Boss ID only. This is registration evidence, not a substitute for visual review.

### Mega settings and per-tree hot budgets

The current Profile had no active Mega execution before reload. Bundle remove/install returned `application: applied`, Host and tool fibers were active, and the Client `main` Mega occupant remained active. Live Config inspection showed the current Host schema has no `tokenBudget` property or legacy 500000 default. Budget defaults and overrides are durable per-tree settings; the UI offers Board and Budget settings tabs. This verifies installation and API registration, not visual quality or a user-run settings click.

### Strict budget-action boundary regression

After the user screenshot showed `wire field "request" failed boundary validation`, new tests invoke the exact UI payloads through both `ctx.typertGateway.invoke()` and official Client `$mount`/`client.remote.megaBoard.action()`. Null/default-unlimited, positive default, positive tree override, null tree override, and clear-override requests all pass the real Host and Client Typert paths. Version 0.1.1 was then installed with `application: applied` to force a fresh module graph. A browser refresh is still required to establish that the previously loaded page has the matching descriptors; no automated browser click is claimed.

### Direct no-child delivery

The user-run simple Session showed that the Boss answered first, then displayed a corrective Mega notice and a redundant summary. Version 0.1.2 changes the scoped Boss guidance to finalize directly when no children are needed, and reduces the finalize tool result to taskId/status/summary/error instead of returning the complete task tree. A real AgentLoop test verifies a final `ok` answer with zero corrective notices. Existing historical messages remain unchanged; a fresh user-model run is still separate from this scripted native test.

### Admin coordination timeout

A real user Session showed two Admins exhausting three attempts after 120-second execution timeouts, with Workers subsequently aborted or failing with an unavailable parent. The default Admin timeout is now null because it coordinates an open-ended native subtree; Workers keep `taskTimeoutMs`. Version 0.1.3 was applied after the old tree had no active execution. The new integration test proves a Worker timeout and successful replacement while the original Admin survives and final delivery succeeds. Historical task deadlines are not rewritten.

### Lazy delivery and scheduler hardening

Version 0.1.4 removes the unsafe assistant-text auto-finalization experiment. Mega adopts its Boss only on actual delegation/finalization, so a plain answer or clarification question creates no task and no internal corrective notice. When a visible response already exists in the same Turn, successful finalization uses the official ToolRunContext `concludeTurn()` action instead of producing a duplicate answer.

Regression tests now cover mixed parent/dependency cycles, parent failure with running descendants, pause/resume and recovery aggregation, invalid result and completion/failure commit failures with real usage preservation, deterministic same-key retries, native cancellation metadata, and maxAttempts guards.

### Coordinator capacity and settlement

A real review exposed single-slot starvation: an Admin waiting for its Worker consumed `maxConcurrent=1`. The scheduler now excludes coordinators with unsettled descendants from Worker admission capacity while retaining native ownership. A real native integration test completes Boss→Admin→Worker at that setting. Pending `startActivation()` promises are included in pause/cancel settlement, filtered to the affected subtree, and unobserved reservations are no longer charged as actual token usage. Board-appended Admins now use the same unlimited coordination timeout as model-created Admins.

### Budget overrun no longer rewrites completed work

A user-run review Session passed `budget: { limit: 24000, reserve: 2000 }` to `mega_delegate`. Both Admins and all three Workers finished their work, but the settlement check converted each completed Admin into `budget_exhausted`, and `mega_finalize` then reported `descendant_failed` for a tree that had actually delivered its report.

Version 0.1.9 removes per-task token budgets from the model-facing `mega_delegate` schema, because an Agent cannot estimate its own consumption, and the Host now ignores any caller-supplied budget. Budgets remain user policy through **Mega 设置 → 预算设置**, and they gate admission only: a completed execution keeps its verified result with `budget.overrun` recorded and a visible budget flag, while the exhausted tree admits no further executions. New regression tests cover retained results, recorded overruns, blocked admission after overrun, hot limit changes, and the absent schema field.

### Dependency-blocked descendants no longer hang the tree

A dependent whose dependency failed stays `blocked` so it can be retried explicitly after the dependency is fixed, but it never runs on its own. Aggregation treated every non-terminal status as live work, so such a blocked descendant kept its parent pending forever and `mega_finalize` answered `descendants_incomplete` indefinitely. Parents, recovery and finalize now treat a dependency-blocked descendant as settled-but-failed: the parent resolves to `descendant_failed` with the blocked and failed task IDs instead of waiting. A unit regression covers the parent, the blocked descendant and finalize.

### Pre-expanded coordination no longer stalls at one admission slot

A real-model review tree independently reproduced a second admission defect: `#occupiedSlots()` exempts a coordinating parent from the Worker slot count, but `#pump()` still ended a pass on raw active executions. With a parent and child expanded before the first pass at `maxConcurrent=1`, only the parent started and the child stayed `ready` until an unrelated event. The pass now ends on the same occupancy definition it admits with, and a unit test proves the parent and child both start in one pass; the same test fails against the previous condition.

### Supervision follows the same settlement rule

The scheduler change alone was not enough: `onTurnStopping` still treated a `blocked` descendant as live work, so a Boss whose tree contained a failed Admin and a dependency-blocked Admin ended its turn with no correction and stayed `pending` forever. Supervision now uses the same rule as aggregation, so the Boss receives one bounded note listing the failed/blocked tasks; a real native integration test proves the tree reaches `descendant_failed` with the blocked task at attempt 0, and that the test hangs when the rule is removed.

### Finished Sessions answer instead of erroring

A Mega Session owns one Boss tree, and `addSubtasks` rejects a terminal parent. A later request in the same Session therefore reached the model as a raw `parent_terminal` failure bubble. `mega_delegate` now returns a structured, non-error `session_objective_finished` result that names the situation and tells the model to answer directly or ask for a new Session; an integration test proves the refusal and that no task is created.

### No concurrency cap; native child capacity is queued

Two live Mega Sessions shared the single global `maxConcurrent = 4` pool. One tree's Admins that had not delegated yet occupied slots as leaf executions, so the other tree ran one Worker at a time and its two lower-priority Admins never started. `maxConcurrent` is removed: the scheduler starts every ready task in one pass, highest priority first. DSH still admits only `subagent.maxActiveSubagents` (default 8) live native children per root Session; a start beyond it waits for a slot — the executor retries on `ACTIVATION_LIMIT_REACHED` and the board shows the execution as queued — and never fails the task or consumes an attempt. A real native integration test proves the queue at capacity 2.

### Live GUI check on 2026-12-09

The user authorized reading the `dsh web` launch token, so the real Web GUI was opened through browser-use (Playwright MCP) in a headless Chrome and checked after a Host restart. Evidence was written under the ignored `artifacts/diag/` (`gui-session-mega-light.png`, `gui-session-mega-dark.png`, `gui-global-settings-dark.png`), which is not committed.

- Global board: live connection, no connection error, four trees, and **单树 Agent 上限** shows its current value with a working save action.
- Session board: live connection in both themes; the ended tree shows the neutral "finished with failed tasks" record instead of the actionable alert. No Mega console errors; the only two console errors are DSH's own `/api/changes.summary` 404s.
- Timing in that browser: first open of the ohsteam Session board 139 ms, Tether Session board 72–89 ms once the Session was idle, reopen from cache 1–2 ms with no connecting placeholder. Opening the Tether board immediately after opening its Session took 982 ms, because the conversation history was still rendering on the same page. The global board carries every task (4.5 MB), so its first open in a fresh page shows the connecting placeholder for about half a second.

### Session-scoped board snapshots and coalesced publications

Opening a Mega Session board rebuilt and shipped every task of every tree, and then read the whole Session log of every task to show actual model routes. On the live Profile that was 121 tasks (4.5 MB JSON, about 16 ms to rebuild and serialize) and 155 cold Session logs (74.7 MB compressed; the largest read, 3.3 MB, took about 140 ms), with one more full snapshot pushed for each completed read. That work ran on the Host while the Web GUI loaded the same Session's history.

`snapshot` and `watch` now take an optional `sessionId`. A Session view asks for its own Session, so the Host builds only those trees and reads routes only for those tasks (the ohsteam Session: 26 tasks, about 1 MB, 26 logs instead of 155). One publication builds one snapshot per distinct watcher scope. Scheduler events coalesce into one publication per 80 ms and route or cold-read changes into one per 500 ms. The Client keeps the last snapshot per scope, so returning to the board paints the known state immediately instead of a connecting placeholder. An integration test proves the scoping on both `snapshot` and `watch`.

The first live check failed: the Web GUI showed `megaBoard/snapshot: args fields do not match the descriptor: unexpected "sessionId"`. DSH's `typert-loader` imports a package's `src/typert.js` once per Host process and reuses it, so the Host that had been running since 2026-12-07 still answered with the descriptor from its first Mega load. Reinstalling reloads plugin code and the Config schema, not the Typert descriptor, so a contract change needs a Host restart. The Client now falls back to the unscoped calls when the Host rejects the scope argument, which keeps the board usable against an older Host; unit tests cover the scoped path, the fallback and its disposal, the global board and the cached first paint. The same stale descriptor means the per-tree Agent limit action added in 0.1.22 never reached that Host either.

### A page that was never refreshed keeps failing (2026-12-09, 15:34–15:55)

The user still saw 实时快照连接错误 on the global board after the Host restart. A fresh page opened through browser-use with the launch token connected at once: revision 1832, four visible Boss trees, no console errors, and about 1.2 s to the live state after the last rebuild. Direct calls to the running Host confirmed the contract: `args: {}` returns the global snapshot (16 trees), a Session ID returns that Session's tree, and a non-string scope is rejected with `wire field "sessionId" failed boundary validation`. The user's own Chrome held a stable `remote.mux` WebSocket plus one short HTTP connection about every ten seconds, which is this Client's reconnect backoff: its page was retrying and being rejected.

A page keeps running the client bundle it loaded. `src/typert.js` changed at 11:18 and `client.js` was rebuilt at 11:37, while the Host restarted at 11:33, so a tab loaded in between calls the board with the older argument shape; the current Host rejects every attempt and reconnecting can never recover it. The earlier live check only opened fresh pages, so it could not see this. Serving the current bundle with the older call shape (`remote.snapshot(sessionId ?? controller.signal)`) reproduced the banner exactly. The board now recognises argument and contract errors and says that the page runs an older build and must be refreshed, instead of promising a reconnect; a unit test covers both branches and the real banner was captured in `artifacts/diag/gui-stale-tab-simulated-light.png`.

Opening seven GUI tabs in one headless Chrome starved the seventh tab's document request. That happens without any Mega board open (each tab holds its own connections), so it is a property of the Web GUI and not of this plugin; the board stream itself is multiplexed over the tab's existing `remote.mux` socket and adds no connection.

### A preamble is not the final answer (2026-12-09, session-1ebef0e7)

In `session-1ebef0e7-4fdc-4224-b257-7e35137a91e7` (objective 汇报一下当前项目进展, Mega bound) the Boss read the repository itself for about 50 seconds, called `mega_finalize` with a complete summary and the turn ended half a second later with no visible answer: the user saw only the step-1 preamble 我来了解一下项目现状。 and the tool activity, while the report existed only in the board's final delivery. The tree was also created at that finalize call, so on the board it appeared and ended at once with no child task.

`finalize` ended the turn whenever any assistant message of the current turn had visible text, and a preamble that ships with work tool calls has visible text. The rule is now: the answer counts only as a message that is only text, or as the message that carried this `mega_finalize` call when it holds no other tool call. Otherwise the turn stays open and the Boss writes the final response after the tool result, exactly as in the ordinary finalize-then-answer flow, which still adds no internal notice. A Boss that ends its turn with no visible answer after a finished tree is asked once for the outcome by the turn-stopping hook. Unit tests cover the shapes (`test/unit/host-turn-answer.test.js`); two integration tests on the real DSH runtime reproduce the session's shape (preamble with a tool call, then finalize with no text) and prove that the turn continues to the answer without a notice, and that a silent Boss is nudged once; both fail under the old rule. This is not new: the check came from commit 82c30de and today's changes did not touch it.

### Children never start before their parent

With every ready task starting in one pass, a higher-priority Worker could be admitted before its own Admin had a native Agent, and the old code failed it with a non-retryable `parent_unavailable`. The pump now admits parents before their children regardless of priority, and a child whose parent is still queued to start waits for the parent's native Agent instead of failing; the board shows such an execution as queued. The root Boss container never executes, so its children keep resolving the user's live Boss Agent directly. Unit tests cover the start order, both wait outcomes (parent starts, parent ends) and the Boss container.

An ended tree that still contains failed tasks no longer shows the actionable "needs attention" alert, because nothing in a terminal tree can be retried. It shows a neutral record instead, with the failures preserved below.

### Execution leases renew instead of stopping

The 10-minute Worker deadline aborted healthy long-running work. `taskTimeoutMs` is now a 2-hour lease. Reaching it records `execution_deadline_reached` and steers the executing Agent to report stage progress; a `mega_report` inside the `renewalGraceMs` window (default 30 minutes) renews the lease for another full period and delivers the stage progress to the live parent Agent as an internal Mega notice, waking a parent held in the Admin child barrier. Only an unrenewed window ends in `execution_timeout`. A report before the deadline extends nothing, an execution still waiting for a native slot renews silently, and every report of one execution is its own durable entry. Unit tests cover the window, renewal, repeated leases, unrenewed timeout, early reports, stale executions and timer cleanup on settle or cancel; an integration test proves a real Worker renewing at its deadline and its Admin receiving the notice.

### Per-tree live Agent ceiling replaces the global total

A real user Session (`session-8a1dce7c-65ac-42ef-9eb5-79e6c852f109`, read from its persisted log) had Mega bound and called `mega_delegate` four times; every call was rejected with `Global agent limit 64 would be exceeded`, so the Boss worked alone until the turn ended on a provider stream timeout. The check counted every persisted non-cancelled task in the Profile, including settled ones and Boss containers, and nothing ever released a slot: 64 records from twelve earlier Boss Sessions had accumulated since 2026-12-01, so the plugin could never create another task.

`maxAgents` is replaced by `maxTreeAgents`, which counts only live Agents (`pending`, `ready`, `running`, `blocked`, non-container) of the tree being expanded. There is no global total. The value is a Mega settings field that persists, publishes a new snapshot and gates the next expansion without interrupting running executions. Unit tests cover the per-tree boundary, slots released by succeeded, cancelled and terminally failed tasks, independence of other trees and later objectives, finished history, dependency-blocked tasks, atomic rejection with a reusable command key, hot updates and validation; an integration test covers the strict Typert boundary, the model-visible rejection, restart persistence and cross-Session independence.

### Configured attempt ceiling

The unspecific retry default was hard-coded to 3, so a Host configured with `maxAttempts` below 3 rejected every delegation with `maxAttempts cannot exceed N`. The default is now the smaller of 3 and the configured ceiling; a unit test covers `maxAttempts: 1`.

### Real-model self-test with the two original prompts

The original prompts were run through official `dsh headless` using the existing `blue-region / moonshot/kimi-k3.1-pro` route and isolated Session/Mega roots. Raw events and summaries are retained under `artifacts/real-e2e/run-cHlbC1/` (ignored by Git).

- “回复ok” completed with exactly one `ok`, no corrective notices and no task tree. This is the intended plain-response path, not an artificial successful Mega result.
- The original repository-review prompt completed and delivered a report without an internal corrective notice. In that run the model chose not to create a Mega tree, so this is evidence of real prompt completion, **not** evidence of a successful dynamic Boss→Admin→Worker run. Dynamic organization is covered separately by the native integration suite.

These real runs used version 0.1.6. Version 0.1.7 additionally corrects interrupted-execution history so an unobserved reservation is not displayed as actual usage; the targeted recovery regression covers that final change.

### Real-model self-test of the budget fix (0.1.9)

The same two prompts were re-run through `dsh headless` with `blue-region / moonshot/kimi-k3.1-pro` and isolated roots after the budget change.

- “回复ok”: exit 0, root task succeeded, exactly one visible `ok`, zero corrective notices, no child Agents.
- The repository-review prompt: exit 0, a real Boss → 2 Admins → 4 Workers tree formed and **every task succeeded** (`rootStatus: succeeded`, zero corrective notices). Worker usage was 715,580–1,444,192 tokens and each Admin 4.2M–5.8M, 14,675,943 tokens in the tree, with no budget limit and no overrun — the exact per-task 24,000-token guess that failed the earlier GUI session would have failed all six executions under the old settlement check.

The review prompt was repeated on the next committed build (`c335e84`): it formed a Boss → 3 Admins → 3 Workers tree, again with every task succeeded, zero corrective notices and no failed or running task. Evidence is retained under the ignored `artifacts/real-e2e/run-DWQSix/` (first review tree), `artifacts/real-e2e/run-6SDjVp/` (repeat review tree) and `artifacts/real-e2e/run-z03dcw/` (simple prompt). Those trees' own reviews also reported residual, separately reproducible gaps that this version does not fix: `assigneeId` does not change native routing, a rejected Activation can lose observed token usage, and same-name null-URI artifacts collapse during aggregation.

### Board readability revision (0.1.10)

A user-run Session completed normally, and the user reported three board defects: progress text filled most of a panel, a succeeded task's progress was rendered in warning yellow, and the organization tree's structure was hard to see.

- **Progress no longer dominates a panel.** The Host projects the latest progress-report summary as `task.progress`, which is a full report (2,288–3,501 characters in that Session). Board cards and organization nodes now render only a whitespace-normalized brief (`briefText`, 120 / 100 characters) with the full text in the hover title; the details panel collapses the latest progress, every progress-report summary and the result summary behind a native `<details>` brief. Structured `<pre>` blocks are height-bounded. The authoritative text is never rewritten; unit tests prove the brief is bounded, code-point safe and non-mutating.
- **Progress is never warning-colored.** The organization tree reused the warning style for progress text, so a succeeded task showed a yellow progress line. Progress now uses the neutral secondary label color in every view; warning color remains only for real warnings (cycle, orphan, blocked, budget).
- **The organization tree is the primary structural view.** It moved from a narrow lower-left column to a full-width panel directly under the selected tree, above the seven-status board. Rows now carry real connectors (`guides` / `last` computed from the authoritative parent/child graph), role badges (filled Boss, outlined Admin, neutral Worker), status pills, a one-line objective and a one-line progress brief, plus a node/level/role legend. Selecting a node reveals the details panel below.

This revision is verified by unit tests of the projection functions, `pnpm run build`, `pnpm run check` and live Client Slot inspection after installation. No browser screenshot or visual pass was available, so the rendered appearance in light and dark themes is not claimed as verified.

### Compact organization chart and composer Mega indicator (0.1.11)

A user screenshot of the 0.1.10 board showed two remaining problems: the organization tree still read as a long indented list, and the Mega indicator sat among the Session header utilities where a non-interactive badge does not belong and is rarely noticed.

- **Compact chart is the default.** The organization panel now opens in a top-down chart: small cards (role badge, status pill, two-line objective) joined by real connectors, with the Boss on top and each level centered below its parent. A **精简 / 详细** toggle switches to the previous indented list with objectives and progress briefs. The chart is built from the same authoritative parent/child graph; a cycle is cut at the first repeated ancestor and an orphan stays visible as an extra root. The real Boss root always leads, so an orphan can never be drawn above it.
- **The Mega indicator moved to the composer.** The badge left `conversation.session.header.utilities` and is now registered in `conversation.input.left`, which the host renders immediately after the permission and plan controls in the composer tool row. It is a brand-tinted pill matching the 28px tool-row controls and appears only for Sessions whose authoritative binding is `mega`.

Verified by unit tests of the nested projection (79 unit tests), `pnpm run build`, `pnpm run check` and live Client Slot inspection after installation. No browser screenshot was available, so the rendered chart geometry and pill alignment are not claimed as visually verified.

### Final board structure pass (0.1.12)

The user asked for a final structural review of the board. This pass keeps every capability and changes only how it is arranged:

- **One header row.** Title and subtitle sit on the left; the live indicator, snapshot revision and refresh sit on the right. Runtime capabilities moved into the indicator's tooltip.
- **No redundant Boss list in a Session.** The Session view has exactly one tree, so the Boss list renders only in the global board.
- **Tree card = identity, vital signs, applicable actions.** A two-line title with its status, creation and update times, a stat strip with group-separated numbers (an empty reservation is omitted), and only the actions that currently apply: a finished tree shows "任务树已结束" instead of dead pause/resume/cancel/add-Admin buttons, and the Admin form cannot stay open on a terminal tree.
- **Seven statuses in one line.** The board heading carries a strip with all seven statuses and counts; below it only non-empty statuses render a labelled group of cards in a responsive grid, so empty columns no longer occupy the panel.
- **Denser cards.** Role badge, status, three-line objective, two-line progress brief, one meta line and a one-line budget.
- **Details in two columns.** Primary content (completion criteria, result, errors, progress reports, artifacts) on the left; actions, budget and dependencies on the right. The objective is the header rather than a repeated section, and task details, input, timeline, execution history, events and metadata start collapsed with counts.
- **One vocabulary.** Status pill, status dot and role badge are shared by the tree card, chart, board and details.

Verified by 85 unit tests (including view-structure tests over the rendered element tree), 24 integration tests, `pnpm run build`, `pnpm run check` and live Client Slot inspection. No browser screenshot was available, so the visual result is not claimed as verified.

### Role default models and thinking levels (0.1.13)

The user asked for per-role default models and thinking levels in Mega settings. Mega settings now stores one default per role (Boss, Admin, Worker), each either inherited or a complete `{ provider, model, reasoningEffort? }` route.

- **Admin / Worker** pass the role default to native spawn as `request.agentOptions`; an unset role sends no override and keeps native inheritance of the parent's live route. A different route without an explicit effort drops the parent's effort, so the model resolves its own default.
- **Boss** is the user's own root Agent. Its default is applied through the public `agent.model.select()` as an ordinary `model/selection` event, on the synchronous `agent/status` wake that precedes step preparation, because the step's selection is captured before `agent/pre-step` runs. It applies only before a Mega Session's first turn and only while the Session has never recorded a selection.
- **Validation** happens when saving, against the live LLM registry (`listProviders`, `listModels`, `resolveCallConfig`), so an unadvertised route or unsupported effort never reaches a child.
- **Visibility**: `megaBoard.models()` feeds the settings selects; each child task records and shows the role model it was started with.

Six new native integration tests cover Admin/Worker routes on real child model calls, the first Boss call using the default, an explicit Session selection winning, a started Session not being re-routed, rejection/idempotency/restart of the setting, and the strict Host and Client Typert boundaries. Two of them were mutation-checked: with the Boss default disabled and with `agentOptions` withheld, the corresponding tests fail. This is scripted native runtime evidence; no real-model or browser pass was performed for this change.

### Role action only when it can act (0.1.14)

The first installed build offered 「清除并继承」 even for a role that never had a default, so the button could submit a command that changed nothing. The action now renders only when it would do something: a saved default can be cleared, and a custom route can be saved. An unset role shows no button at all, and an accepted clear hides it immediately (and reads as inherited) instead of waiting for the next snapshot. Unit view-structure tests cover the hidden action, the post-clear state, and the no-op submit guard.

Rebuilt and reinstalled as 0.1.14 with `application: applied`. **The running Host keeps the previously imported Typert manifest for the process lifetime** (`dsh-typert-loader`: "Package verdicts and imported manifests are cached per package name and never expire"), so a wire-schema change needs a DSH restart; the earlier `set_role_model` failure ("wire field \"request\" failed boundary validation") was that cache serving the old `megaBoard/action` schema until the Host was restarted. No browser pass was performed for this change.

### Minimum DSH runtime version (0.1.15)

The manifest now declares `engines.dsh: >=0.2.2-rc.1`, and `scripts/check.js` checks that minimum-version contract. The manifest was passed to DSH's own `evaluatePluginCompatibility`: `0.2.2-rc.0` was rejected, while `0.2.2-rc.1`, `0.2.2`, `0.2.3-rc.1` and `0.3.0` were accepted. This verifies the version gate, not those later runtimes' API behavior.

The linked Bundle was removed and reinstalled as 0.1.15 with `application: applied`, no Bundle warnings and package-manager exit code 0. All 90 unit tests and 30 isolated native integration tests passed on the installed DSH `0.2.2-rc.1`; no user Mega task or real-model/browser pass was triggered.

### Settings-first global page (0.1.16)

The global Mega page now opens **Settings** by default and renders its tabs in the order **Settings**, **Board**. `Home` and `End` move to the first and last tab respectively. The Session-scoped Mega view remains board-only and does not show these global tabs.

The updated view-structure test checks the default selected panel, tab order and unchanged Session view. The Client bundle was rebuilt; `pnpm run check`, all 90 unit tests and all 30 isolated native integration tests passed. The linked Bundle was reinstalled as 0.1.16 with `application: applied` and no Bundle warnings. Playwright navigation to the direct GUI URL returned HTTP 401, so no authenticated visual pass or screenshot is claimed for this change.

### DSH 0.2.2-rc.5 native execution compatibility (0.1.17)

The unmodified 0.1.16 implementation failed against an isolated `rc.5` dependency set: 15 integration tests passed, 12 failed and 3 were cancelled. The failures identified two independent native contract changes: flattened `startActivation` task options replace the nested `request`, and an Admin Activation no longer waits for or cleans up its creation descendants.

Version 0.1.17 aligns every `@deepseek-ai/dsh-*` dependency and the minimum `engines.dsh` with `0.2.2-rc.5`. Native spawn now uses flattened `parent`/`prompt`/`maxDepth`/`outputSchema`/`agentOptions`. Mega owns an event-driven Admin barrier over durable Scheduler states, validates the exact Admin execution generation, prioritizes current execution bindings when resolving parents, and disposes leftover descendants only for the exact old native parent. Fallback steering requires an accepted Activation for the latest execution, so a pre-publication failure cannot masquerade as a delivered native notice. Abort and plugin close release all barrier listeners.

The final `pnpm run build` and `pnpm run check` passed. All **95 unit tests and 32 isolated native integration tests** pass on DSH `0.2.2-rc.5`, including parallel Workers, automatic/manual retry, Admin replacement, Boss interactivity, cancellation/recovery, role routes, an explicit Admin timeout with a held Worker, and a deferred Worker publication failure while the Admin is waiting. The timeout case also passed three consecutive focused runs before the final full-suite pass. The linked Bundle was reinstalled as 0.1.17 with `application: applied`, no Bundle warnings and package-manager exit code 0. No real-model E2E or authenticated browser pass was performed.

### Settlement-barrier closure (0.1.18)

A read-only acceptance Session (`session-ebf4bf30…`, Boss + three Admins, zero Workers) validated the rc.5 port but left seven barrier gaps open. This revision closes them:

| Defect | Fix | Regression |
| --- | --- | --- |
| F1: an abort between `startActivation()` publication and activation assignment never disposed the published Activation | The executor disposes a published Activation whenever the caller signal is already aborted at the assignment point, and re-checks after publication | `an abort between publication and assignment disposes the published Activation` |
| F2: `parent_closed` carried no `retryable:false`, so a pending-start child was auto-retried against a dead parent | Descendant disposal aborts pending starts with a real `Error` (`retryable:false`), and aborted admissions surface as non-retryable failures | `descendant disposal aborts pending starts with a non-retryable parent_closed failure` |
| F3: a paused child released the Admin turn barrier while the scheduler still kept the parent unsettled, so resuming it later found no live native parent | The barrier treats every unsettled child (paused, ready, running, pending) as busy and releases only after it settles | `a paused child keeps the Admin barrier until it settles` (fails against the previous condition); native runtime: `a paused Worker holds the Admin barrier and resuming finishes the same tree` |
| F4: manual retry under a terminal parent started an execution that could only fail `parent_unavailable` | `retry` rejects with `parent_unavailable` before admission, and admission fails a child whose parent is missing or terminal without calling the executor | `manual retry under a terminal parent is rejected instead of starting a doomed execution` (fails when the guard is removed) |
| F5: the `retry_limit` and `budget_exhausted` admission branches flipped a parent to failed while descendants were still unsettled | Admission failures go through one guard: with unsettled descendants the parent waits in `children` state and settles to failed only after they resolve | `retry_limit…` and `budget exhaustion…` guard tests |
| F6: single-task cancel/pause used `recursive:false` and left running descendants under a dead parent | Pause, resume and cancel always cover the subtree of a task that owns descendants; leaves keep single-task semantics | `single-task pause and cancel still cover a parent subtree` |
| F7: `whenSettled` waited one `setImmediate`, which is not a guarantee for the Admin's asynchronous descendant disposal | The executor records one completion promise per execution (resolved after its own cleanup) and settlement awaits it plus the Activation results, in bounded passes | `whenSettled waits for Admin descendant disposal, not just the native result` (fails against the previous heuristic) |

Tests were mutation-checked where the previous implementation can be restored locally: the paused-child barrier, the retry-parent guard and the settlement heuristic each fail against the old code and pass against this revision. The remaining fixes are covered by their regression tests; no claim is made beyond what those tests assert.

Version 0.1.18 keeps DSH `>=0.2.2-rc.5`. `pnpm run build`, `pnpm run check`, **103 unit tests** and **33 isolated native integration tests** pass. No real-model E2E or authenticated browser pass was performed for this change.

### Per-task model overrides (0.1.19)

Version 0.1.19 adds an optional `{ provider, model, reasoningEffort? }` route to `mega_delegate.tasks[]`. A task route takes precedence over the role default and native parent inheritance, is validated against the live catalog before any Boss/child is created, and is persisted for retries and restart recovery. This supports user-prompted specialist Admins with different actual models without changing DSH core or the global role settings.

The native integration suite uses a scripted Boss to submit the structured field and verifies the real Admin model calls, independent Worker defaults, restart persistence, and idempotent replay after catalog removal and root finalization. A separate boundary test verifies the model-facing schema and rejection of invalid routes before lazy Boss adoption. Unit coverage also checks retry stability and pre-publication model projection without rewriting historical native inheritance. `pnpm run build`, `pnpm run check`, **104 unit tests** and **35 isolated native integration tests** pass. These are scripted runtime checks, not real-model E2E or authenticated browser verification.

The current Web Profile was updated through official `remove_bundle` followed by `install_bundle`; both returned `application: applied`, and `include:mega` plus `include:mega-agent` are active. Host tool inspection confirms that `mega_delegate.tasks[].model` requires exact `provider`/`model` IDs and accepts optional `reasoningEffort`. No user Mega task or real-provider call was started for this installation check.

### Sequential objectives in one Session (0.1.20)

The reported Session `session-2b698057-6e35-4f0e-93ef-2fed4d4f3d74` showed that the Boss did call `mega_delegate` for the later user objective, but the Host returned `session_objective_finished` because the first root had already succeeded. Version 0.1.20 replaces the single-tree-per-Session restriction with sequential, independently preserved objective trees.

- A non-terminal root retains follow-up messages; a terminal root plus a later real user message plans a new deterministic root ID.
- Delegation idempotency and model validation use the planned root before lazy adoption. Reusing the same key in two objectives cannot replay the old response.
- Status, finalization, supervision, retry authorization, dependencies, snapshots and budgets are root-scoped. Old results and native execution history remain unchanged.
- The native integration test runs two genuine user turns and creates real Admin/Worker Subagents in each. It removes the first root's `userMessageSeq` to verify legacy compatibility, reuses the delegation key, checks immutable history and verifies independent tree budgets.
- Core tests preserve ordinary non-Boss root budget behavior while proving sequential Boss budget isolation and rejecting cross-root dependencies. UI tests cover latest-active selection and the multi-objective Session history selector.
- The diagnostic script accepts an optional root Task ID and lists all available roots instead of assuming only `boss:<session>`.

The final `0.1.20` bundle was installed through official `remove_bundle` / `install_bundle` with `application: applied`; both Mega Host fibers are active and the `conversation.view` Mega Slot is active. The reported Session was only read during diagnosis; no new user task was started there.

`pnpm run build`, `pnpm run check`, **107 unit tests** and **35 isolated native integration tests** pass. The two objectives use scripted models in the real DSH runtime; this is not a real-model planning or browser E2E claim.

### Actual model visibility on the board (0.1.21)

The reported Session `session-2b698057-6e35-4f0e-93ef-2fed4d4f3d74` asked why the Mega board showed no model per agent. Read-only diagnosis: the only model line was a `Role model` row inside the collapsed `Task details` diagnostics, Boss tasks omitted it, and it showed Mega's selected route rather than the route the native Session actually used.

Version 0.1.21 adds one model tag to the compact chart, the detailed organization list, every status card, and the task detail header:

- The route comes from the native Session log: the latest resolved `request/context`, with the reasoning effort of the matching `request/header`. Live Sessions are folded directly; cold Sessions are read once through `ctx.sessionQuery.inspectSession` and cached, in the background, so the board snapshot stays synchronous.
- Until a real route exists the tag shows Mega's selected route and then the honest inheritance fallback. A real route whose provider/model differs from the selected one is flagged; a differently resolved effort is not.
- `request/header` and `request/context` events republish the board once per real change, and only for Sessions the board already shows. The model-visible `mega_status` shape is unchanged.

Evidence: observer unit tests for live folding, cold caching, permanent versus retryable failures, the parallel limit and disposal; task-view and UI projection/view tests; and native integration tests that compare every task's actual route with the route the scripted adapter really received, live, after a restart, and after a live Boss route change. `pnpm run build`, `pnpm run check`, **119 unit tests** and **37 isolated native integration tests** pass. The cold-read integration path uses a `sessionQuery` stand-in over the same durable JSONL store, because the real service is a separate Host package; the running Profile provides the real service.

The diagnostic script now prints `selectedModel` and `actualModel` per task. For the reported Session it confirms that the three art/UI Admins ran on `blue-region/MiniMax-M4` through their task override, the other Admins and every Worker ran on the `blue-region/volcengine/deepseek-v4.1-flash · max` role default, and the Boss Session itself is on `blue-region/MiniMax-M4 · max`. The Workers created by the art Admin did not inherit `MiniMax-M4`: a configured Worker role default takes precedence over parent inheritance, which is the documented order rather than a board defect.

Installation of `0.1.21` waited until the reported Session's objective tree reached `succeeded`, then used official `remove_bundle` / `install_bundle` with `application: applied` and no warnings. Host Config lists `include:mega` (and `include:mega-agent` resolves), and the Client `conversation.view` Slot shows the Mega occupant (`id: mega`, order 20) as active. No other Mega tree was running at install time: the only non-terminal root in the profile was already paused and stayed paused, and the reported Session's two roots kept their `succeeded` results. The reported Session was only read during diagnosis; no user task was started there. Slot activation is registration evidence, not a visual or browser pass.

### Organization tree and conversation linkage (0.1.27, 2026-12-11)

The user showed a Session board screenshot: clicking an Admin node in the organization tree only selected the task, and **对话** still showed the Boss conversation. In a Session board the organization tree is now the Agent switcher, and the main conversation follows it in both directions.

- **Tree → conversation.** A node click selects the task and calls public `ctx.uiWorkspace.openSession()`: the Boss node with `tree.bossSessionId`, a child node with its native child's durable direct-parent address. The Session Controller's own address wins; a child it has not discovered yet is addressed from Mega's task graph (the Boss Session for an Admin, the Admin's native child for a Worker) with Mega's continuable spawn mode. A task without a native child and the Agent already shown do not navigate. The global board's nodes only select.
- **Conversation → tree.** A child conversation resolves its Boss root through DSH's own lineage (`ctx.sessions.subagentAddress()`, re-read on Session-list changes) and reads that root's scoped trees; the trees are then filtered by real task membership, so an unknown Session still sees no tree. The node whose conversation is open carries **当前对话**, and a conversation change selects that node.
- No Host file and no Typert descriptor changed. The Client plugin now injects `sessions` beside `uiWorkspace`.

Evidence: three new unit tests (tree membership and link, lineage root and conversation targets, Session board structure and click targets) on top of the existing suite. `pnpm run check`, `pnpm test` (**152 passed, 0 failed**) and `pnpm run test:integration` (**42 passed, 0 failed**) pass; `pnpm run build` regenerated `client.js`.

Live GUI pass, read-only, in a separate headless Chrome opened with the `dsh web` launch token (the user's own tabs were not touched):

- Session `【项目】《世界之栓》`, Boss Mega view: the hint **点击节点切换对话** and the Boss node marked **当前对话**; clicking the Admin node switched the main conversation to that Admin (`对话` selected, title `You are the ADMIN for …`).
- The Admin's own Mega view showed the same Boss tree with the Admin node marked and selected and the Admin's details open; clicking the Boss node returned to the Boss conversation on its Mega view. The detailed list carried the same mark.
- A second tree with Workers: clicking a Worker node opened the Worker conversation with the Boss → Admin → Worker breadcrumb; the Worker's Mega view showed the 17-task tree with that Worker marked and selected, also after a full page reload in the Worker conversation.
- Light and dark themes were both checked (`artifacts/linkage-*.png`, never committed). The console showed zero errors and zero warnings throughout. The two browser sessions together took about four minutes; individual navigations were not timed.

Before the reinstall the rebuilt `client.js` was already served by the running Host: the installed Bundle is a `link:` to this checkout and DSH's Host stat-polls each client bundle. The reinstall was deferred because unloading Mega pauses every non-terminal tree and disposes its native Activations (`MegaService.close()`). On the user's confirmation that no Mega task was running (persisted state: 24 roots, 23 terminal, one `pending` root already paused), official `remove_bundle` then `install_bundle` returned `application: applied` with no warnings and version 0.1.27. Host Config lists `include:mega`, and the Client `conversation.view` Slot shows Chat `0`, Trajectory `10`, Mega `20` as active. A fresh headless page after the reinstall showed the Session board live at revision 2743 with the same five trees, the hint and the Boss mark, and zero console errors or warnings; the persisted state was unchanged afterwards (189 tasks, 24 roots, the same single paused root). No user Mega task was started for this check. Not verified: the user's own already-open tabs, and the alert shown when a navigation throws (the unit view harness cannot change state).

### Conversation switch no longer builds the global board (0.1.28, 2026-12-13)

The user reported that with Mega enabled, switching conversations stalled at **载入历史** for 2–3 s although the Mega panel was never opened.

Read-only diagnosis on the running Host, through its own `dsh web` session cookie:

| Live RPC | Response | Time |
| --- | --- | --- |
| `megaBoard/snapshot` (global) | 14,764,620 bytes | 1.56 s |
| `megaBoard/snapshot` (one Session, no Mega tree) | 531 bytes | 0.03 s |
| `megaBoard/mode` | 235 bytes | 0.001 s |

The same storage (202 tasks, 612 idempotency records, 25 roots) in an isolated runtime showed where the time went: `treeBudgetRecord()` copied the whole repository (tasks and commands) once per call, and `currentSnapshot()` called it twice per tree. One global snapshot therefore took 1,440 ms, a Session-scoped one 85 ms. The composer pill and the hero switch both subscribed to the **global** `megaBoard.watch()`, so the always-present surfaces paid for every Mega tree and the conversation history request waited behind that synchronous Host work.

The fix:

- Host: `DshTaskRepository.taskRecords()` and `rootRecord()` expose stored records for read-only use. `currentSnapshot()` filters by Session before anything is copied, each included task is detached once by its view, and each tree's budget override is resolved from that one root record. `budgetRoot()` uses the same records. The idempotency table is no longer part of any snapshot.
- Client: the pill and the switch share one binding per Session, read through `megaBoard.mode()`; a rejected selection re-reads the authoritative binding. Only the global panel and the Session Mega view subscribe to `megaBoard.watch()`.

Evidence: new unit tests `host-snapshot` (no full repository copy, scope filtering before copying, direct and legacy budget resolution, detached views) and `ui-mode` (the switch and the badge call neither `snapshot` nor `watch`, a rejected selection re-reads, a known binding paints immediately). `pnpm run check`, `pnpm test` (**160 passed, 0 failed**), `pnpm run test:integration` (**42 passed, 0 failed**) pass; `pnpm run build` regenerated `client.js`.

The same isolated measurement after the fix, on the same storage:

| Isolated runtime path | Before | After |
| --- | --- | --- |
| Global snapshot, direct | 1,440 ms | 14.6 ms |
| Global snapshot through the Typert gateway | 1,447 ms | 14.9 ms |
| Session-scoped snapshot through the Typert gateway | 85 ms | 0.1 ms |
| `treeBudgetRecord()` for all 25 roots | 703 ms | 0.1 ms |

The global payload itself is unchanged (9.72 MB of snapshot JSON for this storage): opening the global panel still carries the whole task history by design, and every publication while it is open still sends it.

Not verified: the conversation switch itself was not timed in the browser: the Session's browser-use connection closed when an exception in the measurement handler ended the Playwright MCP process, and it did not reconnect. No Mega task was started or changed for this diagnosis.

On the user's confirmation, official `remove_bundle` then `install_bundle` of this checkout returned `application: applied` with version 0.1.28 and no warnings; Host Config lists `include:mega`. The same live RPCs after the reinstall:

| Live RPC after reinstall | Response | Time |
| --- | --- | --- |
| `megaBoard/snapshot` (global) | 14,750,887 bytes | 0.08–0.17 s |
| `megaBoard/snapshot` (one Session with a tree) | 2,426 bytes | 0.002–0.014 s |
| `megaBoard/snapshot` (one Session, no Mega tree) | 531 bytes | 0.008–0.019 s |
| `megaBoard/mode` | 235 bytes | 0.002–0.009 s |

Persisted state is unchanged by the fix: revision 2951, 25 trees, 202 tasks, 39 bindings. The one non-terminal root (an empty `pending` Boss root with no children) is `paused` because unloading Mega pauses every non-terminal tree. The user's already-open tabs still run the previous `client.js` until they are refreshed; the refreshed page was not inspected in this Session.

### Admin final results wait for the Workers (0.1.29)

A real user Session (`session-af2953dd…`, read from its persisted Mega store and native Session logs) failed as a whole although its three Admins had delivered: two Workers failed after three attempts each, both Admins finished their own work (`result.ok: true`) and were still recorded as `descendant_failed`, and the root failed. The persisted evidence showed the same pattern in every Admin failure since 2026-12-08 and explained why larger trees fail more often:

- DSH seals a child's run the moment `structured_output` is recorded and then rejects every tool. Mega's prompt told every role to submit right after `mega_report`, so an Admin sealed its run while Workers were still running. When a Worker failed afterwards, Mega steered the Admin to use `mega_status` / `mega_retry` and every call was rejected (`structured output already recorded`). With a failed descendant the parent can never finalize, so the Admin and the tree were doomed with no recovery path.
- A retry prompt carried only the attempt number, so a fresh Agent repeated the same ending. In this Session one Worker wrote the same unreachable-source caveat into `unresolved` on its second and third attempts, and another repeated "did not run Godot" twice; across the store 54 of 60 `execution_incomplete` attempts had no error, only `unresolved` items that were verification limits.
- An Admin held in its child barrier never received its own deadline notice. The notice entered the inbox at 05:47:22 and was delivered only at 06:14:40 when the Worker failed; the Admin was two minutes from `execution_timeout`.

This revision changes the Host contract without changing the result semantics:

- A Host tool guard denies `structured_output` for an Admin while any direct child is not `succeeded`. The denial is an ordinary tool error that names the open Workers, costs no attempt, and leaves the Admin's tools usable. When every child has succeeded and the run is not sealed, the turn-stopping barrier steers the Admin to submit; a failed child steers it to `mega_retry` or a replacement.
- The Admin's own deadline notice releases the child barrier once, so an Admin waiting for Workers can renew its lease.
- A retry prompt carries the previous rejection: error code, reported `unresolved` items and last message.
- `mega_report` and the native result schema accept `caveats` for verification limits; `unresolved` keeps its meaning and still fails the attempt. Prompts ask for compact payloads with long content in artifacts.

Unit tests cover the guard decision, sealed-run tracking, the retry prompt and the barrier release; integration tests prove a premature Admin final result is denied and the tree still succeeds, a failed Worker blocks every Admin attempt with the rejection carried into the retries, and an Admin waiting for a Worker renews its lease. All 171 unit tests and 45 isolated native integration tests pass, as do `pnpm run check` and `pnpm run build`. Official `remove_bundle` then `install_bundle` of this checkout returned `application: applied` with version 0.1.29 and no warnings; the live Host lists `include:mega` and `include:mega-agent` as active. No real-model pass was performed.

A read-only browser inspection of the running GUI (about three minutes, 2026-12-14) answered why a user could not find two stopped Workers in `session-af2953dd…`:

- The Session's own Mega tab selects the non-terminal tree first and shows all nine tasks of that tree, including both stopped Workers as `已成功` under their finished Admin. The organization chart does not fold finished subtrees.
- The global board (Mega 设置 → 看板) selects the first tree in storage order, which for that Session is its failed 2026-12-13 tree, so the active tree with the stopped Workers is the last card rather than the selected one.
- A conversation of a superseded attempt matches no task, because the Session view verifies membership against each task's latest native execution.

Only navigation and screenshots were used; no task, setting or message was changed. Evidence was written under the ignored `artifacts/` (`session-mega-tree-2026-12-14.png`, `global-board-2026-12-14.png`), which is not committed.

### Docked top block and return to top (0.1.30, 2026-12-14)

The user showed a Session board screenshot: clicking an organization node jumped to the bottom of a very long execution log (a 5,348 px task detail on a page with 5,900 px of scroll), and returning to the top was hard. A first revision docked the Boss list alone; the user then asked for the whole block in their screenshot — the board header, the tabs and the Boss list — to be frozen.

- **Docked block.** The board header, any notice, the main tabs and the Boss list are one sticky block at the top of whichever box scrolls the board. A Session view is scrolled by DSH's own view area, so the session-scoped board no longer declares `overflow: auto` (a sticky box inside a scrollport that never scrolls would never dock); the global panel keeps scrolling itself. Inside the block the Boss list is capped at `min(24vh, 260px)` and scrolls its own list when more Boss tasks exist than fit.
- **Return to top.** Picking a Boss task switches the tree and scrolls the board and its scrolling ancestor to the top. The scroll is imperative, so the task already selected returns to the top too.
- **Nothing hidden behind the dock.** The dock publishes the height it covers as `--mega-dock-height`, which every panel uses as its `scroll-margin-top`, so the task details revealed by an organization-tree click stop below the docked block.
- No Host file and no Typert descriptor changed.

Evidence: three new unit tests (`ui-scroll`: the scroller is the nearest scrolling ancestor, and returning to the top resets both boxes; `ui-board`: the header and the Boss list are inside the dock, the tree card is not, and a Boss task click scrolls to the top, including the tree already shown). `pnpm run check`, `pnpm test` (**174 passed, 0 failed**) and `pnpm run test:integration` (**45 passed, 0 failed**) pass; `pnpm run build` regenerated `client.js`.

While the user's Boss Session was running, each rebuilt `client.js` was already served by the running Host: it stat-polls each client bundle, and the open headless page replaced the Mega module by itself. On the user's confirmation that the task had succeeded (persisted state: 29 roots, 28 terminal, one empty `pending` root from 2026-12-01 already paused), `package.json` went to 0.1.30 and official `remove_bundle` then `install_bundle` of this checkout returned `application: applied` with no warnings. Host Config lists `include:mega` and `include:mega-agent`; the Client `conversation.view` Slot shows Chat `0`, Trajectory `10`, Mega `20` as active. A fresh headless page after the reinstall showed the global board live at revision 3359 with seven trees and the docked block at the top when scrolled to the bottom, and the Session view live at revision 3365 with its four trees, with zero console errors or warnings; the persisted state was unchanged afterwards (232 tasks, 29 roots, the same single paused root). No user Mega task was started for this check.

Live GUI pass, read-only apart from scrolling and selecting trees, in a separate headless Chrome opened with the `dsh web` launch token (about twenty minutes for the Boss-list revision including layout prototypes, about ten for the whole-block revision; the user's own tabs were not touched):

- Session `session-af2953dd…`, Mega view, four trees: at 4,200 and 5,000 px of scroll the whole block (Mega 看板 header and Boss list, 209 px) sat 0 px below the top of the view area with `data-docked="true"`, and the panels scrolled beneath it. The Session's own title and tabs are outside the scroll area and never moved.
- Clicking the Boss task already shown returned to `scrollTop 0` with the same tree; clicking another task switched the tree and returned to `scrollTop 0`.
- Global board, seven trees, 2,341 px of scroll: at the bottom the block (header, 设置 / 看板 tabs, Boss list; 340 px) sat at the top of the board. Clicking a Worker node in the organization chart put the task details 16 px below the docked block (block bottom 340 px, details top 356 px). Clicking a Boss task from the bottom returned to the top.
- 900×800 and 520×800: the block stayed at 38 % and 45 % of the viewport height and the Boss list scrolled inside its cap.
- Light and dark themes were both checked (`artifacts/board-dock-2026-12-14/`, not committed). After the page was opened the console showed zero errors and zero warnings; the only entries before that were the 401 of the first tokenless navigation and a favicon 404.

Not verified: the user's own already-open tabs. In the Session view the organization-node click itself was not pressed, because it switches the user's conversation; its scroll was reproduced on the details panel directly.

### Session history paging and lazy Boss-tree windows (0.1.31, 2026-12-18)

The user asked for the global board to keep only the latest Boss tree of every Session, with no history control there; a Session's Mega view shows only the latest objective by default, with a **查看历史任务 (x)** button that reveals the three newest older objectives per click (`x -= 3`), and leaving the Mega view resets the expansion. Older trees should be loaded only after the click.

- **Scope window.** `snapshot` and `watch` accept an optional window object: `{ latestPerSession: true }` for the global board; `{ history: n }` for one root Session; and `{ memberSession }` for a child conversation, so the Host returns only the tree containing that child. The snapshot carries `treeCount`, the number of trees in the requested scope before windowing. A missing window keeps the previous full-scope behavior.
- **Host-side laziness.** Stored tasks are grouped into their roots in one pass (`src/core/board-window.js`), not with a fresh full-Session scan per root. Only trees in the window become task views, so hidden trees are not cloned, serialized, or read through `inspectSession` for actual model routes.
- **Client fallback.** A page built with the new descriptor can meet a Host that still serves an older cached Typert manifest: calls retry with the window (or scope) omitted from the wire arguments, so the older Host answers with its older shape and the board still slices trees locally.
- **UI.** The global board filters to the latest tree per `bossSessionId` and has no history button. A Session board shows the latest objective (active first, else newest), counts the hidden history, reveals three older objectives per click, and resets the expansion when the view is left or the conversation/scope changes. Hidden history is counted from `treeCount` when the Host provides it, otherwise from the loaded trees when only an older Host is available.

Evidence: `pnpm run check`, `pnpm run build`, `pnpm test` (**186 passed, 0 failed**) and `pnpm run test:integration` (**46 passed, 0 failed**) pass. New unit coverage: host windowing and the one-pass grouping (`host-snapshot`), the global/Session projections and history state (`ui-model`), the scoped/windowed/fallback subscription paths (`ui-remote`), and the new Session and global views (`ui-board`); new native integration coverage: a strict Host boundary test for history windows and an official Client `$mount` snapshot with the new argument shape.

Read-only measurements against the local persisted data (346 tasks, 39 roots, 17 Sessions), using the same snapshot builder in an isolated process:

| Snapshot | Trees / tasks | JSON | Host build | Stringify |
| --- | --- | --- | --- | --- |
| Global, legacy all | 39 / 346 | 22.3 MB | 20.0 ms | 30.7 ms |
| Global, latest per Session | 17 / 127 | 5.36 MB | 5.16 ms | 6.87 ms |
| Session `session-af2953dd...`, legacy all | 14 / 144 | 8.24 MB | 10.71 ms | 12.72 ms |
| Session, latest + 0 history | 1 / 10 | 0.59 MB | 0.64 ms | 0.91 ms |
| Session, latest + 3 history | 4 / 38 | 2.16 MB | 2.53 ms | 3.04 ms |

The same synthetic 200 roots × 8 tasks in one Session took about 9.5 s under the previous per-root grouping and takes 5.9 ms for the full legacy snapshot now; with the latest-only window it takes 0.34 ms.

Installation: official `remove_bundle` then `install_bundle` returned `application: applied` with version 0.1.31 and no warnings; Host Config lists `include:mega` and the Client `conversation.view` Slot shows Chat `0`, Trajectory `10`, Mega `20` active. Immediately after installation the running Host still served its cached Typert manifest, so the first browser pass exercised the Client's older-wire fallback. After the user restarted DSH, a second read-only pass verified the live Host-side window from the page's WebSocket frames:

- Session `session-af2953dd...`: the `megaBoard/watch` request carried `sessionId` and `window: { history: 0 }`; the first frame was 451,145 bytes and the board showed one tree with `查看历史任务 (13)` — `treeCount` (14) arrived although only one tree was sent. Clicking once sent `window: { history: 3 }` and received a 1,719,572-byte frame; the board showed four trees with `(10)`. Switching 对话 → Mega sent a fresh `window: { history: 0 }` watch and returned to one tree with `(13)`. The equivalent full-session snapshot is 8.24 MB.
- Global board: the request carried `window: { latestPerSession: true }`, received a 4,179,794-byte frame, showed two Boss cards (one per unarchived Session) and no history button.
- Live connection throughout; the Console had one DSH-core `/api/changes.summary` 404 and no Mega error or warning.

The first browser pass (before the Host restart, using the Client fallback):

- Global board: 2 Boss cards for the 2 of 17 tree-owning Sessions that were not archived, in newest-first order, with no history button; live connection, zero console errors/warnings.
- Session `session-af2953dd...` (14 roots, 144 tasks): the Mega view showed only the latest tree and `查看历史任务 (13)`. Two clicks showed 4 trees with `(10)`, then 7 trees with `(7)`. Switching to 对话 and back showed one tree and `(13)` again, live throughout.
- Light and dark system themes were both checked with screenshots under `artifacts/board-window-2026-12-18/` (not committed); the post-restart pass added `session-after-host-restart.png` in the same directory.

Not verified: the user's own already-open tabs.

## Not executed

- No controlled real-model E2E signoff was performed. User-run Sessions were inspected as diagnostic evidence, not represented as an acceptance pass.
- Earlier revisions have no browser pass. The 2026-12-11 linkage revision has the read-only headless pass recorded above; it is not a pass over the user's own tabs.
- Screenshots, diagnostics and review snapshots under `artifacts/` are never committed. They were removed from the workspace on 2026-12-14; only the real-model runs under `artifacts/real-e2e/` remain.
- The latest installation was not used to start another user task; live Slot activation is not visual or model-quality proof.

## Reproducible native example

Run the actual DSH runtime scenario with a scripted model:

```bash
pnpm install
node --test --test-name-pattern="real DSH spawn" test/integration/organization.test.js
```

It verifies a real Boss→Admin→two-Worker native tree, genuine parallel model calls, structured results, artifacts, token usage and the board snapshot. The script chooses the test organization; production model output is intentionally not hardcoded.

For a real-model manual E2E after an operator explicitly chooses an isolated Profile:

1. Install and enable the bundle there.
2. Create a new root Session and select Mega before the first message.
3. Ask: “分析这个仓库的测试与文档是否一致。按实际需要拆分，收集可核验证据，交付结论和产物。”
4. Inspect the board and native parent/depth metadata. Do not assert a fixed number of Agents.
5. Verify that every necessary result has evidence, failed work remains visible, and the ordinary sidebar contains only the user-created Boss Session.

That manual scenario is an instruction for reproducibility, not a claim that it already passed.

## Current limitations and risks

- The DSH installation gate is `>=0.2.2-rc.5`, and the current implementation and runtime evidence cover DSH `0.2.2-rc.5`. Later versions, including prereleases, pass the version gate without a claim that their APIs have been verified.
- Pause/resume starts a bounded new execution using durable state; it does not snapshot model memory.
- A native parent must be live to create a child. An unavailable parent fails explicitly and requires replanning rather than blind repeated spawning.
- Native activation ownership and capacity are process-local. Multiple Host processes must not concurrently drive the same durable tree.
- Exactly-once external tool side effects cannot be guaranteed across an arbitrary crash. Progress and intent are durable, but uncertain effects require review.
- A root Session owns one active conversational objective at a time. Follow-ups belong to the active tree; after a terminal tree, a later real user message creates a fresh root. Historical objectives remain available rather than being rewritten.
- Model prose is not proof of success. The authoritative overall result is the scheduler-validated `finalResult`; LLM hallucination remains possible.
- The native sidebar rule excludes children from ordinary rendering, but their durable metadata still exists in Host/Client administrative catalogs.
