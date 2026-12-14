/**
 * CustomEvent fired on `document` by the MAIN-world hook when the page writes text to the clipboard.
 * `detail` is a JSON string (strings cross the page/extension world boundary unchanged) of a CopyReport.
 * The page can fire this event itself, so the isolated side must gate every report on its own checks.
 */
export const COPY_EVENT = 'lookgo-ext-copy';

/** `clipboard-api`: navigator.clipboard.writeText; `datatransfer`: DataTransfer.setData('text/plain'). */
export type CopySource = 'clipboard-api' | 'datatransfer';

export interface CopyReport {
  source: CopySource;
  text: string;
}

export function encodeCopyReport(r: CopyReport): string {
  return JSON.stringify({ source: r.source, text: r.text });
}

/** Malformed or foreign details -> null. */
export function parseCopyReport(detail: unknown): CopyReport | null {
  if (typeof detail !== 'string') return null;
  let v: unknown;
  try {
    v = JSON.parse(detail);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const { source, text } = v as { source?: unknown; text?: unknown };
  if ((source !== 'clipboard-api' && source !== 'datatransfer') || typeof text !== 'string') return null;
  return { source, text };
}
