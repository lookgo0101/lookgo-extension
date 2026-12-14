/** The focused element, following focus into open shadow roots (document.activeElement stops at the host). */
export function deepActiveElement(doc: Document): Element | null {
  let el = doc.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/**
 * False once this content script is orphaned (extension updated, reloaded or disabled while the page stays open):
 * its cached state is stale and storage is gone, so handlers must step aside (fail open).
 */
export function extensionAlive(): boolean {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
}
