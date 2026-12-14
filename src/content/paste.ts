import { decide, type Finding, type Verdict } from '../core/decide';
import { upsertKnown, type KnownAddress } from '../core/data';
import { t } from '../core/i18n';
import { isFromDialog, showDangerDialog } from '../ui/dialog';
import { showNotice } from '../ui/notice';
import { extensionAlive } from './dom';
import { insertText, saveSelection, type SavedSelection } from './insert';
import { appendIncident, saveKnown, state } from './state';

/** After a confirmed paste could not be inserted, the next paste of the same text within this window passes. */
export const BYPASS_MS = 10_000;

let bypass: { text: string; until: number } | null = null;

function ignoreStorageError(): void {
  // extension context invalidated (e.g. extension reloaded); nothing useful to do in the page
}

function rememberAll(list: KnownAddress[], addrs: Verdict['learn'], source: 'learned' | 'manual', now: number): void {
  let next = list;
  for (const a of addrs) next = upsertKnown(next, a, { source, now });
  void saveKnown(next).catch(ignoreStorageError);
}

/** The element that really received the paste (looks inside open shadow roots of the page). */
function pasteTarget(e: Event): Element | null {
  const first = e.composedPath()[0];
  if (first instanceof Element) return first;
  if (e.target instanceof Element) return e.target;
  return document.activeElement;
}

function record(findings: Finding[], outcome: 'cancelled' | 'pasted'): void {
  const host = location.hostname;
  const at = Date.now();
  // One incident per finding. appendIncident is read-modify-write, so chain them to keep all entries.
  let chain = Promise.resolve();
  for (const f of findings) {
    chain = chain.then(() =>
      appendIncident({ at, host, kind: f.kind, pasted: f.pasted.value, other: f.other.value, outcome }),
    );
  }
  void chain.catch(ignoreStorageError);
}

async function resolveDanger(
  dialog: Promise<{ action: 'cancel' | 'paste'; trust: boolean }>,
  target: Element | null,
  saved: SavedSelection | null,
  text: string,
  findings: Finding[],
): Promise<void> {
  const { action, trust } = await dialog;
  if (action === 'cancel') {
    // Give focus back to where the user was, without inserting anything.
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    record(findings, 'cancelled');
    return;
  }
  let inserted = false;
  try {
    inserted = !!target && !!saved && insertText(target, saved, text);
  } catch {
    inserted = false;
  }
  if (!inserted) {
    bypass = { text, until: Date.now() + BYPASS_MS };
    showNotice(document, t('pasteFailed'));
  }
  if (trust) {
    const dangerous = findings.filter((f) => f.kind !== 'copy-mismatch').map((f) => f.pasted);
    rememberAll(state.known, dangerous, 'manual', Date.now());
  }
  record(findings, 'pasted');
}

function onPaste(e: ClipboardEvent): void {
  // Scripted (untrusted) paste events are page-controlled: never act on them, never learn from them.
  if (!e.isTrusted || !state.ready || !state.settings.enabled) return;
  // Orphaned after an extension update/disable: the cached known list is stale, so do not interfere.
  if (!extensionAlive()) return;

  if (isFromDialog(e)) {
    // Nothing in the dialog is editable; keep page paste handlers from inserting while it is open.
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }

  const text = e.clipboardData?.getData('text/plain') ?? '';
  if (!text) return;

  const now = Date.now();
  if (bypass) {
    const hit = bypass.text === text && now <= bypass.until;
    if (hit || now > bypass.until) bypass = null;
    if (hit) return;
  }

  const verdict = decide({ text, known: state.known, lastCopy: state.lastCopy, trustedCopy: state.trustedCopy, now });

  if (verdict.level === 'none') {
    if (verdict.learn.length > 0) rememberAll(state.known, verdict.learn, 'learned', now);
    return;
  }
  if (verdict.level === 'notice') {
    showNotice(document, t('noticeMismatch'));
    return;
  }

  // danger: build the dialog first (synchronously; throws on failure), and only then swallow the paste,
  // so a broken dialog never leaves the user's paste silently eaten.
  const target = pasteTarget(e);
  const saved = target ? saveSelection(target) : null;
  const shown = verdict.findings.filter((f) => f.kind !== 'copy-mismatch');
  const dialog = showDangerDialog(document, shown);
  e.preventDefault();
  // Many wallets / rich-text editors read clipboardData in their own paste handler and insert it themselves.
  e.stopImmediatePropagation();
  void resolveDanger(dialog, target, saved, text, verdict.findings).catch(() => {
    // already blocked and the user has answered; nothing left to fall back to
  });
}

/** Registered at document_start on window, capture phase, ahead of any page listener. */
export function installPasteGuard(): void {
  window.addEventListener(
    'paste',
    (e) => {
      try {
        onPaste(e);
      } catch {
        // Fail open: any unexpected error before blocking leaves the paste untouched.
      }
    },
    { capture: true },
  );
}
