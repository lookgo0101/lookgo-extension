import type { Address } from './address';
import type { FindingKind } from './decide';

export type Source = 'manual' | 'learned';

export interface KnownAddress extends Address {
  label: string;
  source: Source;
  addedAt: number;
  lastUsedAt: number;
}

export interface CopyRecord {
  addresses: Address[];
  at: number;
}

/** One address the user copied themselves (from a user-only event), and when. */
export interface TrustedEntry extends Address {
  at: number;
}

export interface Incident {
  at: number;
  host: string;
  kind: FindingKind;
  pasted: string;
  other: string;
  outcome: 'cancelled' | 'pasted';
}

export interface Settings {
  enabled: boolean;
}

export const KNOWN_LIMIT = 500;
export const INCIDENT_LIMIT = 50;
/** A copy record keeps at most this many addresses (extra ones are ignored). */
export const COPY_ADDRESS_LIMIT = 5;
/** The trusted copy set takes at most this many addresses per user event ... */
export const TRUSTED_EVENT_LIMIT = 5;
/** ... and keeps at most this many entries overall (oldest dropped). */
export const TRUSTED_SET_LIMIT = 200;

export const STORAGE_KEYS = {
  settings: 'settings',
  known: 'known',
  lastCopy: 'lastCopy',
  /** The addresses the user last copied themselves (trusted copy/cut or copy shortcut); guards against page swaps. */
  trustedCopy: 'trustedCopy',
  incidents: 'incidents',
} as const;

/** Same chain and same value (EVM values are already lowercased by extraction). */
export function sameAddress(a: Address, b: Address): boolean {
  return a.chain === b.chain && a.value === b.value;
}

/**
 * Insert or touch an entry. Existing: refresh lastUsedAt, upgrade learned -> manual (never downgrade),
 * overwrite label when non-empty. Over KNOWN_LIMIT: drop the learned entry with the oldest lastUsedAt
 * (manual entries are never evicted). Returns a new array.
 */
export function upsertKnown(
  list: KnownAddress[],
  addr: Address,
  opts: { source: Source; label?: string; now: number },
): KnownAddress[] {
  const idx = list.findIndex((k) => sameAddress(k, addr));
  let out: KnownAddress[];
  if (idx >= 0) {
    const cur = list[idx]!;
    const next: KnownAddress = {
      ...cur,
      lastUsedAt: opts.now,
      source: opts.source === 'manual' ? 'manual' : cur.source,
      label: opts.label ? opts.label : cur.label,
    };
    out = list.slice();
    out[idx] = next;
    return out;
  }
  out = [
    ...list,
    {
      chain: addr.chain,
      value: addr.value,
      label: opts.label ?? '',
      source: opts.source,
      addedAt: opts.now,
      lastUsedAt: opts.now,
    },
  ];
  while (out.length > KNOWN_LIMIT) {
    let oldest = -1;
    for (let i = 0; i < out.length; i++) {
      const k = out[i]!;
      if (k.source !== 'learned') continue;
      if (oldest < 0 || k.lastUsedAt < out[oldest]!.lastUsedAt) oldest = i;
    }
    if (oldest < 0) break; // only manual entries left: never evict them
    out.splice(oldest, 1);
  }
  return out;
}

export function removeKnown(list: KnownAddress[], addr: Address): KnownAddress[] {
  return list.filter((k) => !sameAddress(k, addr));
}

/** Newest first, truncated to INCIDENT_LIMIT. */
export function pushIncident(list: Incident[], inc: Incident): Incident[] {
  return [inc, ...list].slice(0, INCIDENT_LIMIT);
}

const SHAPES: Record<string, RegExp> = {
  TRON: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
  EVM: /^0x[0-9a-fA-F]{40}$/,
};

/** Validates the shape of a stored address (no checksum re-check); EVM values are lowercased. */
function sanitizeAddress(v: unknown): Address | null {
  if (!v || typeof v !== 'object') return null;
  const { chain, value } = v as { chain?: unknown; value?: unknown };
  if (typeof chain !== 'string' || typeof value !== 'string') return null;
  const re = SHAPES[chain];
  if (!re || !re.test(value)) return null;
  return { chain: chain as Address['chain'], value: chain === 'EVM' ? value.toLowerCase() : value };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Stored `known` -> clean list: non-arrays become [], malformed entries are dropped, missing fields defaulted. */
export function sanitizeKnown(v: unknown): KnownAddress[] {
  if (!Array.isArray(v)) return [];
  const out: KnownAddress[] = [];
  for (const item of v) {
    const addr = sanitizeAddress(item);
    if (!addr) continue;
    const e = item as Partial<Record<keyof KnownAddress, unknown>>;
    out.push({
      ...addr,
      label: typeof e.label === 'string' ? e.label : '',
      source: e.source === 'manual' ? 'manual' : 'learned',
      addedAt: num(e.addedAt),
      lastUsedAt: num(e.lastUsedAt),
    });
  }
  return out;
}

/** The copy record for a copy that contained `addresses` (capped to COPY_ADDRESS_LIMIT), or null when there are none. */
export function makeCopyRecord(addresses: Address[], now: number): CopyRecord | null {
  return addresses.length > 0 ? { addresses: addresses.slice(0, COPY_ADDRESS_LIMIT), at: now } : null;
}

/** Stored `lastCopy` -> clean record, or null when malformed or holding no valid address. */
export function sanitizeCopyRecord(v: unknown): CopyRecord | null {
  if (!v || typeof v !== 'object') return null;
  const { at, addresses } = v as { at?: unknown; addresses?: unknown };
  if (typeof at !== 'number' || !Number.isFinite(at) || !Array.isArray(addresses)) return null;
  const clean = addresses.map(sanitizeAddress).filter((a): a is Address => a !== null);
  return clean.length > 0 ? { at, addresses: clean.slice(0, COPY_ADDRESS_LIMIT) } : null;
}

/** Stored `trustedCopy` -> clean set: non-arrays become [], malformed entries dropped, one entry per address (newest), oldest beyond TRUSTED_SET_LIMIT dropped. */
export function sanitizeTrusted(v: unknown): TrustedEntry[] {
  if (!Array.isArray(v)) return [];
  const out: TrustedEntry[] = [];
  for (const item of v) {
    const addr = sanitizeAddress(item);
    const at = (item as { at?: unknown } | null)?.at;
    if (!addr || typeof at !== 'number' || !Number.isFinite(at)) continue;
    const dup = out.findIndex((e) => sameAddress(e, addr));
    if (dup >= 0) {
      if (out[dup]!.at >= at) continue;
      out.splice(dup, 1);
    }
    out.push({ ...addr, at });
  }
  out.sort((a, b) => a.at - b.at);
  return out.slice(-TRUSTED_SET_LIMIT);
}
