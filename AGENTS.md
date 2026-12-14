# AGENTS.md — mega_dsh 协作指南

本文件写给在本仓库工作的 AI Agent 和开发者：先看这里，再动代码。

只记录稳定的规则、语义与结构。版本号、测试数量、当前进度、已知缺口这类易变信息不在这里维护，以 `package.json` 和 `docs/verification.md` 为准。

## 1. 项目是什么

- `@mega-dsh/mega`：DeepSeek Harness 的原生插件，提供动态 **Boss—Admin—Worker** 组织、持久化调度器和独立实时看板。
- Mega 与 Standard / PTC / Minimal 等基础 Preset **正交**，它不是 Agent Preset，不替换 Preset 选择器。
- 受支持的 DSH 版本以 `package.json` 的 `engines.dsh` 为准（`pnpm run check` 会校验）；其余依赖同样看 `package.json`。

## 2. 红线（不可违反）

- 只使用 DSH 官方 API；**不改 DSH core**；不引入第三方能力插件；不手写 Profile 下的 `package.json` / `cordis.patch.yml`（只用 `plugin_manager`）。
- 不伪造异步、结果或运行状态；不固定团队规模或 SOP；不用 CSS 隐藏真实状态。
- 不把脚本模型的测试说成真实模型 E2E 或浏览器验证。
- 不在用户活跃 Session 里做破坏性实验；普通 Session 的行为必须保持不变。
- 模型可见的工具**不暴露 token 预算**；Host 忽略调用方传入的预算。
- Boss 必须保持可交互；内部纠偏不得显示成用户消息。
- 不向 Session 日志追加新的 event type；不 `require` 任何 Harness Client 包（如 `@deepseek-ai/dsh-client-ui-primitives`）。
- 样式只用 `--dsw-alias-*` 主题 token。
- 视觉验收只能用 DSH 的 **browser-use** 工具（Playwright MCP，工具名 `mcp__playwright-mcp__*`）在**已连接浏览器的 Session** 里完成：真正截图或读取页面之后，才可以声称验收过。
  - browser-use 只在 Session **创建或恢复时**接入；配置生效前就已存在的 Session 没有浏览器工具，需要新建 Session（或卸载后恢复）。
  - `mode: launch` 启动的是全新的无头 Chrome，没有 Web GUI 的登录 Cookie，裸开 `http://127.0.0.1:<port>` 会返回 401。要验收真实看板有三条路，按顺序试：用 `mode: attach` 接已登录的浏览器；读 `dsh web` 自己的启动 URL（见下条）；或由用户提供带令牌的 URL。**除此之外不要搜寻任何认证信息**（API key、账号 token、Cookie 等一律不碰）。
  - **允许读取 `dsh web` 的启动令牌**：`dsh web` 每次启动都会把带令牌的 URL 打到自己的 stdout，Host 的 stdout 落在 `~/.dsh/logs/web-agent.log`（每行 `dsh web: http://127.0.0.1:<port>/?token=…`，最后一次启动是文件里最后一行）。用 browser-use 打开这个 URL 就能在无头 Chrome 里验收真实 GUI，不需要用户复制粘贴。令牌只用于本机 GUI 验收：不写进仓库、文档、截图或回复，不外传。
  - 截图需要支持图像的模型路由。
  - 仍然禁止用 React/DOM 模拟、静态 HTML 或截图脚手架冒充对运行中插件的验证。

## 3. 常用命令

```bash
pnpm install                 # 依赖（仓库自带 .pnpm-store）
pnpm run build               # esbuild：src/client.js → client.js（已提交，改 UI 必须重建）
pnpm run check               # node --check 全部 src/scripts/test，并校验 engines.dsh
pnpm test                    # 单元测试
pnpm run test:integration    # 集成测试（脚本模型 + 真实 DSH 运行时）

# 文档指定的原生示例
node --test --test-name-pattern="real DSH spawn" test/integration/organization.test.js

# 真实模型 E2E：官方 dsh headless + 隔离根目录；需要 scripts/e2e/model.local.patch.yml（已 gitignore）
node scripts/e2e/run-real-e2e.js [simple|review|all]

# 读本机持久化数据（诊断用）
node scripts/inspect-mega-tree.js <bossSessionId> [rootTaskId]
node scripts/inspect-session.js <sessionId> [...]
```

## 4. 目录结构

| 路径 | 内容 |
| --- | --- |
| `src/core/` | 纯调度核心：`scheduler.js`（状态机、并发、依赖、预算、重试、取消、恢复）、`repository.js`、`errors.js`、`mock-executor.js`、`index.js`。时间与执行器可注入。 |
| `src/host/` | Host 侧：`index.js` 插件入口、`agent.js` 模型可见工具、`service.js` 快照/动作/监督/预算设置、`session-models.js` 实际模型路由观察、`subagent-executor.js` 原生 spawn、`repository.js` WAL、`remote.js`。 |
| `src/ui/` | 客户端视图：`board.js` 页面结构、`task-views.js` 组织树/看板/卡片/状态条、`details.js` 任务详情与最终交付、`settings.js` 预算设置、`mode.js` 开关与 Mega 标识、`model.js` 纯投影函数、`scroll.js` 滚动容器与回到顶部、`styles.js`、`locale.js`、`remote.js`。 |
| `src/client.js` | 客户端入口与 Slot 注册。 |
| `src/typert.js` | Host↔Client 远程契约。 |
| `client.js` | 构建产物（已提交）。 |
| `cordis.patch.yml` | Bundle 补丁（行 `mega`、`mega-agent`）与调度默认配置。 |
| `locale/*.json` | 仅插件元信息；界面文案在 `src/ui/locale.js`。 |
| `test/unit/`、`test/integration/` | 单元 / 集成测试及 helpers。 |
| `scripts/` | build、check、e2e、inspect。 |
| `docs/` | architecture、install、verification、api-evidence、session-analysis。 |

## 5. 核心语义（改代码前必须理解）

- **角色与层级**：Boss = 用户根 Session（depth 0，container，永不执行）；Admin = 原生 spawn depth 1；Worker = depth 2。
- **状态**：pending / ready / running / blocked / succeeded / failed / cancelled。`blocked` 只留给可行动的原因（如依赖失败）；依赖阻塞的后代在聚合、监督、finalize、恢复中按"已结算但失败"处理。
- **预算**：每棵 Boss 树独立，默认不限，由用户在 Mega 设置里修改；**只做准入门槛**。已完成的有效结果不会被事后改判，超支记 `budget.overrun` 并标记；超限的树不再准入新执行。Host 侧另有固定的执行预留，数值看 `src/host/service.js`。
- **懒创建**：只有真实的委派或结算才创建 Boss 任务树；普通回答不建树、不发内部纠偏。
- **结算**：`mega_finalize` 返回精简结果（taskId/status/summary/error）；只有当本 Turn 已经出现"可见回答"时才 `concludeTurn()`——回答指纯文字消息，或同时带着文字且只调用 `mega_finalize` 的那条消息；带着工具调用的开场白不算回答，turn 必须继续到 Boss 写出最终回答。树已结束但 Boss 沉默结束 turn 时，`turn-stopping` 提示一次。
- **Admin 交卷时机**：DSH 在 `structured_output` 记录的那一刻就结束这次 run 并拒绝之后的一切工具，所以 Admin 只要还有直接子任务不是 succeeded，Host 就以普通工具错误拒绝它的 `structured_output`（不消耗尝试次数）；全部子任务成功后、run 尚未封口时，`turn-stopping` 提示它提交最终结果。子任务失败时提示它用 `mega_retry`（剩余次数内）或补派恢复。父任务"有后代失败即 `descendant_failed`"的规则不变。
- **重试与报告语义**：重试提示带上一次被拒的原因（错误码、`unresolved` 原文、最后一条消息），否则新 Agent 会原样重犯。`unresolved` 只表示"该做没做"，非空即 `execution_incomplete`；"受约束没跑 / 超出范围 / 来源不可达"属于 `caveats`，发现的工程缺陷属于 `findings`。
- **顺序目标、一目标一棵树**：活跃树的后续追问仍属于当前目标；旧树终态后，新的真实用户消息创建独立 Boss 根。旧树结果不改写，委派/结算/依赖/预算按根 ID 隔离。
- **调用者身份**：以精确的 `ToolRunContext.agent` 为准。
- **看板模型行**：显示原生 Session 日志证明的实际路由（最新 `request/context`，思考等级取同一路由的 `request/header`）；实时 Session 直接折叠，冷 Session 经 `ctx.sessionQuery.inspectSession` 只读一次并缓存，读不到时回退到 Mega 选定路由，再没有就显示继承父级。实际路由与选定路由的 provider/model 不一致才算警告，思考等级不同不算。模型可见的 `mega_status` 不带实际路由。
- **看板快照**：`snapshot` / `watch` 带可选 `sessionId` 作用域，Session 视图只取本会话的树与绑定；发布按作用域分别构建并合并（调度事件 80 ms，路由/冷读 500 ms），不把全量任务历史推给每个看板。作用域参数始终是 Boss 根 Session：子 Agent 的会话先按 DSH 自身血缘（`ctx.sessions.subagentAddress`）解析出根再读取，成员关系再以权威任务校验，解析不到就显示空状态，不借用别的树。**改了 `src/typert.js` 必须重启 DSH Host**：typert-loader 按包缓存 manifest，重装 bundle 只重载插件代码与 Config，不重新注册描述符；期间旧 Host 会拒绝新 action、忽略新快照字段，Client 遇到参数不匹配会退回无作用域调用。
- **调度上限与超时**：层级、直接子任务数、单树存活 Agent 数、尝试次数、超时的默认值都在 `cordis.patch.yml`。要点：没有并发上限，所有就绪任务立即启动，父任务永远先于自己的子任务；DSH 原生的每根 Session 活跃 subagent 名额满了、或父任务还没起来时就排队等待（看板显示"等待启动"），不判失败；Worker 的 `taskTimeoutMs` 是租约，到期不停止，Agent 用 `mega_report` 回报阶段性进展即续期，宽限期 `renewalGraceMs` 内没有回报才记 `execution_timeout`；Admin 协调默认没有总时限（Boss 显式给了 `timeoutMs` 才有），Admin 在子任务屏障里等待时收不到自己的到期通知，屏障会为这条通知放行一次，让它自己续期；单树 Agent 上限只数未结束的 Admin/Worker（Boss 容器与已结算任务不占名额），没有全局累计总数，可在 Mega 设置里调整。

## 6. UI 结构约定（改动时保持）

页面自上而下：

1. **单行头部**：标题与副标题在左；连接状态、快照版本、刷新在右。
2. **任务树卡片**：标题（最多两行）+ 状态；创建/更新时间；指标带（任务、失败、阻塞、已用、上限、来源，数字带千分位）；**只显示当前真正可用的操作**，已结束的树显示"任务树已结束"。
3. **Agent 组织树**：默认精简的自上而下架构图，可切换到详细缩进列表。
4. **七状态看板**：标题右侧是七状态概览条；下方只为非空状态渲染分组卡片。
5. **任务详情 / 最终交付**：左栏内容（完成条件、结果、错误、进度报告、产物），右栏操作、预算、依赖；诊断类信息默认折叠。

其它约定：

- Session 视图在单目标时不显示冗余 Boss 列表；多目标时提供历史树选择器，默认显示最新活动目标。全局看板保留。
- 头部、通知、主标签与 Boss 列表是一整块停靠在滚动容器顶部的区域：全局看板由 `.mega-board` 自己滚动，Session 视图由 DSH 的视图区滚动，所以 Session 看板不能是滚动容器（sticky 会钉在永不滚动的盒子里）。其中 Boss 列表高度上限 `min(24vh, 260px)`，超出时列表自己滚动。点击 Boss 任务切换组织树并回到最上面，同一任务也回顶；被滚入视图的面板用 `--mega-dock-height` 停在停靠区域下方，不被遮住。
- Session 看板的组织树是对话切换器：点击节点选中任务并用 `ctx.uiWorkspace.openSession` 打开该 Agent 的对话（Boss 节点用根 Session，子节点用原生子 Agent 的直接父地址），没有原生子 Agent 的任务只选中；当前对话对应的节点带"当前对话"标记，对话切换时选中跟随。全局看板的节点只选中。
- 组织树（精简图与详细列表）、状态卡片和任务详情头部都带同一个模型标签；完整路由只在提示与详情里。
- Mega 标识是输入框工具行里的胶囊，注册在 `conversation.input.left`（权限控件右侧）；Session 视图注册在 `conversation.view`（id `mega`）；全局入口是 `main` + `sidebar.panellist`。
- 长文本（进度、报告摘要、结果数据）默认截断为摘要或折叠，全文在详情里。
- 进度文字用中性色；黄色只用于真正的警告（阻塞、预算、循环引用、父任务缺失）。
- 状态标签、状态圆点、角色徽标是全看板共用的一套词汇。

## 7. 改动流程

1. 先读 `docs/architecture.md` 和相关源码，确认语义后再改。
2. 改核心 → 补单元测试（确定性、注入计时器）；改 Host / 客户端契约 → 补集成测试。
3. 改 UI → 运行 `pnpm run build`，并把 `client.js` 一起提交。
4. `pnpm run check`、`pnpm test`、`pnpm run test:integration` 全部通过。
5. 同步更新 `docs/verification.md` 与 `README.md` 中受影响的说明。
6. 升 `package.json` 版本 → `plugin_manager` 先 `remove_bundle` 再 `install_bundle`（目标用绝对路径）→ 确认 `application: applied` → 提示用户刷新页面。
7. 不 push，除非用户明确要求。

## 8. 测试约定

- 单元测试必须确定性，不睡真实时间。
- 集成测试使用脚本化的 `OrganizationAdapter`，验证的是原生 DSH 运行时行为，**不代表**模型规划质量或浏览器效果。
- 视图结构测试使用 `test/unit/helpers/view-harness.js`（元素树，不是 DOM，只证明结构）。
- 真实模型 E2E 只能用官方 `dsh headless` 和隔离根目录，证据放在 `artifacts/real-e2e/`（已 gitignore）；不得写入用户活跃 Profile 的 Session。

## 9. 安装与验证

- 安装：`plugin_manager` 的 `install_bundle`，目标为项目绝对路径；卸载 `remove_bundle`；只禁用用 `set_bundle`。
- 判断是否生效：看返回的 `application` 与 `warnings`，再用 `cordis_inspect_query` 查 Host Config 和 Client Slots。Slot 激活只是注册证据，不是视觉证明。
- 客户端改动后需要刷新页面（未运行 `dev:web` 时 HMR 不会自动重载）；不要另起 Web 服务器。
- **用户已经打开的标签页不会自动换代码**：改过 `src/typert.js` 或重建 `client.js` 之后，旧页面仍在跑旧 bundle，Host 会一直拒绝它的调用，看板停在"实时快照连接错误"（或退回无作用域调用），只有刷新页面才会加载新 bundle。验收要在用户刷新后的页面上确认，并明确提醒用户刷新；只在全新的无头页面里验证，不等于覆盖了用户的标签页。
- 视觉验收：在连接了 browser-use 的 Session 里，用 `mcp__playwright-mcp__*` 打开真实 GUI 页面截图检查（浅色、深色主题各一次），把结论写进 `docs/verification.md`；没有截图就不写"已验收"。证据图放 `artifacts/`（不提交）。
- GUI 验收流程：`browser_navigate` 打开 `~/.dsh/logs/web-agent.log` 里最后一行的 `dsh web:` URL → 页面出现后先看 `browser_console_messages` 有没有报错 → 逐个视图截图（全局看板、Session 的 Mega 页）→ 需要计时就用 `browser_run_code_unsafe` 在页面里轮询 DOM → 结束前 `browser_close`。测完把"测了什么、看到什么、耗时多少"写进 `docs/verification.md`；只读页面和截图，不点会改数据的操作（取消任务、改设置），除非用户要求。

## 10. Git

- 分支 `main`，远程 `origin`（`git@github.com:feida-zoo/mega_dsh.git`）。
- 提交信息用 Conventional Commits（`feat` / `fix` / `refactor` / `docs` / `test`）。
- `artifacts/` 与 `.playwright-mcp/` 不提交。
