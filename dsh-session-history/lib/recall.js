// 检索：先定位会话，再有限度地读。search 以会话为单位排序：题目与用户原话里出现的词权重最高，
// 其次是词的稀有度、饱和词频、共现，乘轻度时间衰减。命中会话过多时只列题目和可用来细分的同现词。
import { basename, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { TEXT } from './events.js';
import { norm, normChar } from './normalize.js';
import { mask, OVERLAP } from './store.js';
import { createClock } from './clock.js';
import { candidates } from './fts.js';
import { isCurrent } from './current.js';
import { tilde, home } from './files.js';
import { roleTools, clip, plain, machine, speaker, sessionLabeler, span, mark, phrases, safeAt, skipChars } from './text.js';
import { PRIVATE_HINT, parsePrivateEntry, sidMatches, isPrivate } from './privacy.js';

export { PRIVATE_HINT, parsePrivateEntry, sidMatches, isPrivate };

export class UsageError extends Error {}

export function parseDay(value, clock) {
  if (!value) return null;
  const today = clock.today(), at = day => Date.parse(day + 'T00:00:00Z');
  if (value === 'today') return today;
  const iso = ms => new Date(ms).toISOString().slice(0, 10);
  const m = /^(\d+)d$/.exec(value);
  if (m) return iso(at(today) - Number(m[1]) * 86400000);
  const valid = day => { const t = at(day); return Number.isFinite(t) && iso(t) === day; };
  if (/^\d\d-\d\d$/.test(value)) {
    // 没写年份：取最近的一个，一月里说 12-20 是去年的；略晚于今天的（--until 12-31）仍算今年。
    const year = Number(today.slice(0, 4));
    const day = [year + 1, year, year - 1, year - 2, year - 3, year - 4].map(y => `${y}-${value}`).find(d => valid(d) && at(d) <= at(today) + 31 * 86400000);
    if (day) return day;
  } else if (/^\d{4}-\d\d-\d\d$/.test(value) && valid(value)) return value;
  throw new UsageError(`日期应为 YYYY-MM-DD、MM-DD、today 或 7d：${value}`);
}

const HAN = '\u3400-\u9fff\uf900-\ufaff';
const GAP = new RegExp(`(?<=[a-z0-9]) (?=[${HAN}])|(?<=[${HAN}]) (?=[a-z0-9])`, 'g');
const JOIN = new RegExp(`(?<=[a-z0-9])(?=[${HAN}])|(?<=[${HAN}])(?=[a-z0-9])`, 'g');
const LINK = /(?<=[a-z])[-_ ](?=[a-z0-9])|(?<=[0-9])[-_ ](?=[a-z])/, LINKS = new RegExp(LINK, 'g');
/** 同一个词的不同写法：中英文之间空不空格（5小时／5 小时）、英文复合词用什么连接（pi-mode／pi_mode／pi mode／pimode）。 */
export function spellings(word) {
  const tight = word.replace(GAP, ''), out = [word, tight, tight.replace(JOIN, ' ')];
  // 日期、范围、版本（1-2、12-20、5.6-3）里的连接号有意义，路径与命令选项要照原样，都不展开。
  if (LINK.test(tight) && !/^-|[/\\=]/.test(tight)) {
    for (const w of [tight, tight.replace(JOIN, ' ')]) for (const mark of ['-', '_', ' ', '']) out.push(w.replace(LINKS, mark));
  }
  // 数量的单位前空不空格：2mb／2 mb。
  const unit = /^(\d+(?:\.\d+)?)([a-z]{1,4}(?:\/[a-z]+)?)$/.exec(tight);
  if (unit) out.push(`${unit[1]} ${unit[2]}`);
  return [...new Set(out)];
}

/** 这里按字面查；模型有时顺手写成正则（`api\.py`、`2 ?MB`），连同去掉转义的写法一起查。 */
const literals = alt => {
  const bare = alt.replace(/\\([.()[\]{}*+?^$])/g, '$1');
  return [...new Set([alt, bare.replace(/ \?(?=\S)/g, ''), bare.replace(/ \?(?=\S)/g, ' ')])];
};

/**
 * 一个参数一组；组内 | 分隔同义词。参数里没有 | 时空格仍作分词（整串加了引号的写法）；
 * 有 | 时空格属于那个同义词：`"cf deploy|wrangler"` 是「cf deploy」或「wrangler」，不拆成两组。
 */
export function parseQuery(words) {
  const groups = [];
  for (const word of words) {
    const text = String(word).trim().replace(/\s+/g, ' ');
    for (const token of text.includes('|') ? [text] : text.split(/ (?!\?\S)/).filter(Boolean)) {
      const alts = [];
      for (const alt of token.split(/\\?\|/)) for (const text_ of literals(alt.trim())) { const a = norm(text_); if (a) for (const w of spellings(a)) if (!alts.includes(w)) alts.push(w); }
      if (alts.length && !groups.some(g => g[1].length === alts.length && g[1].every(x => alts.includes(x)))) groups.push([token, alts]);
    }
  }
  return groups;
}

export function resolveSessions(db, token, agent = null) {
  const t = String(token).trim();
  if (!t) return [];
  const scope = agent ? ' AND agent=?' : '', extra = agent ? [agent] : [];
  const sql = "SELECT * FROM sessions WHERE (session=? OR substr(session,1,length(?))=? OR substr(session,1,length(?)+8)='session-'||? OR instr(session,'（'||?)>0)";
  const rows = db.prepare(sql + scope).all(...Array(6).fill(t), ...extra);
  const exact = rows.filter(r => r.session === t);
  if (exact.length) return exact;
  if (rows.length || t.length < 8) return rows;
  // 短 ID 也可能是会话 ID 中间的一段（如 IM 末尾 UUID），或传入了完整 UUID 而日志只存了前 8 位。
  const contains = db.prepare('SELECT * FROM sessions WHERE instr(session, ?)>0' + scope).all(t, ...extra);
  if (contains.length) return contains;
  return db.prepare('SELECT * FROM sessions' + (agent ? ' WHERE agent=?' : '')).all(...extra).filter(r => sidMatches(r.session, t));
}

export function findChunk(db, token, strict = true) {
  const t = String(token).replace(/^[\[\] ]+|[\[\] ]+$/g, '').toLowerCase();
  if (!/^[0-9a-f]{6,20}$/.test(t)) { if (strict) throw new UsageError('块 ID 应为 6–20 位十六进制。'); return null; }
  const rows = db.prepare('SELECT * FROM chunks WHERE id>=? AND id<? LIMIT 2').all(t, t + 'g');
  if (rows.length > 1) throw new UsageError('块 ID 前缀不唯一，请多给几位。');
  if (!rows.length && strict) throw new UsageError('ID 不存在或日志已更新，请重新检索。');
  return rows[0] || null;
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 要看边界的词：三个字符以内的英文数字（pi 不该命中 api）、短选项（-w 不该命中 -web）、带单位的数量（5小时 不该命中 15小时）。
const AMOUNT = /^\d{1,3}(?:\.\d+)? ?(?:[a-z]{1,4}(?:\/[a-z]+)?$|[\u3400-\u9fff])/;
const isShortWord = alt => /^-?[a-z0-9]{1,3}$/.test(alt) || AMOUNT.test(alt);
// 右边只在词以英文、数字结尾时才看：10月 要能中 10月9日，2mb 不该中 2mbps。左边：10月 前面可以是字母（Codex5小时），不能是数字或小数点。
const bounded = alt => new RegExp((AMOUNT.test(alt) ? /[\u3400-\u9fff]/.test(alt) ? '(?<!\\d|\\d\\.)' : '(?<![a-z0-9]|\\d\\.)' : '(?<![a-z0-9])') + escapeRe(alt) + (/[a-z0-9]$/.test(alt) ? '(?![a-z0-9])' : ''), 'g');
/** 词在文本里第一次出现的位置；短英文词同样按词边界，与计数同一口径。 */
function placeOf(text, alt) {
  if (!isShortWord(alt)) return text.indexOf(alt);
  const m = bounded(alt).exec(text);
  return m ? m.index : -1;
}
/** 题目里有没有这个词；短英文词同样按词边界。 */
const inTitle = (title, alt) => isShortWord(alt) ? bounded(alt).test(title) : title.includes(alt);

function countOf(text, alt) {
  if (isShortWord(alt)) return (text.match(bounded(alt)) || []).length;
  if (!alt) return 0;
  let n = 0;
  for (let i = text.indexOf(alt); i >= 0; i = text.indexOf(alt, i + alt.length)) n++;
  return n;
}
export const occurrences = countOf;

function chunkFilters(args, keys, clock, tools) {
  const where = [], params = [];
  for (const [column, value, op] of [['agent', args.agent, '='], ['day', parseDay(args.since, clock), '>='], ['day', parseDay(args.until, clock), '<=']]) {
    if (value) { where.push(`c.${column}${op}?`); params.push(value); }
  }
  if (args.role) {
    const any = '(' + tools.marks.map(() => 'instr(c.role,?)>0').join(' OR ') + ')';
    where.push(args.role === 'user' ? any : `NOT ${any}`);
    params.push(...tools.marks);
  }
  if (keys) {
    where.push('(' + keys.map(() => '(c.agent=? AND c.session=?)').join(' OR ') + ')');
    for (const k of keys) params.push(k.agent, k.session);
  }
  return [where, params];
}

const ANY = { cond: [], params: [] };
/** one：已限定到一场会话。这时按会话取出来直接比对，比先查全库的索引快得多。 */
function match(db, alt, where, params, one) {
  const pick = one ? ANY : candidates(db, 'terms', 'c.rid', alt);
  if (pick.never) return [];
  const word = isShortWord(alt);
  const sql = 'SELECT c.rid, c.agent, c.session, c.day, c.clock, c.turn, c.part, c.role, substr(c.normalized, 1, 40) AS lead,'
    + " (length(c.normalized)-length(replace(c.normalized, ?, '')))/length(?) AS tf"
    + (word ? ', c.normalized' : '') + ' FROM chunks c WHERE ' + [...pick.cond, ...where, 'instr(c.normalized, ?)>0'].join(' AND ');
  const rows = db.prepare(sql).all(alt, alt, ...pick.params, ...params, alt);
  if (!word) return rows;
  // 三个字符以内的英文数字词按词边界匹配，避免 pi 命中 api、cap 命中 capture。
  const re = bounded(alt);
  const out = [];
  for (const r of rows) { const n = (r.normalized.match(re) || []).length; if (n) out.push({ ...r, tf: n }); }
  return out;
}

/** 工具记录的检索条件：与对话相同的 agent、日期、会话限定（发言人限定时不查工具记录）。 */
function eventFilters(args, keys, clock) {
  const where = [], params = [];
  for (const [column, value, op] of [['agent', args.agent, '='], ['day', parseDay(args.since, clock), '>='], ['day', parseDay(args.until, clock), '<=']]) {
    if (value) { where.push(`e.${column}${op}?`); params.push(value); }
  }
  if (keys) {
    where.push('(' + keys.map(() => '(e.agent=? AND e.session=?)').join(' OR ') + ')');
    for (const k of keys) params.push(k.agent, k.session);
  }
  return [where, params];
}

function eventMatch(db, alt, where, params, one) {
  const pick = one ? ANY : candidates(db, 'evterms', 'e.rid', alt);
  if (pick.never) return [];
  const word = isShortWord(alt);
  const sql = `SELECT e.rid, e.agent, e.session, e.day, e.ms, e.kind, ${word ? `${TEXT} AS t` : `(length(${TEXT})-length(replace(${TEXT}, ?, '')))/length(?) AS tf`}`
    + ` FROM events e WHERE ${[...pick.cond, ...where, 'instr(' + TEXT + ', ?)>0'].join(' AND ')}`;
  const rows = db.prepare(sql).all(...(word ? [] : [alt, alt]), ...pick.params, ...params, alt);
  if (!word) return rows;
  const re = bounded(alt), out = [];
  for (const r of rows) { const n = (r.t.match(re) || []).length; if (n) out.push({ ...r, t: undefined, tf: n }); }
  return out;
}

export const hasEvents = db => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='events'").get();

const asciiLower = s => s.replace(/[A-Z]+/g, m => m.toLowerCase());

/** 一条工具记录的输出行：⚙ [ID] 日期 时刻 类别 工具名：片段。 */
export function eventLine(row, groups, width, clock) {
  const text = excerpt({ body: row.body, normalized: row.normalized ?? asciiLower(row.body) }, groups, width);
  const when = row.ms ? clock.stamp(row.ms) : row.day.slice(5);
  return `⚙ [${row.id}] ${when} ${row.kind}${row.tool ? ' ' + row.tool : ''}：${text}`;
}

/** 记忆文件 frontmatter 里记的来源会话（Claude Code 自动记忆写的 originSessionId）。 */
function originOf(path) {
  try { return /^\s*originSessionId:\s*["']?([0-9a-zA-Z-]{8,})/m.exec(readFileSync(path, 'utf8').slice(0, 2000))?.[1] || null; } catch { return null; }
}

function memoryNotes(db, groups, { top = 2, later = null, isPriv = null, since = null, until = null } = {}) {
  const rows = db.prepare('SELECT * FROM memories').all().filter(r => (!since || r.day >= since) && (!until || r.day <= until));
  if (!rows.length) return '';
  const stats = rows.map(r => [r, groups.map(([, alts]) => alts.reduce((s, a) => s + countOf(r.head_norm, a), 0)),
    groups.map(([, alts]) => alts.reduce((s, a) => s + countOf(r.body_norm, a), 0))]);
  const idf = groups.map((_, g) => Math.log(1 + rows.length / (stats.filter(([, h, b]) => h[g] + b[g]).length + 0.5)));
  const avg = rows.reduce((s, r) => s + r.body_norm.length, 0) / Math.max(rows.length, 1);
  const found = [];
  for (const [r, heads, bodies] of stats) {
    if (!heads.some(h => h > 0) || !heads.every((h, i) => h + bodies[i])) continue; // 题目沾边、全文各组词都有
    if (isPriv) {
      const origin = originOf(r.path);
      if (origin && isPriv('Claude', origin)) continue;
    }
    const k = 1.2 * (0.25 + 0.75 * r.body_norm.length / avg);
    const score = idf.reduce((s, w, i) => s + w * (2 * (heads[i] > 0) + bodies[i] / (bodies[i] + k)), 0);
    found.push([score, r.day, r, heads.filter(h => h > 0).length >= Math.min(2, groups.length)]);
  }
  if (!found.length) return '';
  found.sort((a, b) => b[0] - a[0] || (b[1] < a[1] ? -1 : b[1] > a[1] ? 1 : 0));
  // 题目只沾一组词的把握小些：排在最前才列，免得占掉原文的地方。
  const shown = found.slice(0, top).filter((x, i) => !i || x[3]).map(x => x[2]);
  const folders = new Set(shown.map(r => tilde(dirname(r.path))));
  const one = folders.size === 1;
  const lines = ['Claude 记忆（整理过的结论，对题就先读原文件' + (one ? `，在 ${[...folders][0]}/` : '') + '）：'];
  for (const r of shown) {
    // 出处：记忆文件记着写下它的那场会话；之后还有同题的会话时提醒以新的为准。
    const notes = [];
    const origin = originOf(r.path);
    if (origin) { const hit = resolveSessions(db, origin.slice(0, 8), 'Claude')[0]; if (hit) notes.push(`出处 Claude ${hit.session} ${hit.first_day.slice(5)}`); }
    const newer = later ? later(r.day, origin) : [];
    if (newer.length) notes.push(`之后另有 ${newer.length} 场相关会话，最近 ${newer[0].last_day.slice(5)} ${newer[0].agent} ${newer[0].label}`);
    lines.push(`  · ${one ? basename(r.path) : tilde(r.path)} ${r.day.slice(5)}｜${clip(r.head, 80)}${notes.length ? `（${notes.join('；')}）` : ''}`);
  }
  if (found.length > shown.length) lines.push(`  （另有 ${found.length - shown.length} 条，加词可收窄）`);
  return lines.join('\n');
}

function aligned(body, normalized) {
  if (normalized.length === body.length) return normalized;
  let out = '';
  for (const ch of mask(body)) { const n = normChar(ch); out += n.length === ch.length ? n : ch.toLowerCase(); }
  return out;
}

/** 每组词在文中的位置，按先后排；同一处命中几个写法只留最长的。 */
function placesOf(text, groups) {
  const all = [];
  groups.forEach(([, alts], g) => {
    const at = new Map();
    for (const alt of alts) {
      if (isShortWord(alt)) { for (const m of text.matchAll(new RegExp(bounded(alt).source, 'g'))) at.set(m.index, Math.max(at.get(m.index) || 0, alt.length)); }
      else for (let p = text.indexOf(alt), n = 0; p >= 0 && n < 400; p = text.indexOf(alt, p + 1), n++) at.set(p, Math.max(at.get(p) || 0, alt.length));
    }
    for (const [p, n] of at) all.push([p, p + n, g]);
  });
  return all.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/** 不超过 width 的一段里含词组最多的那处；一样多取最紧凑的，再一样取最靠前的。 */
function densest(places, width) {
  let best = null;
  const count = new Map();
  for (let i = 0, j = 0; j < places.length; j++) {
    count.set(places[j][2], (count.get(places[j][2]) || 0) + 1);
    const drop = () => { const g = places[i++][2], n = count.get(g) - 1; if (n) count.set(g, n); else count.delete(g); };
    while (i < j && places[j][1] - places[i][0] > width) drop();
    while (i < j && count.get(places[i][2]) > 1) drop();
    const span = places[j][1] - places[i][0];
    if (!best || count.size > best.groups.size || (count.size > 1 && count.size === best.groups.size && span < best.b - best.a)) best = { a: places[i][0], b: places[j][1], groups: new Set(count.keys()) };
  }
  return best;
}

/** 摘录：先取几个词挨在一句话里的那处（挨不到一起就取最先出现的），剩下的词各取离它最近的一处，按所含词数分字数。 */
export function excerpt(row, groups, width) {
  const body = mask(row.body);
  const places = placesOf(aligned(row.body, row.normalized), groups);
  const main = densest(places, Math.floor(width / 4)) || { a: 0, b: 0, groups: new Set() };
  const spots = [[main.a, main.b, Math.max(1, main.groups.size)]];
  groups.forEach((_, g) => {
    if (main.groups.has(g)) return;
    const near = places.filter(p => p[2] === g).sort((x, y) => Math.abs(x[0] - main.a) - Math.abs(y[0] - main.a))[0];
    if (near) spots.push([near[0], near[1], 1]);
  });
  const share = (width - spots.length * 2) / spots.reduce((n, s) => n + s[2], 0); // 每段前后的省略号也占字数
  const windows = [];
  for (const [from, to, n] of spots.sort((x, y) => x[0] - y[0])) {
    const radius = Math.max(24, Math.floor((share * n - (to - from)) / 2));
    // 挨着开头或结尾、一边用不完的，让给另一边。
    const lo = from - radius - Math.max(0, to + radius - body.length), hi = to + radius + Math.max(0, radius - from);
    const a = safeAt(body, Math.max(0, lo)), b = safeAt(body, Math.min(body.length, hi));
    if (windows.length && a <= windows[windows.length - 1][1]) windows[windows.length - 1][1] = Math.max(windows[windows.length - 1][1], b);
    else windows.push([a, b]);
  }
  const out = windows.map(([a, b]) => (a ? '…' : '') + plain(body.slice(a, b)).trim() + (b < body.length ? '…' : '')).join('');
  return clip(out.replaceAll('……', '…'), width);
}

const lineOf = (row, text, clock) => `[${row.id.slice(0, 10)}] ${row.day.slice(5)} L${row.start} ${clock.time(row.clock)} ${speaker(row.role)}：${text}`;

function topicWords(db, info, entries, groups, meta, tools, top = 8) {
  const alts = groups.flatMap(([, al]) => al);
  const asked = new Map(entries.map(([key, s]) => [key, s.rids.filter(rid => tools.said(meta.get(rid))).slice(0, 3)]));
  const rids = [...asked.values()].flat();
  const texts = new Map();
  for (let i = 0; i < rids.length; i += 500) {
    const batch = rids.slice(i, i + 500);
    for (const r of db.prepare(`SELECT rid, normalized FROM chunks WHERE rid IN (${batch.map(() => '?').join(',')})`).all(...batch)) texts.set(r.rid, r.normalized);
  }
  const seen = new Map();
  for (const [key] of entries) {
    const bag = phrases(info.get(key).title_norm, alts);
    for (const rid of asked.get(key)) {
      const text = texts.get(rid) || '';
      if (machine(text)) continue;
      const hits = alts.map(a => text.indexOf(a)).filter(p => p >= 0);
      const pos = hits.length ? Math.min(...hits) : 0;
      for (const w of phrases(text.slice(Math.max(0, pos - 40), pos + 40), alts)) bag.add(w);
    }
    for (const w of bag) seen.set(w, (seen.get(w) || 0) + 1);
  }
  // 各家 agent 的名字第一行已经列了。
  for (const about of info.values()) seen.delete(about.agent.toLowerCase());
  const df = new Map();
  for (const about of info.values()) for (const t of phrases(about.title_norm)) df.set(t, (df.get(t) || 0) + 1);
  const score = new Map();
  for (const [t, c] of seen) if (c >= 2 && !alts.some(a => t.includes(a) || a.includes(t))) score.set(t, c * Math.log((info.size + 1) / ((df.get(t) || 0) + 1)));
  return [...score.keys()].sort((a, b) => score.get(b) - score.get(a) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, top).map(t => [t, seen.get(t)]);
}

export function budgeted(blocks, budget, unit = '块') {
  if (blocks.reduce((n, b) => n + b.length + 1, -1) <= budget) return blocks.join('\n');
  const out = [];
  let left = budget - 32; // 留给末尾那句提示
  for (const block of blocks) {
    if (block.length + 1 > left) {
      // 只剩抬头和第一条放不下时截短，免得什么都没给出来。
      if (out.length < 2 && left > 30) { out.push(clip(block, left - 1)); }
      break;
    }
    out.push(block);
    left -= block.length + 1;
  }
  const rest = blocks.length - out.length;
  return [...out, ...(rest > 0 ? [`（另有 ${rest} ${unit}放不下；缩小范围或加 --budget）`] : [])].join('\n');
}

const cmpTuple = (a, b) => { for (let i = 0; i < a.length; i++) { const x = +a[i], y = +b[i]; if (x !== y) return x < y ? -1 : 1; } return 0; };
const desc = key => (a, b) => cmpTuple(key(b), key(a));

export function search(db, args, ctx) {
  const { config, cmd = 'session-history' } = ctx;
  const clock = createClock(config), tools = roleTools(config.userLabel);
  const includePrivate = !!args.includePrivate;
  const priv = (a, s) => isPrivate(a, s, config.privateSessions);
  const groups = parseQuery(args.query);
  if (!groups.length) throw new UsageError('请提供至少一个关键词。');
  const scope = args.in || 'all';
  if (!['all', 'talk', 'tools'].includes(scope)) throw new UsageError('--in 可选 all、talk、tools');
  const label = sessionLabeler(db);
  let keys = null;
  if (args.session) {
    // 与 outline、raw 同一套：匹配到多场就列出来请对方选，不把几场的命中混在一起。
    const [about, message] = pickSession(db, args.session, args.agent, { privateSessions: config.privateSessions, includePrivate });
    if (!about) return budgeted(message.split('\n'), args.budget, '个');
    keys = [about];
  }
  // 正在提问的这场：话都在上下文里，不列，只在末尾提一句。限定了会话时照查。
  const mine = new Map(); // 会话 → 命中的词组；不是本场的记 null
  const own = (r, g) => {
    if (keys || !args.current?.length) return false;
    const key = `${r.agent}\u0000${r.session}`;
    if (!mine.has(key)) mine.set(key, isCurrent(args.current, r.agent, r.session) ? new Set() : null);
    mine.get(key)?.add(g);
    return !!mine.get(key);
  };
  const talk = scope !== 'tools', withTools = scope !== 'talk' && !args.role && hasEvents(db);
  if (scope === 'tools' && !withTools) return args.role ? '--role 只对对话有效，不能与 --in tools 同用。' : '还没有工具记录：先整理一次（refresh），并确认设置里开着原始记录归档。';
  const [where, params] = chunkFilters(args, keys, clock, tools);
  const total = db.prepare('SELECT count(*) n FROM chunks').get().n || 1;
  const meta = new Map(), hits = new Map(), df = [], found_ = new Set(); // found_：有命中的写法
  groups.forEach(([, alts], g) => {
    const matched = new Set();
    if (talk) for (const alt of alts) {
      for (const row of match(db, alt, where, params, !!keys)) {
        found_.add(alt);
        if (own(row, g)) continue;
        meta.set(row.rid, row);
        if (!hits.has(row.rid)) hits.set(row.rid, new Map());
        const h = hits.get(row.rid);
        h.set(g, (h.get(g) || 0) + Math.max(row.tf, 1));
        matched.add(row.rid);
      }
    }
    df.push(matched.size);
  });
  // 工具记录：命令、参数、报错、思考等，对话里没有时补位。
  const evMeta = new Map(), evHits = new Map(), evdf = [];
  if (withTools) {
    const [ew, ep] = eventFilters(args, keys, clock);
    groups.forEach(([, alts], g) => {
      const matched = new Set();
      for (const alt of alts) for (const row of eventMatch(db, alt, ew, ep, !!keys)) {
        found_.add(alt);
        if (own(row, g)) continue;
        evMeta.set(row.rid, row);
        if (!evHits.has(row.rid)) evHits.set(row.rid, new Map());
        const h = evHits.get(row.rid);
        h.set(g, (h.get(g) || 0) + Math.max(row.tf, 1));
        matched.add(row.rid);
      }
      evdf.push(matched.size);
    });
  }
  // 只有题目对上的会话也算候选：题目常是概括，用词未必出现在正文里。限定了会话或发言人时不看题目。
  const titleHits = new Map();
  if (!keys && !args.role && talk) {
    const cond = [], p = [];
    const since = parseDay(args.since, clock), until = parseDay(args.until, clock);
    if (args.agent) { cond.push('agent=?'); p.push(args.agent); }
    if (since) { cond.push('last_day>=?'); p.push(since); }
    if (until) { cond.push('first_day<=?'); p.push(until); }
    const titled = db.prepare(['SELECT agent, session, title_norm FROM sessions WHERE instr(title_norm, ?)>0', ...cond].join(' AND '));
    groups.forEach(([, alts], g) => {
      for (const alt of alts) for (const r of titled.all(alt, ...p)) {
        if (!inTitle(r.title_norm, alt)) continue;
        if (own(r, g)) continue;
        const key = `${r.agent}\u0000${r.session}`;
        if (!titleHits.has(key)) titleHits.set(key, new Set());
        titleHits.get(key).add(g);
      }
    });
  }
  const idf = df.map(n => Math.log(1 + total / (n + 0.5)));
  const evTotal = withTools ? db.prepare('SELECT count(*) n FROM events').get().n || 1 : 1;
  const evIdf = (withTools ? evdf : groups.map(() => 0)).map(n => Math.log(1 + evTotal / (n + 0.5)));
  const head = '词频 ' + groups.map(([full_], i) => [clip(full_, 40), i]).map(([word, i]) => [talk ? `${word} ${df[i]}块` : word, withTools ? `工具${evdf[i]}条` : ''].filter(Boolean).join('＋')).join(' · ');
  // 引号里既有 | 又有空格：按短语算；也可能本想写成两组。
  const phrase = args.query.filter(w => String(w).includes('|')).flatMap(w => String(w).split(/\\?\|/)).map(w => w.trim())
    .find(w => /\S\s+\S/.test(w) && !parseQuery([w + '|' + w])[0]?.[1].some(alt => found_.has(alt)));
  const spaced = phrase ? `（「${clip(phrase, 30)}」按短语查，没有命中；想要几个词都含，就分成几个参数）` : '';
  const here = [...mine].find(([, found]) => found?.size === groups.length)?.[0].split('\u0000');
  const mineNote = here ? `（本场也含这些词，未列；要找本场早先的内容加 --session ${label(...here)}）` : '';
  // 记忆是跨会话的结论，限定了会话、agent 或发言人时不列。
  const range = { since: parseDay(args.since, clock), until: parseDay(args.until, clock) };
  const wantNotes = !keys && !args.agent && !args.role && talk && config.memoryHints;
  if (!hits.size && !titleHits.size && !evHits.size) {
    const notes = wantNotes ? memoryNotes(db, groups, { isPriv: includePrivate ? null : priv, ...range }) : '';
    const hint = (notes ? '日志' : '') + '未查到记录。可换同义词（词内用 | 连接任选）、减少词或放宽日期；不能据此断言从未发生。'
      + (withTools ? `工具记录只收摘要：长输出的中段要对相关会话用 ${cmd} raw <会话ID> 词 查原始记录全文。` : `接口名、参数、报错原文等多只在工具里：对相关会话用 ${cmd} raw <会话ID> 词 查原始记录。`);
    const top = clip(head, Math.max(60, Math.floor(args.budget / 3))), last = clip(hint, args.budget - top.length - 1);
    let left = args.budget - top.length - last.length - 2;
    return [top, ...[mineNote, spaced, notes].filter(x => x && x.length + 1 <= left && (left -= x.length + 1)), last].join('\n');
  }
  const weight = rid => {
    const h = hits.get(rid);
    let s = 0;
    for (const [g, tf] of h) s += idf[g] * Math.log1p(tf);
    return [h.size, s, tools.said(meta.get(rid))];
  };
  const evWeight = rid => {
    const h = evHits.get(rid);
    let s = 0;
    for (const [g, tf] of h) s += evIdf[g] * Math.log1p(tf);
    // 同分时工具调用（命令、参数）优先于工具返回和思考。
    return [h.size, s, evMeta.get(rid).kind === '工具调用'];
  };
  const fetch = rids => rids.length ? db.prepare(`SELECT * FROM chunks WHERE rid IN (${rids.map(() => '?').join(',')})`).all(...rids)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || a.turn - b.turn || a.part - b.part) : [];
  const fetchEvents = rids => rids.length ? db.prepare(`SELECT * FROM events WHERE rid IN (${rids.map(() => '?').join(',')})`).all(...rids)
    .sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0)) : [];

  /** 其中失败的返回，最多 n 条，次序照旧。sameLine：失败字样要和所查的词在同一行。 */
  const failed = (rids, n, sameLine = false) => {
    const words = groups.flatMap(([, alts]) => alts);
    const about = row => !sameLine ? FAILED.test(row.body) : row.body.split('\n').some(line => FAILED.test(line) && words.some(w => countOf(norm(line), w)));
    const some = rids.filter(rid => evMeta.get(rid).kind === '工具返回' || evMeta.get(rid).kind === '报错').slice(0, 40);
    const bad = new Set(fetchEvents(some).filter(about).map(r => r.rid));
    return some.filter(rid => bad.has(rid)).slice(0, n);
  };

  if (keys) {
    const info = keys[0];
    const limit = args.limit ?? 6;
    // --sort recent：先取最近的几条，再按时间列。
    const late = key => args.sort === 'recent' ? key : null;
    const best = [...hits.keys()].sort(late((a, b) => { const x = meta.get(a), y = meta.get(b), p = clock.order(x.day, x.clock), q = clock.order(y.day, y.clock); return p < q ? 1 : p > q ? -1 : y.turn - x.turn; }) || desc(weight)).slice(0, limit);
    const rankedEv = [...evHits.keys()].sort(late((a, b) => (evMeta.get(b).ms || 0) - (evMeta.get(a).ms || 0)) || desc(evWeight));
    const roomEv = talk ? Math.max(Math.ceil(limit / 2), limit - best.length) : limit;
    // 词一样齐的里面，失败的返回先占两个名额：反复读写同一个文件的记录很多，出错的那次最说明问题。
    const top = evHits.get(rankedEv[0])?.size, urgent = args.sort === 'recent' ? [] : failed(rankedEv.filter(rid => evHits.get(rid).size === top), 2, true);
    const bestEv = [...new Set([...urgent, ...rankedEv])].slice(0, roomEv);
    const parts = [talk ? `${best.length}/${hits.size} 块` : '', withTools ? `工具记录 ${bestEv.length}/${evHits.size} 条` : ''].filter(Boolean).join('、');
    const privNote = priv(info.agent, info.session) ? `｜${PRIVATE_HINT}` : '';
    const out = [head + `｜会话 ${info.agent} ${label(info.agent, info.session)}「${info.title}」｜${args.sort === 'recent' ? '最近的' : '最相关的'} ${parts}，按时间排${privNote}`];
    const rows = [...fetch(best).map(r => [clock.order(r.day, r.clock), lineOf(r, excerpt(r, groups, args.snippet), clock)]),
      ...fetchEvents(bestEv).map(r => [r.ms ? clock.order(clock.day(r.ms), clock.hm(r.ms)) : r.day, eventLine(r, groups, args.snippet, clock)])];
    rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    for (const [, line] of rows) out.push(line);
    return budgeted(out, args.budget);
  }

  const count = groups.length;
  const info = new Map(db.prepare('SELECT * FROM sessions').all().map(r => [`${r.agent}\u0000${r.session}`, r]));
  const stats = new Map();
  const blank = () => ({ tf: Array(count).fill(0), n: Array(count).fill(0), ev: Array(count).fill(0), asked: Array.from({ length: count }, () => new Set()),
    turns: new Map(), cooc: 0, evCooc: 0, rids: [], evRids: [] });
  for (const [rid, found] of hits) {
    const r = meta.get(rid), key = `${r.agent}\u0000${r.session}`;
    if (!stats.has(key)) stats.set(key, blank());
    const s = stats.get(key), spot = `${r.day}|${r.turn}`, user = tools.said(r);
    for (const [g, tf] of found) { s.tf[g] += tf; s.n[g] += 1; if (user) s.asked[g].add(spot); }
    if (user) { if (!s.turns.has(spot)) s.turns.set(spot, new Set()); for (const g of found.keys()) s.turns.get(spot).add(g); }
    s.cooc += found.size === count ? 1 : 0;
    s.rids.push(rid);
  }
  for (const [rid, found] of evHits) {
    const r = evMeta.get(rid), key = `${r.agent}\u0000${r.session}`;
    if (!info.has(key)) continue; // 日志里没有这场（来源已停用且日志被删等）
    if (!stats.has(key)) stats.set(key, blank());
    const s = stats.get(key);
    for (const [g, tf] of found) s.ev[g] += tf;
    s.evCooc += found.size === count ? 1 : 0;
    s.evRids.push(rid);
  }
  for (const key of titleHits.keys()) if (!stats.has(key) && info.has(key)) stats.set(key, blank());
  const todayMs = Date.parse(clock.today() + 'T00:00:00Z');
  for (const [key, s] of stats) {
    const about = info.get(key);
    if (!about) { stats.delete(key); continue; }
    // 题目（各家自起的标题或用户开场的请求）和用户原话最能说明"这场会话是关于什么的"，助手顺口提到的词权重低。
    const titled = titleHits.get(key) || new Set(); // 限定了发言人或只查工具记录时没有
    const spoken = [...Array(count).keys()].filter(g => s.n[g] || titled.has(g));
    const covered = [...Array(count).keys()].filter(g => s.n[g] || titled.has(g) || s.ev[g]);
    let rel = 0;
    for (const g of spoken) rel += idf[g] * (1 + 0.5 * Math.log1p(s.tf[g]) + Math.min(1, s.n[g] / Math.max(about.chunks, 1)) + Math.log1p(s.asked[g].size) + 2 * titled.has(g));
    if (count > 1) {
      if (titled.size === count) rel *= 2;
      else if ([...s.turns.values()].some(found => new Set([...found, ...titled]).size === count)) rel *= 1.6;
      else if (s.cooc) rel *= 1.3;
    }
    // 工具记录只补位：对话里已有的词稍加一点，对话里没有的词算半个。
    for (let g = 0; g < count; g++) if (s.ev[g]) rel += 0.5 * evIdf[g] * ((s.n[g] || titled.has(g) ? 0 : 1) + 0.4 * Math.log1p(s.ev[g]));
    // 一条命令或报错里就含全部词，多半正是要找的那一步。
    if (count > 1 && s.evCooc) rel *= s.cooc ? 1.15 : 1.3;
    const age = Math.max(Math.round((todayMs - Date.parse(about.last_day + 'T00:00:00Z')) / 86400000), 0);
    s.score = rel * (0.75 + 0.25 * 0.5 ** (age / 60));
    s.covered = covered.length;
    s.spoken = spoken.length;
    s.titled = titled;
  }
  // 要最新的：按会话最后活动的时刻；凌晨日界前的算在前一天末尾。
  const lastSeen = k => { const about = info.get(k); return clock.order(about.last_day, about.last_clock); };
  const full = [...stats.keys()].filter(k => stats.get(k).covered === count);
  const pool = full.length ? full : [...stats.keys()];
  // 排序：先看词是否齐全，再看是不是在对话里就齐全（工具记录补位的排在后面），最后看分数。
  const ranked = args.sort === 'recent'
    ? [...pool].map(k => [k, lastSeen(k)]).sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).map(x => x[0]) // 排序稳定：下面分层后，层内仍是新的在前
      .sort(desc(k => { const x = stats.get(k); return [x.covered, x.spoken === count]; }))
    : [...pool].sort(desc(k => [stats.get(k).covered, stats.get(k).spoken === count, stats.get(k).score]));
  const byAgent = new Map();
  for (const k of pool) { const a = info.get(k).agent; byAgent.set(a, (byAgent.get(a) || 0) + 1); }
  const agents = [...byAgent].sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}`).join(' · ');
  const days = span(pool.map(k => info.get(k).first_day).sort()[0], pool.map(k => info.get(k).last_day).sort().at(-1));
  let scope_;
  if (full.length) {
    const together = full.filter(k => stats.get(k).cooc).length;
    const viaTools = full.filter(k => stats.get(k).spoken < count).length;
    scope_ = `${full.length} 个会话含全部词` + (count > 1 && talk ? `（${together} 个同块共现）` : '') + (viaTools && talk ? `，其中 ${viaTools} 个靠工具记录补齐` : '');
  } else scope_ = `没有会话同时含全部词，按命中词数列 ${pool.length} 个会话`;
  // 记忆：列出对题的，并提示此后是否还有同题会话（以新的为准）；默认跳过隐私会话。
  // 只算对话里真谈到的：几组词要在同一段里出现，或题目就对上。
  const onTopic = k => { const x = stats.get(k); return x.covered === count && x.spoken === count && (count === 1 || x.cooc > 0 || x.titled.size === count); };
  const later = (day, origin) => ranked.filter(onTopic).map(k => info.get(k)).filter(x => x.last_day > day && (includePrivate || !priv(x.agent, x.session)) && !(origin && x.agent === 'Claude' && origin.startsWith(x.session)))
    .sort((a, b) => (a.last_day < b.last_day ? 1 : -1)).map(x => ({ ...x, label: label(x.agent, x.session) }));
  const notes = wantNotes ? memoryNotes(db, groups, { later, isPriv: includePrivate ? null : priv, ...range }) : '';
  // 范围宽时多数会话只是碰巧含这些词：看题目挑，或加词收窄。宽窄只看命中多少场，与 --limit 无关。
  const broad = !args.snippets && pool.length > 18;
  // 同一 agent 同题的会话（批量子任务、重开的同一问题）只列最相关的一个，其余计数；隐私会话不按标题归并。
  const shown = [], lead = new Map(), twins = new Map();
  const room = args.limit ?? 6;
  for (const key of ranked) {
    const about = info.get(key);
    if (!includePrivate && priv(about.agent, about.session)) {
      if (shown.length < room) shown.push(key);
      continue;
    }
    const tag = `${about.agent}\u0000${about.title}`;
    if (lead.has(tag)) twins.set(lead.get(tag), (twins.get(lead.get(tag)) || 0) + 1);
    else if (shown.length < room) { if (about.title) lead.set(tag, key); shown.push(key); }
  }
  const titleLine = (key, i) => {
    const s = stats.get(key), about = info.get(key), id = label(about.agent, about.session), secret = priv(about.agent, about.session);
    if (secret && !includePrivate) return `${mark(i)} ${span(about.first_day, about.last_day)} ${about.agent} ${id} [private]（隐私会话命中，内容已折叠；非当前任务明确涉及，请勿读取或在回复中提及）`;
    const missing = full.length ? '' : ' 缺：' + [...Array(count).keys()].filter(g => !s.n[g] && !s.titled.has(g) && !s.ev[g]).map(g => groups[g][0]).join('、');
    const same = twins.get(key) ? `（另有 ${twins.get(key)} 个同题会话）` : '';
    const where = s.rids.length ? `命中${s.rids.length}块` + (s.evRids.length ? `＋工具${s.evRids.length}条` : '')
      : s.evRids.length ? (s.titled.size ? `题目＋工具${s.evRids.length}条` : talk ? `仅工具记录命中${s.evRids.length}条` : `工具${s.evRids.length}条`) : '仅题目命中';
    return `${mark(i)} ${span(about.first_day, about.last_day)} ${about.agent} ${id}${secret ? ' [private]' : ''} ${about.turns}轮 ${where}「${about.title}」${same}${missing}`;
  };
  /** 这一场最能说明问题的原文，最多 n 条：先挑覆盖词组最多的，再补它没覆盖到的词；词都齐了就再给一条别处的。spare：改为给这 n 条之外、预算有余才列的。 */
  const evidence = (key, n, spare) => {
    const s = stats.get(key), about = info.get(key);
    if (!n || (priv(about.agent, about.session) && !includePrivate)) return [];
    const talks = [...s.rids].sort(desc(weight)).map(rid => ({ rid, has: hits.get(rid), spot: `${meta.get(rid).day}|${meta.get(rid).turn}` }));
    // 助手一轮的发言先是过程、最后才是结论：同一轮几段含的词一样多时，取靠后的那段。
    if (talks.length && !tools.said(meta.get(talks[0].rid))) {
      const last = talks.filter(x => x.spot === talks[0].spot && x.has.size === talks[0].has.size).reduce((a, b) => meta.get(b.rid).part > meta.get(a.rid).part ? b : a);
      talks.splice(talks.indexOf(last), 1); talks.unshift(last);
    }
    const tools_ = [...s.evRids].sort(desc(evWeight)).map(rid => ({ rid, ev: true, has: evHits.get(rid), spot: `t${rid}` }));
    const picked = [];
    const covered = new Set();
    const take = x => { picked.push(x); for (const g of x.has.keys()) covered.add(g); };
    if (talks.length) take(talks[0]); else if (tools_.length) take(tools_[0]);
    while (picked.length && picked.length < n) {
      const rest = [...talks, ...tools_].filter(x => !picked.some(p => p.spot === x.spot));
      const gain = x => [...x.has.keys()].filter(g => !covered.has(g)).length;
      let next = null;
      for (const x of rest) if (gain(x) > (next ? gain(next) : 0)) next = x;
      if (next?.ev) { const most = gain(next); next = failure(rest.filter(x => x.ev && gain(x) === most && x.has.size >= next.has.size)) || next; }
      // 词都有了：对话优先给另一轮；只在工具里命中的，补一条同样含这些词的失败返回，命令加报错才说明问题。
      next ??= talks.length ? rest.find(x => !x.ev) : failure(rest.filter(x => x.has.size === picked[0].has.size)) || rest[0];
      if (!next) break;
      take(next);
    }
    // 有余地才给的：对话里提到的事，含同样这些词的那条命令往往就是答案；只有一两场命中时再多给几处对话。
    const extra = [];
    if (spare) {
      const free = x => !picked.some(p => p.spot === x.spot);
      if (!picked.some(x => x.ev)) extra.push(...tools_.filter(x => free(x) && x.has.size === count).slice(0, 1));
      if (shown.length <= 2) { const spots = new Set(); extra.push(...talks.filter(x => free(x) && x.has.size === talks[0].has.size && !spots.has(x.spot) && spots.add(x.spot)).slice(0, 2)); }
      return extra.map(x => x.ev ? '   ' + eventLine(fetchEvents([x.rid])[0], groups, args.snippet, clock) : '   ' + lineOf(fetch([x.rid])[0], excerpt(fetch([x.rid])[0], groups, args.snippet), clock));
    }
    return [...fetch(picked.filter(x => !x.ev).map(x => x.rid)).map(r => '   ' + lineOf(r, excerpt(r, groups, args.snippet), clock)),
      ...fetchEvents(picked.filter(x => x.ev).map(x => x.rid)).map(r => '   ' + eventLine(r, groups, args.snippet, clock))];
  };
  const failure = list => { const rid = failed(list.map(x => x.rid), 1)[0]; return list.find(x => x.rid === rid); };
  // 版面：先按重要程度分配预算（首场与它的证据、前几场题目、其余证据、其余题目），再按位置排。
  const lay = [2, 2, 1]; // 各场附几条证据：靠前的给两条，比多列几场更能直接答题；靠后的只列题目
  const parts = [];
  const put = (pri, pos, text) => { if (text) parts.push({ pri, pos, text }); };
  put(0, 0, `${head}｜${scope_}：${agents}｜${days}`);
  put(1.5, 1, notes);
  put(2.5, 3, spaced);
  if (broad) {
    const visibleRanked = includePrivate ? ranked : ranked.filter(k => { const a = info.get(k); return !priv(a.agent, a.session); });
    const words = talk ? topicWords(db, info, visibleRanked.slice(0, 200).map(k => [k, stats.get(k)]), groups, meta, tools) : [];
    put(4, 2, `范围宽，加一个词再搜${words.length ? `；常同现的词（会话数）：${words.map(([w, n]) => `${w} ${n}`).join(' · ')}` : ''}`);
  }
  shown.forEach((key, i) => {
    put(i ? 2 + i / 100 : 1, 10 + i, titleLine(key, i));
    const n = lay[i] ?? (args.snippets ? 1 : 0);
    evidence(key, n).forEach((text, k) => put(i || k ? 3 + k + i / 100 : 1.1, 10 + i + (k + 1) / 10, text));
    if (i < lay.length) evidence(key, n, true).forEach((text, k) => put((i || k ? 5 : 3.5) + k + i / 100, 10 + i + (k + 5) / 10, text));
  });
  put(1.2, 99, mineNote);
  return arrange(parts, args.budget, shown.length);
}

// 失败的返回。「0 errors」「failed: false」「没有报错」不算。
const FAILED = /(?<!\b(?:0|no|without|any)\s)\b\w*(?:error|exception|fail(?:ed|ure)?)s?\b(?!\W{0,3}[:=]\s*(?:0\b|false|null|none|\[\]))|permission denied|not found|no such file|traceback|exit(?:ed)?(?: with)? code:? [1-9]|(?<!没有|没|无|未)(?:失败|报错|错误|拒绝|找不到)/i;

/** 按重要程度装进预算，再按位置输出。第一行与首场题目一定给（放不下就截短），略去的题目注明数目。 */
function arrange(parts, budget, total) {
  const TAIL = 30, chosen = []; // TAIL：留给末尾「另有几个会话放不下」
  const isTitle = p => p.pos >= 10 && p.pos < 99 && Number.isInteger(p.pos);
  let left = budget - TAIL, stop = false; // 有一场题目放不下，更靠后的也不列，免得跳号
  for (const p of [...parts].sort((a, b) => a.pri - b.pri || a.pos - b.pos)) {
    if (stop && isTitle(p)) continue;
    // 第一行最长到给首场题目留出 90 字为止。
    const max = p.pri === 0 ? Math.max(60, left - 90) : left;
    const text = p.text.length + 1 > max && p.pri <= 1 ? clip(p.text, max - 1) : p.text;
    if (text.length + 1 <= max) { chosen.push({ ...p, text }); left -= text.length + 1; }
    else if (isTitle(p)) stop = true;
  }
  const titles = chosen.filter(isTitle).length;
  const lines = chosen.filter(p => p.pos < 10 || p.pos >= 99 || chosen.some(q => q.pos === Math.floor(p.pos))).sort((a, b) => a.pos - b.pos).map(p => p.text);
  if (titles < total) lines.push(`（另有 ${total - titles} 个会话放不下，加 --budget）`);
  return lines.join('\n');
}

export function get(db, args, ctx) {
  const clock = createClock(ctx.config);
  const tools = roleTools(ctx.config.userLabel);
  const hit = findChunk(db, args.id);
  const span_ = Math.min(Math.max(args.context, 0), 5);
  const rows = db.prepare('SELECT * FROM chunks WHERE path=? AND session=? AND turn BETWEEN ? AND ? ORDER BY turn, part')
    .all(hit.path, hit.session, hit.turn - span_, hit.turn + span_);
  const about = resolveSessions(db, hit.session, hit.agent);
  const privNote = isPrivate(hit.agent, hit.session, ctx.config.privateSessions) ? `｜${PRIVATE_HINT}` : '';
  // 一次读几个、每个分到的预算很小时，抬头只留会话。
  const head = args.budget < 500 ? `${hit.agent} ${sessionLabeler(db)(hit.agent, hit.session)}${privNote}`
    : `${hit.path}｜${hit.agent} ${sessionLabeler(db)(hit.agent, hit.session)}「${about.length ? about[0].title : ''}」${privNote}`;
  // 预算先给命中块，再按距离向外扩；同距离时用户发言看后文，助手发言看前文。
  const laterFirst = tools.isUser(hit.role);
  const priority = r => {
    const dist = Math.abs(r.turn - hit.turn);
    const side = laterFirst ? r.turn < hit.turn : r.turn > hit.turn;
    return [r.rid !== hit.rid, dist, side, dist === 0 ? Math.abs(r.part - hit.part) : r.part];
  };
  const chosen = new Set();
  let remaining = args.budget - head.length - 60; // 60：末尾「几块未显示」的提示
  let part = null; // 命中的发言接下来那段整段放不下时，给开头一截
  for (const r of [...rows].sort((a, b) => cmpTuple(priority(a), priority(b)))) {
    // 命中块的下一段接在后面：没有块头，重叠也要去掉。
    const next = r.turn === hit.turn && r.part === hit.part + 1 ? skipChars(r.body, OVERLAP) : null;
    const cost = next === null ? r.body.length + 60 : next.length;
    if (cost > remaining && r.rid !== hit.rid) {
      if (next === null || remaining < 160) continue; // 大的放不下，后面小的还可以
      part = { rid: r.rid, text: next.slice(0, safeAt(next, remaining - 1)) + '…' };
      chosen.add(r.rid); remaining = 0;
      continue;
    }
    chosen.add(r.rid);
    remaining -= cost;
  }
  // 同一发言的相邻块去掉重叠后拼回一段，只在段首标一次行号与发言人。
  const out = [head];
  let prev = null, gap = false;
  for (const r of rows) {
    if (!chosen.has(r.rid)) { gap = prev !== null; continue; }
    let body = r.body;
    if (r.rid === hit.rid && body.length > args.budget - head.length - 120) body = body.slice(0, safeAt(body, Math.max(0, args.budget - head.length - 121))) + '…';
    const last = out[out.length - 1];
    if (prev !== null && !gap && prev.turn === r.turn && prev.part === r.part - 1 && typeof last === 'object') {
      // 分块重叠按字数算，扩展区汉字与 emoji 在 JS 里占两个单位，不能按长度截。
      const cut = part?.rid === r.rid;
      if (!cut) last.end = r.end;
      last.text += cut ? part.text : skipChars(body, OVERLAP); last.hit ||= r.rid === hit.rid;
    } else {
      if (gap) out.push('……');
      out.push({ row: r, end: r.end, text: body, hit: r.rid === hit.rid });
    }
    prev = r; gap = false;
  }
  const render = seg => {
    if (typeof seg === 'string') return seg;
    const r = seg.row;
    const where = `L${r.start}` + (seg.end !== r.start ? `-${seg.end}` : '');
    const ident = seg.hit ? hit.id : r.id;
    return `${seg.hit ? '▶ ' : ''}[${ident.slice(0, 10)}] ${where} ${clock.time(r.clock)} ${speaker(r.role)}\n${seg.text.replace(/^\n+|\n+$/g, '')}`;
  };
  let text = out.map(render).join('\n');
  const omitted = rows.length - chosen.size + (part ? 1 : 0);
  if (omitted) text += `\n（${omitted} 块因预算未显示；加 --budget）`;
  return text;
}

function pickSession(db, target, agent, { privateSessions = [], includePrivate = false } = {}) {
  let keys = resolveSessions(db, target, agent);
  if (!keys.length) { const chunk = findChunk(db, target, false); if (chunk) keys = resolveSessions(db, chunk.session, chunk.agent); }
  if (!keys.length) return [null, `没有匹配 ${target} 的会话或块 ID。`];
  if (keys.length > 1) return [null, '有多个会话匹配，请多给几位或加 --agent：\n' + keys.slice(0, 10)
    .map(k => {
      const hidden = !includePrivate && isPrivate(k.agent, k.session, privateSessions);
      return `  ${k.agent} ${k.session} ${span(k.first_day, k.last_day)}${hidden ? ' [private]' : `「${k.title}」`}`;
    }).join('\n')];
  return [keys[0], null];
}
export { pickSession };

/** 只留末尾 width 字。 */
const tailOf = (text, width) => { const t = clip(text, 1e6); return t.length <= width ? t : '…' + t.slice(safeAt(t, t.length - width + 1)); };

export function outline(db, args, ctx) {
  const clock = createClock(ctx.config);
  const tools = roleTools(ctx.config.userLabel);
  const [about, message] = pickSession(db, args.target, args.agent, { privateSessions: ctx.config.privateSessions, includePrivate: !!args.includePrivate });
  if (!about) return budgeted(message.split('\n'), args.budget, '个');
  const rows = db.prepare('SELECT * FROM chunks WHERE agent=? AND session=? ORDER BY day, turn, part').all(about.agent, about.session);
  const first = rows.filter(r => r.part === 0);
  const notices = first.filter(r => tools.isUser(r.role) && machine(r.body)).length;
  const paths = [...new Set(rows.map(r => r.path))].join('、');
  const privNote = isPrivate(about.agent, about.session, ctx.config.privateSessions) ? `｜${PRIVATE_HINT}` : '';
  const head = `${about.agent} ${sessionLabeler(db)(about.agent, about.session)}「${about.title}」｜${span(about.first_day, about.last_day)} `
    + `${clock.time(about.first_clock)} 起｜${about.turns}轮（${ctx.config.userLabel} ${about.user_turns}）｜${paths}`
    + (notices ? `｜略去 ${notices} 条后台任务通知` : '') + privNote;
  const shown = first.filter(r => (args.all || tools.isUser(r.role)) && !(tools.isUser(r.role) && machine(r.body)));
  // 末轮回复先讲过程、最后才是结论：取它的结尾。
  const closing = [...rows].reverse().find(r => !tools.isUser(r.role));
  const closeWidth = Math.min(200, args.budget - head.length - 120);
  const tail = closing && !args.all && closeWidth > 30 ? '末轮 ' + lineOf(closing, tailOf(plain(closing.body), closeWidth), clock) : '';
  const room = args.budget - head.length - tail.length - 40;
  const width = Math.max(40, Math.min(args.width, Math.floor(room / Math.max(shown.length, 1)) - 32));
  let lines = shown.map(r => lineOf(r, clip(plain(r.body), width), clock));
  if (lines.reduce((s, l) => s + l.length + 1, 0) > room) {
    // 从两头往中间收，收到放不下为止。
    let left = room - 45, a = 0, b = lines.length;
    for (let front = true; a < b; front = !front) {
      const cost = lines[front ? a : b - 1].length + 1;
      if (cost > left) break;
      left -= cost;
      if (front) a++; else b--;
    }
    lines = [...lines.slice(0, a), ...(b > a ? [`……（${a || b < lines.length ? '中间 ' : ''}${b - a} 条略；加 --budget 或用 search --session 定位）`] : []), ...lines.slice(b)];
  }
  return [head, ...lines, ...(tail ? [tail] : [])].join('\n');
}

export function timeline(db, args, ctx) {
  const clock = createClock(ctx.config);
  const includePrivate = !!args.includePrivate;
  const priv = r => isPrivate(r.agent, r.session, ctx.config.privateSessions);
  let since = parseDay(args.since, clock);
  if (!since) {
    if (includePrivate) since = db.prepare('SELECT max(last_day) d FROM sessions').get().d || clock.today();
    else {
      const sql = 'SELECT agent, session, last_day FROM sessions' + (args.agent ? ' WHERE agent=?' : '') + ' ORDER BY last_day DESC';
      const latest = db.prepare(sql).all(...(args.agent ? [args.agent] : [])).find(r => !priv(r));
      since = latest?.last_day || clock.today();
    }
  }
  const until = parseDay(args.until, clock) || '9999-12-31';
  const sql = 'SELECT * FROM sessions WHERE last_day>=? AND first_day<=?' + (args.agent ? ' AND agent=?' : '') + ' ORDER BY first_day DESC';
  const at = r => clock.order(r.first_day, r.first_clock); // 日界前的凌晨排在当天末尾
  const rows = db.prepare(sql).all(since, until, ...(args.agent ? [args.agent] : []))
    .sort((a, b) => (a.first_day === b.first_day ? (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) : a.first_day < b.first_day ? 1 : -1));
  const visible = includePrivate ? rows : rows.filter(r => !priv(r));
  const shown = visible.filter(r => args.all || r.chars >= 300);
  const out = [], label = sessionLabeler(db);
  let day = null;
  for (const r of shown) {
    if (r.first_day !== day) { day = r.first_day; out.push(day); }
    const badge = priv(r) ? ' [private]' : '';
    out.push(`  ${clock.time(r.first_clock)} ${r.agent} ${label(r.agent, r.session)}${badge} ${r.turns}轮「${r.title}」`);
  }
  const hidden = visible.length - shown.length;
  const note = `（${since} 起共 ${visible.length} 个会话` + (hidden ? `，隐藏 ${hidden} 个不足 300 字的，加 --all 显示）` : '）');
  return out.length ? budgeted([note, ...out], args.budget, '行') : note;
}

export const _home = home;
