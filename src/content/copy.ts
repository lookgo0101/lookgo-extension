import { extractAddresses, type Address } from '../core/address';
import { makeCopyRecord, type CopyRecord } from '../core/data';
import { trustedLookalikes } from '../core/decide';
import { COPY_EVENT, parseCopyReport } from '../core/events';
import { deepActiveElement, extensionAlive } from './dom';
import { addTrusted, state, saveLastCopy } from './state';

export { COPY_EVENT };

/**
 * True while a trusted copy/cut event is being dispatched (cleared on the next task). Page copy handlers run inside
 * that dispatch; DataTransfer.setData reports outside it (dragstart, `new DataTransfer()`) are ignored.
 */
let inCopyDispatch = false;

function ignoreStorageError(): void {
  // extension context invalidated (e.g. extension reloaded); memory state is still updated
}

function setLastCopy(rec: CopyRecord | null): void {
  state.lastCopy = rec;
  void saveLastCopy(rec).catch(ignoreStorageError);
}

/** Addresses found -> remember them (at most COPY_ADDRESS_LIMIT); none -> clear the record (avoids false alarms after copying something else). */
function remember(addresses: Address[], now: number): void {
  setLastCopy(makeCopyRecord(addresses, now));
}

/**
 * What the user is about to copy themselves. Written ONLY from user-only events (a trusted copy-shortcut keydown or
 * a trusted contextmenu), never from copy/cut events: a page's execCommand('copy'/'cut') also fires a trusted copy
 * event, on a selection the page chose. Append-only (see mergeTrusted): a page that moves the selection before a
 * user event can add addresses, but never remove what the user copied earlier.
 */
function rememberTrusted(addresses: Address[], now: number): void {
  addTrusted(addresses, now);
}

/**
 * Every copy the page can influence (copy/cut events, MAIN-world reports) goes through here: a lookalike of any
 * address the user recently copied themselves never becomes the record; those trusted addresses are put back
 * instead, so pasting the swapped address is caught as copy-replaced. Anything else replaces (or, without
 * addresses, clears) the record.
 */
function acceptCopy(addresses: Address[], now: number): void {
  // Before the trusted set is loaded a swap cannot be recognized, so record nothing (fail toward warning: the
  // user's own copies are still queued into the trusted set, which decide() checks at paste time).
  if (!state.ready) return;
  const hits = trustedLookalikes(state.trustedCopy, addresses, now);
  if (hits.length > 0) {
    const at = Math.max(...hits.map((h) => h.at));
    setLastCopy(makeCopyRecord(hits.map((h) => ({ chain: h.chain, value: h.value })), at));
    return;
  }
  remember(addresses, now);
}

export function recordCopiedText(text: string, now: number): void {
  remember(extractAddresses(text), now);
}

function selectedText(): string {
  const el = deepActiveElement(document);
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && typeof el.selectionStart === 'number')) {
    try {
      const { selectionStart: s, selectionEnd: e } = el;
      if (s !== null && e !== null && s !== e) return el.value.slice(s, e);
    } catch {
      // some input types throw on selection access
    }
  }
  return window.getSelection()?.toString() ?? '';
}

function onTrustedCopy(ev: Event): void {
  // Scripted copy/cut events are page-controlled and never recorded here.
  if (!ev.isTrusted || !extensionAlive()) return;
  inCopyDispatch = true;
  setTimeout(() => {
    inCopyDispatch = false;
  }, 0);
  // Trusted, but possibly page-initiated (execCommand): treated like any page copy, never as the trusted record.
  acceptCopy(extractAddresses(selectedText()), Date.now());
}

function isCopyShortcut(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  return k === 'c' || k === 'x' || e.code === 'KeyC' || e.code === 'KeyX';
}

/**
 * A page can cancel the copy shortcut (no copy event fires) and write its own text instead. Capturing the selection
 * on the trusted keydown keeps what the user meant to copy, so a lookalike written by the page is still refused.
 * Only the trusted record is updated: whether a copy really happens is decided by the copy event.
 */
function onKeydown(e: KeyboardEvent): void {
  if (!e.isTrusted || !isCopyShortcut(e) || !extensionAlive()) return;
  rememberTrusted(extractAddresses(selectedText()), Date.now());
}

/** The context menu's "Copy" copies the current selection; only the trusted record is updated here. */
function onContextMenu(e: Event): void {
  if (!e.isTrusted || !extensionAlive()) return;
  rememberTrusted(extractAddresses(selectedText()), Date.now());
}

/**
 * A clipboard write reported by the MAIN-world hook. The page can fire the event itself, so it is accepted only:
 * - setData: inside a trusted copy/cut dispatch (not dragstart, not `new DataTransfer()`);
 * - writeText: inside such a dispatch, or with a live user gesture in the focused document.
 * Whatever the API or timing, a write containing a lookalike of what the user copied themselves (within
 * COPY_DANGER_MS) is the page swapping the copy: the user's own copy stays the record, so pasting the swapped
 * address is caught as copy-replaced. Unrelated addresses (ordinary copy buttons) are accepted.
 */
function onPageReport(ev: Event): void {
  if (!extensionAlive()) return;
  const report = parseCopyReport((ev as CustomEvent<unknown>).detail);
  if (!report) return;
  if (!inCopyDispatch) {
    if (report.source !== 'clipboard-api') return;
    if (!navigator.userActivation?.isActive || !document.hasFocus()) return;
  }
  acceptCopy(extractAddresses(report.text), Date.now());
}

export function installCopyCapture(): void {
  window.addEventListener('copy', onTrustedCopy, true);
  window.addEventListener('cut', onTrustedCopy, true);
  window.addEventListener('keydown', onKeydown, true);
  window.addEventListener('contextmenu', onContextMenu, true);
  // Page-controlled channel from the MAIN-world hook: only feeds lastCopy, never known.
  document.addEventListener(COPY_EVENT, onPageReport);
}
