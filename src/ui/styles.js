export const styles = String.raw`
.mega-board {
  box-sizing: border-box;
  --mega-gutter: clamp(16px, 2.5vw, 32px);
  --mega-top-gap: 20px;
  --mega-dock-gap: 16px;
  height: 100%;
  min-height: 0;
  overflow: auto;
  /* No top padding: a sticky box docks at the scroller's content box, so a
     padded board would leave a strip above the docked Boss list. The header
     carries the top gap instead. */
  padding: 0 var(--mega-gutter) 40px;
  isolation: isolate;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-family: var(--dsw-font-family);
  font-size: 14px;
  line-height: 1.5;
}
/* DSH's own view area scrolls a Session's Mega view, so the board must not
   become a scrollport of its own: the docked Boss list would then be pinned
   to a box that never scrolls. */
.mega-board[data-mega-session] { overflow: visible; display: flow-root; }
.mega-board *, .mega-board *::before, .mega-board *::after { box-sizing: border-box; }
.mega-board button, .mega-board input, .mega-board textarea, .mega-board select { font: inherit; }
.mega-board button, .mega-board a, .mega-board input, .mega-board textarea, .mega-board select { -webkit-tap-highlight-color: transparent; }
.mega-board button:focus-visible, .mega-board a:focus-visible, .mega-board input:focus-visible, .mega-board textarea:focus-visible, .mega-board select:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.mega-board h1, .mega-board h2, .mega-board h3, .mega-board h4, .mega-board p { margin: 0; }
.mega-board h1 { font-size: 20px; line-height: 1.3; letter-spacing: -.01em; }
.mega-board h2 { font-size: 16px; line-height: 1.4; }
.mega-board h3 { font-size: 13px; line-height: 1.45; }
.mega-board code, .mega-board pre {
  font-family: var(--ds-font-family-code);
  font-size: 12px;
}
.mega-board pre {
  max-width: 100%;
  max-height: 360px;
  margin: 8px 0 0;
  padding: 12px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-base);
}

/* Header: one row, title left, live state and actions right. */
.mega-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 20px; margin: var(--mega-top-gap) 0 16px; }
.mega-header-copy { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; min-width: 0; }
.mega-subtitle { color: var(--dsw-alias-label-secondary); font-size: 13px; }
.mega-header-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; }
.mega-connection { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-live-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.mega-live-dot[data-connected="true"] { background: var(--dsw-alias-state-success-primary); }

.mega-button {
  min-height: 32px;
  padding: 5px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  cursor: pointer;
  transition: background .15s ease, border-color .15s ease;
}
.mega-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l2); }
.mega-button:disabled { opacity: .5; cursor: not-allowed; }
.mega-button[data-variant="primary"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.mega-button[data-variant="danger"] { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.mega-button[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-button[data-small="true"] { min-height: 28px; padding: 3px 10px; font-size: 12px; }
.mega-icon-button { display: inline-flex; align-items: center; justify-content: center; padding: 5px; }

.mega-alert {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-state-warn-primary);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.mega-alert[data-tone="error"] { border-color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1)); }
.mega-alert[data-tone="info"] { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.mega-alert-title { font-weight: 600; }
.mega-alert-body { margin-top: 4px !important; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }

.mega-panel {
  min-width: 0;
  margin-bottom: 16px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
  /* A panel brought into view stops below the docked block, not behind it. */
  scroll-margin-top: var(--mega-dock-height, 0px);
}
.mega-panel-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 14px; }
.mega-panel-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mega-main-tabs { margin-bottom: 16px; }

/* The dock: the board header, any notice, the main tabs and the Boss list stay
   at the top of the scrollport, so a long execution log scrolls beneath them
   instead of over them. The backdrop hides whatever passes through the gutters
   around the docked block and carries the shadow that marks it as a layer. */
.mega-dock {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flow-root;
  margin-bottom: var(--mega-dock-gap);
}
.mega-dock > :last-child { margin-bottom: 0; }
.mega-dock::before {
  content: '';
  position: absolute;
  inset: 0 calc(-1 * var(--mega-gutter)) calc(-1 * var(--mega-dock-gap));
  z-index: -1;
  background: var(--dsw-alias-bg-base);
}
.mega-dock[data-docked="true"]::before { box-shadow: 0 10px 16px -10px color-mix(in srgb, var(--dsw-alias-label-primary) 30%, transparent); }
/* A probe that takes no layout height: it leaves the scrollport exactly when
   the block docks. */
.mega-dock-probe { display: block; height: 1px; margin-bottom: -1px; }
/* Boss list: many Boss tasks must not take over the viewport above the panels. */
.mega-bosses { display: flex; flex-direction: column; max-height: min(24vh, 260px); }
.mega-bosses .mega-panel-heading { flex: none; }
.mega-tree-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 8px; }
.mega-bosses .mega-tree-list { min-height: 0; overflow-y: auto; }
.mega-tree-choice {
  min-width: 0;
  padding: 12px;
  text-align: left;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
}
.mega-tree-choice[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-tree-choice-title { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.mega-tree-choice-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-history { flex: none; display: flex; justify-content: flex-start; padding-top: 8px; }

/* Status vocabulary: one pill, one dot, one strip. */
.mega-status {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-module-platform);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
.mega-status[data-status="ready"], .mega-status[data-status="running"] { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.mega-status[data-status="blocked"] { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
.mega-status[data-status="succeeded"] { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); }
.mega-status[data-status="failed"] { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.mega-status-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.mega-status-dot[data-tone="brand"] { background: var(--dsw-alias-brand-primary); }
.mega-status-dot[data-tone="warn"] { background: var(--dsw-alias-state-warn-primary); }
.mega-status-dot[data-tone="success"] { background: var(--dsw-alias-state-success-primary); }
.mega-status-dot[data-tone="error"] { background: var(--dsw-alias-state-error-primary); }
.mega-status-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; }
.mega-status-chip { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.mega-status-chip[data-empty="true"] { opacity: .6; }
.mega-status-chip-count { color: var(--dsw-alias-label-primary); font-weight: 600; font-variant-numeric: tabular-nums; }

/* Role vocabulary: Boss solid, Admin outlined, Worker neutral. */
.mega-role-badge { flex: none; padding: 1px 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 700; line-height: 1.5; letter-spacing: .04em; text-transform: uppercase; white-space: nowrap; }
.mega-role-badge[data-role="boss"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.mega-role-badge[data-role="admin"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }

/* Model vocabulary: the route a native Session actually used, or Mega's selected route until one exists. */
.mega-model {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  padding: 1px 7px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-base);
  font-size: 11px;
  line-height: 1.5;
}
.mega-model[data-kind="selected"] { border-style: dashed; }
.mega-model[data-kind="inherit"] { padding: 1px 0; border-color: transparent; background: transparent; color: var(--dsw-alias-label-tertiary); }
.mega-model[data-mismatch="true"] { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }

/* Selected tree: identity, vital signs, and only the actions that apply. */
.mega-tree-card { display: grid; gap: 14px; }
.mega-tree-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.mega-tree-head-copy { min-width: 0; }
.mega-tree-title { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; font-weight: 650; overflow-wrap: anywhere; }
.mega-tree-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.mega-tree-meta code { color: inherit; }
.mega-stat-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 1px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-border-l1);
}
.mega-stat { min-width: 0; padding: 10px 14px; background: var(--dsw-alias-bg-base); }
.mega-stat-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-stat-value { margin: 2px 0 0; font-size: 18px; font-weight: 650; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.mega-stat-unit { margin-left: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 400; }
.mega-stat[data-tone="error"] .mega-stat-value { color: var(--dsw-alias-state-error-primary); }
.mega-stat[data-tone="warn"] .mega-stat-value { color: var(--dsw-alias-state-warn-primary); }
.mega-tree-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.mega-tree-actions-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mega-tree-ended { color: var(--dsw-alias-label-secondary); font-size: 12px; }

/* Board: status groups, each a responsive grid of cards. */
.mega-board-groups { display: grid; gap: 18px; }
.mega-group { display: grid; gap: 8px; min-width: 0; }
.mega-group-heading { display: flex; align-items: center; gap: 8px; }
.mega-group-heading h3 { font-weight: 600; }
.mega-column-count { color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.mega-column-empty { padding: 18px 4px; text-align: center; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.mega-card-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); gap: 10px; align-items: start; }
.mega-task-card {
  display: grid;
  gap: 8px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-base);
  transition: border-color .15s ease;
}
.mega-task-card:hover { border-color: var(--dsw-alias-border-l2); }
.mega-task-card[data-selected="true"] { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary); }
.mega-task-select { display: block; width: 100%; padding: 0; text-align: left; border: 0; color: inherit; background: transparent; cursor: pointer; }
.mega-task-select:hover .mega-task-title { color: var(--dsw-alias-brand-primary); }
.mega-task-topline { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.mega-task-title { display: -webkit-box; margin-top: 8px; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.mega-task-progress { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.mega-task-meta { display: flex; flex-wrap: wrap; gap: 2px 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.mega-task-meta span + span::before { content: '·'; margin-right: 6px; }
.mega-task-budget { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.mega-task-flags { display: flex; flex-wrap: wrap; gap: 5px; }
.mega-flag { padding: 2px 6px; border-radius: var(--dsw-radius-xs); color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent); font-size: 11px; }
.mega-flag[data-tone="error"] { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }

/* Budget: one compact line in cards, a meter with context in details. */
.mega-budget { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-variant-numeric: tabular-nums; }
.mega-budget-amount { font-weight: 600; }
.mega-budget-unit { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-budget .mega-meter, .mega-budget .mega-tree-meta, .mega-budget .mega-flag { flex: 1 1 100%; }
.mega-meter { display: block; width: 100%; height: 8px; margin: 0; accent-color: var(--dsw-alias-brand-primary); }
.mega-meter[data-alert="true"] { accent-color: var(--dsw-alias-state-warn-primary); }

/* Organization tree: compact chart by default, indented detail on demand. */
.mega-org-panel { box-shadow: inset 0 2px 0 var(--dsw-alias-brand-primary); }
.mega-org-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mega-org-legend-item { padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); font-size: 11px; white-space: nowrap; }
.mega-chart-scroll { overflow-x: auto; padding: 2px 0 6px; }
.mega-chart { display: flex; margin: 0; padding: 0; list-style: none; }
.mega-chart > li { margin: 0 auto; }
.mega-chart ul { position: relative; display: flex; justify-content: center; margin: 0; padding: 22px 0 0; list-style: none; }
.mega-chart ul::before { content: ''; position: absolute; top: 0; left: 50%; width: 0; height: 22px; border-left: 2px solid var(--dsw-alias-border-l2); }
.mega-chart li { position: relative; display: flex; flex: none; flex-direction: column; align-items: center; padding: 22px 10px 0; }
.mega-chart li::before, .mega-chart li::after { content: ''; position: absolute; top: 0; width: 50%; height: 22px; border-top: 2px solid var(--dsw-alias-border-l2); }
.mega-chart li::before { right: 50%; }
.mega-chart li::after { left: 50%; border-left: 2px solid var(--dsw-alias-border-l2); }
.mega-chart li:first-child::before { border: 0 none; }
.mega-chart li:first-child::after { border-radius: 6px 0 0 0; }
.mega-chart li:last-child::after { border: 0 none; }
.mega-chart li:last-child::before { border-right: 2px solid var(--dsw-alias-border-l2); border-radius: 0 6px 0 0; }
.mega-chart li:only-child { padding-top: 0; }
.mega-chart li:only-child::before, .mega-chart li:only-child::after { display: none; }
.mega-chart-node {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
  width: 176px;
  min-height: 64px;
  padding: 8px 10px;
  text-align: left;
  border: 1px solid var(--dsw-alias-border-l2);
  border-top: 3px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
}
.mega-chart-node:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mega-chart-node[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-chart-node[data-current="true"], .mega-org-node[data-current="true"] { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent); }
.mega-org-current { flex: none; padding: 1px 6px; border-radius: 999px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); font-size: 11px; font-weight: 600; line-height: 1.5; white-space: nowrap; }
.mega-org-legend-hint { border-style: dashed; }
.mega-chart-node[data-role="boss"] { border-top-color: var(--dsw-alias-brand-primary); }
.mega-chart-node[data-role="admin"] { border-top-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 50%, var(--dsw-alias-border-l2)); }
.mega-chart-topline { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.mega-chart-topline .mega-status { flex: none; }
.mega-chart-objective { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; font-size: 12px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.mega-org-list { margin: 0; padding: 0; list-style: none; }
.mega-org-row { display: flex; align-items: stretch; min-width: 0; }
.mega-org-guides { display: flex; flex: none; }
.mega-org-guide, .mega-org-elbow { position: relative; flex: none; width: 26px; }
.mega-org-guide[data-line="true"]::before, .mega-org-elbow::before { content: ''; position: absolute; top: 0; bottom: 0; left: 12px; width: 2px; margin-left: -1px; background: var(--dsw-alias-border-l2); }
.mega-org-elbow[data-last="true"]::before { bottom: 50%; }
.mega-org-elbow::after { content: ''; position: absolute; top: 50%; left: 12px; right: 0; height: 2px; margin-top: -1px; background: var(--dsw-alias-border-l2); }
.mega-org-node {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  margin: 3px 0;
  padding: 7px 10px;
  text-align: left;
  border: 1px solid var(--dsw-alias-border-l1);
  border-left: 3px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
}
.mega-org-node:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mega-org-node[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-org-row[data-role="boss"] .mega-org-node { border-left-color: var(--dsw-alias-brand-primary); }
.mega-org-row[data-role="admin"] .mega-org-node { border-left-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 50%, var(--dsw-alias-border-l2)); }
.mega-org-topline { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
.mega-org-topline .mega-status { flex: none; }
.mega-org-objective { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.mega-org-progress { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-org-warning { display: block; color: var(--dsw-alias-state-warn-primary); font-size: 11px; }

/* Long text: a one-line brief that expands in place. */
.mega-longtext { min-width: 0; }
.mega-longtext-summary { cursor: pointer; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.mega-longtext-body { margin-top: 6px !important; max-height: 280px; overflow: auto; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }

/* Details: primary content left, controls and diagnostics right. */
.mega-detail-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
.mega-detail-title { min-width: 0; overflow-wrap: anywhere; }
.mega-detail-id { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px !important; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-detail-columns { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr); gap: 0 28px; align-items: start; margin-top: 14px; }
.mega-detail-col { display: grid; min-width: 0; }
.mega-detail-section { min-width: 0; padding: 14px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.mega-detail-section > h3 { margin-bottom: 8px; }
.mega-collapsible { min-width: 0; margin-top: 10px; }
.mega-detail-section.mega-collapsible { margin-top: 0; }
.mega-collapsible-summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; }
.mega-collapsible-summary::-webkit-details-marker { display: none; }
.mega-collapsible-summary::before {
  content: '';
  flex: none;
  width: 0;
  height: 0;
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  border-left: 5px solid var(--dsw-alias-label-secondary);
  transition: transform .15s ease;
}
.mega-collapsible[open] > .mega-collapsible-summary::before { transform: rotate(90deg); }
.mega-collapsible-body { margin-top: 10px; }
.mega-definition-list { display: grid; grid-template-columns: minmax(110px, .45fr) minmax(0, 1fr); gap: 7px 12px; margin: 0; }
.mega-definition-list dt { color: var(--dsw-alias-label-secondary); }
.mega-definition-list dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
.mega-list { margin: 6px 0 0; padding-left: 20px; }
.mega-list li + li { margin-top: 5px; }
.mega-chip-list { display: flex; flex-wrap: wrap; gap: 6px; }
.mega-chip { padding: 3px 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); font-size: 11px; overflow-wrap: anywhere; }
.mega-value { color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.mega-board a { color: var(--dsw-alias-brand-primary); }
.mega-timeline { margin: 0; padding: 0; list-style: none; }
.mega-timeline-item { padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.mega-timeline-item:first-child { border-top: 0; padding-top: 0; }
.mega-timeline-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; }
.mega-timeline-time { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.mega-timeline-data { margin-top: 5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; font-size: 12px; }

/* Forms and actions. */
.mega-form { display: grid; gap: 12px; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.mega-form-row { display: grid; gap: 6px; }
.mega-form-row label, .mega-form-label { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; }
.mega-input {
  width: 100%;
  min-height: 36px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
.mega-textarea { min-height: 84px; resize: vertical; }
.mega-form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mega-form-help { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-action-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.mega-action-reason { flex: 1 1 220px; min-width: 0; }
.mega-reassign { display: flex; flex: 1 1 260px; gap: 8px; }
.mega-reassign .mega-input { min-width: 0; }
.mega-artifact { padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-base); }
.mega-artifact + .mega-artifact { margin-top: 8px; }
.mega-artifact-title { font-weight: 600; overflow-wrap: anywhere; }
.mega-artifact-meta { margin-top: 4px !important; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }

/* Settings. */
.mega-settings-default { display: grid; gap: 12px; }
.mega-settings-heading, .mega-settings-tree-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.mega-settings-current { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-settings-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
.mega-settings-controls > .mega-form-row { min-width: 0; }
.mega-settings-input { flex: 1 1 200px; max-width: 320px; }
.mega-settings-mode { flex: 1 1 180px; max-width: 260px; }
.mega-settings-hot-save { margin-top: 12px; }
.mega-settings-error { margin-top: 8px !important; color: var(--dsw-alias-state-error-primary); font-size: 12px; }
.mega-settings-role-list { display: grid; gap: 14px; margin-top: 14px; }
.mega-settings-role { min-width: 0; }
.mega-settings-role + .mega-settings-role { padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.mega-settings-role .mega-settings-tree-form { margin-top: 10px; }
.mega-settings-role .mega-settings-input { flex: 1 1 220px; max-width: 360px; }
.mega-settings-role .mega-settings-mode { flex: 1 1 180px; max-width: 260px; }
.mega-settings-tree + .mega-settings-tree { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.mega-settings-tree-title { min-width: 0; overflow-wrap: anywhere; }
.mega-settings-tree-title code { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); }
.mega-settings-values { display: flex; flex-wrap: wrap; gap: 5px 16px; margin: 8px 0 12px; font-size: 12px; }
.mega-settings-values > div { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.mega-settings-values dt { color: var(--dsw-alias-label-secondary); }
.mega-settings-values dd { margin: 0; overflow-wrap: anywhere; }

.mega-empty { padding: 36px 20px; text-align: center; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); }
.mega-empty p { margin-top: 8px !important; color: var(--dsw-alias-label-secondary); }
.mega-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 900px) {
  .mega-detail-columns { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .mega-board { --mega-top-gap: 16px; }
  .mega-header { align-items: flex-start; }
  .mega-header-actions { justify-content: flex-start; }
  .mega-tree-head { flex-direction: column; }
  .mega-definition-list { grid-template-columns: 1fr; gap: 2px; }
  .mega-definition-list dd + dt { margin-top: 8px; }
  .mega-action-bar, .mega-reassign, .mega-settings-controls { align-items: stretch; flex-direction: column; }
  .mega-settings-input, .mega-settings-mode { max-width: none; }
  .mega-org-guide, .mega-org-elbow { width: 18px; }
  .mega-org-guide[data-line="true"]::before, .mega-org-elbow::before { left: 8px; }
  .mega-org-elbow::after { left: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .mega-board * { scroll-behavior: auto !important; transition: none !important; }
}
`
