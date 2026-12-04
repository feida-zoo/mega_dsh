export const styles = String.raw`
.mega-board {
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: 24px clamp(16px, 3vw, 36px) 48px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-family: var(--dsw-font-family);
  font-size: 14px;
  line-height: 1.5;
}
.mega-board *, .mega-board *::before, .mega-board *::after { box-sizing: border-box; }
.mega-board button, .mega-board input, .mega-board textarea, .mega-board select { font: inherit; }
.mega-board button, .mega-board a, .mega-board input, .mega-board textarea, .mega-board select { -webkit-tap-highlight-color: transparent; }
.mega-board button:focus-visible, .mega-board a:focus-visible, .mega-board input:focus-visible, .mega-board textarea:focus-visible, .mega-board select:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.mega-board h1, .mega-board h2, .mega-board h3, .mega-board h4, .mega-board p { margin: 0; }
.mega-board h1 { font-size: clamp(22px, 3vw, 30px); line-height: 1.25; letter-spacing: -.02em; }
.mega-board h2 { font-size: 17px; line-height: 1.4; }
.mega-board h3 { font-size: 14px; line-height: 1.45; }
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
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-base);
}
.mega-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-bottom: 20px; }
.mega-header-copy { min-width: 0; }
.mega-subtitle { margin-top: 6px !important; color: var(--dsw-alias-label-secondary); }
.mega-header-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.mega-connection { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 20px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-connection-group { display: inline-flex; align-items: center; gap: 6px; }
.mega-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.mega-live-dot[data-connected="true"] { background: var(--dsw-alias-state-success-primary); }
.mega-capabilities { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.mega-button {
  min-height: 34px;
  padding: 6px 12px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  cursor: pointer;
  transition: background .15s ease, border-color .15s ease;
}
.mega-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l4); }
.mega-button:disabled { opacity: .5; cursor: not-allowed; }
.mega-button[data-variant="primary"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.mega-button[data-variant="danger"] { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.mega-button[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-button[data-small="true"] { min-height: 28px; padding: 3px 8px; font-size: 12px; }
.mega-icon-button { display: inline-flex; align-items: center; justify-content: center; padding: 6px; }
.mega-alert {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-state-warn-primary);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.mega-alert[data-tone="error"] { border-color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, var(--dsw-alias-bg-layer-1)); }
.mega-alert[data-tone="info"] { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); }
.mega-alert-title { font-weight: 600; }
.mega-alert-body { margin-top: 4px !important; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.mega-panel {
  min-width: 0;
  margin-bottom: 18px;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
}
.mega-panel-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.mega-panel-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mega-tree-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 8px; }
.mega-tree-choice {
  min-width: 0;
  padding: 12px;
  text-align: left;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
}
.mega-tree-choice[data-active="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-module-platform); }
.mega-tree-choice-title { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.mega-tree-choice-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-status {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 2px 7px;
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
.mega-summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
.mega-summary-item { padding: 10px 12px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-base); }
.mega-summary-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-summary-value { margin-top: 3px; overflow-wrap: anywhere; font-weight: 600; }
.mega-tree-meta { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.mega-kanban { display: grid; grid-template-columns: repeat(7, minmax(210px, 1fr)); gap: 10px; min-width: 0; padding-bottom: 6px; overflow-x: auto; }
.mega-column { min-width: 0; padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-base); }
.mega-column-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.mega-column-count { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-column-empty { padding: 18px 4px; text-align: center; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.mega-card-list { display: grid; gap: 8px; }
.mega-task-card { min-width: 0; padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-1); }
.mega-task-card[data-selected="true"] { border-color: var(--dsw-alias-brand-primary); }
.mega-task-select { display: block; width: 100%; padding: 0; text-align: left; border: 0; color: inherit; background: transparent; cursor: pointer; }
.mega-task-select:hover .mega-task-title { color: var(--dsw-alias-brand-primary); }
.mega-task-topline { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.mega-role { color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
.mega-task-title { display: -webkit-box; margin-top: 7px; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 4; font-weight: 600; overflow-wrap: anywhere; }
.mega-task-meta { display: grid; gap: 5px; margin-top: 9px; color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.mega-task-progress { display: -webkit-box; margin-top: 8px; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.mega-task-flags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.mega-flag { padding: 2px 6px; border-radius: var(--dsw-radius-xs); color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent); font-size: 11px; }
.mega-flag[data-tone="error"] { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.mega-org-panel { box-shadow: inset 0 2px 0 var(--dsw-alias-brand-primary); }
.mega-org-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mega-org-legend-item { padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); font-size: 11px; white-space: nowrap; }
.mega-role-badge { flex: none; padding: 1px 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 700; line-height: 1.5; letter-spacing: .04em; text-transform: uppercase; white-space: nowrap; }
.mega-role-badge[data-role="boss"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.mega-role-badge[data-role="admin"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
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
.mega-longtext { min-width: 0; }
.mega-longtext-summary { cursor: pointer; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.mega-longtext-body { margin-top: 6px !important; max-height: 280px; overflow: auto; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.mega-detail-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
.mega-detail-title { min-width: 0; overflow-wrap: anywhere; }
.mega-detail-id { margin-top: 4px !important; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.mega-detail-section { min-width: 0; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2); }
.mega-detail-section[data-wide="true"] { grid-column: 1 / -1; }
.mega-detail-section > h3 { margin-bottom: 8px; }
.mega-definition-list { display: grid; grid-template-columns: minmax(110px, .45fr) minmax(0, 1fr); gap: 7px 12px; margin: 0; }
.mega-definition-list dt { color: var(--dsw-alias-label-secondary); }
.mega-definition-list dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
.mega-list { margin: 6px 0 0; padding-left: 20px; }
.mega-list li + li { margin-top: 5px; }
.mega-chip-list { display: flex; flex-wrap: wrap; gap: 6px; }
.mega-chip { padding: 3px 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); font-size: 11px; overflow-wrap: anywhere; }
.mega-value { color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.mega-meter { display: block; width: 100%; height: 10px; margin-top: 8px; accent-color: var(--dsw-alias-brand-primary); }
.mega-meter[data-alert="true"] { accent-color: var(--dsw-alias-state-warn-primary); }
.mega-form { display: grid; gap: 12px; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l2); }
.mega-form-row { display: grid; gap: 6px; }
.mega-form-row label, .mega-form-label { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; }
.mega-input {
  width: 100%;
  min-height: 36px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l3);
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
.mega-artifact { padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-base); }
.mega-artifact + .mega-artifact { margin-top: 8px; }
.mega-artifact-title { font-weight: 600; overflow-wrap: anywhere; }
.mega-artifact-meta { margin-top: 4px !important; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.mega-main-tabs { margin-bottom: 18px; }
.mega-settings-default { display: grid; gap: 12px; }
.mega-settings-heading, .mega-settings-tree-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.mega-settings-current { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mega-settings-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; }
.mega-settings-controls > .mega-form-row { min-width: 0; }
.mega-settings-input { flex: 1 1 200px; max-width: 320px; }
.mega-settings-mode { flex: 1 1 180px; max-width: 260px; }
.mega-settings-hot-save { margin-top: 12px; }
.mega-settings-error { margin-top: 8px !important; color: var(--dsw-alias-state-error-primary); font-size: 12px; }
.mega-settings-tree + .mega-settings-tree { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l2); }
.mega-settings-tree-title { min-width: 0; overflow-wrap: anywhere; }
.mega-settings-tree-title code { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); }
.mega-settings-values { display: flex; flex-wrap: wrap; gap: 5px 16px; margin: 8px 0 12px; font-size: 12px; }
.mega-settings-values > div { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.mega-settings-values dt { color: var(--dsw-alias-label-secondary); }
.mega-settings-values dd { margin: 0; overflow-wrap: anywhere; }
.mega-board a { color: var(--dsw-alias-brand-primary); }
.mega-timeline { margin: 0; padding: 0; list-style: none; }
.mega-timeline-item { padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l2); }
.mega-timeline-item:first-child { border-top: 0; padding-top: 0; }
.mega-timeline-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; }
.mega-timeline-time { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.mega-timeline-data { margin-top: 5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; font-size: 12px; }
.mega-empty { padding: 36px 20px; text-align: center; border: 1px dashed var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); }
.mega-empty p { margin-top: 8px !important; color: var(--dsw-alias-label-secondary); }
.mega-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 760px) {
  .mega-board { padding-top: 18px; }
  .mega-header { flex-direction: column; }
  .mega-header-actions { justify-content: flex-start; }
  .mega-kanban { grid-template-columns: 1fr; overflow: visible; }
  .mega-detail-grid { grid-template-columns: 1fr; }
  .mega-detail-section[data-wide="true"] { grid-column: auto; }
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
