/** Wrapper over chrome.i18n.getMessage; returns the key itself when the message is missing. */
export function t(key: string, subs?: string[]): string {
  let msg = '';
  try {
    msg = chrome.i18n.getMessage(key, subs);
  } catch {
    // chrome.i18n unavailable (e.g. unit tests)
  }
  return msg || key;
}
