# Verification record

## Final local results

The final local commands are run without installing or triggering Mega in the user's current Web Profile.

| Command | Result | Meaning |
| --- | --- | --- |
| `pnpm test` | **90 passed, 0 failed** | Deterministic scheduler, per-tree hot budgets, native parent replacement, result-semantics, Session filtering, archive recovery, UI pure-function and view-structure unit tests |
| `pnpm run test:integration` | **30 passed, 0 failed** | Real Cordis/AgentLoop/Session/Subagent/Remote runtime with scripted models, including nonblocking Boss interactivity, persisted budget settings, cross-fiber injection, native Admin replacement, supervision presentation and per-role model defaults |
| `pnpm run build` | Browser bundle generated successfully | `client.js` is rebuilt from `src/client.js` and UI modules |
| `pnpm run check` | Syntax and target-version checks passed | Host, Client source, scripts and tests |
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
24. Finished Sessions: a terminal Boss tree refuses further delegation with `session_objective_finished` and creates no task.
25. Role defaults: configured Admin and Worker routes reach the real child model calls through `request.agentOptions`, while the Boss keeps its own Session route.
26. Boss default: the first Boss model call of a Mega Session without a recorded selection already uses the default, and unset children inherit it.
27. Explicit selection: a `model/selection` recorded in the Session before the first message is never overwritten by the Boss default.
28. Started Session: a later Boss default does not re-route a Mega Session that already began, and records no selection.
29. Role settings: an unknown provider, an unadvertised model, an unsupported effort, an unknown role and a malformed selection are all rejected without changing state; a valid update replays idempotently and survives restart.
30. Role payloads: `set_role_model` (with a selection and with `null`) and `megaBoard/models()` pass both the strict Host Typert boundary and the official Client `$mount` path.

The integration model is **scripted**, not an actual model provider. It verifies native DSH runtime behavior, not model planning quality. The test carrier is not presented as browser proof.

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

## Not executed

- No controlled real-model E2E signoff was performed. User-run Sessions were inspected as diagnostic evidence, not represented as an acceptance pass.
- No final browser visual/interaction pass was completed. The direct unauthenticated GUI URL returned HTTP 401, and no browser automation dependency was available.
- No genuine board screenshot or recording is supplied.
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

- Only DSH `0.2.2-rc.1` is supported by this implementation and evidence.
- Pause/resume starts a bounded new execution using durable state; it does not snapshot model memory.
- A native parent must be live to create a child. An unavailable parent fails explicitly and requires replanning rather than blind repeated spawning.
- Native activation ownership and capacity are process-local. Multiple Host processes must not concurrently drive the same durable tree.
- Exactly-once external tool side effects cannot be guaranteed across an arbitrary crash. Progress and intent are durable, but uncertain effects require review.
- A root Session currently owns one active root objective. Append work before finalization; start a new user-created Boss Session for a new finalized objective.
- Model prose is not proof of success. The authoritative overall result is the scheduler-validated `finalResult`; LLM hallucination remains possible.
- The native sidebar rule excludes children from ordinary rendering, but their durable metadata still exists in Host/Client administrative catalogs.
