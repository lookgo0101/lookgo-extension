/** Max z-index; hosts also reset inherited page styles with `all: initial`. */
export const TOP_Z = '2147483647';

/** Inline host styles use !important so page stylesheets (even !important ones) cannot hide or move them. */
export const DIALOG_HOST_STYLE = [
  'all: initial !important',
  'position: fixed !important',
  'inset: 0 !important',
  `z-index: ${TOP_Z} !important`,
  'display: block !important',
].join(';');

export const NOTICE_HOST_STYLE = [
  'all: initial !important',
  'position: fixed !important',
  'right: 16px !important',
  'bottom: 16px !important',
  `z-index: ${TOP_Z} !important`,
  'display: block !important',
  'pointer-events: none !important',
].join(';');

const FONT = `font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;`;

export const DIALOG_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.overlay {
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(15, 23, 42, 0.55); padding: 12px; ${FONT} color: #111827;
}
.panel {
  width: min(560px, 100%); max-height: calc(100vh - 24px); overflow: auto;
  background: #fff; border-radius: 10px; border-top: 5px solid #dc2626;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35); padding: 16px 18px;
}
.title { margin: 0 0 12px; font-size: 16px; font-weight: 700; color: #b91c1c; }
.finding { margin: 0 0 12px; padding: 10px; background: #fef2f2; border-radius: 8px; }
.row { margin: 0 0 6px; }
.label { display: block; font-size: 12px; color: #6b7280; }
.addr {
  display: block; font: 15px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  word-break: break-all; overflow-wrap: anywhere; letter-spacing: 0.5px; color: #111827;
}
.diff { background: #fde047; color: #b91c1c; font-weight: 700; border-radius: 2px; }
.meta { margin: 0 0 6px; font-size: 12px; color: #6b7280; }
.reason { margin: 6px 0 0; font-size: 13px; color: #7f1d1d; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 4px 0 10px; }
button {
  ${FONT} cursor: pointer; border-radius: 6px; padding: 7px 14px; border: 1px solid #d1d5db; background: #fff; color: #111827;
}
button.primary { background: #dc2626; border-color: #dc2626; color: #fff; font-weight: 600; }
button:focus-visible, input:focus-visible, a:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }
label.trust { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
.footer { margin: 0; padding-top: 8px; border-top: 1px solid #e5e7eb; font-size: 12px; }
.footer a { color: #2563eb; text-decoration: none; }
.footer a:hover { text-decoration: underline; }
`;

export const NOTICE_CSS = `
:host { all: initial; }
.notice {
  max-width: min(360px, calc(100vw - 32px)); padding: 10px 14px; border-radius: 8px;
  background: #fef3c7; border: 1px solid #f59e0b; color: #78350f;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2); ${FONT}
}
`;
