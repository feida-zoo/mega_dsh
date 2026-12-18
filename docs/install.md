# Install, configure, use, and uninstall

## Requirements

- DSH `>=0.2.2-rc.5`. This is a minimum-version installation gate; DSH's compatibility evaluator also accepts later prereleases.
- Node `>=24.9.0` and pnpm 11 for development.
- A configured model route supplied by DSH. Mega does not store API keys.

The current verification evidence covers DSH `0.2.2-rc.5`. A later version satisfying the range is allowed to install, but is not thereby claimed to be runtime-compatible; breaking DSH API changes may still require a plugin update.

Official `plugin_manager` operations change every Session in the selected Profile and require danger-full-access or an approved operation. Bundle installation invokes pnpm through the official installer; pnpm is not only a development-time tool.

## Development setup

From the project directory:

```bash
pnpm install
pnpm run build
pnpm run check
pnpm test
pnpm run test:integration
```

The project pins its own pnpm store under `.pnpm-store/`. Dependency lifecycle scripts for esbuild and koffi are explicitly disallowed; the tests use the shipped native optional packages.

## Install the bundle

Use DSH's official Bundle installation path (`plugin_manager`, action `install_bundle`) with the absolute project directory:

```json
{
  "action": "install_bundle",
  "target": "/absolute/path/to/mega_dsh",
  "enabled": true
}
```

The operation installs `@mega-dsh/mega`, selects the Bundle, and reports whether activation was applied. A failure or `restart-required` result is not a successful installation. After Client changes, rebuild with `pnpm run build`; if the running Host has not picked up the new patch or execution-mode switch, restart DSH and refresh the existing GUI page. Do not start a replacement Web server.

To disable without removing the package, use official `set_bundle` with target `@mega-dsh/mega` and `enabled: false`.

## Choose Mega

1. Manually create an ordinary root Session.
2. Keep the existing **Agent Preset** as Standard, PTC, Minimal, or another base composition; Mega does not replace it.
3. Before sending the first message, enable the separate **Mega 动态组织 / Mega dynamic organization** switch in the New Session options.
4. Send the objective. The first pre-step locks the independent execution-mode binding. The Boss container is created lazily only when a real Mega delegation or finalization occurs; a plain reply creates no empty task tree.
5. The Boss decides whether the objective needs Admins. Each Admin decides whether it needs Workers.

Leaving the switch off preserves ordinary DSH behavior with the selected base Preset. An already-started ordinary Session cannot be converted. To use Mega for a new objective, manually create a new root Session and enable Mega before its first message.

## Open the board and Mega settings

After the Client plugin activates, use the global **Mega 设置 / Mega settings** entry in the left panel navigation. It opens **设置 / Settings** by default, with **看板 / Board** as the second tab. Settings contains the per-role default models, the default tree budget and per-tree overrides; Board contains the task board. The global selected-tree `↗` action opens the corresponding Boss Session's Conversation.

The global board reads DSH's native `archivedSessionIds` and omits archived Boss trees by default. Unarchiving restores the same durable task tree; archiving never deletes Mega execution history.

Each Session also has a **Mega** view after Trajectory. It shows only the objective trees that contain the shown Session, starting with the latest objective; a **查看历史任务 / View history (x)** button reveals the three newest older objectives per click and the expansion resets when the view is left or the conversation changes. Inside an Admin's or Worker's conversation it shows the tree that owns that Agent, with that Agent's node marked as the current conversation. The global board shows only the latest Boss tree of every Session and has no history control; use that Session's Mega view for its older objectives. Under the accepted fallback, ordinary Sessions show an empty/off state; a compact Mega pill appears in the composer tool row, right after the permission control, only when the authoritative executionMode binding is Mega.

In a Session's Mega view, clicking an organization node switches the main conversation to that Agent: the Boss node returns to the Boss Session, an Admin or Worker node opens that Agent's own conversation, and a task without a native child only selects. The node whose conversation is open carries a **当前对话 / Current chat** mark. The global board has no conversation to switch, so its nodes only select.

The board header, the 设置 / 看板 tabs and the Boss list stay docked at the top while the board scrolls, so they are reachable from the bottom of a long execution log. Picking a Boss task switches the organization tree and returns to the top of the board, including when that task is already selected. A docked Boss list with many tasks scrolls inside its own capped height.

Budgets are independent per Boss tree and unlimited by default. In **设置**, leave the default empty for unlimited, set a positive token limit, or override one tree. Per-tree controls distinguish inherited default, custom limit, and explicit unlimited. Saves persist and take effect without restarting DSH; running model calls are not forcibly interrupted. Increasing a limit does not silently retry failed tasks.

Role default models are configured in the same **设置** tab, one row per role (Boss, Admin, Worker). Each row either inherits or names a provider, a model and optionally a thinking level (reasoning effort) from the live DSH catalog. An unset Admin or Worker inherits its parent's live route through native spawn. The Boss default is a true default: it applies only before a Mega Session's first turn and only while that Session has never recorded a model selection, so an explicit choice in the Session always wins and a started Session is never re-routed. A route the exact model does not advertise, or a thinking level it does not support, is rejected when saving instead of failing at the next spawn. Changes apply to roles created afterwards; the task details show the role model each child was started with.

### Ask the Boss for a specific Admin model

You can include a child model in the initial objective instead of changing the global role default. Give the Boss the exact registered provider ID and advertised model ID, plus an optional supported thinking level:

```text
请创建一个专门负责安全审计的 Admin。
这个 Admin 使用 provider=`your-provider`、model=`your-model`，思考等级使用 `high`。
让它只读检查认证与授权问题，并为每个结论提供文件位置和证据。
```

Replace the placeholders with a route available in this DSH Profile. The Boss should translate that request into this structured field on `mega_delegate`:

```json
{
  "objective": "只读审计认证与授权问题",
  "completionCriteria": ["每个结论都有文件位置和证据"],
  "model": { "provider": "your-provider", "model": "your-model", "reasoningEffort": "high" }
}
```

The Host validates the route before creating the Boss or child task, persists it for retries and restart recovery, and passes it to native spawn as `agentOptions`. A model name written only in task prose has no routing effect. Provider/model nicknames are not automatically resolved, and an unknown route or unsupported effort is rejected. The same field works when an Admin creates Workers, so sibling Admins or Workers can use different models.

Routing precedence is **task override → role default → parent inheritance**. This changes only the selected child, not the existing Boss or the global role defaults. Because a configured role default outranks inheritance, a Worker created by an Admin that was started with a task override uses the Worker role default unless that Admin passes its own task override for the Worker.

Every Boss, Admin, and Worker row in the board shows the model that agent actually used. The value is read from that agent's own native Session log, so it stays correct after a restart and after a model change inside the Session. Until an agent has made a model call, the tag shows the route Mega selected for it, and a child with no selected route shows that it inherits its parent. A real route that differs from the selected one is highlighted. The full `provider/model · effort` route is in the tag tooltip and in the task details. The Boss line is its own Session's latest route, so every tree of one Session shows the same Boss model, including an older tree.

Budgets gate admission. A completed task whose spend crossed the limit keeps its verified result and is flagged as over budget, and that tree admits no further work until the limit is raised. Agents cannot set per-task token budgets, because a guessed limit used to fail otherwise successful executions.

A Mega Session owns one active conversational objective at a time. While its tree is active, follow-up questions and corrections remain attached to that tree. After the tree reaches a terminal status, a genuinely new user message automatically creates a fresh Boss tree and can create new Admins/Workers; no new Session is required. Historical roots, final results and execution records are preserved rather than rewritten. The Session view defaults to the latest objective and reveals older objectives three at a time through **查看历史任务 / View history (x)**.

Budget limits are scoped by root task ID, so each sequential objective has independent usage and overrides. Older Remote callers that provide only `sessionId` continue to target the original `boss:<session>` tree; new callers use `treeId` to select a specific objective.

The global header has no routine “start scheduler” button. **恢复调度 / Resume interrupted work** appears only when startup found interrupted executions. Successfully starting the recovery scan clears that one-shot prompt; paused tasks continue through their ordinary Resume action.

The board provides:

- multiple Boss/root task trees;
- dynamic organization and seven status columns;
- dependencies, assignee, progress, attempts and token budget;
- objective, input, completion conditions, results, artifacts, errors, progress reports, executions and events;
- pause/resume/cancel, bounded retry/replacement and reassignment;
- root Admin append while the root is still active;
- final result and artifact entries.

There is intentionally no action to open an Admin/Worker as an ordinary sidebar Session. The Session organization tree opens a child only as its addressed subagent conversation.

## Configuration

Defaults in `cordis.patch.yml`:

| Field | Default | Meaning |
| --- | --- | --- |
| `maxDepth` | 2 | Boss 0 → Admin 1 → Worker 2 |
| `maxChildren` | 16 | Direct children per task |
| `maxTreeAgents` | 64 | Live Agents one Boss tree may hold at once (unsettled Admins and Workers); the Boss container and settled tasks never count. Editable in Mega settings |
| `maxAttempts` | 3 | Total attempts per task, including the first |
| `taskTimeoutMs` | 7200000 | Worker execution lease (2 h). Reaching it does not stop the execution: the Agent is asked for a stage report, and that report renews the lease for another full period. Admin coordination has no total deadline by default |
| `renewalGraceMs` | 1800000 | How long a reached lease waits for the stage report before the execution is stopped as `execution_timeout` |
| `allowNestedAdmins` | false | Reserved deeper-Admin extension; disabled by default |

Change these through the plugin's normal Config editor or an explicit user-owned patch. Changes are global to the Profile. Lowering a limit does not fabricate completion of existing work.

`maxTreeAgents` is also a **Mega settings** field: the saved value overrides the configured default, applies to the next delegation without restarting DSH, and never interrupts running executions. There is no global Agent total; the former `maxAgents` key counted every persisted non-cancelled task and is removed.

Mega has no concurrency cap: every ready task starts immediately, parents before their own children, in priority order. The only capacity is DSH's own `subagent.maxActiveSubagents` (default 8 live native children per root Session). A start beyond it waits for a slot — the board shows **等待启动** — and never fails the task. The former `maxConcurrent` key is removed.

## After changing the Host↔Client contract

DSH's `typert-loader` imports a package's `src/typert.js` once per Host process and keeps it. Reinstalling the bundle reloads the plugin code and its Config schema, but **not** the Typert descriptor. After any change to `src/typert.js` (new method, new parameter, new action type, new snapshot field), restart the DSH Host and refresh the page. Until then the running Host answers with its old descriptor: new actions are rejected, new snapshot fields are absent, and a Client that sends a new argument gets `args fields do not match the descriptor`. The board falls back to the unscoped calls in that case, so it stays usable.

## Uninstall

Use official `remove_bundle` with target `@mega-dsh/mega`:

```json
{ "action": "remove_bundle", "target": "@mega-dsh/mega" }
```

Unloading pauses Mega-owned work and disposes owned native Activations. Ordinary Session logs and Mega's durable domain are retained for diagnosis; uninstall is not a destructive data purge. Reinstalling restores the persisted board without claiming old native work is still running.
