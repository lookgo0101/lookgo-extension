import { base58Decode } from './base58';
import { sha256 } from './sha256';

export type Chain = 'TRON' | 'EVM';

export interface Address {
  chain: Chain;
  value: string;
}

// \b stops us from cutting an address-looking substring out of a longer alphanumeric run.
const TRON_RE = /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/g;
const EVM_RE = /\b0x[0-9a-fA-F]{40}\b/g;

/** Base58Check: 25 bytes, version 0x41, last 4 bytes = first 4 of double SHA-256 of the first 21. */
function validTron(s: string): boolean {
  const raw = base58Decode(s);
  if (!raw || raw.length !== 25 || raw[0] !== 0x41) return false;
  const sum = sha256(sha256(raw.subarray(0, 21)));
  for (let i = 0; i < 4; i++) if (sum[i] !== raw[21 + i]) return false;
  return true;
}

/** All valid addresses in `text`, in order of appearance, deduplicated. EVM values are lowercased. */
export function extractAddresses(text: string): Address[] {
  const found: { pos: number; addr: Address }[] = [];
  for (const m of text.matchAll(TRON_RE)) {
    if (validTron(m[0])) found.push({ pos: m.index, addr: { chain: 'TRON', value: m[0] } });
  }
  for (const m of text.matchAll(EVM_RE)) {
    found.push({ pos: m.index, addr: { chain: 'EVM', value: m[0].toLowerCase() } });
  }
  found.sort((a, b) => a.pos - b.pos);
  const seen = new Set<string>();
  const out: Address[] = [];
  for (const { addr } of found) {
    const key = `${addr.chain}:${addr.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(addr);
  }
  return out;
}

/** The whole (trimmed) string must be exactly one address. */
export function parseAddress(s: string): Address | null {
  const t = s.trim();
  const found = extractAddresses(t);
  if (found.length !== 1) return null;
  const a = found[0];
  return a.value.toLowerCase() === t.toLowerCase() ? a : null;
}

function body(a: Address): string {
  return a.chain === 'TRON' ? a.value.slice(1) : a.value.slice(2);
}

/**
 * Whether `b` looks like a lookalike (same head/tail, different middle) of `a`.
 * TRON: (first 3 and last 3 equal) or last 4 equal.
 * EVM (stricter than the server rule): (first 3 and last 3 equal) or last 6 equal.
 * Different chains or identical addresses are never similar.
 */
export function looksSimilar(a: Address, b: Address): boolean {
  if (a.chain !== b.chain || a.value === b.value) return false;
  const ba = body(a);
  const bb = body(b);
  if (ba.length < 8 || bb.length < 8) return false;
  const prefix3 = ba.slice(0, 3) === bb.slice(0, 3);
  const suffix3 = ba.slice(-3) === bb.slice(-3);
  if (prefix3 && suffix3) return true;
  const n = a.chain === 'TRON' ? 4 : 6;
  return ba.slice(-n) === bb.slice(-n);
}

/** Per-position difference; true = differs. Length is the longer string's; positions past the shorter are all true. */
export function diffMask(a: string, b: string): boolean[] {
  const len = Math.max(a.length, b.length);
  const min = Math.min(a.length, b.length);
  const out: boolean[] = [];
  for (let i = 0; i < len; i++) out.push(i >= min || a[i] !== b[i]);
  return out;
}

export function shortAddress(v: string): string {
  return `${v.slice(0, 6)}…${v.slice(-4)}`;
}
