import { parseAddress, shortAddress } from '../core/address';
import {
  removeKnown,
  sanitizeKnown,
  STORAGE_KEYS,
  upsertKnown,
  type Incident,
  type KnownAddress,
} from '../core/data';
import { t } from '../core/i18n';

// All stored / user-provided text is written with textContent or element properties; never innerHTML.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const KINDS: Record<string, string> = {
  'lookalike-known': 'kindLookalikeKnown',
  'copy-replaced': 'kindCopyReplaced',
  'copy-mismatch': 'kindCopyMismatch',
};

/** Stored `incidents` -> displayable list; malformed entries are dropped. Order is kept (stored newest first). */
function sanitizeIncidents(v: unknown): Incident[] {
  if (!Array.isArray(v)) return [];
  const out: Incident[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const i = raw as Record<string, unknown>;
    if (typeof i.at !== 'number' || !Number.isFinite(i.at) || typeof i.host !== 'string') continue;
    if (typeof i.kind !== 'string' || !(i.kind in KINDS)) continue;
    out.push({
      at: i.at,
      host: i.host,
      kind: i.kind as Incident['kind'],
      pasted: typeof i.pasted === 'string' ? i.pasted : '',
      other: typeof i.other === 'string' ? i.other : '',
      outcome: i.outcome === 'pasted' ? 'pasted' : 'cancelled',
    });
  }
  return out;
}

async function loadKnown(): Promise<KnownAddress[]> {
  const r = await chrome.storage.local.get(STORAGE_KEYS.known);
  return sanitizeKnown(r[STORAGE_KEYS.known]);
}

/** Re-reads storage right before writing so concurrent content-script writes are not clobbered wholesale. */
async function mutateKnown(fn: (list: KnownAddress[]) => KnownAddress[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.known]: fn(await loadKnown()) });
}

function renderKnown(list: KnownAddress[]): void {
  const ul = $('known-list');
  ul.replaceChildren();
  $('known-empty').hidden = list.length > 0;
  const sorted = [...list].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  for (const k of sorted) {
    const li = el('li');
    const row = el('div', 'row');
    row.append(el('span', 'chain', k.chain), el('span', 'addr', shortAddress(k.value)));

    const input = el('input', 'label');
    input.type = 'text';
    input.value = k.label;
    input.maxLength = 40;
    input.placeholder = t('labelPlaceholder');
    input.setAttribute('aria-label', t('labelAria'));
    input.title = k.value;
    input.addEventListener('change', () => {
      const label = input.value.trim();
      // Edit in place: source / timestamps stay as they are (unlike upsertKnown, which would touch lastUsedAt).
      void mutateKnown((cur) =>
        cur.map((e) => (e.chain === k.chain && e.value === k.value ? { ...e, label } : e)),
      );
    });

    const del = el('button', 'del', t('delBtn'));
    del.type = 'button';
    del.addEventListener('click', () => void mutateKnown((cur) => removeKnown(cur, k)));
    row.append(input, del);

    const source = k.source === 'manual' ? t('sourceManual') : t('sourceLearned');
    const date = k.addedAt > 0 ? new Date(k.addedAt).toLocaleDateString() : '-';
    li.append(row, el('div', 'meta', t('knownMeta', [source, date])));
    ul.append(li);
  }
}

function renderIncidents(list: Incident[]): void {
  const ul = $('incident-list');
  ul.replaceChildren();
  $('incident-empty').hidden = list.length > 0;
  for (const i of list) {
    const li = el('li');
    const head = el('div', 'row');
    head.append(
      el('span', 'meta', new Date(i.at).toLocaleString()),
      el('span', 'host', i.host),
      el('span', i.outcome === 'pasted' ? 'outcome-pasted' : 'outcome-cancelled', t(i.outcome === 'pasted' ? 'outcomePasted' : 'outcomeCancelled')),
    );
    const detail = el('div', 'meta');
    detail.append(
      el('span', undefined, t(KINDS[i.kind]!) + ' · ' + t('incidentPasted') + ' '),
      el('span', 'addr', i.pasted ? shortAddress(i.pasted) : '-'),
      el('span', undefined, ' · ' + t('incidentOther') + ' '),
      el('span', 'addr', i.other ? shortAddress(i.other) : '-'),
    );
    li.append(head, detail);
    ul.append(li);
  }
}

async function render(): Promise<void> {
  const r = await chrome.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.known, STORAGE_KEYS.incidents]);
  const s = r[STORAGE_KEYS.settings] as { enabled?: unknown } | undefined;
  $<HTMLInputElement>('enabled').checked = !(s && typeof s === 'object' && s.enabled === false);
  // Don't clobber a label the user is typing in when another storage write triggers a re-render.
  if (!(document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains('label'))) {
    renderKnown(sanitizeKnown(r[STORAGE_KEYS.known]));
  }
  renderIncidents(sanitizeIncidents(r[STORAGE_KEYS.incidents]));
}

function initStaticText(): void {
  document.title = t('extName');
  $('title').textContent = t('extName');
  $('enabled-text').textContent = t('popupEnabled');
  $('enabled-hint').textContent = t('popupEnabledHint');
  $('known-title').textContent = t('knownTitle');
  $('known-empty').textContent = t('knownEmpty');
  $<HTMLInputElement>('add-address').placeholder = t('addAddressPlaceholder');
  $<HTMLInputElement>('add-label').placeholder = t('addLabelPlaceholder');
  $('add-btn').textContent = t('addBtn');
  $('incidents-title').textContent = t('incidentsTitle');
  $('incident-empty').textContent = t('incidentsEmpty');
  $('limits').textContent = t('limitsNote');
  $('link-desktop').textContent = t('linkDesktop');
  $('link-github').textContent = t('linkGithub');
}

function init(): void {
  initStaticText();

  $<HTMLInputElement>('enabled').addEventListener('change', (e) => {
    const enabled = (e.target as HTMLInputElement).checked;
    void chrome.storage.local.set({ [STORAGE_KEYS.settings]: { enabled } });
  });

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const addrInput = $<HTMLInputElement>('add-address');
    const labelInput = $<HTMLInputElement>('add-label');
    const parsed = parseAddress(addrInput.value);
    if (!parsed) {
      $('add-error').textContent = t('addInvalid');
      return;
    }
    $('add-error').textContent = '';
    const label = labelInput.value.trim();
    void mutateKnown((cur) => upsertKnown(cur, parsed, { source: 'manual', label, now: Date.now() })).then(() => {
      addrInput.value = '';
      labelInput.value = '';
    });
  });

  chrome.storage.onChanged.addListener((_c, area) => {
    if (area === 'local') void render();
  });
  void render();
}

init();
