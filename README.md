# Mega for DeepSeek Harness

A native DSH plugin (**DSH >=0.2.2-rc.5**) for dynamic **Boss—Admin—Worker** organization, with a persistent scheduler and an independent real-time task board. Mega is based on the **MegaAgent** research by Wang et al. (Findings of ACL 2025), adapted to DeepSeek Harness; see [Research basis, attribution, and implementation differences](docs/research-attribution.md).

This is a DSH adaptation, not the MegaAgent authors' official implementation or a complete reproduction of the paper. The original research and official project links are preserved in the attribution document.

- Keep Standard/PTC/Minimal as the base Preset and independently enable **Mega dynamic organization** before a root Session's first message.
- Boss and Admin dynamically decide the actual child tasks; no fixed team size or fixed SOP.
- Sequential user objectives in one Mega Session receive independent preserved Boss trees once the previous objective finishes.
- Admin/Worker execute as native spawn Subagents and never render as ordinary sidebar Sessions.
- Dependency-aware parallel execution, bounded retries, cancellation, recovery, structured evidence and artifacts.
- Independent per-Boss-tree token budgets, unlimited by default, with live default and per-tree overrides in **Mega settings**.
- A per-tree live Agent ceiling (default 64) in **Mega settings**; settled tasks and the Boss never occupy a slot, and there is no global lifetime total.
- No concurrency cap: every ready task starts at once, and a start beyond DSH's native child capacity waits for a slot instead of failing.
- Worker execution leases (default 2 h) renew on a stage progress report instead of stopping the Agent.
- Per-task Admin/Worker model overrides requested through the Boss/Admin delegator, with Host validation and durable retries; role defaults remain configurable in **Mega settings**, and unset routes inherit the parent's live route.
- The board shows the model each Boss, Admin, and Worker actually used, read from the native Session log; Mega's selected route is the fallback until a real one exists.
- In a Session's Mega view the organization tree switches the conversation to the clicked Agent and marks the Agent whose conversation is open; inside an Admin's or Worker's conversation the same Boss tree stays available.
- The board header, tabs and Boss list stay docked at the top while the board scrolls, and picking a Boss task switches the organization tree and returns to the top of the board, even when that task is already selected.
- The global board keeps only the latest Boss tree of each Session; a Session's Mega view shows the latest objective and loads older ones three at a time on demand, resetting when the view is left.
- One authoritative Host state drives both model tools and the Web board.

## Documentation

- [Research basis, attribution, and implementation differences](docs/research-attribution.md)
- [Architecture and native mapping](docs/architecture.md)
- [Install, configure, use, and uninstall](docs/install.md)
- [Verification results and limitations](docs/verification.md)
- [Official API evidence](docs/api-evidence.md)
- [2026-12-01 UX and Session runtime analysis](docs/session-analysis-2026-12-01.md)

## Quick development check

```bash
pnpm install
pnpm run build
pnpm run check
pnpm test
pnpm run test:integration
```

The corrected implementation passes **186 unit tests + 46 isolated native integration tests**. Integration uses scripted models and is not represented as real-model or browser E2E. See the verification record for live installation evidence and its exact boundary.
