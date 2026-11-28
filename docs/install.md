# Install, configure, use, and uninstall

## Requirements

- DSH **0.2.2-rc.1** exactly; other versions are not claimed compatible.
- Node `>=24.9.0` and pnpm 11 for development.
- A configured model route supplied by DSH. Mega does not store API keys.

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

The operation installs `@mega-dsh/mega`, selects the Bundle, and reports whether activation was applied. A failure or `restart-required` result is not a successful installation. After Client changes, rebuild with `pnpm run build`; if the running Host has not picked up the new patch or Preset roster, restart DSH and refresh the existing GUI page. Do not start a replacement Web server.

To disable without removing the package, use official `set_bundle` with target `@mega-dsh/mega` and `enabled: false`.

## Choose Mega

1. Manually create an ordinary root Session.
2. In the New Session Hero, open the existing **Agent Preset** control and choose **Mega** before sending the first message.
3. Send the objective. The first pre-step binds this Session as Boss and creates only the root task container.
4. The Boss decides whether the objective needs Admins. Each Admin decides whether it needs Workers.

Selecting Standard or another Preset preserves ordinary DSH behavior. An already-started ordinary Session is not automatically converted. To use Mega for such a conversation, manually create a new root Session and choose Mega first.

## Open and use the board

After the Client plugin activates, use the global **Mega 看板 / Mega board** entry in the left panel navigation. It opens the independent `mega` main panel.

The board provides:

- multiple Boss/root task trees;
- dynamic organization and seven status columns;
- dependencies, assignee, progress, attempts and token budget;
- objective, input, completion conditions, results, artifacts, errors, progress reports, executions and events;
- pause/resume/cancel, bounded retry/replacement and reassignment;
- root Admin append while the root is still active;
- final result and artifact entries.

There is intentionally no action to open an Admin/Worker as an ordinary sidebar Session.

## Configuration

Defaults in `cordis.patch.yml`:

| Field | Default | Meaning |
| --- | --- | --- |
| `maxDepth` | 2 | Boss 0 → Admin 1 → Worker 2 |
| `maxChildren` | 16 | Direct children per task |
| `maxAgents` | 64 | Global persisted non-cancelled task/Agent ceiling |
| `maxConcurrent` | 4 | Global concurrent native executions |
| `maxAttempts` | 3 | Total attempts per task, including the first |
| `taskTimeoutMs` | 120000 | Default execution deadline |
| `tokenBudget` | 500000 | Global token budget |
| `allowNestedAdmins` | false | Reserved deeper-Admin extension; disabled by default |

Change these through the plugin's normal Config editor or an explicit user-owned patch. Changes are global to the Profile. Lowering a limit does not fabricate completion of existing work.

## Uninstall

Use official `remove_bundle` with target `@mega-dsh/mega`:

```json
{ "action": "remove_bundle", "target": "@mega-dsh/mega" }
```

Unloading pauses Mega-owned work and disposes owned native Activations. Ordinary Session logs and Mega's durable domain are retained for diagnosis; uninstall is not a destructive data purge. Reinstalling restores the persisted board without claiming old native work is still running.
