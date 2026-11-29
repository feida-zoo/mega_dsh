# Mega for DeepSeek Harness

A native DSH **0.2.2-rc.1** plugin for dynamic **Boss—Admin—Worker** organization, with a persistent scheduler and an independent real-time task board.

- Choose **Mega** in the existing Agent Preset selector before a root Session's first message.
- Boss and Admin dynamically decide the actual child tasks; no fixed team size or fixed SOP.
- Admin/Worker execute as native spawn Subagents and never render as ordinary sidebar Sessions.
- Dependency-aware parallel execution, bounded retries, token budgets, cancellation, recovery, structured evidence and artifacts.
- One authoritative Host state drives both model tools and the Web board.

## Documentation

- [Architecture and native mapping](docs/architecture.md)
- [Install, configure, use, and uninstall](docs/install.md)
- [Verification results and limitations](docs/verification.md)
- [Official API evidence](docs/api-evidence.md)

## Quick development check

```bash
pnpm install
pnpm run build
pnpm run check
pnpm test
pnpm run test:integration
```

The final local test result is **39 unit tests + 9 isolated native integration tests passing**. Integration uses scripted models and is not represented as real-model or browser E2E. A subsequent user-requested installation applied successfully, with active Host/Preset rows and live Mega Slots; no real-model task has been triggered. See the verification record for the exact boundary.
