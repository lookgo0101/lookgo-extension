import { diffMask, shortAddress } from '../core/address';
import type { Finding } from '../core/decide';
import { t } from '../core/i18n';
import { DIALOG_CSS, DIALOG_HOST_STYLE } from './styles';

export const DIALOG_TAG = 'lookgo-dialog';
export const LOOKGO_URL = 'https://lookgo.org';

export interface DialogResult {
  action: 'cancel' | 'paste';
  trust: boolean;
}

/** Cancels the dialog currently open in each document (at most one per document). */
const openDialogs = new WeakMap<Document, () => void>();

/** Whether the event happened inside one of our dialogs (Shadow DOM path included). */
export function isFromDialog(e: Event): boolean {
  return e.composedPath().some((n) => n instanceof Element && n.localName === DIALOG_TAG);
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Address rendered character by character; characters where mask is true are highlighted. Text only, never HTML. */
function renderAddress(doc: Document, value: string, mask: boolean[], role: string): HTMLElement {
  const el = doc.createElement('span');
  el.className = 'addr';
  el.dataset.role = role;
  let run = '';
  const flush = () => {
    if (run) el.append(doc.createTextNode(run));
    run = '';
  };
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (mask[i]) {
      flush();
      const s = doc.createElement('span');
      s.className = 'diff';
      s.textContent = ch;
      el.append(s);
    } else {
      run += ch;
    }
  }
  flush();
  return el;
}

function row(doc: Document, label: string, addr: HTMLElement): HTMLElement {
  const r = doc.createElement('div');
  r.className = 'row';
  const l = doc.createElement('span');
  l.className = 'label';
  l.textContent = label;
  r.append(l, addr);
  return r;
}

function renderFinding(doc: Document, f: Finding): HTMLElement {
  const box = doc.createElement('section');
  box.className = 'finding';
  box.dataset.kind = f.kind;
  const mask = diffMask(f.other.value, f.pasted.value);
  const isKnown = f.kind === 'lookalike-known';

  box.append(row(doc, t(isKnown ? 'rowKnown' : 'rowCopied'), renderAddress(doc, f.other.value, mask, 'other')));
  if (isKnown && f.known) {
    const meta = doc.createElement('p');
    meta.className = 'meta';
    meta.textContent = t('knownMeta', [
      t(f.known.source === 'manual' ? 'sourceManual' : 'sourceLearned'),
      formatDate(f.known.addedAt),
    ]);
    box.append(meta);
  }
  box.append(row(doc, t('rowPasted'), renderAddress(doc, f.pasted.value, mask, 'pasted')));

  const reason = doc.createElement('p');
  reason.className = 'reason';
  reason.textContent = isKnown
    ? t('reasonKnown', [f.known?.label || shortAddress(f.other.value)])
    : // Full addresses: short forms of a lookalike pair can be identical.
      t('reasonCopied', [f.other.value, f.pasted.value]);
  box.append(reason);
  return box;
}

/**
 * Shows the blocking dialog in `doc` (Shadow DOM host on documentElement, max z-index).
 * The DOM is built synchronously, so construction errors throw from this call rather than rejecting
 * the promise; callers rely on that to fail open. Esc / click outside = cancel; initial focus on cancel.
 * The shadow root is closed (page scripts cannot reach or restyle the controls), and every action
 * additionally requires a trusted (real user) click: a script `.click()` dispatches an untrusted click,
 * even though the resulting input/change events on a checkbox are marked trusted.
 */
export function showDangerDialog(doc: Document, findings: Finding[]): Promise<DialogResult> {
  let resolve!: (r: DialogResult) => void;
  const result = new Promise<DialogResult>((r) => (resolve = r));

  const host = doc.createElement(DIALOG_TAG);
  host.setAttribute('style', DIALOG_HOST_STYLE);
  // Closed: nodes are reachable only through the references kept in this closure.
  const root = host.attachShadow({ mode: 'closed' });

  const style = doc.createElement('style');
  style.textContent = DIALOG_CSS;

  const overlay = doc.createElement('div');
  overlay.className = 'overlay';

  const panel = doc.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'lookgo-title');

  const title = doc.createElement('h2');
  title.className = 'title';
  title.id = 'lookgo-title';
  title.dataset.role = 'title';
  title.textContent = `⚠ ${t('blockTitle')}`;
  panel.append(title);
  for (const f of findings) panel.append(renderFinding(doc, f));

  const actions = doc.createElement('div');
  actions.className = 'actions';
  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'primary';
  cancelBtn.dataset.action = 'cancel';
  cancelBtn.textContent = t('btnCancel');
  const pasteBtn = doc.createElement('button');
  pasteBtn.type = 'button';
  pasteBtn.dataset.action = 'paste';
  pasteBtn.textContent = t('btnPasteAnyway');
  const trustLabel = doc.createElement('label');
  trustLabel.className = 'trust';
  const trustBox = doc.createElement('input');
  trustBox.type = 'checkbox';
  const trustText = doc.createElement('span');
  trustText.textContent = t('chkTrust');
  trustLabel.append(trustBox, trustText);
  actions.append(cancelBtn, pasteBtn, trustLabel);

  const footer = doc.createElement('p');
  footer.className = 'footer';
  const link = doc.createElement('a');
  link.href = LOOKGO_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = t('footerNote');
  footer.append(link);

  panel.append(actions, footer);
  overlay.append(panel);
  root.append(style, overlay);

  // Trust is armed only by a trusted click on the checkbox (mouse, Space, or a click on its label, which the
  // browser forwards as a trusted click). Not `change`: script-initiated activation fires a trusted change.
  let trustArmed = false;
  trustBox.addEventListener('click', (e) => {
    trustArmed = e.isTrusted ? trustBox.checked : false;
  });

  let done = false;
  const finish = (action: DialogResult['action']) => {
    if (done) return;
    done = true;
    host.remove();
    if (openDialogs.get(doc) === closeAsCancel) openDialogs.delete(doc);
    resolve({ action, trust: action === 'paste' && trustArmed && trustBox.checked });
  };
  const closeAsCancel = () => finish('cancel');

  cancelBtn.addEventListener('click', (e) => {
    if (e.isTrusted) closeAsCancel();
  });
  pasteBtn.addEventListener('click', (e) => {
    if (e.isTrusted) finish('paste');
  });
  overlay.addEventListener('click', (e) => {
    if (e.isTrusted && e.target === overlay) closeAsCancel();
  });

  const focusables = [cancelBtn, pasteBtn, trustBox, link];
  const onKey = (e: Event) => {
    // Keep the page's own (bubbling) key handlers from acting while the dialog is open.
    e.stopPropagation();
    if (e.type !== 'keydown') return;
    const ke = e as KeyboardEvent;
    if (ke.key === 'Escape' && ke.isTrusted) {
      ke.preventDefault();
      closeAsCancel();
    } else if (ke.key === 'Tab') {
      // Focus trap inside the dialog.
      const i = focusables.indexOf(root.activeElement as (typeof focusables)[number]);
      const next = ke.shiftKey ? (i <= 0 ? focusables.length - 1 : i - 1) : i < 0 || i >= focusables.length - 1 ? 0 : i + 1;
      ke.preventDefault();
      focusables[next]!.focus();
    }
  };
  for (const type of ['keydown', 'keyup', 'keypress']) root.addEventListener(type, onKey);

  // One dialog per document: a newer one supersedes (cancels) the previous.
  openDialogs.get(doc)?.();
  doc.documentElement.appendChild(host);
  openDialogs.set(doc, closeAsCancel);
  cancelBtn.focus();
  return result;
}
