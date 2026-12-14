import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

const A = { chain: 'EVM', value: '0x' + 'a'.repeat(40) };
const B = { chain: 'EVM', value: '0x' + 'b'.repeat(40) };

/** Fake chrome.storage whose initial `get` resolves only when the test says so (with whatever it returns). */
function stubChrome() {
  let listener: Listener | null = null;
  let resolveGet!: (v: Record<string, unknown>) => void;
  const sets: Record<string, unknown>[] = [];
  const chromeStub = {
    storage: {
      onChanged: { addListener: (l: Listener) => (listener = l) },
      local: {
        get: () => new Promise<Record<string, unknown>>((r) => (resolveGet = r)),
        set: async (v: Record<string, unknown>) => {
          sets.push(v);
        },
        remove: async () => {},
      },
    },
  };
  vi.stubGlobal('chrome', chromeStub);
  return {
    fire: (changes: Record<string, { newValue?: unknown }>) => listener!(changes, 'local'),
    resolveGet: (v: Record<string, unknown>) => resolveGet(v),
    sets,
  };
}

async function freshState() {
  vi.resetModules();
  return await import('../../src/content/state');
}

describe('initState', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('sanitizes malformed stored values instead of casting them', async () => {
    const c = stubChrome();
    const { state, initState } = await freshState();
    const p = initState();
    c.resolveGet({ known: 'garbage', lastCopy: { at: 'x', addresses: 7 }, settings: 'nope' });
    await p;
    expect(state).toMatchObject({ ready: true, known: [], lastCopy: null, settings: { enabled: true } });
  });

  it('a change delivered before the initial read resolves is not overwritten by the stale read', async () => {
    const c = stubChrome();
    const { state, initState } = await freshState();
    const p = initState();
    c.fire({ lastCopy: { newValue: { at: 5, addresses: [A] } }, known: { newValue: [B] } });
    c.resolveGet({}); // read issued before the change: stale
    await p;
    expect(state.lastCopy).toEqual({ at: 5, addresses: [A] });
    expect(state.known.map((k) => k.value)).toEqual([B.value]);
  });

  it('a local save before ready is not overwritten by the stale read', async () => {
    const c = stubChrome();
    const { state, initState, saveLastCopy } = await freshState();
    const p = initState();
    await saveLastCopy({ at: 7, addresses: [A] as never });
    c.resolveGet({ lastCopy: undefined });
    await p;
    expect(state.lastCopy).toEqual({ at: 7, addresses: [A] });
  });

  it('applies the read for keys that did not change meanwhile', async () => {
    const c = stubChrome();
    const { state, initState } = await freshState();
    const p = initState();
    c.fire({ lastCopy: { newValue: { at: 5, addresses: [A] } } });
    c.resolveGet({ known: [B], settings: { enabled: false } });
    await p;
    expect(state.known.map((k) => k.value)).toEqual([B.value]);
    expect(state.settings.enabled).toBe(false);
    expect(state.lastCopy?.at).toBe(5);
  });

  it('loads, sanitizes and follows the trusted copy set', async () => {
    const c = stubChrome();
    const { state, initState } = await freshState();
    const p = initState();
    c.resolveGet({ trustedCopy: [{ ...A, at: 3 }, { chain: 'EVM', value: 'nope', at: 4 }, { ...B }, { ...A, at: 1 }] });
    await p;
    expect(state.trustedCopy).toEqual([{ ...A, at: 3 }]);
    c.fire({ trustedCopy: { newValue: { at: 9, addresses: [B] } } }); // old single-record shape / garbage
    expect(state.trustedCopy).toEqual([]);
    c.fire({ trustedCopy: { newValue: [{ ...B, at: 9 }] } });
    expect(state.trustedCopy).toEqual([{ ...B, at: 9 }]);
  });

  it('a trusted copy before ready is queued and merged into the stored set, never replacing it', async () => {
    const c = stubChrome();
    const { state, initState, addTrusted } = await freshState();
    const now = Date.now();
    const p = initState();
    addTrusted([B as never], now);
    // Nothing is written while the stored set is unknown.
    expect(c.sets.filter((v) => 'trustedCopy' in v)).toEqual([]);
    c.resolveGet({ trustedCopy: [{ ...A, at: now - 1000 }] });
    await p;
    expect(state.trustedCopy).toEqual([{ ...A, at: now - 1000 }, { ...B, at: now }]);
    const written = c.sets.filter((v) => 'trustedCopy' in v);
    expect(written).toEqual([{ trustedCopy: [{ ...A, at: now - 1000 }, { ...B, at: now }] }]);
  });

  it('after ready, addTrusted merges and saves', async () => {
    const c = stubChrome();
    const { state, initState, addTrusted } = await freshState();
    const now = Date.now();
    const p = initState();
    c.resolveGet({ trustedCopy: [{ ...A, at: now - 1000 }] });
    await p;
    addTrusted([B as never], now);
    expect(state.trustedCopy).toEqual([{ ...A, at: now - 1000 }, { ...B, at: now }]);
    expect(c.sets.at(-1)).toEqual({ trustedCopy: [{ ...A, at: now - 1000 }, { ...B, at: now }] });
  });
});
