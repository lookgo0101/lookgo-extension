import { describe, expect, it } from 'vitest';
import type { Address } from '../../src/core/address';
import { activeTrusted, COPY_DANGER_MS, decide, mergeTrusted, swapsTrustedCopy, trustedLookalikes } from '../../src/core/decide';
import { TRUSTED_EVENT_LIMIT, TRUSTED_SET_LIMIT, type KnownAddress, type CopyRecord, type TrustedEntry } from '../../src/core/data';

const evm = (prefix: string, mid: string, suffix: string): Address => ({
  chain: 'EVM',
  value: ('0x' + prefix + mid.repeat(40).slice(0, 40 - prefix.length - suffix.length) + suffix).toLowerCase(),
});
const A = evm('abc', '1', 'def012'); // original
const A2 = evm('abc', '2', 'def012'); // lookalike of A
const B = evm('111', '5', '999999'); // unrelated
const C = evm('222', '7', '888888'); // unrelated
const D = evm('333', '9', '777777'); // unrelated

const NOW = 1_000_000_000;
const MIN = 60_000;
const known = (a: Address, over: Partial<KnownAddress> = {}): KnownAddress => ({
  ...a, label: '', source: 'manual', addedAt: 1, lastUsedAt: 1, ...over,
});
const copy = (addrs: Address[], agoMs: number): CopyRecord => ({ addresses: addrs, at: NOW - agoMs });
const trust = (addrs: Address[], agoMs: number): TrustedEntry[] => addrs.map((a) => ({ ...a, at: NOW - agoMs }));

describe('decide', () => {
  it('no address → none, nothing learned', () => {
    const v = decide({ text: 'hello world', known: [known(A)], lastCopy: null, now: NOW });
    expect(v).toEqual({ level: 'none', findings: [], addresses: [], learn: [] });
  });

  it('known address pasted → none, learned (touch)', () => {
    const v = decide({ text: A.value, known: [known(A)], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A]);
  });

  it('lookalike of known → danger lookalike-known', () => {
    const k = known(A, { label: 'Bob' });
    const v = decide({ text: `pay ${A2.value}`, known: [k], lastCopy: null, now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'lookalike-known', pasted: A2, other: A, known: k }]);
    expect(v.learn).toEqual([]);
    expect(v.addresses).toEqual([A2]);
  });

  it('copy replaced by lookalike within 10 min → danger copy-replaced', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: copy([A], 9 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
    expect(v.learn).toEqual([]);
  });

  it('copy replaced by lookalike after 11 min → none and learned', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: copy([A], 11 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A2]);
  });

  it('copy then different unrelated address within 2 min → notice copy-mismatch', () => {
    const v = decide({ text: B.value, known: [], lastCopy: copy([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('notice');
    expect(v.findings).toEqual([{ kind: 'copy-mismatch', pasted: B, other: A }]);
    expect(v.learn).toEqual([]);
  });

  it('copy then different unrelated address after 3 min → none', () => {
    const v = decide({ text: B.value, known: [], lastCopy: copy([A], 3 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([B]);
  });

  it('pasted equals copied → none', () => {
    const v = decide({ text: A.value, known: [], lastCopy: copy([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A]);
  });

  it('multiple addresses take worst level', () => {
    const v = decide({ text: `${A.value} and ${A2.value}`, known: [known(A)], lastCopy: null, now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toHaveLength(1);
    expect(v.findings[0]!.pasted).toEqual(A2);
    expect(v.addresses).toEqual([A, A2]);
    expect(v.learn).toEqual([]);
  });

  it('danger beats notice across addresses', () => {
    const v = decide({ text: `${B.value} ${A2.value}`, known: [], lastCopy: copy([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings.map((f) => f.kind).sort()).toEqual(['copy-mismatch', 'copy-replaced']);
  });

  it('evm case-insensitive known', () => {
    const mixed = A.value.slice(0, 2) + A.value.slice(2).toUpperCase();
    const v = decide({ text: mixed, known: [known(A)], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A]);
  });

  it('tron lookalike of a known tron entry is not flagged across chains', () => {
    const tron: KnownAddress = known({ chain: 'TRON', value: 'T' + 'abc' + 'x'.repeat(27) + 'def' });
    const v = decide({ text: A.value, known: [tron], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
  });

  it('lookalike pair in one paste → nothing of the pair learned', () => {
    const v = decide({ text: `${A.value}\n${A2.value}`, known: [], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.findings).toEqual([]);
    expect(v.learn).toEqual([]);
  });

  it('lookalike pair plus an unrelated address → only the unrelated one learned', () => {
    const v = decide({ text: `${A.value} ${B.value} ${A2.value}`, known: [], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([B]);
  });

  it('more than 3 addresses in one paste → nothing learned', () => {
    const v = decide({ text: [A, B, C, D].map((a) => a.value).join(' '), known: [], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.addresses).toEqual([A, B, C, D]);
    expect(v.learn).toEqual([]);
  });

  it('3 unrelated addresses → all learned', () => {
    const v = decide({ text: [A, B, C].map((a) => a.value).join(' '), known: [], lastCopy: null, now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A, B, C]);
  });
});

describe('decide with a trusted copy', () => {
  it('lookalike of the trusted copy with no lastCopy → danger copy-replaced', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: null, trustedCopy: trust([A], 9 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
    expect(v.learn).toEqual([]);
  });

  it('lookalike of the trusted copy while lastCopy holds an unrelated address → danger, one finding', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: copy([B], 1 * MIN), trustedCopy: trust([A], 2 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
  });

  it('lastCopy and trusted copy both catch it → one finding, the trusted one', () => {
    const A3 = evm('abc', '3', 'def012');
    const v = decide({ text: A2.value, known: [], lastCopy: copy([A3], 1 * MIN), trustedCopy: trust([A], 1 * MIN), now: NOW });
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
  });

  it('trusted copy older than 10 min → none, learned', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: null, trustedCopy: trust([A], 11 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([A2]);
  });

  it('pasted equals the trusted copy → none', () => {
    const v = decide({ text: A.value, known: [], lastCopy: null, trustedCopy: trust([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.findings).toEqual([]);
  });

  it('known pasted address is never flagged by the trusted copy', () => {
    const v = decide({ text: A2.value, known: [known(A2)], lastCopy: null, trustedCopy: trust([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('none');
  });
});

describe('swapsTrustedCopy', () => {
  it('lookalike of the trusted copy within 10 min → swap', () => {
    expect(swapsTrustedCopy(trust([A], 9 * MIN), [A2], NOW)).toBe(true);
    expect(swapsTrustedCopy(trust([B, A], 0), [C, A2], NOW)).toBe(true);
    expect(swapsTrustedCopy(trust([A], COPY_DANGER_MS), [A2], NOW)).toBe(true);
  });

  it('same, unrelated, none, expired or no trusted copy → no swap', () => {
    expect(swapsTrustedCopy(trust([A], 1 * MIN), [A], NOW)).toBe(false);
    expect(swapsTrustedCopy(trust([A], 1 * MIN), [B, C], NOW)).toBe(false);
    expect(swapsTrustedCopy(trust([A], 1 * MIN), [], NOW)).toBe(false);
    expect(swapsTrustedCopy(trust([A], COPY_DANGER_MS + 1), [A2], NOW)).toBe(false);
    expect(swapsTrustedCopy(null, [A2], NOW)).toBe(false);
  });
});

describe('trusted copy set', () => {
  const at = (set: TrustedEntry[]) => set.map((e) => [e.value, e.at]);

  it('merges append-only: earlier entries survive a later user event', () => {
    const s1 = mergeTrusted([], [A], NOW - 2 * MIN);
    const s2 = mergeTrusted(s1, [C], NOW);
    expect(at(s2)).toEqual([[A.value, NOW - 2 * MIN], [C.value, NOW]]);
  });

  it('re-copying an address refreshes it instead of duplicating', () => {
    const s = mergeTrusted(trust([A, B], 3 * MIN), [A], NOW);
    expect(at(s)).toEqual([[B.value, NOW - 3 * MIN], [A.value, NOW]]);
  });

  it('drops entries older than 10 minutes', () => {
    const s = mergeTrusted([...trust([A], COPY_DANGER_MS + 1), ...trust([B], 1 * MIN)], [C], NOW);
    expect(s.map((e) => e.value)).toEqual([B.value, C.value]);
    expect(activeTrusted([...trust([A], COPY_DANGER_MS + 1), ...trust([B], COPY_DANGER_MS)], NOW).map((e) => e.value)).toEqual([B.value]);
  });

  it('takes at most 5 addresses per event and keeps at most 200 overall (oldest dropped)', () => {
    expect(TRUSTED_EVENT_LIMIT).toBe(5);
    expect(TRUSTED_SET_LIMIT).toBe(200);
    const addr = (n: number): Address => ({ chain: 'EVM', value: '0x' + n.toString(16).padStart(40, '0') });
    expect(mergeTrusted([], [1, 2, 3, 4, 5, 6, 7].map(addr), NOW).map((e) => e.value)).toEqual([1, 2, 3, 4, 5].map((n) => addr(n).value));
    // 41 events x 5 addresses = 205 > 200: the first event's 5 addresses are evicted.
    let s: TrustedEntry[] = [];
    for (let i = 0; i < 41; i++) s = mergeTrusted(s, [1, 2, 3, 4, 5].map((n) => addr(i * 5 + n)), NOW - (41 - i) * 1000);
    expect(s).toHaveLength(200);
    expect(s.map((e) => e.value)).toEqual(Array.from({ length: 200 }, (_, k) => addr(k + 6).value));
  });

  it('a lookalike of ANOTHER trusted address is flagged even when p itself is trusted (other than p)', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: null, trustedCopy: trust([A, A2], 1 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
    expect(trustedLookalikes(trust([A, A2], 1 * MIN), [A2], NOW).map((e) => e.value)).toEqual([A.value]);
    expect(swapsTrustedCopy(trust([A, A2], 1 * MIN), [A2], NOW)).toBe(true);
  });

  it('lastCopy holding p and a lookalike of p does not exempt p', () => {
    const v = decide({ text: A2.value, known: [], lastCopy: copy([A, A2], 1 * MIN), now: NOW });
    expect(v.level).toBe('danger');
    expect(v.findings).toEqual([{ kind: 'copy-replaced', pasted: A2, other: A }]);
    expect(v.learn).toEqual([]);
  });

  it('an unrelated paste still learns; nothing similar to a trusted address is learned', () => {
    const v = decide({ text: B.value, known: [], lastCopy: null, trustedCopy: trust([A], 1 * MIN), now: NOW });
    expect(v.level).toBe('none');
    expect(v.learn).toEqual([B]);
  });
});
