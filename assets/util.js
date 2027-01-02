export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const DAY = 86400000;

// 모든 시각은 일본 시간(JST, 한국과 같음) 기준 문자열 'YYYY-MM-DD' 또는 'YYYY-MM-DDTHH:MM'
export const ms = (iso) => Date.parse(iso.length === 10 ? `${iso}T00:00:00+09:00` : `${iso}:00+09:00`);
export const todayJST = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export function fmtDate(iso, { year = false } = {}) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${year ? `${y}. ` : ''}${m}/${d}(${wd})`;
}
export const fmtDT = (iso) => (iso.length > 10 ? `${fmtDate(iso)} ${iso.slice(11, 16)}` : fmtDate(iso));

export function dday(iso) {
  const n = Math.round((ms(iso.slice(0, 10)) - ms(todayJST())) / DAY);
  if (n === 0) return 'D-DAY';
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

export function debounce(fn, wait) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), wait); };
}

export function toast(msg, ms_ = 2500) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms_);
}

export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// UTF-8 안전 base64
export function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

const PALETTE = ['#e4572e', '#2e86de', '#10ac84', '#8854d0', '#f39c12', '#e84393', '#00a8b5', '#6c5ce7'];
export function hashColor(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
