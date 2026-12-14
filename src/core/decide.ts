import { extractAddresses, looksSimilar, type Address } from './address';
import {
  sameAddress, TRUSTED_EVENT_LIMIT, TRUSTED_SET_LIMIT, type CopyRecord, type KnownAddress, type TrustedEntry,
} from './data';

export const COPY_DANGER_MS = 10 * 60_000;
export const COPY_NOTICE_MS = 2 * 60_000;
/** A paste with more addresses than this (a list, a bulk import) teaches nothing. */
export const LEARN_MAX_ADDRESSES = 3;

export type FindingKind = 'lookalike-known' | 'copy-replaced' | 'copy-mismatch';

export interface Finding {
  kind: FindingKind;
  pasted: Address;
  other: Address;
  known?: KnownAddress;
}

export interface Verdict {
  level: 'none' | 'notice' | 'danger';
  findings: Finding[];
  addresses: Address[];
  /**
   * Addresses to remember as learned; non-empty only when level === 'none'. Never more than LEARN_MAX_ADDRESSES,
   * and never an address that looks like another one in the same paste (one paste must not learn a lookalike pair).
   */
  learn: Address[];
}

export function decide(input: {
  text: string;
  known: KnownAddress[];
  lastCopy: CopyRecord | null;
  /**
   * What the user copied themselves (written only from user-only events). Checked independently of lastCopy,
   * which a page may clear or overwrite through channels the extension cannot see (e.g. clipboard.write).
   */
  trustedCopy?: TrustedEntry[] | null;
  now: number;
}): Verdict {
  const { known, lastCopy, now } = input;
  const trusted = activeTrusted(input.trustedCopy, now);
  const addresses = extractAddresses(input.text);
  const findings: Finding[] = [];
  const age = lastCopy ? now - lastCopy.at : Infinity;

  for (const p of addresses) {
    if (known.some((k) => sameAddress(k, p))) continue;

    const lookalike = known.find((k) => looksSimilar(k, p));
    if (lookalike) {
      findings.push({ kind: 'lookalike-known', pasted: p, other: { chain: lookalike.chain, value: lookalike.value }, known: lookalike });
      continue;
    }

    // A lookalike of ANY address the user copied themselves is copy-replaced, whatever lastCopy says, and even
    // when p itself was copied too (a hidden lookalike inside the selection). One finding per address.
    const swapped = trusted.find((q) => looksSimilar(q, p));
    if (swapped) {
      findings.push({ kind: 'copy-replaced', pasted: p, other: plain(swapped) });
      continue;
    }

    if (!lastCopy || age > COPY_DANGER_MS) continue;

    // Same "other than p" rule: having copied p too does not exempt it while a lookalike of it was copied.
    const similar = lastCopy.addresses.find((c) => looksSimilar(c, p));
    if (similar) {
      findings.push({ kind: 'copy-replaced', pasted: p, other: similar });
    } else if (lastCopy.addresses.some((c) => sameAddress(c, p))) {
      continue;
    } else if (age <= COPY_NOTICE_MS && lastCopy.addresses.length > 0) {
      findings.push({ kind: 'copy-mismatch', pasted: p, other: lastCopy.addresses[0]! });
    }
  }

  const level = findings.some((f) => f.kind !== 'copy-mismatch')
    ? 'danger'
    : findings.length > 0
      ? 'notice'
      : 'none';
  return { level, findings, addresses, learn: level === 'none' ? learnable(addresses, trusted) : [] };
}

function plain(a: Address): Address {
  return { chain: a.chain, value: a.value };
}

/** Never learn a paste of many addresses, a lookalike of another pasted address, or a lookalike of a trusted copy. */
function learnable(addresses: Address[], trusted: TrustedEntry[]): Address[] {
  if (addresses.length > LEARN_MAX_ADDRESSES) return [];
  return addresses.filter((a) => !addresses.some((b) => looksSimilar(a, b)) && !trusted.some((q) => looksSimilar(q, a)));
}

/** Entries of the trusted copy set still inside COPY_DANGER_MS. */
export function activeTrusted(set: TrustedEntry[] | null | undefined, now: number): TrustedEntry[] {
  return (set ?? []).filter((e) => now - e.at <= COPY_DANGER_MS);
}

/**
 * Adds the addresses of one user-only copy event (first TRUSTED_EVENT_LIMIT) to the set. Append-only: existing
 * entries are kept (re-copied ones refreshed), expired ones dropped, and beyond TRUSTED_SET_LIMIT the oldest go.
 */
export function mergeTrusted(set: TrustedEntry[] | null | undefined, addresses: Address[], now: number): TrustedEntry[] {
  const added = addresses.slice(0, TRUSTED_EVENT_LIMIT);
  const kept = activeTrusted(set, now).filter((e) => !added.some((a) => sameAddress(a, e)));
  const out = [...kept, ...added.map((a) => ({ chain: a.chain, value: a.value, at: now }))];
  out.sort((a, b) => a.at - b.at);
  return out.slice(-TRUSTED_SET_LIMIT);
}

/**
 * The trusted addresses (within COPY_DANGER_MS) that one of `addresses` looks like (but is not). Non-empty means a
 * page-reported write of `addresses` swaps what the user copied themselves and must never replace the copy record.
 */
export function trustedLookalikes(trusted: TrustedEntry[] | null | undefined, addresses: Address[], now: number): TrustedEntry[] {
  return activeTrusted(trusted, now).filter((q) => addresses.some((p) => looksSimilar(q, p)));
}

export function swapsTrustedCopy(trusted: TrustedEntry[] | null | undefined, addresses: Address[], now: number): boolean {
  return trustedLookalikes(trusted, addresses, now).length > 0;
}
