import { deepActiveElement } from './dom';

/** Where the caret/selection was when the paste happened, so a confirmed paste lands in the same place. */
export type SavedSelection =
  | { kind: 'field'; start: number | null; end: number | null }
  | { kind: 'range'; range: Range | null };

function isTextField(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

/** input/textarea: selectionStart/End; anything else (contenteditable): a copy of the current Range. */
export function saveSelection(target: Element): SavedSelection {
  if (isTextField(target)) {
    try {
      return { kind: 'field', start: target.selectionStart, end: target.selectionEnd };
    } catch {
      // input types without selection support (e.g. email/number) throw
      return { kind: 'field', start: null, end: null };
    }
  }
  const sel = target.ownerDocument.getSelection();
  return { kind: 'range', range: sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null };
}

/**
 * Refocus the target, restore the saved selection and insert through the browser's editing pipeline
 * (`execCommand('insertText')`), which fires real beforeinput/input events, so framework-controlled
 * inputs (React/Vue) update their state. Returns false when the browser refused to insert.
 */
export function insertText(target: Element, saved: SavedSelection, text: string): boolean {
  const doc = target.ownerDocument;
  if (target instanceof HTMLElement || target instanceof SVGElement) target.focus({ preventScroll: true });
  // Never insert somewhere else (e.g. the target was removed meanwhile): focus must be on the target,
  // or on the editing host that contains it, or inside it.
  const active = deepActiveElement(doc);
  if (!active || !(active === target || active.contains(target) || target.contains(active))) return false;
  if (saved.kind === 'field' && isTextField(target)) {
    if (saved.start !== null && saved.end !== null) {
      try {
        target.setSelectionRange(saved.start, saved.end);
      } catch {
        // selection not supported for this input type: insert at the browser's caret
      }
    }
  } else if (saved.kind === 'range' && saved.range) {
    const sel = doc.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(saved.range);
    }
  }
  return doc.execCommand('insertText', false, text);
}
