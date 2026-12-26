// 내 기록(응모 상태, 메모, 직접 넣은 접수 일정 등) 저장 + GitHub 비공개 저장소로 기기 간 동기화
import { b64encode, b64decode, debounce } from './util.js';

const KEY = 'cc.my.v1';
const SYNC_KEY = 'cc.sync.v1';

const empty = () => ({ v: 1, ev: {}, custom: {}, settings: { u: 0, favorites: [], rate: 9.0, home: 'ICN' } });

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 불가(사생활 보호 모드 등) */ } }

let state = (() => {
  try { return { ...empty(), ...JSON.parse(safeGet(KEY)) }; } catch { return empty(); }
})();
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const notify = () => listeners.forEach((fn) => fn(state));

export const getState = () => state;
export const evState = (id) => state.ev[id] || {};
export const settings = () => state.settings;

function save({ push = true } = {}) {
  safeSet(KEY, JSON.stringify(state));
  notify();
  if (push && syncConfig().token) schedulePush();
}

export function updateEv(id, patch) {
  state.ev[id] = { ...state.ev[id], ...patch, u: Date.now() };
  save();
}
// 수집에서 같은 공연이 합쳐져 번호가 바뀌었을 때 내 표시를 새 번호로 옮김 (옛 번호에는 옮긴 곳만 남김)
export function moveEv(fromId, toId) {
  const v = state.ev[fromId];
  if (!v || v.movedTo || (state.ev[toId] && Object.keys(state.ev[toId]).length)) return false;
  const { snap, ...rest } = v;
  state.ev[toId] = { ...rest, u: Date.now() };
  state.ev[fromId] = { movedTo: toId, u: Date.now() };
  save();
  return true;
}
export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch, u: Date.now() };
  save();
}
export function upsertCustom(ev) {
  state.custom[ev.id] = { ...ev, u: Date.now() };
  save();
}
export function removeCustom(id) {
  state.custom[id] = { id, deleted: true, u: Date.now() };
  save();
}
export function replaceAll(next) {
  state = merge(state, next);
  save();
}

// 항목별로 더 최근에 고친 쪽을 남긴다
export function merge(a, b) {
  const pick = (x, y) => (!x ? y : !y ? x : (y.u || 0) > (x.u || 0) ? y : x);
  const out = empty();
  for (const k of new Set([...Object.keys(a.ev || {}), ...Object.keys(b.ev || {})])) out.ev[k] = pick(a.ev?.[k], b.ev?.[k]);
  for (const k of new Set([...Object.keys(a.custom || {}), ...Object.keys(b.custom || {})])) out.custom[k] = pick(a.custom?.[k], b.custom?.[k]);
  out.settings = { ...empty().settings, ...pick(a.settings, b.settings) };
  return out;
}

// ---------- GitHub 동기화 ----------
export function syncConfig() {
  try { return { path: 'my-concerts.json', ...JSON.parse(safeGet(SYNC_KEY)) }; } catch { return { path: 'my-concerts.json' }; }
}
export function setSyncConfig(cfg) { safeSet(SYNC_KEY, JSON.stringify(cfg)); }

async function gh(method, repo, path, body) {
  const { token } = syncConfig();
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 120)}`);
  return res.json();
}

export async function readRepoJson(repo, path) {
  const r = await gh('GET', repo, path);
  return r ? { sha: r.sha, data: JSON.parse(b64decode(r.content)) } : { sha: null, data: null };
}
export async function writeRepoJson(repo, path, data, sha, message) {
  return gh('PUT', repo, path, { message, content: b64encode(JSON.stringify(data, null, 1) + '\n'), ...(sha ? { sha } : {}) });
}

let syncing = null;
export const syncStatus = { last: null, error: null };

export async function syncNow() {
  const cfg = syncConfig();
  if (!cfg.token || !cfg.dataRepo) return false;
  if (syncing) return syncing;
  syncing = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { sha, data } = await readRepoJson(cfg.dataRepo, cfg.path);
        const merged = data ? merge(state, data) : state;
        const changed = JSON.stringify(merged) !== JSON.stringify(data);
        state = merged;
        safeSet(KEY, JSON.stringify(state));
        if (changed) await writeRepoJson(cfg.dataRepo, cfg.path, state, sha, '내 콘서트 기록 동기화');
        syncStatus.last = new Date();
        syncStatus.error = null;
        notify();
        return true;
      } catch (e) {
        syncStatus.error = e.message;
        if (!/409|422/.test(e.message)) break; // 동시에 고친 경우만 재시도
      }
    }
    notify();
    return false;
  })().finally(() => { syncing = null; });
  return syncing;
}

const schedulePush = debounce(syncNow, 1500);
