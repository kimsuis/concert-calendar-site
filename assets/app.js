import { $, $$, esc, ms, todayJST, addDays, fmtDate, fmtDT, dday, toast, download, hashColor, debounce } from './util.js';
import * as store from './store.js';
import { icsFor } from './ics.js';

const DAY = 86400000;
const STATUS = [
  ['interest', '관심', 'gray'], ['applied', '응모함', ''], ['won', '당첨', 'ok'], ['lost', '낙선', 'gray'],
  ['paid', '입금완료', 'ok'], ['ticketed', '발권', 'ok'], ['attended', '다녀옴', 'gray'],
];
const STATUS_MAP = Object.fromEntries(STATUS.map(([k, l, c]) => [k, { l, c }]));
const MY_TICKETS = ['won', 'paid', 'ticketed'];
const KIND = { apply: '접수(응모)', result: '당첨발표', payment: '입금', resultpay: '당첨발표·입금', sale: '일반발매', other: '기타' };
const EV_STATUS = { soldout: ['SOLD OUT', 'gray'], cancelled: ['공연 취소', 'warn'], postponed: ['연기', 'warn'] };
const HOMES = { ICN: '인천', GMP: '김포', PUS: '김해(부산)', TAE: '대구', CJU: '제주', CJJ: '청주' };
const AIRPORTS = [
  ['HND', '하네다', 35.549, 139.78], ['NRT', '나리타', 35.772, 140.393], ['KIX', '간사이', 34.432, 135.23],
  ['NGO', '주부(나고야)', 34.858, 136.805], ['FUK', '후쿠오카', 33.586, 130.451], ['CTS', '신치토세(삿포로)', 42.775, 141.692],
  ['OKA', '나하(오키나와)', 26.196, 127.646], ['SDJ', '센다이', 38.14, 140.917], ['HIJ', '히로시마', 34.436, 132.919],
  ['KOJ', '가고시마', 31.803, 130.719], ['KMJ', '구마모토', 32.837, 130.855], ['OIT', '오이타', 33.479, 131.737],
  ['TAK', '다카마쓰', 34.214, 134.016], ['MYJ', '마쓰야마', 33.827, 132.7], ['KIJ', '니가타', 37.956, 139.121],
  ['OKJ', '오카야마', 34.757, 133.855], ['TOY', '도야마', 36.648, 137.188], ['KMQ', '고마쓰', 36.395, 136.407],
  ['NGS', '나가사키', 32.917, 129.914], ['KKJ', '기타큐슈', 33.846, 131.035], ['FSZ', '시즈오카', 34.796, 138.189],
  ['YGJ', '요나고', 35.492, 133.236], ['AOJ', '아오모리', 40.735, 140.691], ['KMI', '미야자키', 31.877, 131.449],
  ['HSG', '사가', 33.15, 130.302],
];
const LINK_NAMES = [
  [/eplus\.jp/, 'e+ (이플러스)'], [/pia\.jp/, '티켓피아'], [/l-tike\.com/, '로손티켓'], [/ticket\.rakuten/, '라쿠텐티켓'],
  [/tixplus|ticketplus/, '티켓플러스'], [/cnplayguide/, 'CN플레이가이드'], [/eventernote/, 'Eventernote'],
];

let DATA = { events: [], artists: [], generatedAt: null };
// 필터: 형태·메이저·넷 출신·공연장 규모·지역·티켓 상태 (빈 배열/빈 값이면 전체)
// area: 지도에서 그린 범위 [[위도, 경도], …] (없으면 null)
// kinds: 일정 종류 (공연·굿즈·팝업…), 비어 있으면 전체
const emptyFilter = () => ({ types: [], major: '', net: false, scales: [], regions: [], ticket: '', area: null, kinds: [] });
const ui = {
  view: 'home', calShow: { concert: true, phase: true }, mapPeriod: 90, q: '', pref: '', past: false, mine: '', openId: null,
  scope: 'fav', only: null, listLimit: 150, sheet: null, pickQ: '', pickType: '', f: emptyFilter(), fq: '',
};
let cal, map, mapLayer, dataLoadedAt = 0;

// ---------------- 분류 ----------------
const TYPES = ['솔로', '밴드', '그룹·유닛', '여자 아이돌', '남자 아이돌', '성우·애니송', '힙합', '버추얼', '내한', '미등록'];
const SCALES = [['dome', '돔·스타디움·야외'], ['arena', '아레나'], ['hall', '홀'], ['live', '라이브하우스·클럽'], ['cinema', '영화관(라이브뷰잉)'], ['event', '이벤트(서점·방송 등)']];
const SCALE_NAME = Object.fromEntries(SCALES);
// 일정 종류 (수집기의 kind). 공연은 kind가 없음
const KINDS = [['concert', '🎤', '공연'], ['goods', '🛍', '굿즈·통판'], ['popup', '🏪', '팝업'], ['collab', '🤝', '콜라보·카페'], ['movie', '🎬', '영화·상영'],
  ['broadcast', '📻', '방송·라디오'], ['stream', '📺', '온라인 라이브'], ['release', '💿', '발매·MV'], ['exhibit', '🖼', '전시'], ['event', '✍', '이벤트']];
const KIND_INFO = Object.fromEntries(KINDS.map(([k, e, l]) => [k, { e, l }]));
const kindOf = (e) => e.kind || 'concert';
const isConcert = (e) => !e.kind;
// 가수 그룹 (★ 내 가수·전체 말고 내가 만든 묶음): settings.groups = [{ id, name, members: [이름] }]
const groups = () => store.settings().groups || [];
const groupOf = (id) => groups().find((g) => g.id === id);
const scopeGroup = () => (ui.scope.startsWith('g:') ? groupOf(ui.scope.slice(2)) : null);
const REGIONS = ['홋카이도·도호쿠', '간토 (도쿄 근처)', '주부 (나고야 근처)', '간사이 (오사카 근처)', '주고쿠·시코쿠', '규슈·오키나와', '한국', '해외·미정'];
const PREF_REGION = {
  '홋카이도·도호쿠': '北海道 青森 岩手 宮城 秋田 山形 福島', '간토 (도쿄 근처)': '茨城 栃木 群馬 埼玉 千葉 東京 神奈川',
  '주부 (나고야 근처)': '新潟 富山 石川 福井 山梨 長野 岐阜 静岡 愛知', '간사이 (오사카 근처)': '三重 滋賀 京都 大阪 兵庫 奈良 和歌山',
  '주고쿠·시코쿠': '鳥取 島根 岡山 広島 山口 徳島 香川 愛媛 高知', '규슈·오키나와': '福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 沖縄',
};
function regionOf(e) {
  if (e.country === 'KR' || /한국|서울|부산/.test(e.pref || '')) return '한국';
  const p = (e.pref || '').replace(/[都道府県]$/, '');
  for (const [r, list] of Object.entries(PREF_REGION)) if (p && list.split(' ').includes(p)) return r;
  return '해외·미정';
}
const SITE_NAMES = { pia: '티켓피아', ltike: '로손티켓', eplus: '이플러스', melon: '멜론티켓' };
let artistMap = new Map(); // name → { name, ko, aka, type, major, net, color, upcoming… }
const colorOf = (name) => artistMap.get(name)?.color || hashColor(name);
const typeOf = (name) => artistMap.get(name)?.type || '그룹·유닛';
const favSet = () => new Set(store.settings().favorites || []);
const isFav = (name) => favSet().has(name);

// 이름 표시: 일본어 이름이면 한글 이름을 앞에 (영문 이름은 그대로)
const latinName = (s) => /^[\x20-\x7eÀ-ɏ]+$/.test(String(s || '').normalize('NFKC'));
const dn = (name) => { const a = artistMap.get(name); return a?.ko && !latinName(name) ? a.ko : name; };
const dnFull = (name) => { const a = artistMap.get(name); return a?.ko && a.ko !== name ? (latinName(name) ? `${name} (${a.ko})` : `${a.ko} (${name})`) : name; };
// 목록 한 줄 표기: 일본어 이름은 "米津玄師(요네즈 켄시)", 영어 이름은 그대로 "Vaundy"
const jk = (name) => { const a = artistMap.get(name); return a?.ko && a.ko !== name && !latinName(name) ? `${name}(${a.ko})` : name; };
// 공연 이름 앞에 붙은 가수 이름은 뗌 ("米津玄師 2026 TOUR / GHOST" → "2026 TOUR / GHOST",
// "≪Mrs. GREEN APPLE Ringo Jam Tour “SHADOWS”≫Chiba Day3" → "Ringo Jam Tour “SHADOWS” Chiba Day3")
// 이름 바로 뒤가 글자로 이어지면("…しか流れないクラブ") 이름이 제목의 일부라 그대로 둠
const OPEN_B = '≪《【[「『〈<';
const CLOSE_B = '≫》】]」』〉>';
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function shortTitle(e) {
  const t = String(e.title || '');
  for (const name of e.artists || []) {
    const a = artistMap.get(name);
    for (const n of [name, ...((a?.aka || []).filter((x) => x.length >= 2))]) {
      const m = t.match(new RegExp(`^\\s*([${reEsc(OPEN_B)}]?)\\s*${reEsc(n)}(?=$|[\\s${reEsc(CLOSE_B)}:：\\-–—/|・『「“"'])[\\s:：\\-–—/|・]*`, 'i'));
      if (!m) continue;
      let rest = t.slice(m[0].length);
      // 앞에서 연 괄호(≪)를 뗐으면 짝이 되는 닫는 괄호(≫)도 띄어쓰기로
      if (m[1]) rest = rest.replace(CLOSE_B[OPEN_B.indexOf(m[1])], ' ');
      rest = rest.replace(/^[\s」』≫》】\]>]+/, '').replace(/\s{2,}/g, ' ').trim();
      if (rest.length >= 2) return rest;
    }
  }
  return t;
}
// "米津玄師(요네즈 켄시) / 2026 TOUR / GHOST 長野公演 1日目 (2026 투어 / GHOST 나가노 공연 1일차)"
// 일본어 제목은 번역표(data/title-ko.json)에 있으면 뒤에 한국어를 붙임
let TITLE_KO = {};
const JA_RE = /[぀-ゟ゠-ヿ一-鿿]/;
const titleKo = (e) => (JA_RE.test(e.title || '') && TITLE_KO[String(e.title).trim()]) || '';
// 공연장: "東京ガーデンシアター (도쿄 가든 시어터)" + 누르면 구글 지도 (번역은 같은 번역표에)
const venueKo = (v) => (v && JA_RE.test(v) && TITLE_KO[String(v).trim()]) || '';
const gmapUrl = (e) => (e.lat ? `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([e.venue, e.address || e.pref].filter(Boolean).join(' '))}`);
const venueText = (v) => { const ko = venueKo(v); return `${v}${ko ? ` (${ko})` : ''}`; };
const venueLink = (e, pin = true) => (e.venue ? `<a class="vlink" href="${esc(gmapUrl(e))}" target="_blank" rel="noopener" title="구글 지도에서 열기">${pin ? '📍 ' : ''}${esc(venueText(e.venue))}</a>` : '');
const lineTitle = (e, a = mainArtist(e)) => { const ko = titleKo(e); return `${jk(a)} / ${shortTitle(e)}${ko ? ` (${ko})` : ''}`; };
// 목록 줄: 굵게 "가수 / 공연명", 그 아래 작은 글씨로 한국어 번역 (번역이 잘리지 않게 따로 줄)
const titleHtml = (e, a = mainArtist(e)) => { const ko = titleKo(e); return `<div class="title"><span class="who">${esc(jk(a))}</span> / ${esc(shortTitle(e))}</div>${ko ? `<div class="ko">${esc(ko)}</div>` : ''}`; };

// 검색: 띄어쓰기·기호를 빼고 비교, 한글·영어·로마자·가나 별칭 어디든 일부만 맞아도
const nz = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・·.,'’"“”!！?？。、\-_/()（）[\]「」『』〈〉【】~～♡☆★]/g, '');
function artistKeys(a) {
  if (!a._keys) a._keys = [a.name, a.ko, ...(a.aka || [])].filter(Boolean).map(nz).filter(Boolean);
  return a._keys;
}
function searchArtists(q) {
  const k = nz(q);
  if (!k) return [];
  const out = [];
  for (const a of artistMap.values()) {
    const keys = artistKeys(a);
    const rank = keys.some((x) => x === k) ? 0 : keys.some((x) => x.startsWith(k)) ? 1 : keys.some((x) => x.includes(k)) ? 2 : -1;
    if (rank >= 0) out.push({ a, rank });
  }
  return out.sort((x, y) => x.rank - y.rank || y.a.upcoming - x.a.upcoming).map((x) => x.a);
}

// 화면 상태(기기별): 보기 범위·필터
const UI_KEY = 'cc.ui.v2';
function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify({ scope: ui.scope, f: ui.f })); } catch { /* 무시 */ } }
function loadUi() { try { const s = JSON.parse(localStorage.getItem(UI_KEY)) || {}; ui.scope = s.scope || ui.scope; ui.f = { ...emptyFilter(), ...(s.f || {}) }; } catch { /* 무시 */ } }
const filterCount = () => ui.f.types.length + (ui.f.major ? 1 : 0) + (ui.f.net ? 1 : 0) + ui.f.scales.length + ui.f.regions.length + (ui.f.ticket ? 1 : 0) + (ui.f.area ? 1 : 0);

// 점이 다각형 안에 있는지 (경도를 x, 위도를 y로 보고 광선 교차 수로 판단)
function inArea(lat, lng, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// 가수 조건(형태·메이저·넷 출신)에 맞는지
function artistPasses(name) {
  const a = artistMap.get(name) || {};
  if (ui.f.types.length && !ui.f.types.includes(a.type || '그룹·유닛')) return false;
  if (ui.f.major === 'major' && !a.major) return false;
  if (ui.f.major === 'minor' && a.major) return false;
  if (ui.f.net && !a.net) return false;
  return true;
}

// 공연 목록(수집 + 직접 추가 + 내가 표시했지만 지금은 사라진 지난 공연) — 바뀔 때만 다시 계산
let _all = null;
const invalidate = () => { _all = null; };
function allEvents() {
  if (_all) return _all;
  const st = store.getState();
  const custom = Object.values(st.custom)
    .filter((c) => !c.deleted)
    .map((c) => ({ ...c, artists: [c.artist], custom: true, source: 'my' }));
  const have = new Set(DATA.events.map((e) => e.id));
  const snaps = Object.entries(st.ev).filter(([id, v]) => v?.snap && !v.movedTo && !have.has(id)).map(([id, v]) => ({ ...v.snap, id, archived: true }));
  _all = [...DATA.events, ...custom, ...snaps].sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));
  _byId = new Map(_all.map((e) => [e.id, e]));
  return _all;
}
let _byId = new Map();
const byId = (id) => { allEvents(); return _byId.get(id); };

// 지금 보기 범위·필터에 들어가는 공연만
function eventPasses(e, now = Date.now()) {
  if (ui.f.kinds?.length && !ui.f.kinds.includes(kindOf(e))) return false;
  // 지도에서 고른 범위: 위치를 모르는 공연은 뺀다
  if (ui.f.area && (!e.lat || !inArea(+e.lat, +e.lng, ui.f.area))) return false;
  if (ui.f.scales.length && !ui.f.scales.includes(e.scale)) return false;
  if (ui.f.regions.length && !ui.f.regions.includes(regionOf(e))) return false;
  if (ui.f.ticket) {
    const ph = phasesOf(e);
    if (!ph.length) return false;
    if (ui.f.ticket === 'open' && !ph.some((p) => p.start && p.end && ms(p.start) <= now && now <= ms(p.end))) return false;
    if (ui.f.ticket === 'soon' && !ph.some((p) => (p.end || p.start) && ms(p.end || p.start) >= now)) return false;
  }
  return true;
}
function visible(list) {
  const fav = favSet();
  const useFav = ui.scope === 'fav' && fav.size;
  const g = scopeGroup();
  const gset = g ? new Set(g.members) : null;
  const now = Date.now();
  return list.filter((e) => {
    if (ui.only) return e.artists.includes(ui.only) && eventPasses(e, now);
    if (useFav && !e.artists.some((a) => fav.has(a))) return false;
    if (gset && !e.artists.some((a) => gset.has(a))) return false;
    if (!e.artists.some(artistPasses)) return false;
    return eventPasses(e, now);
  });
}
const mainArtist = (e) => {
  if (ui.only && e.artists.includes(ui.only)) return ui.only;
  const fav = favSet();
  return e.artists.find((a) => fav.has(a)) || e.artists.find(artistPasses) || e.artists[0];
};
const artistNames = () => [...new Set([...artistMap.keys(), ...allEvents().filter((e) => e.custom).map((e) => e.artist)])];
// 내 기록이 남도록 공연 요약을 같이 저장
const snapOf = (e) => ({ title: e.title, date: e.date, start: e.start || null, venue: e.venue || null, artists: e.artists, url: e.url || null, lat: e.lat || null, lng: e.lng || null, pref: e.pref || null });

function phasesOf(e) {
  const st = store.evState(e.id);
  const hid = new Set(st.hidePhases || []);
  // 티켓 사이트 판매 일정은 그 사이트 신청 링크, Eventernote 공지에서 읽은 일정은 관련 링크
  const auto = (e.phases || []).map((p) => ({ ...p, key: p.site ? `${p.name}|${p.start}|${p.end}` : `${p.kind}|${p.start}|${p.end}`, auto: true, url: p.url || e.tickets?.find((t) => t.site === p.site)?.url || e.links?.[0] })).filter((p) => !hid.has(p.key));
  const mine = (st.phases || []).map((p) => ({ ...p, key: p.id, auto: false }));
  return [...auto, ...mine].sort((a, b) => (a.start || a.end || '').localeCompare(b.start || b.end || ''));
}

// 접수 단계 → 달력/홈에 찍을 시점들
function momentsOf(e, p) {
  const out = [];
  const add = (at, emoji, label, hot = false) => at && out.push({ at, emoji, label, hot, e, p });
  switch (p.kind) {
    case 'apply': add(p.start, '🎫', '접수 시작'); add(p.end, '⏰', '접수 마감', true); break;
    case 'resultpay': add(p.start, '📢', '당첨발표'); add(p.end, '💴', '입금 마감', true); break;
    case 'result': add(p.start, '📢', '당첨발표'); break;
    case 'payment': p.end ? add(p.end, '💴', '입금 마감', true) : add(p.start, '💴', '입금'); break;
    case 'sale': add(p.start, '🛒', '일반발매'); if (p.site) add(p.end, '🛒', '판매 마감'); break;
    // 굿즈·팝업 같은 일정의 세부 기간: 종류 아이콘으로 시작, ⏰로 마감
    case 'thing': { const n = phaseKo(p.name).replace(/\s*마감$/, ''); add(p.start, KIND_INFO[kindOf(e)]?.e || '📌', n || '시작'); add(p.end, '⏰', `${n} 마감`.trim(), true); break; }
    default: add(p.start, '🎫', p.name || '티켓'); add(p.end, '⏰', '마감', true);
  }
  return out;
}

// 접수 단계 이름(일본어)을 한국어로: "オフィシャルWEB先行(抽選)" → "오피셜 WEB 선행(추첨)"
// 굿즈·팝업 기간 이름이 "まで"·"会期 （木）"처럼 조각만 남은 것은 뜻만
const PHASE_KO = [
  [/ファンクラブ|ファンクラブ/g, '팬클럽 '], [/オフィシャル/g, '오피셜 '], [/プレイガイド/g, '플레이가이드 '], [/プレオーダー/g, '프리오더 '],
  [/公式チケットトレード/g, '공식 티켓 트레이드'], [/チケットトレード/g, '티켓 트레이드'], [/リセール/g, '리셀'], [/全会員/g, '전 회원 '],
  [/最速/g, '최속 '], [/最終/g, '최종 '], [/先行/g, '선행'], [/抽選/g, '추첨'], [/先着/g, '선착'], [/一般発売|一般販売/g, '일반 발매'],
  [/追加席|追加販売/g, '추가 판매'], [/直前販売/g, '직전 판매'], [/機材開放/g, '기재 개방석 '], [/当日引換券/g, '당일 교환권'], [/当日券/g, '당일권'],
  [/受付期間|受付/g, '접수'], [/予約期間|予約/g, '예약'], [/販売期間|販売/g, '판매'], [/会期|開催期間/g, '개최 기간'], [/対象期間/g, '대상 기간'],
  [/(\d+)次/g, '$1차 '], [/会員/g, '회원'], [/限定/g, ' 한정'], [/早割/g, '얼리버드'], [/まで/g, '마감'], [/期間/g, '기간'],
];
function phaseKo(name) {
  let s = String(name || '').normalize('NFKC').replace(/[◆◇■□●○★☆▼▽]/g, '').trim();
  if (!s) return '';
  for (const [re, k] of PHASE_KO) s = s.replace(re, k);
  // 요일 조각 "(木) (土)" 같은 건 뺌
  s = s.replace(/[(（]\s*[月火水木金土日祝]\s*[)）]/g, '').replace(/\s{2,}/g, ' ').trim();
  return s;
}

// 투어 전체에 같은 선행이 걸린 경우 한 줄로 묶기
function groupMoments(list) {
  const map = new Map();
  for (const m of list) {
    const k = `${mainArtist(m.e)}|${m.p.kind}|${m.label}|${m.at}|${m.p.name || ''}`;
    const g = map.get(k);
    if (g) g.events.push(m.e);
    else map.set(k, { ...m, events: [m.e] });
  }
  return [...map.values()];
}

// 내가 표시한 공연이 수집에서 사라졌으면(같은 공연이 다른 정보원 쪽으로 합쳐진 경우) 같은 날·같은 공연장·비슷한 이름의 공연으로 표시를 옮김
function relinkMoved(today) {
  const k = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const have = new Set(DATA.events.map((e) => e.id));
  const byDate = new Map();
  for (const e of DATA.events) { if (!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); }
  let moved = 0;
  for (const [id, v] of Object.entries(store.getState().ev)) {
    const s = v?.snap;
    if (!s || v.movedTo || have.has(id) || s.date < today) continue;
    const t = k(s.title).slice(0, 8);
    const hit = (byDate.get(s.date) || []).find((e) => k(e.venue).slice(0, 5) === k(s.venue).slice(0, 5)
      && (!e.start || !s.start || e.start === s.start)
      && ((t.length >= 4 && k(e.title).includes(t)) || e.artists.some((a) => (s.artists || []).includes(a))));
    if (hit && store.moveEv(id, hit.id)) moved++;
  }
  if (moved) setTimeout(() => toast(`표시한 공연 ${moved}건을 합쳐진 공연으로 옮겼어요`), 1200);
}

async function loadData() {
  try {
    const res = await fetch(`data/events.json?t=${Date.now()}`, { cache: 'no-store' });
    DATA = await res.json();
    dataLoadedAt = Date.now();
  } catch {
    toast('일정 데이터를 불러오지 못했어요');
  }
  const today = todayJST();
  artistMap = new Map(DATA.artists.map((a) => [a.name, { ...a, upcoming: 0 }]));
  // 판매 사이트에서만 찾은 가수(목록에 없는 가수)도 검색·★ 고르기가 되도록 "미등록"으로 넣어 둠
  for (const e of DATA.events) {
    for (const a of e.artists) {
      if (!artistMap.has(a)) artistMap.set(a, { name: a, type: '미등록', color: hashColor(a), upcoming: 0, unregistered: true });
      if (e.date >= today) artistMap.get(a).upcoming++;
    }
  }
  relinkMoved(today);
  invalidate();
  try { NEWS = (await (await fetch(`data/news.json?t=${Date.now()}`, { cache: 'no-store' })).json()).items || []; } catch { NEWS = []; }
  // 경품·응모 이벤트 (매일 X 살펴보기 작업이 X 검색으로 찾아 넣음)
  try { GIFTS = await (await fetch(`data/giveaways.json?t=${Date.now()}`, { cache: 'no-store' })).json(); } catch { GIFTS = { items: [] }; }
  try { ENTRIES = await (await fetch(`data/giveaway-entries.json?t=${Date.now()}`, { cache: 'no-store' })).json(); } catch { ENTRIES = { items: [] }; }
  ENTRY_MAP = new Map((ENTRIES.items || []).map((x) => [x.url, x]));
  // 일본어 공연 제목의 한국어 번역 (매일 예약 작업이 내 가수 일정 제목을 번역해 넣음)
  try { TITLE_KO = await (await fetch(`data/title-ko.json?t=${Date.now()}`, { cache: 'no-store' })).json(); } catch { TITLE_KO = {}; }
  // 저장소의 내 가수 목록(data/favorites.json): 아직 ★에 안 들어간 가수를 더한다.
  // 한 번 넣은 뒤 화면에서 직접 뺀 가수는 다시 넣지 않도록 "넣어 본 가수"(favImported)를 기억
  try {
    const fav = await (await fetch(`data/favorites.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const s = store.settings();
    const seen = new Set(s.favImported || []);
    const fresh = (fav.artists || []).filter((n) => !seen.has(n));
    if (fresh.length) {
      const cur = new Set(s.favorites || []);
      fresh.forEach((n) => cur.add(n));
      store.updateSettings({ favorites: [...cur], favImported: [...seen, ...fresh] });
      ui.scope = 'fav';
      saveUi();
      setTimeout(() => toast(`★ 내 가수에 ${fresh.length}명을 넣었어요`), 800);
    }
  } catch { /* 파일 없음 */ }
  // 저장소의 다녀온 공연 목록(data/attended.json): 수집 데이터에서 빠진 지난 공연도 요약(snap)으로 남겨 "다녀옴"으로 표시.
  // 한 번 넣은 항목은 기억해서(attImported) 화면에서 상태를 바꾼 뒤 다시 덮어쓰지 않음
  try {
    const att = await (await fetch(`data/attended.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const seen = new Set(store.settings().attImported || []);
    const fresh = (att.items || []).filter((it) => it.date && it.artist && !seen.has(it.id || `${it.date}|${it.artist}`));
    for (const it of fresh) {
      const e = DATA.events.find((x) => x.id === it.id) || DATA.events.find((x) => x.date === it.date && isConcert(x) && x.artists.includes(it.artist));
      const snap = e ? snapOf(e) : { title: it.title || '', date: it.date, start: it.start || null, venue: it.venue || null, artists: it.artists || [it.artist], url: it.url || null, lat: it.lat || null, lng: it.lng || null, pref: it.pref || null };
      const id = e?.id || it.id || `att-${it.date}-${it.artist}`;
      store.updateEv(id, { status: 'attended', snap, ...(it.memo && !store.evState(id).memo ? { memo: it.memo } : {}) });
    }
    if (fresh.length) {
      store.updateSettings({ attImported: [...seen, ...fresh.map((it) => it.id || `${it.date}|${it.artist}`)] });
      invalidate();
      setTimeout(() => toast(`📒 다녀온 공연 ${fresh.length}건을 넣었어요`), 1000);
    }
  } catch { /* 파일 없음 */ }
  const t = DATA.generatedAt ? new Date(DATA.generatedAt) : null;
  $('#updated').textContent = t ? `갱신 ${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : '';
}

// ---------------- 소식 ----------------
let NEWS = [];
const HOUR = 3600000;
function visibleNews() {
  const fav = favSet();
  const useFav = ui.scope === 'fav' && fav.size;
  const g = scopeGroup();
  const gset = g ? new Set(g.members) : null;
  return NEWS.filter((n) => {
    if (ui.only) return n.artists.includes(ui.only);
    if (useFav && !n.artists.some((a) => fav.has(a))) return false;
    if (gset && !n.artists.some((a) => gset.has(a))) return false;
    return n.artists.some(artistPasses);
  });
}
function ago(iso) {
  const h = (Date.now() - Date.parse(iso)) / HOUR;
  if (h < 1) return '방금';
  if (h < 24) return `${Math.floor(h)}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}
function newsRow(n) {
  const a = n.artists.find((x) => favSet().has(x)) || n.artists[0];
  const fresh = Date.now() - Date.parse(n.firstSeen) < 24 * HOUR;
  return `<a class="row" style="--c:${colorOf(a)};text-decoration:none;color:inherit" href="${esc(n.url)}" target="_blank" rel="noopener">
    <div class="what">
      <div class="artist-tag" style="--c:${colorOf(a)}">${esc(n.artists.map(jk).join(' · '))} ${n.announce ? '<span class="badge warn">발표</span>' : n.live ? '<span class="badge">공연</span>' : ''} ${fresh ? '<span class="badge ok">새 소식</span>' : ''}</div>
      <div class="title">${esc(n.title)}</div>
      ${titleKo(n) ? `<div class="ko">${esc(titleKo(n))}</div>` : ''}
      <div class="sub">${esc(n.sourceName)} · ${ago(n.date || n.firstSeen)}</div>
    </div>
  </a>`;
}
function renderNews() {
  const list = visibleNews().filter((n) => ui.newsAll || n.live);
  $('#view-news').innerHTML = `
    <div class="chips">
      <button class="chip ${!ui.newsAll ? 'on' : ''}" data-news="live">🎤 공연 소식만</button>
      <button class="chip ${ui.newsAll ? 'on' : ''}" data-news="all">전체 소식</button>
    </div>
    <p class="small muted">음악 뉴스(BARKS·Real Sound·ORICON)와 가수 공식 사이트 소식을 모았어요. X·인스타는 가수 화면의 바로가기로 확인하세요.</p>
    <div class="rows">${list.slice(0, 150).map(newsRow).join('') || '<div class="card empty">아직 소식이 없어요.</div>'}</div>`;
}

// ---------------- 응모 (경품 이벤트) ----------------
// 응모는 X·인스타에서 직접(또는 대화에서 승인받은 Claude가) 하고, 여기서는 찾은 이벤트 정리와 내 응모·당첨 기록만 (기록은 내 기록 ev['g:글주소']에 저장 → GitHub 동기화)
let GIFTS = { items: [] };
// Claude가 대신 응모한 것·당첨 확인 결과 (data/giveaway-entries.json, 매일 X·인스타 작업이 결과를 채움)
let ENTRIES = { items: [] };
let ENTRY_MAP = new Map();
const kstDay = (iso) => new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, 10);
const GIFT_STATUS = [['entered', '응모함', ''], ['won', '당첨', 'ok'], ['lost', '낙선', 'gray'], ['skip', '안 할래요', 'gray']];
const GIFT_STATUS_MAP = Object.fromEntries(GIFT_STATUS.map(([k, l, c]) => [k, { l, c }]));
const GIFT_HOW = { follow_repost: '🔁 팔로우·리포스트', quote: '💬 인용·해시태그', email: '✉️ 메일', form: '📝 신청 폼', other: '📌 기타' };
// 일본 배송은 일본 사는 친구 주소로 받을 수 있음 (사용자, 2026-11-05)
const GIFT_SHIPS = { KR: ['🇰🇷 한국에서 받음', 'ok'], any: ['🌐 어디서나(쿠폰 등)', 'ok'], JP: ['🇯🇵 일본 배송 (친구 주소)', 'ok'] };
// 일본 배송 이벤트의 받는 조건 (배대지·친구 주소)
const GIFT_FWD = { ok: ['📦 일본 주소면 OK', 'ok'], resident: ['🏠 일본 거주자 대상', 'warn'], no: ['⛔ 일본 밖·전송 안 됨', 'gray'], unknown: ['❔ 받는 조건 안 적힘', 'gray'] };
const giftId = (g) => `g:${g.url}`;
const giftIg = (g) => g.url.includes('instagram.com');
// 어디 이벤트인지: x / ig / web (예전 항목엔 platform이 없을 수 있어 주소로 판단)
const giftSrc = (g) => g.platform || (g.url.includes('instagram.com') ? 'ig' : /\/\/(x|twitter)\.com\//.test(g.url) ? 'x' : 'web');
const GIFT_OPEN = { x: '𝕏 글 열기', ig: '📷 인스타 글 열기', web: '🌐 이벤트 페이지 열기' };
// Claude가 대신 응모할 수 있는지 (사용자 승인 뒤 팔로우·좋아요·리포스트·간단한 댓글만). 못 하면 이유
function giftAgent(g) {
  const s = `${(g.steps || []).join(' / ')} / ${g.note || ''}`;
  const opt = /확률|UP|선택|任意|더블|W찬스|Wチャンス/i;
  const need = (re) => (g.steps || []).some((x) => re.test(x) && !opt.test(x));
  let why = null;
  if (giftSrc(g) === 'web') why = '웹 사이트 응모';
  else if (g.how === 'form' || /폼|フォーム|구글폼|forms\.gle/i.test(s)) why = '신청 폼';
  else if (g.how === 'email') why = '메일';
  else if (need(/(친구|사람|지인).*(태그|소환)|@태그|友達|メンション/)) why = '친구 태그';
  else if (need(/DM|メッセージ|에피소드를.*보내/)) why = 'DM 보내기';
  else if (need(/사전 ?예약|앱|アプリ|카페 이벤트 게시판|네이버 카페/)) why = '앱·카페 참여';
  else if (need(/스토리|ストーリー/)) why = giftIg(g) ? '스토리 공유(앱에서만)' : null;
  else if (g.how === 'quote') why = '인용·글쓰기';
  const macro = g.noMacro || /매크로|マクロ|자동 ?프로그램|bot|ツール/i.test(s);
  return { ok: !why, why, macro };
}
// 내가 이 화면에서 누른 상태가 먼저, 없으면 응모 기록의 상태 (unknown은 결과 기다림으로)
const giftSt = (g) => store.evState(giftId(g)).gs || { entered: 'entered', unknown: 'entered', won: 'won', lost: 'lost' }[ENTRY_MAP.get(g.url)?.status] || '';
// 마감 시각(ms). 마감을 모르면 올린 날부터 30일
const giftEnd = (g) => (g.deadline ? (g.deadline.length === 10 ? ms(`${g.deadline}T23:59`) : ms(g.deadline)) : Date.parse(g.postedAt || g.firstSeen) + 30 * DAY);
function giftGroups(now = Date.now()) {
  const open = [], entered = [], won = [], past = [];
  for (const g of GIFTS.items || []) {
    const st = giftSt(g);
    if (st === 'entered') entered.push(g);
    else if (st === 'won') won.push(g);
    else if (!st && giftEnd(g) > now) open.push(g);
    else past.push(g);
  }
  return { open, entered, won, past: past.sort((a, b) => giftEnd(b) - giftEnd(a)) };
}
function giftRow(g, { now = Date.now() } = {}) {
  const a = g.artist && artistMap.has(g.artist) ? g.artist : null;
  const c = a ? colorOf(a) : 'var(--accent)';
  const st = giftSt(g);
  const ended = giftEnd(g) <= now;
  const when = g.deadline
    ? `<span class="dday ${!ended && giftEnd(g) - now < 2 * DAY ? 'hot' : ''}">${ended ? '마감' : dday(g.deadline)}</span><small>${fmtDT(g.deadline)}</small>`
    : '<span class="dday">—</span><small>마감 미정</small>';
  const sub = [g.host || (g.account ? `@${g.account}` : g.site), giftSrc(g) === 'web' && g.site ? `🌐 ${g.site}` : '', a ? `★ ${jk(a)}` : g.category, g.winners ? `${g.winners}명` : ''].filter(Boolean).join(' · ');
  const ship = GIFT_SHIPS[g.ships];
  const fwd = g.ships === 'JP' ? GIFT_FWD[g.fwd] : null;
  const ag = giftAgent(g);
  const en = ENTRY_MAP.get(g.url);
  const agent = `<span class="badge ${ag.ok ? 'ok' : 'gray'}">${ag.ok ? '🤖 대신 응모 가능' : `🙋 직접 해야 함: ${ag.why}`}</span>${ag.macro ? ' <span class="badge warn">⚠️ 매크로 금지 적힘</span>' : ''}`;
  return `<div class="row gift ${ended && st !== 'entered' && st !== 'won' ? 'past' : ''}" style="--c:${c}">
    <div class="when">${when}</div>
    <div class="what">
      <div class="artist-tag" style="--c:${c}">${giftIg(g) && g.how === 'follow_repost' ? '🔁 팔로우·좋아요·댓글' : GIFT_HOW[g.how] || GIFT_HOW.other} · ${esc(sub)}</div>
      <div class="title">🎁 ${esc(g.prize)} ${ship ? `<span class="badge ${ship[1]}">${ship[0]}</span>` : ''}${fwd ? ` <span class="badge ${fwd[1]}">${fwd[0]}</span>` : ''}</div>
      ${g.prizeInfo ? `<div class="gift-info">${esc(g.prizeInfo)}</div>` : ''}
      ${fwd && g.fwdText ? `<div class="gift-note">📦 ${esc(g.fwdText)}</div>` : ''}
      ${g.steps?.length ? `<ol class="gift-steps">${g.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${g.needs?.length ? `<div class="gift-note">📋 필요한 것: ${esc(g.needs.join(' · '))}</div>` : ''}
      ${st || ended ? '' : `<div class="gift-note">${agent}</div>`}
      ${en ? `<div class="gift-note">${en.by === 'me' ? '🙋' : '🤖'} ${fmtDate(kstDay(en.enteredAt))} ${en.by === 'me' ? '내가' : 'Claude가'} 응모${en.did?.length ? ` (${esc(en.did.join('·'))})` : ''}${en.resultNote ? ` · ${esc(en.resultNote)}` : ''}${en.checkedAt ? ` · ${fmtDate(kstDay(en.checkedAt))} 확인` : ''}</div>` : ''}
      ${en?.todo ? `<div class="gift-note"><span class="badge warn">할 일</span> ${esc(en.todo)}${en.todoDue ? ` (${dday(en.todoDue)})` : ''}</div>` : ''}
      <div class="gift-note">${g.result ? `📢 ${esc(g.result)}` : ''}${g.result && g.note ? ' · ' : ''}${esc(g.note || '')}</div>
      ${st === 'entered' && ended ? '<div class="gift-note"><span class="badge warn">마감 지남</span> 당첨 DM·연락이 왔는지 확인해 보세요</div>' : ''}
      <div class="btns gift-btns">
        <a class="btn small ${st ? '' : 'primary'}" href="${esc(g.url)}" target="_blank" rel="noopener">${GIFT_OPEN[giftSrc(g)]}${st || ended ? '' : '(응모하러)'}</a>
        ${GIFT_STATUS.map(([k, l]) => `<button class="chip ${st === k ? 'on' : ''}" data-act="giftStatus" data-id="${esc(giftId(g))}" data-v="${k}">${l}</button>`).join('')}
      </div>
    </div>
  </div>`;
}
// 응모 정리 한눈에: 응모 수·결과 기다림·당첨·낙선, 당첨 뒤 할 일, 발표가 가까운 것
function giftSummary() {
  const list = ENTRIES.items || [];
  if (!list.length) return '';
  const n = (s) => list.filter((x) => x.status === s).length;
  const waiting = list.filter((x) => x.status === 'entered' || x.status === 'unknown').sort((a, b) => String(a.checkFrom || '9').localeCompare(String(b.checkFrom || '9')));
  const todos = list.filter((x) => x.status === 'won' && x.todo).sort((a, b) => String(a.todoDue || '9').localeCompare(String(b.todoDue || '9')));
  const t = ENTRIES.updatedAt ? new Date(ENTRIES.updatedAt) : null;
  return `<div class="card gift-sum">
    <div class="gift-sum-nums">
      <span>📮 응모 <b>${list.length}</b></span><span>⏳ 결과 기다림 <b>${n('entered') + n('unknown')}</b></span>
      <span>🎉 당첨 <b>${n('won')}</b></span><span>낙선 <b>${n('lost')}</b></span>
    </div>
    ${todos.map((x) => `<div class="gift-note"><span class="badge warn">당첨 할 일</span> 🎁 ${esc(x.prize || '')} — ${esc(x.todo)}${x.todoDue ? ` (${dday(x.todoDue)})` : ''} <a href="${esc(x.url)}" target="_blank" rel="noopener">글</a></div>`).join('')}
    ${waiting.length ? `<details class="gift-check"><summary>🔎 당첨 확인 일정 ${waiting.length}건 — 언제·어떻게 확인하는지</summary>
      ${waiting.map((x) => { const last = (x.checkLog || []).slice(-1)[0]; return `<div class="gift-note"><b>${x.checkFrom ? `${fmtDate(x.checkFrom)} ${dday(x.checkFrom)}` : '날짜 미정'}</b> · 🎁 ${esc(x.prize || '')} — ${esc(x.checkHow || '')}${last ? ` · <span class="muted">${fmtDate(kstDay(last.at))} 확인: ${esc(last.note)}</span>` : ''} <a href="${esc(x.url)}" target="_blank" rel="noopener">글</a></div>`; }).join('')}
    </details>` : ''}
    <div class="small muted">매일 X·인스타 작업이 발표일이 지난 응모의 당첨 여부(발표 글·DM)를 확인해 채워요.${t ? ` · 갱신 ${t.getMonth() + 1}/${t.getDate()}` : ''}</div>
  </div>`;
}
function renderGifts() {
  const { open, entered, won, past } = giftGroups();
  // 고르기: ★ 내 가수 / 다른 이벤트, X / 인스타, 바로 되는 것만, 한국에서 받을 수 있는 것만
  const pass = (g) => (!ui.giftScope || (ui.giftScope === 'fav') === !!g.artist)
    && (!ui.giftSrc || ui.giftSrc === giftSrc(g))
    && (!ui.giftEasy || giftAgent(g).ok)
    && (!ui.giftKr || g.ships === 'KR' || g.ships === 'any' || (ui.giftKr === 'fwd' && g.ships === 'JP' && g.fwd !== 'no'));
  const openList = open.filter(pass);
  const chipG = (on, attrs, label) => `<button class="chip ${on ? 'on' : ''}" ${attrs}>${label}</button>`;
  const t = GIFTS.updatedAt ? new Date(GIFTS.updatedAt) : null;
  $('#view-gift').innerHTML = `
    <p class="small muted">★ 내 가수 경품 이벤트(라디오 선물 등)와 그 밖의 경품 이벤트(한국 팔로우·리트윗·댓글 추첨, 기프티콘 등)를 매일 X·인스타 살펴보기 작업이 찾아 넣어요.
      직접 할 땐 <b>글 열기</b>로 들어가 응모하고, 여기서 <b>응모함</b>을 눌러 두면 결과까지 챙겨 줘요.${t ? ` · 갱신 ${t.getMonth() + 1}/${t.getDate()}` : ''}</p>
    ${giftSummary()}
    <details class="card gift-help">
      <summary>🤖 Claude가 대신 응모하는 방법</summary>
      <ol>
        <li><b>로그인은 직접</b> — 비밀번호·인증 코드는 Claude가 넣을 수 없어요. 로그인이 풀리면 Claude가 로그인 화면(전화번호, South Korea +82)만 준비해 두고 번호·비밀번호는 직접 넣어요.</li>
        <li><b>대화에서 "응모해 줘"</b> — Claude가 <b>🤖 대신 응모 가능</b>한 이벤트 중 이번에 할 목록을 보여 줘요. "다 해" / "3번 빼고 해"처럼 승인하면 그 묶음만 해요.</li>
        <li><b>하는 것</b>: 팔로우·좋아요·리포스트·"참여완료" 같은 간단한 댓글. 계정이 막히지 않게 건마다 시간을 두고 천천히 해요. 끝난 건 여기 <b>응모함</b>으로 표시돼요.</li>
        <li><b>못 하는 것 (🙋 직접 해야 함)</b>: 🌐 웹 사이트 응모(이름·주소 등 개인정보를 넣는 곳), 친구 태그(태그할 친구 아이디를 알려 주면 가능), 주소·전화번호 넣는 신청 폼, 메일·DM 보내기, 앱 사전예약·카페 참여, 인스타 스토리 공유(웹에선 안 됨), 인용·글쓰기.</li>
        <li><b>매일 예약 작업은 찾기만</b> — 사람이 없을 땐 승인을 받을 수 없어서 혼자 응모하지 않아요. 응모는 대화에 왔을 때 묶어서 해요.</li>
        <li><b>⚠️ 매크로 금지 적힘</b> 표시가 있는 이벤트는 자동 응모가 들키면 당첨이 취소될 수 있어요. 직접 하는 게 안전해요.</li>
        <li><b>🇯🇵 일본 배송</b>: 일본 사는 친구 주소로 받을 수 있어요. 다만 「日本国内在住」(🏠 일본 거주자 대상)라고 적힌 건 응모하는 사람이 일본에 살아야 한다는 뜻이라, 친구 주소로 당첨돼도 확인 과정에서 취소될 수 있어요(드물지만). <b>📦 일본 주소면 OK</b>인 건 걱정 없어요.</li>
        <li>계정 정지 위험은 감수하기로 했어요 (2026-11-03).</li>
      </ol>
    </details>
    <div class="chips">
      ${chipG(!ui.giftScope, 'data-act="giftScope" data-v=""', '전체')}
      ${chipG(ui.giftScope === 'fav', 'data-act="giftScope" data-v="fav"', '★ 내 가수')}
      ${chipG(ui.giftScope === 'other', 'data-act="giftScope" data-v="other"', '🎲 다른 이벤트')}
      <span class="sep"></span>
      ${chipG(!ui.giftSrc, 'data-act="giftSrc" data-v=""', '모든 곳')}
      ${chipG(ui.giftSrc === 'x', 'data-act="giftSrc" data-v="x"', '𝕏만')}
      ${chipG(ui.giftSrc === 'ig', 'data-act="giftSrc" data-v="ig"', '📷 인스타만')}
      ${chipG(ui.giftSrc === 'web', 'data-act="giftSrc" data-v="web"', '🌐 웹만')}
      <span class="sep"></span>
      ${chipG(ui.giftEasy, 'data-act="giftEasy"', '🤖 대신 응모 가능한 것만')}
      ${chipG(ui.giftKr === true, 'data-act="giftKr"', '🇰🇷 한국 배송만')}
      ${chipG(ui.giftKr === 'fwd', 'data-act="giftKr" data-v="fwd"', '🇰🇷🇯🇵 한국 + 일본(친구 주소)')}
    </div>
    <h2>🟢 응모할 수 있어요 <span class="count">${openList.length}</span></h2>
    <div class="rows">${openList.map((g) => giftRow(g)).join('') || '<div class="card empty">지금 응모할 수 있는 이벤트가 없어요.</div>'}</div>
    ${entered.length ? `<h2>📮 응모함 · 결과 기다리는 중 <span class="count">${entered.length}</span></h2><div class="rows">${entered.map((g) => giftRow(g)).join('')}</div>` : ''}
    ${won.length ? `<h2>🎉 당첨 <span class="count">${won.length}</span></h2><div class="rows">${won.map((g) => giftRow(g)).join('')}</div>` : ''}
    ${past.length ? `<details class="gift-past"><summary>지난 이벤트·낙선·안 한 것 ${past.length}건</summary><div class="rows">${past.map((g) => giftRow(g)).join('')}</div></details>` : ''}`;
}

// 가수 공식 사이트·SNS 바로가기
function socialLinks(name) {
  const a = artistMap.get(name) || {};
  const out = [];
  if (a.website) out.push(['🌐 공식 사이트', a.website]);
  if (a.x) out.push(['𝕏 X', `https://x.com/${a.x}`]);
  if (a.instagram) out.push(['📷 인스타', `https://www.instagram.com/${a.instagram}/`]);
  if (a.youtube) out.push(['▶ 유튜브', `https://www.youtube.com/channel/${a.youtube}`]);
  if (a.tiktok) out.push(['♪ 틱톡', `https://www.tiktok.com/@${a.tiktok}`]);
  return out;
}
const socialHtml = (name) => socialLinks(name).map(([l, u]) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${l}</a>`).join('');

// ---------------- 공통 조각 ----------------
function statusBadges(e) {
  const s = STATUS_MAP[store.evState(e.id).status];
  const ev = EV_STATUS[e.status];
  return `${s ? `<span class="badge ${s.c}">${s.l}</span>` : ''}${ev ? `<span class="badge ${ev[1]}">${ev[0]}</span>` : ''}`;
}

function eventRow(e, { showDday = false } = {}) {
  const a = mainArtist(e);
  const past = e.date < todayJST();
  const k = KIND_INFO[kindOf(e)];
  // 굿즈·팝업 같은 건 종류 이름과 기간, 장소가 있으면 장소
  const sub = isConcert(e)
    ? `${e.venue ? venueLink(e) : '📍 장소 미정'}${e.pref ? ` · ${esc(e.pref)}` : ''}${e.scale ? ` · ${SCALE_NAME[e.scale]}` : ''}`
    : `${k.e} ${k.l}${e.endDate ? ` · ~${fmtDate(e.endDate)}` : ''}${e.venue ? ` · ${venueLink(e)}` : ''}${e.country === 'KR' ? ' · 한국' : ''}${e.sourceName ? ` · ${esc(e.sourceName)}` : ''}`;
  return `<div class="row ${past ? 'past' : ''} ${isConcert(e) ? '' : 'thing'}" style="--c:${colorOf(a)}" data-open="${esc(e.id)}">
    <div class="when"><b>${fmtDate(e.date)}</b><small>${esc(e.start || '')}</small></div>
    <div class="what">
      ${isConcert(e) && e.artists.length < 2 ? '' : `<div class="artist-tag" style="--c:${colorOf(a)}">${isConcert(e) ? '' : `${k.e} ${k.l}`}${e.artists.length > 1 ? `${isConcert(e) ? '' : ' · '}함께: ${esc(e.artists.filter((x) => x !== a).map(jk).join(' · '))}` : ''}</div>`}
      ${titleHtml(e, a)}
      <div class="sub">${sub}</div>
    </div>
    <div class="side">${showDday ? `<span class="dday">${dday(e.date)}</span>` : ''}${statusBadges(e)}${phasesOf(e).length && !past ? '<span class="badge gray" title="티켓 일정 있음">🎫</span>' : ''}</div>
  </div>`;
}

function momentRow(m, { open = false } = {}) {
  const a = mainArtist(m.e);
  const d = dday(m.at);
  const hot = m.hot && (d === 'D-DAY' || d === 'D-1' || d === 'D-2');
  return `<div class="row" style="--c:${colorOf(a)}" data-open="${esc(m.e.id)}">
    <div class="when"><span class="dday ${hot ? 'hot' : ''}">${d}</span><small>${fmtDT(m.at)}</small></div>
    <div class="what">
      <div class="artist-tag" style="--c:${colorOf(a)}">${m.emoji} ${esc(open ? '접수 중 · 마감까지' : m.label)}${m.p.name && m.p.kind !== 'thing' ? ` · ${esc(phaseKo(m.p.name))}` : ''}</div>
      ${titleHtml(m.e, a)}
      <div class="sub">${!isConcert(m.e) ? `${KIND_INFO[kindOf(m.e)].e} ${KIND_INFO[kindOf(m.e)].l}${m.e.venue ? ` · ${venueLink(m.e)}` : ''}` : m.events?.length > 1 ? `공연 ${fmtDate(m.e.date)} 외 ${m.events.length - 1}회 (${fmtDate(m.events[m.events.length - 1].date)}까지)` : `공연 ${fmtDate(m.e.date)} · ${venueLink(m.e)}`}</div>
    </div>
    <div class="side">${statusBadges(m.e)}</div>
  </div>`;
}

// 위쪽 줄: ★ 내 가수 / 전체 + 검색·필터 + 켜 둔 필터 (✕로 하나씩 끔)
function activeFilterChips() {
  const f = ui.f;
  const chips = [
    ...f.types.map((t) => [`${t}`, `types:${t}`]),
    ...(f.major ? [[f.major === 'major' ? '메이저' : '비메이저', 'major']] : []),
    ...(f.net ? [['넷 출신', 'net']] : []),
    ...f.scales.map((s) => [SCALE_NAME[s], `scales:${s}`]),
    ...f.regions.map((r) => [r.replace(/\s*\(.*\)/, ''), `regions:${r}`]),
    ...(f.ticket ? [[f.ticket === 'open' ? '지금 접수 중' : '앞으로 티켓 일정', 'ticket']] : []),
    ...(f.area ? [[`🗺️ ${curAreaName() || '지도 범위'}`, 'area']] : []),
  ];
  return chips.map(([l, k]) => `<button class="chip on" data-unfilter="${esc(k)}">${esc(l)} ✕</button>`).join('');
}
function renderFilterBar() {
  const bar = $('#filterBar');
  bar.hidden = ui.view === 'settings';
  if (bar.hidden) return;
  const fav = favSet();
  if (ui.only) {
    bar.innerHTML = `<button class="chip on" data-act="clearOnly"><span class="dot" style="background:${colorOf(ui.only)}"></span>${esc(dn(ui.only))}만 보는 중 ✕</button>
      <button class="chip" data-act="favToggle" data-name="${esc(ui.only)}">${fav.has(ui.only) ? '★ 내 가수' : '☆ 내 가수에 추가'}</button>
      ${groupChips(ui.only)}
      ${socialLinks(ui.only).map(([l, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${l}</a>`).join('')}
      ${kindBar()}`;
    return;
  }
  const g = scopeGroup();
  const scopeFav = ui.scope === 'fav' && fav.size;
  const n = filterCount();
  bar.innerHTML = `
    <button class="chip ${scopeFav ? 'on' : ''}" data-scope="fav">★ 내 가수 ${fav.size || ''}</button>
    ${groups().map((x) => `<button class="chip ${g?.id === x.id ? 'on' : ''}" data-scope="g:${esc(x.id)}">📁 ${esc(x.name)} ${x.members.length || ''}</button>`).join('')}
    <button class="chip ${!scopeFav && !g ? 'on' : ''}" data-scope="all">전체 가수</button>
    <button class="chip" data-act="newGroup" title="가수 그룹 만들기">＋ 그룹</button>
    <button class="chip ${n ? 'on' : ''}" data-act="openFilter">🔍 검색·필터${n ? ` ${n}` : ''}</button>
    ${n ? `<span class="sep"></span>${activeFilterChips()}<button class="chip" data-act="resetFilter">모두 지우기</button>` : ''}
    ${ui.view === 'news' ? '' : kindBar()}`;
}
// 일정 종류 고르기 줄 (여러 개 켜기, "전체"는 모두)
function kindBar() {
  const on = new Set(ui.f.kinds || []);
  return `<div class="kindbar">${chip(!on.size, 'data-kind=""', '전체')}${KINDS.map(([k, e, l]) => chip(on.has(k), `data-kind="${k}"`, `${e} ${l}`)).join('')}</div>`;
}
// 가수 하나를 그룹에 넣고 빼는 칩들
function groupChips(name) {
  return groups().map((x) => { const inG = x.members.includes(name); return `<button class="chip ${inG ? 'on' : ''}" data-act="groupToggle" data-group="${esc(x.id)}" data-name="${esc(name)}">${inG ? '✓' : '＋'} 📁 ${esc(x.name)}</button>`; }).join('');
}

// ---------------- 검색·필터 화면 ----------------
const chip = (on, attrs, label) => `<button class="chip ${on ? 'on' : ''}" ${attrs}>${label}</button>`;
function renderFilterSheet() {
  const f = ui.f;
  const hits = ui.fq.trim() ? searchArtists(ui.fq).slice(0, 12) : [];
  const fav = favSet();
  const typeCount = (t) => [...artistMap.values()].filter((a) => (a.type || '그룹·유닛') === t).length;
  $('#filterResults').innerHTML = ui.fq.trim()
    ? (hits.map((a) => `<div class="art-row">
        <button class="star ${fav.has(a.name) ? 'on' : ''}" data-act="favToggle" data-name="${esc(a.name)}">${fav.has(a.name) ? '★' : '☆'}</button>
        <span class="name"><b>${esc(dnFull(a.name))}</b><br><span class="small muted">${esc(a.type || '')}${a.major ? ' · 메이저' : ''}${a.net ? ' · 넷 출신' : ''} · 앞으로 ${a.upcoming}건</span></span>
        ${groupChips(a.name)}
        <button class="btn small primary" data-act="onlyArtist" data-name="${esc(a.name)}">공연 보기</button></div>`).join('')
      || '<div class="empty">찾는 가수가 없어요. 한글·영어·일본어 아무거나 일부만 쳐도 돼요.</div>')
    : '';
  $('#filterBody').innerHTML = `
    <div class="sec"><div class="label">형태</div><div class="chips">${TYPES.filter(typeCount).map((t) => chip(f.types.includes(t), `data-ftoggle="types:${esc(t)}"`, `${t} <span class="small muted">${typeCount(t)}</span>`)).join('')}</div></div>
    <div class="sec"><div class="label">메이저 <span class="small muted">대형 레이블 소속이거나 아레나·돔 공연을 하는 가수</span></div><div class="chips">
      ${chip(!f.major, 'data-fset="major:"', '전체')}${chip(f.major === 'major', 'data-fset="major:major"', '메이저')}${chip(f.major === 'minor', 'data-fset="major:minor"', '비메이저 (인디·신인)')}
      ${chip(f.net, 'data-ftoggle="net"', '넷 출신만 (보카로P·우타이테·유튜브 등)')}</div></div>
    <div class="sec"><div class="label">공연장 규모 <span class="small muted">공연장 이름으로 나눔</span></div><div class="chips">${SCALES.map(([k, l]) => chip(f.scales.includes(k), `data-ftoggle="scales:${k}"`, l)).join('')}</div></div>
    <div class="sec"><div class="label">지역</div><div class="chips">${REGIONS.map((r) => chip(f.regions.includes(r), `data-ftoggle="regions:${esc(r)}"`, r)).join('')}</div>
      <div class="btns" style="margin-top:8px"><button class="btn small" data-act="drawFromFilter">🗺️ 지도에서 범위 그리기</button>${f.area ? '<button class="btn small danger" data-act="clearArea">그린 범위 지우기</button>' : ''}</div>
      ${savedAreas().length || f.area ? `<div class="chips" style="margin-top:8px">${areaChips()}</div>` : ''}</div>
    <div class="sec"><div class="label">티켓</div><div class="chips">
      ${chip(!f.ticket, 'data-fset="ticket:"', '전체')}${chip(f.ticket === 'open', 'data-fset="ticket:open"', '지금 접수 중')}${chip(f.ticket === 'soon', 'data-fset="ticket:soon"', '앞으로 티켓 일정 있음')}</div></div>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-close>결과 보기</button><button class="btn" data-act="resetFilter">모두 지우기</button></div>`;
}
function openFilter() {
  ui.sheet = 'filter';
  ui.openId = null;
  $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#sheetContent').innerHTML = `<div class="detail">
    <h3>🔍 검색·필터</h3>
    <input type="search" id="fq" placeholder="가수 이름 — 한글·영어·일본어, 일부만 쳐도 돼요 (예: 즛, zutomayo)" value="${esc(ui.fq)}" autocomplete="off">
    <div class="card" style="padding:0 12px;margin-top:8px" id="filterResults"></div>
    <div id="filterBody"></div>
  </div>`;
  renderFilterSheet();
  $('.sheet-body').scrollTop = 0;
  setTimeout(() => $('#fq')?.focus(), 50);
  if (location.hash !== '#filter') history.pushState({ sheet: 'filter' }, '', '#filter');
}
function applyFilterChange() {
  saveUi();
  invalidate();
  render();
  if (ui.view === 'map') renderMap(true);
  if (ui.sheet === 'filter') renderFilterSheet();
}

// ---------------- 가수 고르기 ----------------
function renderPicker() {
  const fav = favSet();
  const q = ui.pickQ.trim();
  const base = q ? searchArtists(q) : [...artistMap.values()].sort((a, b) => (fav.has(b.name) - fav.has(a.name)) || b.upcoming - a.upcoming || dn(a.name).localeCompare(dn(b.name), 'ko'));
  const list = base.filter((a) => !ui.pickType || (a.type || '그룹·유닛') === ui.pickType);
  $('#pickList').innerHTML = list.map((a) => `
    <div class="art-row">
      <button class="star ${fav.has(a.name) ? 'on' : ''}" data-act="favToggle" data-name="${esc(a.name)}" aria-label="내 가수">${fav.has(a.name) ? '★' : '☆'}</button>
      <span class="dot" style="width:10px;height:10px;border-radius:50%;flex:none;background:${colorOf(a.name)}"></span>
      <span class="name">${esc(dnFull(a.name))}<br><span class="small muted">${esc(a.type || '그룹·유닛')}${a.major ? ' · 메이저' : ''}${a.net ? ' · 넷 출신' : ''} · 앞으로 ${a.upcoming}건${a.errors?.length ? ' · ⚠ 못 찾음' : ''}</span></span>
      <button class="btn small" data-act="onlyArtist" data-name="${esc(a.name)}">보기</button>
    </div>`).join('') || '<div class="empty">찾는 가수가 없어요. 설정에서 추가할 수 있어요.</div>';
  const types = TYPES.filter((t) => [...artistMap.values()].some((a) => (a.type || '그룹·유닛') === t));
  $('#pickGenres').innerHTML = `<button class="chip ${!ui.pickType ? 'on' : ''}" data-picktype="">전체</button>${types.map((t) => `<button class="chip ${ui.pickType === t ? 'on' : ''}" data-picktype="${esc(t)}">${esc(t)}</button>`).join('')}`;
  $('#pickCount').textContent = `★ ${fav.size}명 선택`;
}
function openPicker() {
  ui.sheet = 'picker';
  ui.openId = null;
  $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#sheetContent').innerHTML = `<div class="detail">
    <h3>🎤 가수 고르기 <span class="small muted" id="pickCount"></span></h3>
    <p class="small muted">☆를 눌러 내 가수로 고르면 홈·달력·지도·폰 캘린더가 그 가수 중심으로 바뀌어요.</p>
    <input type="search" id="pickQ" placeholder="가수 이름 — 한글·영어·일본어, 일부만 쳐도 돼요" value="${esc(ui.pickQ)}" autocomplete="off">
    <div class="chips" id="pickGenres" style="margin-top:8px"></div>
    <div class="card" style="padding:4px 12px" id="pickList"></div>
  </div>`;
  renderPicker();
  $('.sheet-body').scrollTop = 0;
  if (location.hash !== '#artists') history.pushState({ sheet: 'picker' }, '', '#artists');
}

function toggleFav(name) {
  const f = favSet();
  f.has(name) ? f.delete(name) : f.add(name);
  store.updateSettings({ favorites: [...f] });
  if (f.size && ui.scope !== 'fav' && f.size === 1) { ui.scope = 'fav'; saveUi(); }
  pushFavorites();
}

// 폰 캘린더 구독(concerts.ics)이 내 가수만 담도록 사이트 저장소에 이름 목록을 올림
const pushFavorites = debounce(async () => {
  const { token, siteRepo } = store.syncConfig();
  if (!token || !siteRepo) return;
  try {
    const cur = await store.readRepoJson(siteRepo, 'data/favorites.json');
    const artists = [...favSet()].sort();
    if (JSON.stringify(cur.data?.artists || []) === JSON.stringify(artists)) return;
    await store.writeRepoJson(siteRepo, 'data/favorites.json', { artists }, cur.sha, '내 가수 목록 갱신');
  } catch (e) { toast(`내 가수 저장 실패: ${e.message}`); }
}, 3000);

// ---------------- 홈 ----------------
function renderHome() {
  const now = Date.now();
  const today = todayJST();
  const evs = visible(allEvents());
  const openNow = [];
  const moments = [];
  const fav = favSet();
  for (const e of evs) {
    if (store.evState(e.id).status === 'lost' || e.status === 'cancelled') continue;
    // 티켓 일정은 ★ 내 가수·내가 표시한 공연·가수 하나만 볼 때만 (전체 공연 판매일은 너무 많음)
    if (!ui.only && !e.artists.some((a) => fav.has(a)) && !Object.keys(store.evState(e.id)).length) continue;
    for (const p of phasesOf(e)) {
      // "지금 접수 중"은 공연 티켓만 (굿즈·팝업의 진행 기간은 아래 굿즈·팝업 칸에)
      if (p.kind === 'apply' && isConcert(e) && p.start && p.end && ms(p.start) <= now && now <= ms(p.end)) openNow.push({ at: p.end, emoji: '🟢', label: '접수 중', hot: true, e, p });
      // "다가오는 접수·발표·입금"도 공연 티켓만 (굿즈·팝업 기간은 굿즈·팝업 칸과 달력에)
      if (isConcert(e)) moments.push(...momentsOf(e, p));
    }
  }
  const soon = groupMoments(moments.filter((m) => ms(m.at) >= now - 2 * 3600000 && ms(m.at) <= now + 45 * DAY).sort((a, b) => ms(a.at) - ms(b.at)));
  openNow.splice(0, openNow.length, ...groupMoments(openNow.sort((a, b) => ms(a.at) - ms(b.at))));
  // 내 티켓은 보기 범위와 상관없이 항상
  const mine = allEvents().filter((e) => e.date >= today && MY_TICKETS.includes(store.evState(e.id).status));
  // 다녀온 공연도 보기 범위와 상관없이, 최근 것부터
  const went = allEvents().filter((e) => store.evState(e.id).status === 'attended').reverse();
  const wentYear = went.filter((e) => e.date.startsWith(today.slice(0, 4))).length;
  const upcoming = evs.filter((e) => e.date >= today && isConcert(e));
  // 굿즈·팝업·영화·방송 등: 30일 안에 시작하거나 지금 진행 중인 것
  const things = evs.filter((e) => !isConcert(e) && (e.endDate || e.date) >= today && e.date <= addDays(today, 30));
  const noFav = !favSet().size;

  $('#view-home').innerHTML = `
    ${noFav ? `<div class="card set" style="margin-top:4px"><h3>★ 내 가수를 골라 보세요</h3>
      <p class="small">가수 ${artistMap.size}명의 공연을 모으고 있어요. 자주 보는 가수를 고르면 홈·달력·지도·폰 캘린더가 그 가수 중심으로 정리돼요.</p>
      <button class="btn primary" data-act="openPicker">가수 고르기</button></div>` : ''}
    ${openNow.length ? `<h2>🟢 지금 티켓 접수 중 <span class="count">${openNow.length}</span></h2><div class="rows">${openNow.map((m) => momentRow(m, { open: true })).join('')}</div>` : ''}
    <h2>⏰ 다가오는 접수·발표·입금 <span class="count">45일 이내</span></h2>
    <div class="rows">${soon.slice(0, 30).map((m) => momentRow(m)).join('') || '<div class="card empty">예정된 티켓 일정이 없어요.<br><span class="small">공연 상세에서 선행 접수 일정을 직접 추가할 수도 있어요.</span></div>'}</div>
    ${(() => {
      const { open, entered } = giftGroups();
      const due = entered.filter((g) => giftEnd(g) <= now).length;
      return open.length || due ? `<h2>🎁 응모할 수 있는 이벤트 <span class="count">${open.length}</span></h2>
        <div class="rows">${open.slice(0, 3).map((g) => giftRow(g)).join('')}</div>
        ${due ? `<p class="small">📮 마감이 지난 응모 ${due}건 — 당첨 DM이 왔는지 확인해 보세요</p>` : ''}
        <p style="text-align:center"><a class="btn small" href="#gift">응모 탭 열기</a></p>` : '';
    })()}
    ${mine.length ? `<h2>🎟️ 내 티켓 <span class="count">${mine.length}</span></h2><div class="rows">${mine.map((e) => eventRow(e, { showDday: true })).join('')}</div>` : ''}
    ${went.length ? `<h2>📒 다녀온 공연 <span class="count">${today.slice(0, 4)}년 ${wentYear}번 · 전체 ${went.length}번</span></h2>
      <div class="rows">${went.slice(0, 3).map((e) => eventRow(e)).join('')}</div>
      ${went.length > 3 ? '<p style="text-align:center"><a class="btn small" href="#list" data-attlist="1">전체 보기</a></p>' : ''}` : ''}
    ${(() => {
      const fresh = visibleNews().filter((n) => n.announce && Date.now() - Date.parse(n.firstSeen) < 7 * 24 * HOUR).slice(0, 5);
      return fresh.length ? `<h2>📰 새 공연 소식 <span class="count">7일 이내</span></h2><div class="rows">${fresh.map(newsRow).join('')}</div><p style="text-align:center"><a class="btn small" href="#news">소식 더 보기</a></p>` : '';
    })()}
    ${things.length ? `<h2>🛍 굿즈·팝업·영화·방송 <span class="count">30일 이내·진행 중 ${things.length}건</span></h2>
      <div class="rows">${things.slice(0, 12).map((e) => eventRow(e, { showDday: true })).join('')}</div>
      ${things.length > 12 ? '<p style="text-align:center"><a class="btn small" href="#list" data-kindlist="1">전체 보기</a></p>' : ''}` : ''}
    <h2>🎤 다가오는 공연 <span class="count">${upcoming.length}건</span></h2>
    <div class="rows">${upcoming.slice(0, 12).map((e) => eventRow(e, { showDday: true })).join('') || '<div class="card empty">수집된 공연이 없어요. 설정에서 가수를 추가해 주세요.</div>'}</div>
    ${upcoming.length > 12 ? '<p style="text-align:center"><a class="btn" href="#list">전체 목록 보기</a></p>' : ''}
  `;
}

// ---------------- 달력 ----------------
// from~to(YYYY-MM-DD, to는 포함 안 함): 달력에 보이는 기간만 넘김 (공연이 1만 건 넘어서 전부 넘기면 수십 초 걸림)
const SCALE_ORDER = { dome: 0, arena: 1, hall: 2, live: 3, event: 4, cinema: 5 };
function calEvents(from = '0000', to = '9999') {
  const out = [];
  const moments = [];
  const fav = favSet();
  // 며칠 넘는 기간(달 보기)은 하루에 공연이 수백 건이라, ★ 내 가수·표시한 공연과 큰 공연 2개만 따로, 나머지는 "그 외 N건"으로 묶음
  const many = (Date.parse(to) - Date.parse(from)) / DAY > 2;
  const rest = new Map(); // 날짜 → 따로 안 보인 공연들
  for (const e of visible(allEvents())) {
    // 접수·발표 일정은 공연일과 다른 날이라, 공연이 기간 밖이어도 일정은 볼 수 있게 따로 확인
    // 기간 일정(팝업 등)은 보이는 기간과 겹치기만 하면
    const inRange = e.date < to && (e.endDate || e.date) >= from;
    if (!inRange && !ui.calShow.phase) continue;
    // ★ 내 가수 공연·내가 표시한 공연·가수 하나만 볼 때
    const tracked = ui.only || e.artists.some((a) => fav.has(a)) || Object.keys(store.evState(e.id)).length;
    if (ui.calShow.concert && inRange) {
      if (many && !tracked) {
        if (!rest.has(e.date)) rest.set(e.date, []);
        rest.get(e.date).push(e);
      } else out.push(...[calEvent(e, 0)].flat());
    }
    // 접수·발표 일정은 tracked 공연만 (모든 공연의 판매일을 찍으면 한 달에 수만 개)
    // (굿즈·팝업의 기간은 위 calEvent가 시작·마감 줄로 따로 그림)
    if (ui.calShow.phase && tracked && isConcert(e)) for (const p of phasesOf(e)) moments.push(...momentsOf(e, p).filter((m) => m.at.slice(0, 10) >= from && m.at.slice(0, 10) < to));
  }
  for (const m of groupMoments(moments)) {
    const a = mainArtist(m.e);
    out.push({ title: `${m.emoji}${m.label} · ${dn(a)}`, start: m.at, allDay: m.at.length === 10, color: colorOf(a), display: 'list-item', classNames: ['phase'], extendedProps: { eid: m.e.id, order: 2 } });
  }
  for (const [date, list] of rest) {
    list.sort((a, b) => (SCALE_ORDER[a.scale] ?? 9) - (SCALE_ORDER[b.scale] ?? 9));
    const shown = list.slice(0, 2);
    out.push(...shown.flatMap((e) => [calEvent(e, 1)].flat()));
    const n = list.length - shown.length;
    if (n > 0) out.push({ title: `🎤 그 외 ${n}건`, start: date, allDay: true, display: 'block', classNames: ['more-day'], extendedProps: { day: date, order: 99 } });
  }
  return out;
}
// order: 0 = ★ 내 가수·표시한 공연, 1 = 그날 큰 공연, 2 = 접수·발표·입금, 50+ = 긴 굿즈·콜라보의 시작·마감, 99 = "그 외 N건" (달력 칸 안 순서)
function calEvent(e, order = 0) {
  const a = mainArtist(e);
  const c = colorOf(a);
  // 일주일 넘게 이어지는 일정(가챠·콜라보 카페 등)은 막대가 매주 칸을 차지해 공연을 가리므로
  // 시작한 날·끝나는 날에만 한 줄씩 (공연보다 아래 순서)
  if (e.endDate && (Date.parse(e.endDate) - Date.parse(e.date)) / DAY > 7) {
    const base = { allDay: true, display: 'list-item', color: c, classNames: ['thing'] };
    const t = `${KIND_INFO[kindOf(e)].e} ${lineTitle(e, a)}`;
    return [
      { ...base, title: `▶ ${t}`, start: e.date, extendedProps: { eid: e.id, order: order + 50 } },
      { ...base, title: `⏰ 마감 · ${t}`, start: e.endDate, extendedProps: { eid: e.id, order: order + 50 } },
    ];
  }
  // 짧은 기간 일정(팝업·전시 등)은 기간 막대로
  if (e.endDate && e.endDate > e.date) {
    return {
      title: `${KIND_INFO[kindOf(e)].e} ${lineTitle(e, a)}`, start: e.date, end: addDays(e.endDate, 1), allDay: true, display: 'block',
      backgroundColor: c, borderColor: c, classNames: ['thing'], extendedProps: { eid: e.id, order },
    };
  }
  return {
    title: `${isConcert(e) ? '' : `${KIND_INFO[kindOf(e)].e} `}${lineTitle(e, a)}`, start: e.start ? `${e.date}T${e.start}` : e.date, allDay: !e.start, display: 'block',
    backgroundColor: c, borderColor: c, extendedProps: { eid: e.id, order },
    classNames: e.status === 'cancelled' ? ['cancel'] : [],
  };
}

function renderCalendar() {
  $('#calToggles').innerHTML = `
    <button class="chip ${ui.calShow.concert ? 'on' : ''}" data-cal="concert">🎤 공연</button>
    <button class="chip ${ui.calShow.phase ? 'on' : ''}" data-cal="phase">🎫 접수·발표·입금</button>`;
  if (!cal) {
    const narrow = innerWidth < 640;
    cal = new FullCalendar.Calendar($('#calendar'), {
      locale: 'ko',
      initialView: 'dayGridMonth',
      height: 'auto',
      // 목록은 하루씩 (공연이 많아 한 달 목록은 너무 무거움)
      headerToolbar: { left: 'prev,next today', center: 'title', right: 'dayGridMonth,listDay' },
      buttonText: { today: '오늘', month: '달력', list: '하루 목록' },
      eventOrder: 'order,start,-duration,allDay,title',
      // 달 보기는 묶어서, 하루 목록은 전부 받으므로 보기를 바꿀 때마다 새로 받음
      lazyFetching: false,
      dayMaxEvents: narrow ? 3 : 5,
      displayEventTime: false,
      dayCellContent: (arg) => arg.dayNumberText.replace('일', ''),
      eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
      views: { listDay: { displayEventTime: true } },
      // "그 외 N건"을 누르면 그날 공연 전체 목록으로
      eventClick: (info) => {
        info.jsEvent.preventDefault();
        const { eid, day } = info.event.extendedProps;
        if (day) cal.changeView('listDay', day);
        else openDetail(eid);
      },
      events: (info, ok) => ok(calEvents(info.startStr.slice(0, 10), info.endStr.slice(0, 10))),
    });
    cal.render();
  } else {
    cal.refetchEvents();
    cal.updateSize();
  }
}

// ---------------- 지도: 범위 그리기 ----------------
// 자유롭게 그리기(free) / 네모(rect). 그린 범위는 ui.f.area 에 저장되어 모든 화면의 필터가 된다
const AREA_STYLE = { color: '#6c4ce0', weight: 2, fillColor: '#6c4ce0', fillOpacity: 0.08, dashArray: '6 4' };
let areaLayer = null;
let drawLayer = null;
let draw = null;

const rectPoly = (b) => [[b.getSouth(), b.getWest()], [b.getNorth(), b.getWest()], [b.getNorth(), b.getEast()], [b.getSouth(), b.getEast()]];

// 저장한 범위 (설정에 { id, name, poly }로 보관 → 매번 다시 그리지 않고 눌러서 고름)
const savedAreas = () => store.settings().areas || [];
const sameArea = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const curAreaName = () => savedAreas().find((x) => sameArea(x.poly, ui.f.area))?.name;
function areaChips() {
  const cur = ui.f.area;
  return savedAreas().map((x) => `<span class="chip-pair"><button class="chip ${sameArea(cur, x.poly) ? 'on' : ''}" data-areause="${esc(x.id)}">📌 ${esc(x.name)}</button><button class="chip x" data-areadel="${esc(x.id)}" title="저장한 범위 지우기" aria-label="${esc(x.name)} 지우기">✕</button></span>`).join('')
    + (cur && !curAreaName() ? '<button class="chip accent" data-act="saveArea">💾 이 범위 저장</button>' : '');
}

function renderMapTools() {
  const el = $('#mapTools');
  if (!el) return;
  if (draw) {
    el.innerHTML = `<span class="draw-hint">${draw.mode === 'rect' ? '▭ 지도 위를 드래그해서 네모를 그려 주세요' : '✏️ 지도 위에 손가락·마우스로 범위를 둘러 그려 주세요'}</span>
      <button class="chip" data-act="cancelDraw">취소</button>`;
    return;
  }
  el.innerHTML = `<button class="chip" data-act="drawFree">✏️ 그려서 고르기</button>
    <button class="chip" data-act="drawRect">▭ 네모로 고르기</button>
    <button class="chip" data-act="drawView">🔍 지금 보이는 범위로</button>
    ${ui.f.area ? '<button class="chip on" data-act="clearArea">🗺️ 고른 범위 지우기 ✕</button>' : ''}
    ${savedAreas().length || ui.f.area ? `<span class="sep"></span>${areaChips()}` : ''}`;
}

function setArea(poly) {
  // 점이 너무 많으면 줄여서 저장 (최대 150개)
  const step = Math.ceil(poly.length / 150);
  ui.f.area = poly.filter((_, i) => i % step === 0).map(([la, ln]) => [Math.round(la * 1e4) / 1e4, Math.round(ln * 1e4) / 1e4]);
  applyFilterChange();
  const n = visible(allEvents()).filter((e) => e.date >= todayJST()).length;
  toast(`고른 범위 안의 앞으로 공연 ${n}건`);
}

function stopDraw() {
  if (!draw) return;
  draw.el.removeEventListener('pointerdown', draw.down);
  window.removeEventListener('pointermove', draw.move);
  window.removeEventListener('pointerup', draw.up);
  draw.el.classList.remove('drawing');
  map.dragging.enable();
  map.doubleClickZoom.enable();
  map.boxZoom.enable();
  drawLayer?.remove();
  drawLayer = null;
  draw = null;
  renderMapTools();
}

function startDraw(mode) {
  if (!map) return;
  stopDraw();
  const el = map.getContainer();
  map.dragging.disable();
  map.doubleClickZoom.disable();
  map.boxZoom.disable();
  map.closePopup();
  el.classList.add('drawing');
  const toLL = (ev) => map.mouseEventToLatLng(ev);
  draw = { mode, el, pts: [], active: false };
  draw.down = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    el.setPointerCapture?.(ev.pointerId);
    draw.active = true;
    draw.pts = [toLL(ev)];
    draw.px = [[ev.clientX, ev.clientY]];
    drawLayer?.remove();
    drawLayer = (mode === 'rect' ? L.rectangle(L.latLngBounds(draw.pts[0], draw.pts[0]), AREA_STYLE) : L.polyline(draw.pts, AREA_STYLE)).addTo(map);
  };
  draw.move = (ev) => {
    if (!draw?.active) return;
    ev.preventDefault();
    const ll = toLL(ev);
    if (mode === 'rect') { draw.end = ll; draw.px[1] = [ev.clientX, ev.clientY]; drawLayer.setBounds(L.latLngBounds(draw.pts[0], ll)); return; }
    const [x, y] = draw.px[draw.px.length - 1];
    if (Math.hypot(ev.clientX - x, ev.clientY - y) < 4) return; // 너무 촘촘한 점은 건너뜀
    draw.pts.push(ll);
    draw.px.push([ev.clientX, ev.clientY]);
    drawLayer.setLatLngs(draw.pts);
  };
  draw.up = () => {
    if (!draw?.active) return;
    draw.active = false;
    // 화면에서 20px도 안 되는 작은 범위는 실수로 보고 무시
    const xs = draw.px.map((p) => p[0]);
    const ys = draw.px.map((p) => p[1]);
    const tiny = Math.max(...xs) - Math.min(...xs) < 20 || Math.max(...ys) - Math.min(...ys) < 20;
    const poly = mode === 'rect'
      ? (draw.end ? rectPoly(L.latLngBounds(draw.pts[0], draw.end)) : [])
      : draw.pts.map((p) => [p.lat, p.lng]);
    stopDraw();
    if (tiny || poly.length < 3) { toast('범위를 조금 더 크게 그려 주세요'); return; }
    setArea(poly);
  };
  el.addEventListener('pointerdown', draw.down);
  window.addEventListener('pointermove', draw.move, { passive: false });
  window.addEventListener('pointerup', draw.up);
  renderMapTools();
}

// ---------------- 지도 ----------------
function renderMap(fit = true) {
  const periods = [[30, '1개월'], [90, '3개월'], [180, '6개월'], [0, '전체']];
  $('#mapPeriod').innerHTML = periods.map(([d, l]) => `<button class="chip ${ui.mapPeriod === d ? 'on' : ''}" data-period="${d}">${l}</button>`).join('')
    + '<span class="small muted" style="align-self:center">앞으로 있을 공연만 표시</span>';
  if (!map) {
    map = L.map('map').setView([36.4, 137.8], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    mapLayer = L.layerGroup().addTo(map);
    map.on('popupopen', (ev) => {
      $$('[data-open]', ev.popup.getElement()).forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.open)));
    });
  }
  setTimeout(() => map.invalidateSize(), 60);
  renderMapTools();
  // 고른 범위 표시
  areaLayer?.remove();
  areaLayer = ui.f.area ? L.polygon(ui.f.area, AREA_STYLE).addTo(map) : null;
  mapLayer.clearLayers();
  const today = todayJST();
  const until = ui.mapPeriod ? addDays(today, ui.mapPeriod) : '9999-12-31';
  const groups = new Map();
  for (const e of visible(allEvents())) {
    if (!e.lat || e.date < today || e.date > until) continue;
    const k = `${(+e.lat).toFixed(4)},${(+e.lng).toFixed(4)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const pts = [];
  for (const list of groups.values()) {
    const f = list[0];
    pts.push([f.lat, f.lng]);
    const html = `<div class="map-pop"><h4>${venueLink(f)}</h4>${list.map((e) => `<div class="ev" data-open="${esc(e.id)}" style="--c:${colorOf(mainArtist(e))}"><b>${fmtDate(e.date)}</b> ${esc(lineTitle(e))}</div>`).join('')}</div>`;
    L.circleMarker([f.lat, f.lng], { radius: Math.min(7 + list.length, 16), color: '#fff', weight: 2, fillColor: colorOf(mainArtist(f)), fillOpacity: 0.9 })
      .bindPopup(html, { maxWidth: 280 })
      .bindTooltip(`${f.venue} (${list.length})`)
      .addTo(mapLayer);
  }
  if (fit && areaLayer) map.fitBounds(areaLayer.getBounds(), { padding: [20, 20], maxZoom: 13 });
  else if (fit && pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 11 });
}

// ---------------- 목록 ----------------
function renderListShell() {
  const prefs = [...new Set(allEvents().map((e) => e.pref).filter(Boolean))].sort();
  $('#view-list').innerHTML = `
    <div class="toolbar">
      <input type="search" id="q" placeholder="가수(한글·영어 OK)·공연명·공연장 검색" value="${esc(ui.q)}">
      <select id="pref"><option value="">전체 지역</option>${prefs.map((p) => `<option ${ui.pref === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
      <select id="mine"><option value="">내 상태 전체</option>${STATUS.map(([k, l]) => `<option value="${k}" ${ui.mine === k ? 'selected' : ''}>${l}</option>`).join('')}<option value="none" ${ui.mine === 'none' ? 'selected' : ''}>표시 안 함</option></select>
      <label class="check"><input type="checkbox" id="past" ${ui.past ? 'checked' : ''}> 지난 공연</label>
    </div>
    <div id="listResults"></div>`;
  renderListResults();
}
function renderListResults() {
  const today = todayJST();
  const q = ui.q.trim().toLowerCase();
  // 검색할 때는 내 가수 범위와 상관없이 전체에서 찾는다
  // 다녀온 공연은 보기 범위·날짜와 상관없이 전부, 최근 것부터
  const went = ui.mine === 'attended';
  let list = (went || (q && !ui.only) ? allEvents() : visible(allEvents())).filter((e) => went || ui.past || e.date >= today);
  if (went || ui.past) list = list.slice().reverse();
  if (q) {
    // 가수 이름(한글·영어·가나 별칭 포함) 또는 공연명·공연장에 들어 있으면
    const who = new Set(searchArtists(q).map((a) => a.name));
    const k = nz(q);
    list = list.filter((e) => e.artists.some((a) => who.has(a)) || nz([e.title, e.venue, e.address, ...(e.performers || [])].join(' ')).includes(k));
  }
  if (ui.pref) list = list.filter((e) => e.pref === ui.pref);
  if (ui.mine) list = list.filter((e) => (store.evState(e.id).status || 'none') === ui.mine);
  let month = '';
  const html = [];
  for (const e of list.slice(0, ui.listLimit)) {
    const m = e.date.slice(0, 7);
    if (m !== month) { month = m; html.push(`<div class="month-head">${m.slice(0, 4)}년 ${+m.slice(5)}월</div>`); }
    html.push(eventRow(e));
  }
  const more = list.length > ui.listLimit ? `<p style="text-align:center"><button class="btn" data-act="more">더 보기 (${list.length - ui.listLimit}건 남음)</button></p>` : '';
  $('#listResults').innerHTML = html.length
    ? `<p class="small muted">${list.length}건${q && !ui.only ? ' · 전체 가수에서 검색' : ''}</p><div class="rows">${html.join('')}</div>${more}`
    : '<div class="card empty">조건에 맞는 공연이 없어요.</div>';
}

// ---------------- 상세 ----------------
const linkName = (u) => { for (const [re, n] of LINK_NAMES) if (re.test(u)) return n; try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const inJapan = (e) => e.lat && (e.pref || /日本|Japan/.test(e.address || ''));
// 예매처 검색 바로가기 (내가 직접 여는 링크)
function searchLinks(name, korea) {
  const q = encodeURIComponent(name);
  const jp = [
    ['티켓피아', `https://t.pia.jp/pia/search_all.do?kw=${q}`], ['로손티켓', `https://l-tike.com/search/?keyword=${q}`],
    ['이플러스', `https://eplus.jp/sf/search?keyword=${q}`], ['라쿠텐티켓', `https://ticket.rakuten.co.jp/search?q=${q}`],
  ];
  const kr = [
    ['NOL 티켓', `https://nol.interpark.com/search?q=${q}`], ['YES24 티켓', `https://ticket.yes24.com/New/Search/Search.aspx?query=${q}`],
    ['멜론티켓', `https://ticket.melon.com/search/index.htm?q=${q}`], ['티켓링크', `https://www.ticketlink.co.kr/search?query=${q}`],
  ];
  return korea ? [...kr, ...jp] : [...jp, ...kr];
}

const MAJOR = new Set(['HND', 'NRT', 'KIX', 'NGO', 'FUK', 'CTS', 'OKA']);
function nearestAirport(e) {
  let best = null;
  for (const [code, name, la, ln] of AIRPORTS) {
    // 한국 직항이 많은 큰 공항을 조금 더 우선
    const d = ((la - e.lat) ** 2 + ((ln - e.lng) * Math.cos((e.lat * Math.PI) / 180)) ** 2) * (MAJOR.has(code) ? 0.45 : 1);
    if (!best || d < best.d) best = { code, name, d };
  }
  return best;
}

function phaseHtml(e, p) {
  const now = Date.now();
  const isOpen = (p.kind === 'apply' || p.kind === 'thing') && p.start && p.end && ms(p.start) <= now && now <= ms(p.end);
  const done = (p.end || p.start) && ms(p.end || p.start) < now;
  const kindLabel = p.kind === 'thing' ? `${KIND_INFO[kindOf(e)].e} ${KIND_INFO[kindOf(e)].l}` : KIND[p.kind] || p.kind;
  return `<div class="phase ${isOpen ? 'now' : ''}" style="${done ? 'opacity:.55' : ''}">
    <div class="pmain">
      <div class="pname">${esc(phaseKo(p.name) || '티켓')}${p.name && phaseKo(p.name) !== p.name ? ` <span class="small muted">${esc(p.name)}</span>` : ''} <span class="badge ${p.kind === 'apply' ? '' : 'gray'}">${kindLabel}</span>${p.site ? ' <span class="badge ok" title="티켓 판매 사이트에서 가져온 일정">판매처</span>' : p.auto ? ' <span class="badge gray" title="공지에서 자동으로 읽어 온 일정이에요. 꼭 원문을 확인하세요.">자동</span>' : ''}${isOpen ? ` <span class="badge warn">${p.kind === 'thing' ? '진행 중' : '접수 중'}</span>` : ''}${p.status ? ` <span class="badge gray">${esc(p.status)}</span>` : ''}</div>
      <div class="ptime">${p.start ? fmtDT(p.start) : ''}${p.end ? ` ～ ${fmtDT(p.end)}` : ''}${p.end && !done ? ` · <b>${dday(p.end)}</b>` : ''}</div>
    </div>
    ${p.url ? `<a class="btn small" href="${esc(p.url)}" target="_blank" rel="noopener">신청</a>` : ''}
    <button class="btn small" data-act="${p.auto ? 'hidePhase' : 'delPhase'}" data-key="${esc(p.key)}" title="${p.auto ? '숨기기' : '삭제'}">✕</button>
  </div>`;
}

function renderDetail() {
  const e = byId(ui.openId);
  if (!e) { closeDetail(); return; }
  const st = store.evState(e.id);
  const set = store.settings();
  const a = mainArtist(e);
  const phases = phasesOf(e);
  const tickets = e.tickets || [];
  const links = [...new Set([...(e.links || []), e.officialUrl, e.url].filter(Boolean))].filter((u) => !tickets.some((t) => t.url === u));
  const air = inJapan(e) ? nearestAirport(e) : null;
  const home = set.home || 'ICN';
  const inD = addDays(e.date, -1);
  const outD = addDays(e.date, 1);
  const flights = air && `https://www.google.com/travel/flights?hl=ko&q=${encodeURIComponent(`Flights from ${home} to ${air.code} on ${inD} returning ${outD}`)}`;
  const hotels = `https://www.booking.com/searchresults.ko.html?ss=${encodeURIComponent(e.venue || e.pref || '')}&checkin=${e.date}&checkout=${outD}&group_adults=1&no_rooms=1`;
  const gmap = e.lat ? `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.venue || '')}`;
  const route = e.lat ? `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}&travelmode=transit` : null;
  const price = +st.price || 0;
  const qty = +st.qty || 1;

  const fav = favSet();
  $('#sheetContent').innerHTML = `<div class="detail">
    <div class="chips" style="margin:0">${e.artists.map((n) => `<button class="chip ${fav.has(n) ? 'on' : ''}" data-act="favToggle" data-name="${esc(n)}" title="내 가수"><span class="dot" style="background:${colorOf(n)}"></span>${fav.has(n) ? '★' : '☆'} ${esc(dnFull(n))}</button>`).join('')}</div>
    <div class="small muted" style="margin-top:4px">${e.artists.map((n) => { const x = artistMap.get(n); return x ? `${esc(x.type || '')}${x.major ? ' · 메이저' : ''}${x.net ? ' · 넷 출신' : ''}` : ''; }).filter(Boolean)[0] || ''}${e.scale ? ` · 공연장 ${SCALE_NAME[e.scale]}` : ''}</div>
    <h3>${esc(e.title)}${titleKo(e) ? `<br><small class="muted">${esc(titleKo(e))}</small>` : ''}</h3>
    <div>${statusBadges(e)} ${e.custom ? '<span class="badge gray">직접 추가</span>' : ''}${e.archived ? '<span class="badge gray">지난 공연 (내 기록)</span>' : ''}</div>

    <div class="sec">
      <dl class="kv">
        ${isConcert(e) ? '' : `<dt>종류</dt><dd>${KIND_INFO[kindOf(e)].e} ${KIND_INFO[kindOf(e)].l}${e.sourceName ? ` <span class="small muted">· ${esc(e.sourceName)}</span>` : ''}</dd>`}
        <dt>${e.endDate ? '기간' : '날짜'}</dt><dd><b>${fmtDate(e.date, { year: true })}</b>${e.endDate ? ` ~ <b>${fmtDate(e.endDate, { year: true })}</b>` : ''} <span class="dday">${dday(e.date)}</span></dd>
        ${isConcert(e) && (e.open || e.start) ? `<dt>시간</dt><dd>${e.open ? `개장 ${esc(e.open)}` : ''}${e.open && e.start ? ' · ' : ''}${e.start ? `개연 ${esc(e.start)}` : ''}${e.end ? ` · 종연 ${esc(e.end)}` : ''}</dd>` : ''}
        ${!isConcert(e) && e.start ? `<dt>시각</dt><dd>${esc(e.start)}부터</dd>` : ''}
        ${isConcert(e) || e.venue ? `<dt>${isConcert(e) ? '공연장' : '장소'}</dt><dd>${e.venue ? venueLink(e, false) : '미정'}${e.address ? `<br><span class="small muted">${esc(e.address)}</span>` : ''}</dd>` : ''}
        ${e.note ? `<dt>메모</dt><dd class="small">${esc(e.note)}${e.source === 'manual' ? ' <span class="badge gray">직접 조사</span>' : ''}</dd>` : ''}
      </dl>
      <div class="btns" style="margin-top:10px">
        <a class="btn small" href="${gmap}" target="_blank" rel="noopener">🗺️ 구글 지도</a>
        ${route ? `<a class="btn small" href="${route}" target="_blank" rel="noopener">🚃 길찾기</a>` : ''}
        <button class="btn small" data-act="ics">📅 내 캘린더에 추가</button>
      </div>
    </div>

    <div class="sec">
      <div class="label">내 상태</div>
      <div class="status-pick">${STATUS.map(([k, l]) => `<button class="chip ${st.status === k ? 'on' : ''}" data-act="status" data-v="${k}">${l}</button>`).join('')}</div>
    </div>

    <div class="sec">
      <div class="label">${isConcert(e) ? '티켓 일정' : '일정'} <button class="btn small" data-act="togglePhaseForm">＋ 직접 추가</button></div>
      ${phases.map((p) => phaseHtml(e, p)).join('') || '<div class="small muted">아직 알려진 선행·발매 일정이 없어요. 공식 공지를 보고 직접 추가할 수 있어요.</div>'}
      <form id="phaseForm" class="form-grid" hidden>
        <label class="full">이름<input type="text" name="name" placeholder="예: FC 선행 2차, 오피셜 선행" required></label>
        <label>종류<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label>신청 링크<input type="url" name="url" placeholder="https://"></label>
        <label>시작<input type="datetime-local" name="start"></label>
        <label>마감<input type="datetime-local" name="end"></label>
        <div class="full btns"><button class="btn primary" type="submit">저장</button></div>
      </form>
    </div>

    <div class="sec">
      <div class="label">🎫 예매처</div>
      ${tickets.length ? `<div class="btns">${tickets.map((t) => `<a class="btn small primary" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.name || SITE_NAMES[t.site] || t.site)}에서 보기</a>`).join('')}</div>` : '<div class="small muted">수집된 판매 정보가 없어요. 아래에서 직접 찾아보세요.</div>'}
      <details style="margin-top:8px"><summary>다른 예매처에서 "${esc(a)}" 검색</summary>
        <div class="btns" style="margin-top:6px">${searchLinks(a, e.country === 'KR').map(([n, u]) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`).join('')}</div>
      </details>
    </div>

    ${socialLinks(a).length ? `<div class="sec">
      <div class="label">${esc(dn(a))} 공식 · SNS <span class="small muted">새 공연 발표는 보통 여기 먼저 올라와요</span></div>
      <div class="btns">${socialHtml(a)}</div>
    </div>` : ''}

    <div class="sec">
      <div class="label">링크</div>
      <div class="btns">${links.map((u) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">🔗 ${esc(linkName(u))}</a>`).join('') || '<span class="small muted">링크 없음</span>'}</div>
    </div>

    <div class="sec">
      <div class="label">원정 준비</div>
      <div class="btns">
        ${flights ? `<a class="btn small" href="${flights}" target="_blank" rel="noopener">✈️ ${HOMES[home] || home}→${air.name} 항공권</a>` : ''}
        <a class="btn small" href="${hotels}" target="_blank" rel="noopener">🏨 근처 숙소 (${fmtDate(e.date)}~)</a>
      </div>
      <div class="form-grid">
        <label>티켓 가격 (엔)<input type="number" inputmode="numeric" data-act="price" value="${price || ''}" placeholder="9900"></label>
        <label>매수<input type="number" inputmode="numeric" data-act="qty" value="${qty}" min="1"></label>
        <div class="full small muted" id="won">${price ? `합계 ¥${(price * qty).toLocaleString()} ≈ <b>${Math.round(price * qty * (set.rate || 9)).toLocaleString()}원</b> (1엔 = ${set.rate || 9}원 기준)` : '가격을 넣으면 원화로 계산해요.'}</div>
      </div>
    </div>

    <div class="sec">
      <div class="label">메모</div>
      <textarea data-act="memo" placeholder="좌석, 동행자, 분배 여부 등">${esc(st.memo || '')}</textarea>
    </div>

    ${e.performers?.length > 1 ? `<div class="sec"><details><summary>출연자 ${e.performers.length}팀</summary><div class="performers">${e.performers.map(esc).join(' · ')}</div></details></div>` : ''}
    ${e.custom ? '<div class="btns" style="margin-top:14px"><button class="btn danger" data-act="delCustom">이 공연 삭제</button></div>' : ''}
    ${e.source === 'eventernote' ? '<p class="small muted">정보 출처: Eventernote · 자동 수집 정보라 틀릴 수 있어요. 신청 전에 공식 공지를 꼭 확인하세요.</p>' : ''}
    ${e.source === 'ticket' ? `<p class="small muted">정보 출처: ${esc(tickets.map((t) => t.name).join(', ') || '티켓 판매 사이트')} · 판매 페이지에서 가져온 공연이에요.</p>` : ''}
    ${e.source === 'listing' ? `<p class="small muted">정보 출처: ${esc(e.sourceName || '공연 일정 목록')} · 주최사·공연장·티켓 사이트의 공연 일정 목록에서 가져온 공연이에요.</p>` : ''}
  </div>`;
}

function openDetail(id) {
  ui.openId = id;
  $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  ui.sheet = 'detail';
  renderDetail();
  $('.sheet-body').scrollTop = 0;
  if (location.hash !== `#e/${id}`) history.pushState({ sheet: id }, '', `#e/${id}`);
}
function closeDetail({ fromPop = false } = {}) {
  if ($('#sheet').hidden) return;
  ui.openId = null;
  ui.sheet = null;
  $('#sheet').hidden = true;
  document.body.style.overflow = '';
  // ✕로 닫을 때도 뒤로 가기(→ route)가 일어나므로, 그때 보던 위치를 지키라고 표시
  if (!fromPop && (location.hash.startsWith('#e/') || location.hash === '#artists' || location.hash === '#filter')) { ui.keepScroll = true; history.back(); }
}

// ---------------- 설정 ----------------
let siteArtists = null; // { sha, data }

function renderSettings() {
  const set = store.settings();
  const sync = store.syncConfig();
  const venues = [...new Map(allEvents().filter((e) => e.venue && e.lat).map((e) => [e.venue, e])).keys()].sort();
  const all = [...artistMap.values()].filter((a) => !a.unregistered);
  const unreg = artistMap.size - all.length;
  const upcomingTotal = DATA.events.filter((e) => e.date >= todayJST()).length;
  const problems = all.filter((a) => a.errors?.length);
  const pending = (siteArtists?.data?.artists || []).filter((a) => !artistMap.has(a.name));

  $('#view-settings').innerHTML = `
    <div class="card set">
      <h3>🎤 가수</h3>
      <p>등록한 가수 <b>${all.length}명</b> + 판매 사이트에서 찾은 미등록 가수 <b>${unreg}명</b> · 앞으로 공연 <b>${upcomingTotal.toLocaleString()}건</b> · ★ 내 가수 <b>${favSet().size}명</b></p>
      <div class="btns"><button class="btn primary" data-act="openPicker">★ 내 가수 고르기</button></div>
      ${pending.length ? `<p class="small muted">다음 수집 때 반영: ${pending.map((a) => esc(a.name)).join(', ')}</p>` : ''}
      ${problems.length ? `<details style="margin-top:8px"><summary>⚠ Eventernote에서 못 찾은 가수 ${problems.length}명</summary><p class="small muted">${problems.map((a) => esc(a.name)).join(', ')}</p></details>` : ''}
      ${siteArtists ? `
        <form id="artistForm" class="form-grid">
          <label class="full">가수 이름 (Eventernote 표기와 같게)<input type="text" name="name" required placeholder="예: Official髭男dism"></label>
          <label>형태<select name="type">${TYPES.filter((t) => t !== '내한').map((g) => `<option>${g}</option>`).join('')}</select></label>
          <label>공식 LIVE 페이지 (선택)<input type="url" name="official" placeholder="https://..."></label>
          <div class="full btns"><button class="btn primary">가수 추가</button></div>
        </form>
        <p class="small muted">추가하면 GitHub에서 자동 수집이 다시 돌아가요. 몇 분 뒤 새로고침하세요.</p>`
      : `<p class="small muted">아래 동기화를 설정하면 여기서 바로 가수를 추가할 수 있어요. 지금은 GitHub의 <code>data/artists.json</code> 파일을 직접 고쳐야 해요.</p>`}
    </div>

    <div class="card set">
      <h3>📁 가수 그룹</h3>
      <p class="small muted">★ 내 가수·전체 말고 따로 묶어 보고 싶은 가수들 (예: 보카로, 버추얼, 이번 여행 때 가볼까). 위쪽 줄에서 그룹을 누르면 그 가수들만 보여요. 가수는 🔍 검색이나 가수 화면에서 "＋ 📁 그룹"으로 넣어요.</p>
      ${groups().map((g) => `<div class="art-row"><span class="name"><b>📁 ${esc(g.name)}</b> <span class="small muted">${g.members.length}명${g.members.length ? ` · ${esc(g.members.slice(0, 6).map(dn).join(', '))}${g.members.length > 6 ? ' …' : ''}` : ''}</span></span>
        <button class="btn small" data-act="groupRename" data-group="${esc(g.id)}">이름</button><button class="btn small danger" data-act="groupDelete" data-group="${esc(g.id)}">지우기</button></div>`).join('') || '<p class="small">아직 그룹이 없어요.</p>'}
      <div class="btns"><button class="btn primary" data-act="newGroup">＋ 그룹 만들기</button></div>
    </div>

    <div class="card set">
      <h3>➕ 직접 공연 추가</h3>
      <p class="small muted">자동으로 안 잡히는 공연(팬미팅, 해외 공연 등)을 넣을 수 있어요.</p>
      <form id="customForm" class="form-grid">
        <label>가수<input type="text" name="artist" list="artistList" required></label>
        <label>날짜<input type="date" name="date" required></label>
        <label class="full">공연명<input type="text" name="title" required></label>
        <label>개연 시간<input type="time" name="start"></label>
        <label>공연장<input type="text" name="venue" list="venueList"></label>
        <label class="full">링크<input type="url" name="url" placeholder="https://"></label>
        <div class="full btns"><button class="btn primary">추가</button></div>
      </form>
      <datalist id="artistList">${artistNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <datalist id="venueList">${venues.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    </div>

    <div class="card set">
      <h3>📅 구글 캘린더에 넣기</h3>
      <p>아래 버튼으로 .ics 파일을 받은 뒤, 구글 캘린더(웹) → 오른쪽 위 ⚙️ 설정 → <b>가져오기/내보내기 → 가져오기</b>에서 그 파일을 고르면 공연·접수 마감이 들어가요. 구글 캘린더에 들어가면 휴대폰에서도 보여요.</p>
      <div class="btns"><button class="btn small" data-act="favIcs">★ 내 가수 공연 받기</button><button class="btn small" data-act="myIcs">내가 표시한 공연만 받기</button></div>
      <p class="small muted">한 번 넣은 일정은 자동으로 바뀌지 않아요. 새 공연이 생기면 다시 받아서 넣어 주세요 (같은 공연은 겹치지 않고 덮어써져요).</p>
    </div>

    <div class="card set">
      <h3>✈️ 원정 설정</h3>
      <div class="form-grid">
        <label>출발 공항<select data-act="home">${Object.entries(HOMES).map(([k, v]) => `<option value="${k}" ${set.home === k ? 'selected' : ''}>${v} (${k})</option>`).join('')}</select></label>
        <label>환율 (1엔 = ?원)<input type="number" step="0.01" data-act="rate" value="${set.rate || 9}"></label>
        <div class="full"><button class="btn small" data-act="fetchRate">오늘 환율 불러오기</button></div>
      </div>
    </div>

    <div class="card set">
      <h3>🔄 GitHub에 내 기록 저장 (선택)</h3>
      <p class="small">내 응모 상태·메모는 이 컴퓨터 브라우저에만 저장돼요. GitHub 비공개 저장소에도 저장해 두면 다른 컴퓨터에서도 같게 보이고, 여기서 바로 가수를 추가할 수 있어요. 방법은 README의 "GitHub에 내 기록 저장"을 보세요.</p>
      <form id="syncForm">
        <div class="field"><span>GitHub 토큰 (fine-grained, Contents 읽기/쓰기)</span><input type="password" name="token" value="${esc(sync.token || '')}" autocomplete="off"></div>
        <div class="field"><span>내 기록 저장소 (비공개, 예: myname/concert-private)</span><input type="text" name="dataRepo" value="${esc(sync.dataRepo || '')}"></div>
        <div class="field"><span>사이트 저장소 (가수 추가용, 예: myname/concert-calendar)</span><input type="text" name="siteRepo" value="${esc(sync.siteRepo || '')}"></div>
        <div class="btns"><button class="btn primary">저장하고 동기화</button>${sync.token ? '<button type="button" class="btn danger" data-act="unsync">연결 해제</button>' : ''}</div>
      </form>
      <p class="small muted">${store.syncStatus.error ? `⚠ ${esc(store.syncStatus.error)}` : store.syncStatus.last ? `마지막 동기화 ${store.syncStatus.last.toLocaleTimeString()}` : ''}</p>
    </div>

    <div class="card set">
      <h3>💾 백업</h3>
      <div class="btns"><button class="btn small" data-act="export">내 기록 내보내기</button><label class="btn small">가져오기<input type="file" accept="application/json" data-act="import" hidden></label></div>
    </div>
    <p class="small muted">일정 출처: Eventernote, 각 가수 공식 사이트 · 지도 © OpenStreetMap. 개인용 사이트예요.</p>
  `;
}

async function loadSiteArtists() {
  const { token, siteRepo } = store.syncConfig();
  if (!token || !siteRepo) { siteArtists = null; return; }
  try { siteArtists = await store.readRepoJson(siteRepo, 'data/artists.json'); } catch (e) { siteArtists = null; toast(`가수 목록을 못 불러왔어요: ${e.message}`); }
}
async function saveSiteArtists(mutate, msg) {
  const { siteRepo } = store.syncConfig();
  await loadSiteArtists();
  if (!siteArtists) return;
  const data = siteArtists.data || { artists: [] };
  mutate(data);
  await store.writeRepoJson(siteRepo, 'data/artists.json', data, siteArtists.sha, msg);
  await loadSiteArtists();
  toast('저장했어요. 수집이 끝나면(몇 분) 반영돼요.');
  renderSettings();
}

// ---------------- 라우팅 / 렌더 ----------------
function render() {
  renderFilterBar();
  $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === ui.view));
  $$('.view').forEach((v) => { v.hidden = v.id !== `view-${ui.view}`; });
  if (ui.view === 'home') renderHome();
  if (ui.view === 'calendar') renderCalendar();
  if (ui.view === 'map') renderMap(false);
  if (ui.view === 'list') renderListShell();
  if (ui.view === 'news') renderNews();
  if (ui.view === 'gift') renderGifts();
  if (ui.view === 'settings') renderSettings();
}

function route() {
  const h = location.hash.slice(1);
  if (h === 'artists') { if (ui.sheet !== 'picker') openPicker(); return; }
  if (h === 'filter') { if (ui.sheet !== 'filter') openFilter(); return; }
  if (h.startsWith('e/')) {
    if (byId(decodeURIComponent(h.slice(2)))) { ui.openId = decodeURIComponent(h.slice(2)); ui.sheet = 'detail'; $('#sheet').hidden = false; renderDetail(); }
    return;
  }
  // 상세·가수 고르기·필터 창을 닫고 같은 화면으로 돌아온 거면 보던 위치 그대로 (맨 위로 가지 않게)
  const fromSheet = !!ui.sheet || ui.keepScroll;
  ui.keepScroll = false;
  closeDetail({ fromPop: true });
  const v = ['home', 'calendar', 'map', 'list', 'news', 'gift', 'settings'].includes(h) ? h : 'home';
  if (fromSheet && v === ui.view) {
    const y = scrollY;
    render();
    scrollTo(0, y);
    return;
  }
  const first = v !== ui.view || !document.querySelector(`#view-${v}`).innerHTML;
  if (v !== 'map') stopDraw(); // 지도에서 다른 탭으로 가면 그리기 중단
  ui.view = v;
  render();
  if (v === 'map' && first) renderMap(true);
  if (v === 'settings' && !siteArtists && store.syncConfig().siteRepo) loadSiteArtists().then(() => ui.view === 'settings' && renderSettings());
  scrollTo(0, 0);
}

// ---------------- 이벤트 ----------------
document.addEventListener('click', async (ev) => {
  const t = ev.target;
  const open = t.closest('[data-open]');
  // 줄 안의 링크(공연장 → 구글 지도)는 상세를 열지 않고 링크만
  if (open && !t.closest('.leaflet-popup') && !t.closest('a[href]')) { openDetail(open.dataset.open); return; }
  if (t.closest('[data-close]')) { closeDetail(); return; }
  const sc = t.closest('[data-scope]');
  if (sc) {
    if (sc.dataset.scope === 'fav' && !favSet().size) { openPicker(); return; }
    ui.scope = sc.dataset.scope; saveUi(); invalidate(); render(); if (ui.view === 'map') renderMap(true); return;
  }
  // 필터: 여러 개 고르기(ftoggle) / 하나 고르기(fset) / 켜 둔 필터 끄기(unfilter)
  const ft = t.closest('[data-ftoggle]');
  if (ft) {
    const [k, v] = ft.dataset.ftoggle.split(/:(.*)/s);
    if (k === 'net') ui.f.net = !ui.f.net;
    else ui.f[k] = ui.f[k].includes(v) ? ui.f[k].filter((x) => x !== v) : [...ui.f[k], v];
    applyFilterChange();
    return;
  }
  const fs_ = t.closest('[data-fset]');
  if (fs_) { const [k, v] = fs_.dataset.fset.split(/:(.*)/s); ui.f[k] = v || ''; applyFilterChange(); return; }
  const uf = t.closest('[data-unfilter]');
  if (uf) {
    const [k, v] = uf.dataset.unfilter.split(/:(.*)/s);
    if (k === 'net') ui.f.net = false;
    else if (k === 'major' || k === 'ticket') ui.f[k] = '';
    else if (k === 'area') ui.f.area = null;
    else ui.f[k] = ui.f[k].filter((x) => x !== v);
    applyFilterChange();
    return;
  }
  const nw = t.closest('[data-news]');
  if (nw) { ui.newsAll = nw.dataset.news === 'all'; renderNews(); return; }
  const pg = t.closest('[data-picktype]');
  if (pg) { ui.pickType = pg.dataset.picktype; renderPicker(); return; }
  // 홈의 "굿즈·팝업… 전체 보기": 공연 말고 다른 종류만 켜고 목록으로
  if (t.closest('[data-kindlist]')) { ui.f.kinds = KINDS.map(([k]) => k).filter((k) => k !== 'concert'); saveUi(); }
  // 홈의 "다녀온 공연 전체 보기": 목록을 다녀옴만, 지난 공연까지
  if (t.closest('[data-attlist]')) { ui.mine = 'attended'; ui.past = true; ui.q = ''; }
  // 일정 종류 켜고 끄기 (빈 값 = 전체)
  const kd = t.closest('[data-kind]');
  if (kd) {
    const k = kd.dataset.kind;
    const cur = ui.f.kinds || [];
    ui.f.kinds = !k ? [] : cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    applyFilterChange();
    return;
  }
  const calT = t.closest('[data-cal]');
  if (calT) { ui.calShow[calT.dataset.cal] = !ui.calShow[calT.dataset.cal]; renderCalendar(); return; }
  const per = t.closest('[data-period]');
  if (per) { ui.mapPeriod = +per.dataset.period; renderMap(true); return; }
  // 저장한 범위 고르기(다시 누르면 끔) / 지우기
  const au = t.closest('[data-areause]');
  if (au) {
    const x = savedAreas().find((y) => y.id === au.dataset.areause);
    if (!x) return;
    ui.f.area = sameArea(ui.f.area, x.poly) ? null : x.poly;
    applyFilterChange();
    if (ui.f.area) toast(`📌 ${x.name}: 앞으로 공연 ${visible(allEvents()).filter((e) => e.date >= todayJST()).length}건`);
    return;
  }
  const ad = t.closest('[data-areadel]');
  if (ad) {
    const x = savedAreas().find((y) => y.id === ad.dataset.areadel);
    if (!x || !confirm(`저장한 범위 "${x.name}"을(를) 지울까요?`)) return;
    store.updateSettings({ areas: savedAreas().filter((y) => y.id !== x.id) });
    applyFilterChange();
    return;
  }

  const act = t.closest('[data-act]');
  if (!act) return;
  const a = act.dataset.act;
  const e = ui.openId && byId(ui.openId);
  if (a === 'openPicker') {
    openPicker();
  } else if (a === 'openFilter') {
    openFilter();
  } else if (a === 'drawFree' || a === 'drawRect') {
    startDraw(a === 'drawRect' ? 'rect' : 'free');
  } else if (a === 'drawView') {
    if (map) setArea(rectPoly(map.getBounds()));
  } else if (a === 'cancelDraw') {
    stopDraw();
  } else if (a === 'clearArea') {
    ui.f.area = null;
    applyFilterChange();
  } else if (a === 'saveArea') {
    if (!ui.f.area) return;
    const name = (prompt('이 범위의 이름 (예: 도쿄 근처, 간사이, 서울)') || '').trim();
    if (!name) return;
    store.updateSettings({ areas: [...savedAreas(), { id: Date.now().toString(36), name: name.slice(0, 20), poly: ui.f.area }] });
    toast(`📌 "${name.slice(0, 20)}" 저장했어요. 다음부터 눌러서 바로 고를 수 있어요`);
    applyFilterChange();
  } else if (a === 'drawFromFilter') {
    closeDetail();
    setTimeout(() => { location.hash = '#map'; setTimeout(() => startDraw('free'), 400); }, 50);
  } else if (a === 'resetFilter') {
    ui.f = emptyFilter();
    applyFilterChange();
  } else if (a === 'favToggle') {
    toggleFav(act.dataset.name);
  } else if (a === 'newGroup') {
    const name = (prompt('새 가수 그룹 이름 (예: 보카로, 버추얼, 가볼까)') || '').trim();
    if (!name) return;
    const id = Date.now().toString(36);
    store.updateSettings({ groups: [...groups(), { id, name: name.slice(0, 20), members: [] }] });
    ui.scope = `g:${id}`; saveUi();
    toast(`📁 ${name} 그룹을 만들었어요. 🔍 검색에서 가수를 찾아 "＋ 📁 ${name}"을 누르면 들어가요`);
    invalidate(); render();
  } else if (a === 'groupToggle') {
    const id = act.dataset.group;
    const name = act.dataset.name;
    store.updateSettings({ groups: groups().map((x) => (x.id !== id ? x : { ...x, members: x.members.includes(name) ? x.members.filter((m) => m !== name) : [...x.members, name] })) });
    invalidate(); render(); if (ui.sheet === 'filter') renderFilterSheet();
  } else if (a === 'groupRename') {
    const g = groupOf(act.dataset.group);
    const name = g && (prompt('그룹 이름', g.name) || '').trim();
    if (name) { store.updateSettings({ groups: groups().map((x) => (x.id === g.id ? { ...x, name: name.slice(0, 20) } : x)) }); render(); }
  } else if (a === 'groupDelete') {
    const g = groupOf(act.dataset.group);
    if (g && confirm(`📁 ${g.name} 그룹을 지울까요? (가수와 공연은 그대로 있어요)`)) {
      store.updateSettings({ groups: groups().filter((x) => x.id !== g.id) });
      if (ui.scope === `g:${g.id}`) { ui.scope = 'all'; saveUi(); }
      invalidate(); render();
    }
  } else if (a === 'onlyArtist') {
    ui.only = act.dataset.name;
    closeDetail();
    setTimeout(() => { if (ui.view === 'home') location.hash = '#list'; else { render(); if (ui.view === 'map') renderMap(true); } }, 50);
  } else if (a === 'clearOnly') {
    ui.only = null; render(); if (ui.view === 'map') renderMap(true);
  } else if (a === 'more') {
    ui.listLimit += 150; renderListResults();
  } else if (a === 'favIcs') {
    const fav = favSet();
    const list = allEvents().filter((x) => x.date >= todayJST() && x.artists.some((n) => fav.has(n)));
    if (!list.length) { toast('★ 내 가수를 먼저 골라 주세요'); return; }
    download('my-artists.ics', icsFor(list, phasesOf), 'text/calendar');
  } else if (a === 'giftStatus') {
    const cur = store.evState(act.dataset.id).gs;
    store.updateEv(act.dataset.id, { gs: cur === act.dataset.v ? null : act.dataset.v });
    if (act.dataset.v === 'entered' && cur !== 'entered') toast('📮 응모함으로 옮겼어요. 마감이 지나면 결과 확인을 알려 줄게요');
    if (act.dataset.v === 'won' && cur !== 'won') toast('🎉 축하해요!');
  } else if (a === 'giftScope' || a === 'giftSrc') {
    ui[a] = act.dataset.v; renderGifts();
  } else if (a === 'giftEasy') {
    ui.giftEasy = !ui.giftEasy; renderGifts();
  } else if (a === 'giftKr') {
    const v = act.dataset.v || true;
    ui.giftKr = ui.giftKr === v ? false : v; renderGifts();
  } else if (a === 'status' && e) {
    const cur = store.evState(e.id).status;
    store.updateEv(e.id, { status: cur === act.dataset.v ? null : act.dataset.v, snap: snapOf(e) });
  } else if (a === 'togglePhaseForm') {
    $('#phaseForm').hidden = !$('#phaseForm').hidden;
  } else if (a === 'delPhase' && e) {
    const st = store.evState(e.id);
    store.updateEv(e.id, { phases: (st.phases || []).filter((p) => p.id !== act.dataset.key) });
  } else if (a === 'hidePhase' && e) {
    if (!confirm('이 자동 수집 일정을 숨길까요? (잘못 읽힌 일정일 때)')) return;
    const st = store.evState(e.id);
    store.updateEv(e.id, { hidePhases: [...(st.hidePhases || []), act.dataset.key] });
  } else if (a === 'ics' && e) {
    download(`${e.date}-${e.artists[0]}.ics`, icsFor([e], phasesOf), 'text/calendar');
  } else if (a === 'delCustom' && e) {
    if (confirm('이 공연을 삭제할까요?')) { store.removeCustom(e.id); closeDetail(); }
  } else if (a === 'myIcs') {
    const mine = allEvents().filter((x) => x.date >= todayJST() && (store.evState(x.id).status || x.custom || store.evState(x.id).phases?.length));
    if (!mine.length) { toast('내 상태를 표시한 공연이 없어요'); return; }
    download('my-concerts.ics', icsFor(mine, phasesOf), 'text/calendar');
  } else if (a === 'fetchRate') {
    try {
      const r = await (await fetch('https://open.er-api.com/v6/latest/JPY')).json();
      const rate = Math.round(r.rates.KRW * 100) / 100;
      store.updateSettings({ rate });
      toast(`1엔 = ${rate}원`);
      renderSettings();
    } catch { toast('환율을 불러오지 못했어요'); }
  } else if (a === 'export') {
    download(`concert-backup-${todayJST()}.json`, JSON.stringify(store.getState(), null, 1), 'application/json');
  } else if (a === 'unsync') {
    store.setSyncConfig({});
    siteArtists = null;
    $('#syncBtn').hidden = true;
    renderSettings();
  } else if (a === 'rmArtist') {
    const n = act.dataset.name;
    if (!confirm(`${n}을(를) 목록에서 뺄까요?`)) return;
    try { await saveSiteArtists((d) => { d.artists = d.artists.filter((x) => x.name !== n); }, `가수 삭제: ${n}`); } catch (err) { toast(err.message); }
  }
});

document.addEventListener('input', debounce((ev) => {
  const t = ev.target;
  if (t.id === 'q') { ui.q = t.value; ui.listLimit = 150; renderListResults(); return; }
  if (t.id === 'pickQ') { ui.pickQ = t.value; renderPicker(); return; }
  if (t.id === 'fq') { ui.fq = t.value; renderFilterSheet(); return; }
  const a = t.dataset.act;
  const e = ui.openId && byId(ui.openId);
  if (a === 'memo' && e) store.updateEv(e.id, { memo: t.value, snap: snapOf(e) });
  if ((a === 'price' || a === 'qty') && e) {
    store.updateEv(e.id, { [a]: t.value });
    const st = store.evState(e.id);
    const rate = store.settings().rate || 9;
    const total = (+st.price || 0) * (+st.qty || 1);
    $('#won').innerHTML = total ? `합계 ¥${total.toLocaleString()} ≈ <b>${Math.round(total * rate).toLocaleString()}원</b> (1엔 = ${rate}원 기준)` : '가격을 넣으면 원화로 계산해요.';
  }
  if (a === 'rate') store.updateSettings({ rate: +t.value || 9 });
}, 400));

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.id === 'pref') { ui.pref = t.value; renderListResults(); }
  if (t.id === 'mine') { ui.mine = t.value; renderListResults(); }
  if (t.id === 'past') { ui.past = t.checked; renderListResults(); }
  if (t.dataset.act === 'home') store.updateSettings({ home: t.value });
  if (t.dataset.act === 'import' && t.files[0]) {
    try { store.replaceAll(JSON.parse(await t.files[0].text())); toast('가져왔어요 (기존 기록과 합쳤어요)'); } catch { toast('파일을 읽지 못했어요'); }
  }
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const d = Object.fromEntries(new FormData(f));
  if (f.id === 'phaseForm') {
    const e = byId(ui.openId);
    if (!d.start && !d.end) { toast('시작이나 마감 중 하나는 넣어 주세요'); return; }
    const st = store.evState(e.id);
    store.updateEv(e.id, { snap: snapOf(e), phases: [...(st.phases || []), { id: `p${Date.now()}`, name: d.name, kind: d.kind, start: d.start || null, end: d.end || null, url: d.url || null }] });
    toast('티켓 일정을 추가했어요');
  } else if (f.id === 'customForm') {
    const known = allEvents().find((e) => e.venue === d.venue && e.lat);
    store.upsertCustom({
      id: `my${Date.now()}`, artist: d.artist.trim(), title: d.title.trim(), date: d.date, start: d.start || null, venue: d.venue || null,
      url: d.url || null, lat: known?.lat || null, lng: known?.lng || null, pref: known?.pref || null, address: known?.address || null,
    });
    f.reset();
    toast(known || !d.venue ? '공연을 추가했어요' : '추가했어요 (공연장 위치를 몰라서 지도에는 안 나와요)');
  } else if (f.id === 'syncForm') {
    store.setSyncConfig({ ...store.syncConfig(), token: d.token.trim(), dataRepo: d.dataRepo.trim(), siteRepo: d.siteRepo.trim() });
    $('#syncBtn').hidden = !d.token;
    const ok = d.dataRepo ? await store.syncNow() : true;
    await loadSiteArtists();
    toast(ok ? '연결했어요' : `동기화 실패: ${store.syncStatus.error}`);
    renderSettings();
  } else if (f.id === 'artistForm') {
    const name = d.name.trim();
    try {
      await saveSiteArtists((data) => {
        if (data.artists.some((x) => x.name === name)) return;
        data.artists.push({ name, type: d.type || '그룹·유닛', ...(d.official ? { official: d.official.trim() } : {}) });
      }, `가수 추가: ${name}`);
    } catch (err) { toast(err.message); }
  }
});

window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeDetail(); });

// 내가 표시한 공연(관심~발권)의 앞으로 마감을 하루 사이트 달력용 파일로 내보냄 (serve.mjs가 data/my-deadlines.json으로 저장)
// 관심만 표시한 공연은 아직 갈지 안 정한 '후보'(confirmed: false). 여행 기간 공연은 여행 세션 마감 달력에 있어서 뺌
const TRIP = ['2026-12-19', '2026-12-31'];
let lastDeadlines = '';
const exportDeadlines = debounce(async () => {
  if (!dataLoadedAt) return;
  const today = todayJST();
  const items = [];
  for (const [id, v] of Object.entries(store.getState().ev)) {
    const st = v?.status;
    if (!st || v.movedTo || !['interest', 'applied', 'won', 'paid', 'ticketed'].includes(st)) continue;
    const e = byId(id);
    if (!e || e.date < today || (e.date >= TRIP[0] && e.date <= TRIP[1])) continue;
    const t = String(shortTitle(e) || e.title || '').replace(/\s+/g, ' ');
    const name = `${jk(mainArtist(e))} · ${t.length > 40 ? `${t.slice(0, 40)}…` : t}`;
    const base = { confirmed: st !== 'interest', url: e.url || e.tickets?.[0]?.url || e.links?.[0] || '' };
    for (const p of phasesOf(e)) {
      for (const m of momentsOf(e, p)) {
        if (m.at.slice(0, 10) < today) continue;
        const pn = phaseKo(p.name).replace(/^[^·]*·\s*/, '');
        const what = pn && pn.length <= 20 && !m.label.includes(pn) ? `${pn} ${m.label}` : m.label;
        items.push({ date: m.at.slice(0, 10), time: m.at.slice(11, 16), title: `${name} · ${what}`, ...base, note: `${STATUS_MAP[st].l}${p.site ? ` · ${linkName(p.url || '')}` : ''}`, url: p.url || base.url });
      }
    }
    items.push({ date: e.date, time: e.start || '', title: `${name} · ${isConcert(e) ? '공연 당일' : `${KIND_INFO[kindOf(e)].l} 시작`}`, ...base, note: `${STATUS_MAP[st].l}${e.venue ? ` · ${e.venue}` : ''}` });
  }
  items.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const json = JSON.stringify(items);
  if (json === lastDeadlines) return;
  try {
    const r = await fetch('/save/my-deadlines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updated: today, items }) });
    if (r.ok) lastDeadlines = json;
  } catch { /* 서버가 저장을 지원하지 않음 */ }
}, 2000);

store.onChange(() => {
  invalidate();
  exportDeadlines();
  // 입력 중에는 다시 그리지 않음 (커서 유지)
  const act = document.activeElement;
  const typing = act && /INPUT|TEXTAREA|SELECT/.test(act.tagName);
  if (ui.sheet === 'picker') renderPicker();
  else if (ui.sheet === 'filter') renderFilterSheet();
  else if (ui.openId && !(typing && act.closest('#sheet'))) renderDetail();
  if (typing && !act.closest('#sheet')) { renderFilterBar(); return; }
  render();
});

$('#syncBtn').addEventListener('click', async () => {
  $('#syncBtn').classList.add('spin');
  await Promise.all([store.syncNow(), loadData()]);
  $('#syncBtn').classList.remove('spin');
  render();
  toast(store.syncStatus.error ? `동기화 실패: ${store.syncStatus.error}` : '최신 상태예요');
});

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - dataLoadedAt > 30 * 60000) { await loadData(); render(); }
  if (store.syncConfig().token) store.syncNow();
});

// ---------------- 시작 ----------------
(async () => {
  loadUi();
  $('#syncBtn').hidden = !store.syncConfig().token;
  await loadData();
  if (store.syncConfig().token) store.syncNow();
  route();
  exportDeadlines();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
