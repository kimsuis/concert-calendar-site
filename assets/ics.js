// 브라우저에서 .ics 파일 만들기 (내 일정 내보내기용)

const LABEL = { apply: '접수', result: '당첨발표', payment: '입금', resultpay: '당첨발표·입금', sale: '일반발매', other: '티켓' };
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const jst = (date, time) => new Date(`${date}T${time}:00+09:00`);
const ymd = (date) => date.replace(/-/g, '');
const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

function vevent(uid, summary, date, time, { end, location, desc, url, alarm } = {}) {
  const L = ['BEGIN:VEVENT', `UID:${uid}@concert-calendar`, `DTSTAMP:${stamp(new Date())}`];
  if (time) {
    const s = jst(date, time);
    let e = end ? jst(date, end) : new Date(+s + 2 * 3600000);
    if (e <= s) e = new Date(+e + 86400000);
    L.push(`DTSTART:${stamp(s)}`, `DTEND:${stamp(e)}`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(nextDay(date))}`);
  }
  L.push(`SUMMARY:${esc(summary)}`);
  if (location) L.push(`LOCATION:${esc(location)}`);
  if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
  if (url) L.push(`URL:${url}`);
  if (alarm) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`, 'TRIGGER:-PT3H', 'END:VALARM');
  L.push('END:VEVENT');
  return L.join('\r\n');
}

export function icsFor(events, phasesOf) {
  const out = [];
  for (const e of events) {
    const who = e.artists.join(', ');
    out.push(vevent(e.id, `🎤 ${who} ${e.title}`, e.date, e.start, {
      end: e.end, location: [e.venue, e.address].filter(Boolean).join(' / '), url: e.url,
      desc: [e.open && `개장 ${e.open}`, e.start && `개연 ${e.start}`, e.url].filter(Boolean).join('\n'),
    }));
    for (const p of phasesOf(e)) {
      const at = p.end || p.start;
      if (!at) continue;
      const [d, t] = at.split('T');
      const label = LABEL[p.kind] || '티켓';
      out.push(vevent(`${e.id}-${String(p.key).replace(/[^\w-]/g, '')}`, `${p.end ? '⏰' : '🎫'} ${label}${p.end ? ' 마감' : ''}: ${who} ${e.title}`, d, t || null, {
        desc: `${p.name || ''}\n${p.start || ''}${p.end ? ` ～ ${p.end}` : ''}\n${p.url || ''}`, url: p.url, alarm: !!t,
      }));
    }
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//concert-calendar//KO', 'CALSCALE:GREGORIAN', ...out, 'END:VCALENDAR', ''].join('\r\n');
}
