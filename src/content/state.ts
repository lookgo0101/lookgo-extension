import type { Settings, KnownAddress, CopyRecord, Incident, TrustedEntry } from '../core/data';
import type { Address } from '../core/address';
import { STORAGE_KEYS, INCIDENT_LIMIT, pushIncident, sanitizeCopyRecord, sanitizeKnown, sanitizeTrusted } from '../core/data';
import { mergeTrusted } from '../core/decide';

export const state: {
  ready: boolean;
  settings: Settings;
  known: KnownAddress[];
  lastCopy: CopyRecord | null;
  /** Append-only set of addresses the user copied themselves (user-only events), see mergeTrusted. */
  trustedCopy: TrustedEntry[];
} = {
  ready: false,
  settings: { enabled: true },
  known: [],
  lastCopy: null,
  trustedCopy: [],
};

// Stored values may be malformed (older versions, manual edits): validate instead of casting,
// so the synchronous paste handler only ever sees well-formed data.
function applySettings(v: unknown): void {
  const enabled = v && typeof v === 'object' ? (v as Partial<Settings>).enabled : undefined;
  state.settings = { enabled: enabled !== false };
}

function applyKnown(v: unknown): void {
  state.known = sanitizeKnown(v);
}

function applyLastCopy(v: unknown): void {
  state.lastCopy = sanitizeCopyRecord(v);
}

function applyTrustedCopy(v: unknown): void {
  state.trustedCopy = sanitizeTrusted(v);
}

/**
 * Keys whose in-memory value was set (by onChanged or a local save) while the initial read was in flight.
 * That read may return a value from before the change, so it must not overwrite them.
 */
const freshBeforeReady = new Set<string>();

function markFresh(key: string): void {
  if (!state.ready) freshBeforeReady.add(key);
}

export async function initState(): Promise<void> {
  // Register the listener first so no change between the read and `ready` is lost.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (STORAGE_KEYS.settings in changes) {
      markFresh(STORAGE_KEYS.settings);
      applySettings(changes[STORAGE_KEYS.settings]!.newValue);
    }
    if (STORAGE_KEYS.known in changes) {
      markFresh(STORAGE_KEYS.known);
      applyKnown(changes[STORAGE_KEYS.known]!.newValue);
    }
    if (STORAGE_KEYS.lastCopy in changes) {
      markFresh(STORAGE_KEYS.lastCopy);
      applyLastCopy(changes[STORAGE_KEYS.lastCopy]!.newValue);
    }
    if (STORAGE_KEYS.trustedCopy in changes) {
      markFresh(STORAGE_KEYS.trustedCopy);
      applyTrustedCopy(changes[STORAGE_KEYS.trustedCopy]!.newValue);
    }
  });
  const got = await chrome.storage.local.get([
    STORAGE_KEYS.settings,
    STORAGE_KEYS.known,
    STORAGE_KEYS.lastCopy,
    STORAGE_KEYS.trustedCopy,
  ]);
  if (!freshBeforeReady.has(STORAGE_KEYS.settings)) applySettings(got[STORAGE_KEYS.settings]);
  if (!freshBeforeReady.has(STORAGE_KEYS.known)) applyKnown(got[STORAGE_KEYS.known]);
  if (!freshBeforeReady.has(STORAGE_KEYS.lastCopy)) applyLastCopy(got[STORAGE_KEYS.lastCopy]);
  if (!freshBeforeReady.has(STORAGE_KEYS.trustedCopy)) applyTrustedCopy(got[STORAGE_KEYS.trustedCopy]);
  freshBeforeReady.clear();
  state.ready = true;
  flushPendingTrusted();
}

/** Memory first, then storage. */
export async function saveKnown(list: KnownAddress[]): Promise<void> {
  markFresh(STORAGE_KEYS.known);
  state.known = list;
  await chrome.storage.local.set({ [STORAGE_KEYS.known]: list });
}

export async function saveLastCopy(rec: CopyRecord | null): Promise<void> {
  markFresh(STORAGE_KEYS.lastCopy);
  state.lastCopy = rec;
  if (rec) await chrome.storage.local.set({ [STORAGE_KEYS.lastCopy]: rec });
  else await chrome.storage.local.remove(STORAGE_KEYS.lastCopy);
}

/** User-only copy events that happened before the stored set was loaded, merged once it is. */
const pendingTrusted: { addresses: Address[]; at: number }[] = [];

function ignoreStorageError(): void {
  // extension context invalidated (e.g. extension reloaded); memory state is still updated
}

function saveTrusted(set: TrustedEntry[]): void {
  state.trustedCopy = set;
  void chrome.storage.local.set({ [STORAGE_KEYS.trustedCopy]: set }).then(undefined, ignoreStorageError);
}

function flushPendingTrusted(): void {
  if (pendingTrusted.length === 0) return;
  let set = state.trustedCopy;
  for (const { addresses, at } of pendingTrusted.splice(0)) set = mergeTrusted(set, addresses, at);
  saveTrusted(set);
}

/**
 * Adds the addresses of one user-only copy event to the shared trusted set (see mergeTrusted). The set is shared
 * through storage, so merging against a not-yet-loaded (empty) in-memory set would overwrite the stored one:
 * before ready the event is queued and merged right after the initial read.
 */
export function addTrusted(addresses: Address[], now: number): void {
  if (addresses.length === 0) return;
  if (!state.ready) {
    pendingTrusted.push({ addresses, at: now });
    return;
  }
  saveTrusted(mergeTrusted(state.trustedCopy, addresses, now));
}

export async function appendIncident(inc: Incident): Promise<void> {
  // Incidents are not cached in memory, so read-modify-write storage.
  const got = await chrome.storage.local.get(STORAGE_KEYS.incidents);
  const cur = Array.isArray(got[STORAGE_KEYS.incidents]) ? (got[STORAGE_KEYS.incidents] as Incident[]) : [];
  const next = pushIncident(cur, inc).slice(0, INCIDENT_LIMIT);
  await chrome.storage.local.set({ [STORAGE_KEYS.incidents]: next });
}
