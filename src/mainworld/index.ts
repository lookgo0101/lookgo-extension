import { COPY_EVENT, encodeCopyReport, type CopySource } from '../core/events';

// Runs in the page's MAIN world: reports text the page writes to the clipboard, tagged with how it was written.
// The page controls this channel, so the isolated side gates each report (user gesture / trusted copy dispatch)
// and only uses it for mismatch checks, never for learning.

function notify(source: CopySource, text: unknown): void {
  if (typeof text !== 'string') return;
  try {
    document.dispatchEvent(new CustomEvent<string>(COPY_EVENT, { detail: encodeCopyReport({ source, text }) }));
  } catch {
    // never break the page's own copy
  }
}

try {
  const origWrite = Clipboard.prototype.writeText;
  Clipboard.prototype.writeText = function (this: Clipboard, data: string) {
    notify('clipboard-api', data);
    return Reflect.apply(origWrite, this, [data]);
  };
} catch {
  // Clipboard API missing
}

try {
  const origSet = DataTransfer.prototype.setData;
  DataTransfer.prototype.setData = function (this: DataTransfer, format: string, data: string) {
    if (format === 'text/plain' || format === 'text') notify('datatransfer', data);
    return Reflect.apply(origSet, this, [format, data]);
  };
} catch {
  // DataTransfer missing
}
