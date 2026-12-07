# Research basis, attribution, and scope

## Primary research reference

Mega for DeepSeek Harness is based on the MegaAgent research by Qian Wang, Tianyu Wang, Zhenheng Tang, Qinbin Li, Nuo Chen, Jingsheng Liang, and Bingsheng He.

The canonical publication is:

> Qian Wang, Tianyu Wang, Zhenheng Tang, Qinbin Li, Nuo Chen, Jingsheng Liang, and Bingsheng He. 2025. **MegaAgent: A Large-Scale Autonomous LLM-based Multi-Agent System Without Predefined SOPs.** In *Findings of the Association for Computational Linguistics: ACL 2025*, pages 4998–5036, Vienna, Austria. Association for Computational Linguistics. DOI: [10.18653/v1/2025.findings-acl.259](https://doi.org/10.18653/v1/2025.findings-acl.259).

Research materials:

- [ACL Anthology publication](https://aclanthology.org/2025.findings-acl.259/)
- [arXiv:2408.09955](https://arxiv.org/abs/2408.09955)
- [Authors' official MegaAgent repository](https://github.com/Xtra-Computing/MegaAgent)

This repository is a DeepSeek Harness adaptation of the published research. It is not the authors' official MegaAgent implementation, and no affiliation with or endorsement by the authors is implied.

## Research concepts adapted here

| MegaAgent research | Mega for DeepSeek Harness |
| --- | --- |
| Dynamic task decomposition without predefined SOPs | Boss and Admin decide whether child tasks are needed through `mega_delegate`; there is no fixed team size or task-specific SOP. |
| Boss-level decomposition into Admin-led groups | The user's root Session is the Boss and dynamically creates native Admin Subagents. |
| Admin recruitment of additional agents for complex subtasks | An Admin dynamically creates native Worker Subagents for bounded tasks. |
| Parallel execution of independent agent groups | The persistent scheduler admits independent ready tasks concurrently while respecting dependencies and configured limits. |
| Agent-, group-, and system-level monitoring | Completion criteria, structured evidence, Admin aggregation, bounded retries, and Boss final verification preserve hierarchical oversight. |

## Intentional differences and implementation boundaries

This is not a complete reproduction of the paper or its reference implementation.

- **Bounded rather than recursive hierarchy:** the paper permits recruited agents to recruit further agents and become admins themselves. This implementation currently fixes the organization at Boss depth 0, Admin depth 1, and Worker depth 2 (`maxDepth: 2`, `allowNestedAdmins: false`). Workers cannot delegate.
- **Native DSH execution:** Admin and Worker roles use DSH `spawn` Activations with fresh task context and inherited base Presets rather than the paper's Python runtime.
- **Persistent scheduling:** the durable seven-state task model, dependency DAG, idempotent commands, write-ahead journal, cancellation, recovery, and per-tree token budgets are DSH-specific engineering in this repository.
- **Different communication and storage mechanisms:** native Subagent delivery and event-driven aggregation do not reproduce the paper's complete producer-consumer message queues, intra/inter-group chat, vector-database memory, or Git-based file-management design.
- **Configured scale is different:** this plugin has explicit depth, child-count, total-Agent, concurrency, and attempt limits. Its tests do not reproduce the paper's large-scale experiments.
- **No experimental equivalence claim:** unit, integration, and real-model checks verify this implementation only. They do not reproduce the paper's benchmarks or validate its reported performance and scalability results.

## Licensing and attribution scope

The [ACL Anthology](https://aclanthology.org/2025.findings-acl.259/) and [arXiv](https://arxiv.org/abs/2408.09955v3) pages identify the **paper** as licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). The author attribution, publication reference, and source links above preserve that research lineage.

The paper's license must not be assumed to license the authors' implementation code. On **2026-12-07**, the official repository's GitHub metadata reported no detected license (`license: null`), and its root file listing contained no `LICENSE` file. Any future reuse of that repository's source code or other assets requires a separate license/permission review and all applicable notices; the CC BY 4.0 marking on the paper is not a substitute for that review.

Copyright and other intellectual-property rights in the MegaAgent paper, official implementation, and associated materials remain with their respective holders.
