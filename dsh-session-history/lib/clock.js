// 时间换算：会话时间戳 → 本地时刻与归属日期。日界默认凌晨 4 点（4 点前算前一天）。

const pad = n => String(n).padStart(2, '0');

/** ISO 字符串或毫秒数 → 毫秒；解析不了返回 NaN。 */
export function toMs(ts) {
  if (typeof ts === 'number') return ts;
  if (typeof ts !== 'string' || !ts) return NaN;
  return Date.parse(ts);
}

function fixedOffset(zone) {
  const m = /^(?:UTC|GMT)?([+-])(\d{1,2})(?::?(\d\d))?$/.exec(zone);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : null;
}

/**
 * timezone：留空跟随系统；也可写 "+08:00" 或 IANA 名（Asia/Shanghai）。
 * dayStartHour：日界，0–23。
 */
export function createClock({ timezone = '', dayStartHour = 4 } = {}) {
  const zone = String(timezone ?? '').trim();
  const fixed = zone ? fixedOffset(zone) : null;
  let format = null;
  if (zone && fixed === null) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  const cache = new Map();
  function offset(ms) {
    if (fixed !== null) return fixed;
    if (!format) return -new Date(ms).getTimezoneOffset();
    const bucket = Math.floor(ms / 900000);
    let value = cache.get(bucket);
    if (value === undefined) {
      const p = Object.fromEntries(format.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
      const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
      value = Math.round((wall - Math.floor(ms / 1000) * 1000) / 60000);
      if (cache.size > 4096) cache.clear();
      cache.set(bucket, value);
    }
    return value;
  }
  const wall = ms => new Date(ms + offset(ms) * 60000);
  const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return {
    dayStartHour,
    /** HH:MM */
    hm(ts) { const d = wall(toMs(ts)); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; },
    /** 时刻的写法：日志按日界归日，日界前的凌晨写成「次日01:30」，与 --since／--until 同一口径，也不会错认成当天凌晨。 */
    time(hm) { return Number(hm.slice(0, 2)) < dayStartHour ? '次日' + hm : hm; },
    /** 归属日＋时刻：09-24 21:30、09-24 次日01:30。 */
    at(day, hm) { return `${day.slice(5)} ${this.time(hm)}`; },
    stamp(ts) { return Number.isNaN(toMs(ts)) ? '' : this.at(this.day(ts), this.hm(ts)); },
    /** 归属日期 YYYY-MM-DD（减去日界小时后的本地日期）。 */
    day(ts) { return ymd(new Date(wall(toMs(ts)).getTime() - dayStartHour * 3600000)); },
    /** 今天：与日志归日同一口径，凌晨日界之前仍算前一天，否则半夜查 today 会漏掉刚过去的一整天。 */
    today(now = Date.now()) { return this.day(now); },
    /** 归属日＋时刻的先后键：日界前的时刻排在当天末尾（01:30 → 25:30）。 */
    order(day, hm) { const h = Number(hm.slice(0, 2)); return `${day} ${pad(h < dayStartHour ? h + 24 : h)}${hm.slice(2)}`; },
    iso(now = Date.now()) {
      const d = wall(now), off = offset(now), sign = off < 0 ? '-' : '+', abs = Math.abs(off);
      return `${ymd(d)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    },
  };
}
