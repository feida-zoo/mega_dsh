# Mega architecture

## Scope and version

Mega targets DSH **0.2.2-rc.1**. It is a persistent Host + Web Client bundle, not a DSH fork. No DSH core file is changed. The exact public API evidence is recorded in [api-evidence.md](api-evidence.md).

## Native mapping

| Role | Execution entity | How it is created | Context |
| --- | --- | --- | --- |
| Boss | The user's ordinary root Session and its existing root Agent | User creates a root Session, chooses the **Mega** Agent Preset before the first turn, then sends the objective | Original root conversation; finalization requires scheduler validation |
| Admin | Native continuable `spawn` Subagent at absolute depth 1 | Boss's `mega_delegate` → scheduler → `subagents.startActivation()` | Fresh Session and self-contained task prompt; no parent transcript |
| Worker | Native continuable `spawn` Subagent at absolute depth 2 | Admin's `mega_delegate` → same scheduler → `startActivation()` with the live Admin as parent | Only the bounded task and already-satisfied dependency results |

There is one public **Mega** Preset. Native spawn inherits the exact Preset revision, so internal Admin/Worker Presets do not appear in the New Session menu. Tool availability uses native origin/depth, and the Host service repeats authorization checks during execution.

The generic native `subagent`, `subagent_fork`, `workflow`, session-call, and Agent Team tools are deliberately not included in Mega. They cannot bypass the scheduler.

## First-turn binding

1. The bundle declares the Mega Preset; DSH's existing New Session Agent Preset selector displays it.
2. DSH rejects Preset changes after an open/completed turn with `agent-preset/locked` and records `agent-preset/selected` in the Session log.
3. Mega's awaited `agent/pre-step` listener checks the committed Preset. For a Mega root it adopts a non-executing Boss container before `next()`; it does not rewrite the prompt.
4. A non-Mega root directly calls `next()`. No task record, child Agent, or additional model request is created.
5. A post-commit Session listener provides an idempotent recovery path. No child is created at Session creation time.

The root Boss container never enters the native executor. This prevents accidentally starting a second Boss under the same user Session.

## Dynamic scheduling

The Host service owns one scheduler across all trees:

- `mega_delegate` supplies model-decided task goals, optional plan-local keys, sibling dependencies, completion criteria, deadlines and token reservations. The number of tasks is not fixed.
- Every child gets a stable task ID and a pre-reserved native child ID. Reserving before publication prevents tool-availability races.
- The scheduler maintains `pending`, `ready`, `running`, `blocked`, `succeeded`, `failed`, and `cancelled`, with parent/child relations, dependency DAG, retries, execution history, artifacts and event history.
- Independent ready tasks enter the executor concurrently up to `maxConcurrent`; dependencies must succeed first.
- Depth, direct children, total Agents, attempts, reservations and consumed tokens are bounded.
- A parent Agent is always the exact live calling Agent from `ToolRunContext.agent`; a caller-supplied ID cannot substitute for it.

## Reporting and final delivery

1. `mega_report` stores a self-contained report, evidence and artifact previews through `recordProgress`. It deliberately does **not** mark the task successful.
2. The child calls native `structured_output`; DSH validates the output schema.
3. The native Activation settles after execution and descendant cleanup. Only then does the executor call `submitResult` with the validated result and real Session usage.
4. Admin results return through native parent delivery. The same process applies to Boss.
5. `mega_finalize` requires `verified: true`, checks every descendant and preserves per-task results, failures and artifact entries. Failed or unfinished descendants cannot become overall success.

`agent/turn-stopping` supplies bounded corrective steering. In particular, an Admin retry may have a native ownership gap between an old Worker settling and its replacement publishing. Mega holds that exact turn until the persisted retry boundary and steers once, rather than spinning or pretending the old Worker is alive.

## Cancellation, pause, and recovery

- After publication, cancellation uses native Activation disposal, not the creation-only signal. Recursive task cancellation is combined with native descendant cleanup.
- Board cancellation/pause waits for native Activation settlement before returning, so task state and native activity converge before the next snapshot.
- Pause/resume is a new bounded execution with persisted progress, not a process memory checkpoint.
- A write-ahead batch journal covers dynamic expansion because native KV has no multi-record transaction. Intent records are reconciled before scheduling resumes after restart.
- Running work found after restart is marked interrupted. Native Activations are process-local and are never shown as still running without a live handle.
- Accepted-but-unlogged native input and unknown external side effects are not assumed replayable. They require explicit review/retry rather than blind exactly-once claims.

## Board consistency

The Web Client mounts the explicit Typert Remote contribution. Host methods are:

- `megaBoard.snapshot()` — authoritative point-in-time read;
- `megaBoard.action()` — validated, idempotent scheduler command;
- `megaBoard.watch()` — cancellable snapshot stream with an initial frame.

The board does not mutate task records locally. Tree selection and expanded details are presentation-only state. All pause/resume/cancel/retry/reassign/add operations go through the same Host scheduler as model tools.

## Sidebar visibility

Native child creation writes `origin: 'subagent'` before Session publication. DSH's Workspace browser excludes that origin from ordinary-sidebar rendering. Mega does not assign the origin itself, apply CSS hiding, or rewrite a display field.

A child remains a durable Session with Host catalog metadata and an internal Client list entry. The guarantee is **never rendered as an ordinary sidebar Session**, not absence from persistence or all administrative APIs. The board exposes execution details without a “jump to child Session” action.
