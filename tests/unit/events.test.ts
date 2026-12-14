import { describe, expect, it } from 'vitest';
import { encodeCopyReport, parseCopyReport } from '../../src/core/events';

describe('copy report', () => {
  it('round-trips', () => {
    for (const source of ['clipboard-api', 'datatransfer'] as const) {
      expect(parseCopyReport(encodeCopyReport({ source, text: 'x' }))).toEqual({ source, text: 'x' });
    }
  });

  it('rejects malformed or untagged details', () => {
    for (const d of [undefined, null, 7, 'plain text', '0x' + 'a'.repeat(40), '{', '[]', 'null',
      JSON.stringify({ source: 'other', text: 'x' }), JSON.stringify({ source: 'datatransfer', text: 5 }),
      { source: 'clipboard-api', text: 'x' }]) {
      expect(parseCopyReport(d)).toBeNull();
    }
  });
});
