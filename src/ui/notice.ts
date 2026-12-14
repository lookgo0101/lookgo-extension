import { NOTICE_CSS, NOTICE_HOST_STYLE } from './styles';

const current = new WeakMap<Document, { host: HTMLElement; timer: ReturnType<typeof setTimeout> }>();

/**
 * Small yellow bar in the bottom-right corner; disappears after `ms`. Never takes focus and ignores
 * pointer events, so it does not get in the way. A newer notice replaces the previous one.
 */
export function showNotice(doc: Document, text: string, ms = 8000): void {
  const prev = current.get(doc);
  if (prev) {
    clearTimeout(prev.timer);
    prev.host.remove();
  }
  const host = doc.createElement('lookgo-notice');
  host.setAttribute('style', NOTICE_HOST_STYLE);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = NOTICE_CSS;
  const box = doc.createElement('div');
  box.className = 'notice';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.textContent = text;
  root.append(style, box);
  doc.documentElement.appendChild(host);
  const timer = setTimeout(() => {
    host.remove();
    if (current.get(doc)?.host === host) current.delete(doc);
  }, ms);
  current.set(doc, { host, timer });
}
