import { describe, expect, it } from 'vitest';
import type { Address } from '../../src/core/address';
import {
  COPY_ADDRESS_LIMIT, INCIDENT_LIMIT, KNOWN_LIMIT, makeCopyRecord, pushIncident, removeKnown, sameAddress, sanitizeCopyRecord, sanitizeKnown, upsertKnown,
  type Incident, type KnownAddress,
} from '../../src/core/data';

const addr = (n: number): Address => ({ chain: 'EVM', value: '0x' + n.toString(16).padStart(40, '0') });
const known = (n: number, over: Partial<KnownAddress> = {}): KnownAddress => ({
  ...addr(n), label: '', source: 'learned', addedAt: n, lastUsedAt: n, ...over,
});

describe('sameAddress', () => {
  it('requires same chain and value', () => {
    expect(sameAddress(addr(1), addr(1))).toBe(true);
    expect(sameAddress(addr(1), addr(2))).toBe(false);
    expect(sameAddress({ chain: 'TRON', value: 'x' }, { chain: 'EVM', value: 'x' })).toBe(false);
  });
});

describe('upsertKnown', () => {
  it('adds a new entry', () => {
    const out = upsertKnown([], addr(1), { source: 'manual', label: 'Bob', now: 100 });
    expect(out).toEqual([{ ...addr(1), label: 'Bob', source: 'manual', addedAt: 100, lastUsedAt: 100 }]);
  });

  it('updates lastUsedAt on existing entry without mutating input', () => {
    const list = [known(1)];
    const out = upsertKnown(list, addr(1), { source: 'learned', now: 500 });
    expect(out[0]!.lastUsedAt).toBe(500);
    expect(out[0]!.addedAt).toBe(1);
    expect(list[0]!.lastUsedAt).toBe(1);
    expect(out).toHaveLength(1);
  });

  it('upgrades learned to manual and never downgrades', () => {
    const up = upsertKnown([known(1)], addr(1), { source: 'manual', now: 5 });
    expect(up[0]!.source).toBe('manual');
    const same = upsertKnown(up, addr(1), { source: 'learned', now: 6 });
    expect(same[0]!.source).toBe('manual');
  });

  it('overwrites label only when non-empty', () => {
    const list = [known(1, { label: 'old' })];
    expect(upsertKnown(list, addr(1), { source: 'learned', now: 5 })[0]!.label).toBe('old');
    expect(upsertKnown(list, addr(1), { source: 'learned', label: '', now: 5 })[0]!.label).toBe('old');
    expect(upsertKnown(list, addr(1), { source: 'manual', label: 'new', now: 5 })[0]!.label).toBe('new');
  });

  it('evicts oldest learned (not manual, even if older) when over limit', () => {
    const list: KnownAddress[] = [known(1, { source: 'manual', lastUsedAt: 0 })];
    for (let i = 2; i <= KNOWN_LIMIT; i++) list.push(known(i, { lastUsedAt: 1000 + i }));
    expect(list).toHaveLength(KNOWN_LIMIT);
    const out = upsertKnown(list, addr(9999), { source: 'learned', now: 99999 });
    expect(out).toHaveLength(KNOWN_LIMIT);
    expect(out.some((k) => sameAddress(k, addr(1)))).toBe(true);
    expect(out.some((k) => sameAddress(k, addr(2)))).toBe(false); // oldest learned
    expect(out.some((k) => sameAddress(k, addr(9999)))).toBe(true);
  });

  it('does not evict when everything is manual', () => {
    const list: KnownAddress[] = [];
    for (let i = 1; i <= KNOWN_LIMIT; i++) list.push(known(i, { source: 'manual' }));
    const out = upsertKnown(list, addr(9999), { source: 'manual', now: 1 });
    expect(out).toHaveLength(KNOWN_LIMIT + 1);
  });
});

describe('removeKnown', () => {
  it('removes the matching entry only', () => {
    const list = [known(1), known(2)];
    const out = removeKnown(list, addr(1));
    expect(out).toEqual([known(2)]);
    expect(list).toHaveLength(2);
  });
});

describe('pushIncident', () => {
  const inc = (n: number): Incident => ({
    at: n, host: 'h', kind: 'lookalike-known', pasted: 'p', other: 'o', outcome: 'cancelled',
  });
  it('puts newest first and truncates to limit', () => {
    let list: Incident[] = [];
    for (let i = 0; i < INCIDENT_LIMIT + 5; i++) list = pushIncident(list, inc(i));
    expect(list).toHaveLength(INCIDENT_LIMIT);
    expect(list[0]!.at).toBe(INCIDENT_LIMIT + 4);
    expect(list[INCIDENT_LIMIT - 1]!.at).toBe(5);
  });
});

describe('sanitizeKnown', () => {
  const ok = { chain: 'EVM', value: '0x' + 'a'.repeat(40), label: 'Bob', source: 'manual', addedAt: 1, lastUsedAt: 2 };

  it('treats non-arrays as empty', () => {
    for (const v of [undefined, null, 'x', 5, { 0: ok }]) expect(sanitizeKnown(v)).toEqual([]);
  });

  it('keeps valid entries and drops malformed ones', () => {
    const bad = [null, 'x', 5, {}, { ...ok, chain: 'BTC' }, { ...ok, value: 7 }, { ...ok, value: '0x123' },
      { ...ok, chain: 'TRON' }];
    expect(sanitizeKnown([...bad, ok])).toEqual([ok]);
  });

  it('normalizes optional fields and EVM case', () => {
    const out = sanitizeKnown([{ chain: 'EVM', value: '0x' + 'A'.repeat(40) }]);
    expect(out).toEqual([{ chain: 'EVM', value: '0x' + 'a'.repeat(40), label: '', source: 'learned', addedAt: 0, lastUsedAt: 0 }]);
  });

  it('accepts TRON-shaped values', () => {
    const v = 'T' + '1'.repeat(33);
    expect(sanitizeKnown([{ ...ok, chain: 'TRON', value: v }])[0]!.value).toBe(v);
  });
});

describe('sanitizeCopyRecord', () => {
  const a = { chain: 'EVM', value: '0x' + 'b'.repeat(40) };

  it('returns null for malformed values', () => {
    for (const v of [undefined, null, 'x', {}, { at: 1 }, { at: 'x', addresses: [a] }, { at: 1, addresses: 'x' },
      { at: 1, addresses: [] }, { at: 1, addresses: [{ chain: 'EVM', value: 'nope' }] }, { at: NaN, addresses: [a] }]) {
      expect(sanitizeCopyRecord(v)).toBeNull();
    }
  });

  it('keeps valid addresses only', () => {
    expect(sanitizeCopyRecord({ at: 5, addresses: [null, a, { chain: 'X', value: 'y' }] })).toEqual({ at: 5, addresses: [a] });
  });
});

describe('makeCopyRecord', () => {
  it('null when there is no address', () => {
    expect(makeCopyRecord([], 7)).toBeNull();
  });

  it('keeps at most COPY_ADDRESS_LIMIT (5) addresses, first ones win', () => {
    expect(COPY_ADDRESS_LIMIT).toBe(5);
    const list = [1, 2, 3, 4, 5, 6, 7].map(addr);
    expect(makeCopyRecord(list, 7)).toEqual({ at: 7, addresses: list.slice(0, 5) });
  });

  it('stored records are capped too', () => {
    const list = [1, 2, 3, 4, 5, 6].map(addr);
    expect(sanitizeCopyRecord({ at: 1, addresses: list })).toEqual({ at: 1, addresses: list.slice(0, 5) });
  });
});
