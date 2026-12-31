// raw：在单个会话的原始记录里定点查（含思考与工具往来），不建索引。
// 接口名、参数、报错原文多只在工具调用与返回里，清洗日志按设计不收。
import { basename, join } from 'node:path';
import { byFolder, pathsOf } from './agents.js';
import { readText } from './files.js';
import { spoken } from './sources/piroam.js';
import { layout, resolveHome } from './config.js';
import { loadManifest, readArchived, sessionFiles, versionsOf } from './archive.js';
import { eventId, kindOf, KINDS } from './events.js';
import { parseJson, isObject } from './py.js';
import { norm, loosely } from './normalize.js';
import { createClock } from './clock.js';
import { sessionLabeler, clip, plain, speaker, visible, safeAt, SUMMARY } from './text.js';
import { parseQuery, pickSession, excerpt, budgeted, occurrences, resolveSessions, isPrivate, PRIVATE_HINT, UsageError } from './recall.js';

// events.js 也引用本文件：类别表在调用时再取，不在模块求值时用。
const indexed = label => KINDS.includes(label);
const layoutHome = () => resolveHome();

const SKIP = new Set(['signature', 'data', 'encrypted_content']); // 签名、图片、加密思考：大段无字内容
const AGY = { USER_INPUT: '用户', PLANNER_RESPONSE: '助手', CHECKPOINT: '压缩摘要', SYSTEM_MESSAGE: '系统', ERROR_MESSAGE: '报错' };
// 预算先给日志里没有的：工具调用、思考；工具返回量大多杂，排最后。
const ORDER = { 工具调用: 0, 思考: 1, 助手: 2, 用户: 3, 报错: 4, 压缩摘要: 5 };

function* leaves(x, numbers) {
  if (typeof x === 'string') yield x;
  else if (numbers && typeof x === 'number') yield String(x);
  else if (Array.isArray(x)) for (const v of x) yield* leaves(v, numbers);
  else if (isObject(x)) for (const [k, v] of Object.entries(x)) if (!SKIP.has(k)) yield* leaves(v, numbers);
}
const joined = (x, numbers = false) => [...leaves(x, numbers)].join(' ');
const pick = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

const nameOf = v => typeof v === 'string' ? v.slice(0, 40) : '';

/**
 * 原始记录的一行拆成 [类别, 文本, 工具名]（工具名只有工具调用有）。CC 的请求快照、Codex 的配置与计量等跳过，否则查什么都是噪声。
 * dbrows：存在数据库里的来源（OpenCode、ZCode）归档时导出的行，{ kind: 'part', role, data } 等。
 */
export function* rawItems(kind, e) {
  if (!isObject(e)) return;
  if (kind === 'piroam') {
    for (const m of e.model || []) {
      if (m.role === 'user') {
        if (e.kind === 'pi.compaction' || e.kind === 'pi.reset') yield ['压缩摘要', joined(m.content)];
        else {
          const text = spoken(e, m);
          if (text && !e.subagent) yield ['用户', text];
          else yield [e.subagent ? '子代理' : '系统', joined(m.content)];
        }
      } else if (m.role === 'toolResult') {
        yield [m.isError ? '报错' : '工具返回', joined(m.content)];
      } else if (m.role === 'assistant') {
        for (const [label, text, tool] of rawItems('pi', { type: 'message', message: m })) {
          yield [e.subagent && label === '助手' ? '子代理' : label, text, tool];
        }
        if (m.errorMessage) yield ['报错', String(m.errorMessage)];
      }
    }
    return;
  }
  if (kind === 'dbrows') {
    if (e.kind !== 'part' || !isObject(e.data)) return;
    const d = e.data;
    if (d.type === 'text') yield [e.role === 'user' ? '用户' : '助手', String(d.text ?? '')];
    else if (d.type === 'reasoning') yield ['思考', String(d.text ?? '')];
    else if (d.type === 'tool') {
      const state = isObject(d.state) ? d.state : {};
      yield ['工具调用', joined({ tool: d.tool, input: state.input }), nameOf(d.tool)];
      if (state.output !== undefined || state.error !== undefined) yield [state.error ? '报错' : '工具返回', joined(state.output ?? state.error)];
    }
    return;
  }
  if (kind === 'antigravity') {
    // 一条记录里正文、思考、工具调用并存。正文（或工具返回）固定占第 0 项：ID 由序号算出，旧 ID 不能变。
    yield [AGY[e.type] || '工具返回', joined(e.content)];
    yield ['思考', typeof e.thinking === 'string' ? e.thinking : ''];
    for (const c of Array.isArray(e.tool_calls) ? e.tool_calls : []) if (isObject(c)) yield ['工具调用', joined(pick(c, ['name', 'args']), true), nameOf(c.name)];
    return;
  }
  if (kind === 'dsh') {
    const kind = e.type || '', d = isObject(e.data) ? e.data : {};
    if (kind === 'user/message' && [undefined, null, 'user'].includes(isObject(d.source) ? d.source.kind : undefined)) yield ['用户', joined(d.content)];
    else if (kind === 'assistant/message') {
      for (const b of (isObject(d.message) && Array.isArray(d.message.content)) ? d.message.content : []) {
        if (!isObject(b)) continue;
        if (b.type === 'reasoning') yield ['思考', String(b.text ?? '')];
        else if (b.type === 'tool-call') yield ['工具调用', joined(pick(b, ['name', 'arguments'])), nameOf(b.name)];
        else if (b.type === 'text') yield ['助手', String(b.text ?? '')];
      }
    } else if (kind === 'tool/result') yield ['工具返回', joined(isObject(d.message) ? d.message.content : undefined)];
    else if (kind.includes('error')) yield ['报错', joined(d)];
    return;
  }
  if (kind === 'workbuddy') {
    const item = isObject(e.payload) && !e.role && !e.content ? e.payload : e;
    const p = isObject(item.providerData) ? item.providerData : {};
    if (item.type === 'message' && ['user', 'assistant'].includes(item.role) && !p.isMeta && !p.skipRun) yield [item.role === 'user' ? '用户' : '助手', joined(item.content)];
    else if (item.type === 'reasoning') yield ['思考', joined(item.content ?? item.summary)];
    else if (item.type === 'function_call') yield ['工具调用', joined(pick(item, ['name', 'arguments'])), nameOf(item.name)];
    else if (item.type === 'function_call_result' || item.type === 'function_call_output') yield ['工具返回', joined(item.output)];
    return;
  }
  if (kind === 'kimi') {
    if (e.type === 'turn.prompt' || e.type === 'turn.steer') {
      yield ['用户', joined(e.input)];
    } else if (e.type === 'context.append_loop_event' && isObject(e.event)) {
      const ev = e.event;
      if (ev.type === 'content.part' && isObject(ev.part)) {
        if (ev.part.type === 'text') yield ['助手', String(ev.part.text ?? '')];
        else if (ev.part.type === 'think') yield ['思考', String(ev.part.think ?? '')];
      } else if (ev.type === 'tool.call') yield ['工具调用', joined(pick(ev, ['name', 'args'])), nameOf(ev.name)];
      else if (ev.type === 'tool.result') yield ['工具返回', joined(isObject(ev.result) ? ev.result.output : ev.result)];
    } else if (e.type === 'context.append_message' && !e.time && isObject(e.message)) {
      const m = e.message;
      if (m.role === 'tool') yield ['工具返回', joined(m.content)];
      else if (['user', 'assistant'].includes(m.role)) {
        for (const b of typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m.content) ? m.content : []) {
          if (!isObject(b)) continue;
          if (b.type === 'think') yield ['思考', String(b.think ?? '')];
          else if (b.type === 'text') yield [m.role === 'user' ? '用户' : '助手', String(b.text ?? '')];
        }
        for (const tc of Array.isArray(m.toolCalls) ? m.toolCalls : []) {
          if (isObject(tc)) yield ['工具调用', joined(omit(tc, ['id', 'type'])), nameOf(tc.name ?? tc.function?.name)];
        }
      }
    } else if (!e.type && ['user', 'assistant', 'tool'].includes(e.role)) {
      // 旧版 Python kimi-cli 的 context.jsonl
      if (e.role === 'tool') yield ['工具返回', joined(e.content)];
      else yield [e.role === 'user' ? '用户' : '助手', joined(e.content)];
    }
    return;
  }
  if (kind === 'minimax') {
    const m = isObject(e.message) ? e.message : e;
    const role = m.role;
    if (role === 'toolResult') { yield ['工具返回', joined(m.content)]; return; }
    if (role !== 'user' && role !== 'assistant') return;
    const content = m.content;
    for (const b of typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []) {
      if (!isObject(b)) continue;
      if (b.type === 'thinking') yield ['思考', String(b.thinking ?? '')];
      else if (b.type === 'toolCall') yield ['工具调用', joined(omit(b, ['type', 'id'])), nameOf(b.name)];
      else if (b.type === 'text') yield [role === 'user' ? '用户' : '助手', String(b.text ?? '')];
    }
    return;
  }
  if (kind === 'codex') {
    const p = isObject(e.payload) ? e.payload : {};
    const kind = e.type === 'response_item' ? (p.type || '') : '';
    if (kind === 'message' && ['user', 'assistant'].includes(p.role)) yield [p.role === 'user' ? '用户' : '助手', joined(p.content)];
    else if (kind === 'reasoning') yield ['思考', joined(p.summary)];
    else if (kind.endsWith('_output')) yield ['工具返回', joined(p.output)];
    else if (kind.endsWith('_call')) yield ['工具调用', joined(omit(p, ['type', 'id', 'call_id', 'status'])), nameOf(p.name || kind.replace(/_call$/, ''))];
    return;
  }
  const m = isObject(e.message) ? e.message : {};
  const role = m.role;
  if (!['user', 'assistant', 'message'].includes(e.type) || !['user', 'assistant', 'toolResult'].includes(role)) return;
  const content = m.content;
  for (const b of typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []) {
    if (!isObject(b)) continue;
    const kind = b.type;
    if (kind === 'thinking' || kind === 'redacted_thinking') yield ['思考', String(b.thinking ?? '')];
    else if (kind === 'tool_use' || kind === 'toolCall') yield ['工具调用', joined(omit(b, ['type', 'id'])), nameOf(b.name)];
    else if (kind === 'tool_result' || role === 'toolResult') yield ['工具返回', joined(b.content ?? b.text)];
    else if (kind === 'text') yield [e.isCompactSummary || (role === 'user' && String(b.text).startsWith(SUMMARY)) ? '压缩摘要' : role === 'user' ? '用户' : '助手', String(b.text ?? '')];
  }
}

/** 一行原始记录的时刻（毫秒）；没有时间戳返回 null。 */
export function rawMs(e) {
  if (!isObject(e)) return null;
  if (typeof e.time === 'number') return e.time < 1e12 ? Math.round(e.time * 1000) : e.time;
  for (const v of [e.timestamp, e.created_at, e.createdAt, isObject(e.message) ? e.message.timestamp : null, isObject(e.data) ? e.data.time : null, e.model?.[0]?.timestamp]) {
    const ms = typeof v === 'number' ? (v < 1e12 ? Math.round(v * 1000) : v) : typeof v === 'string' && v ? Date.parse(v) : NaN;
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

function rawClock(e, clock) {
  const ms = rawMs(e);
  return ms === null ? '' : clock.stamp(ms);
}

/** 某场会话要逐行查的文件：归档里有就用归档（含附属文件与旧版），否则读来源里现存的原始记录。 */
function rawSources(about, config, home) {
  const source = byFolder(about.agent, config);
  const root = layout(home).archive;
  const dir = join(root, about.agent);
  const archived = sessionFiles(dir, about.session);
  if (archived.length) {
    const manifest = loadManifest(dir);
    return archived.map(f => {
      const entry = manifest.files[f.key];
      const own = f.companion ? Object.values(manifest.files).find(e => versionsOf(e).includes(f.name)) : entry;
      const text = !f.name.replace(/\.~\d+T\d+Z\.zst$|\.zst$/, '').endsWith('.jsonl') && !entry.virtual && f.companion;
      return { label: `archive/${about.agent}/${f.name}`, name: f.name, archived: true, main: !f.companion && f.name === entry.name,
        read: () => readArchived(dir, f.name, own).toString('utf8'), kind: text ? 'text' : kindOf(source, entry.virtual ? entry : own || entry) };
    });
  }
  if (!source) return [];
  const key = about.session.startsWith('session-') ? about.session.slice(8) : about.session;
  const kind = source.custom ? source.format : source.id;
  return source.rawFiles(pathsOf(source, config), key).map(path => ({ label: path, name: basename(path), read: () => source.readRaw ? source.readRaw(path) : readText(path),
    kind: /\.jsonl\.zstd$/.test(path) ? 'dsh' : kind })); // 新版 LobsterAI 的会话是 DSH 格式
}

export function raw(db, args, ctx) {
  const { config } = ctx;
  const clock = createClock(config);
  const [about, message] = pickSession(db, args.target, args.agent, { privateSessions: config.privateSessions, includePrivate: !!args.includePrivate });
  if (!about) return budgeted(message.split('\n'), args.budget, '个');
  const privNote = isPrivate(about.agent, about.session, config.privateSessions) ? `｜${PRIVATE_HINT}` : '';
  const tag = `${about.agent} ${sessionLabeler(db)(about.agent, about.session)}「${about.title}」${privNote}`;
  const files = rawSources(about, config, ctx.home || layoutHome());
  if (!files.length) return `${tag}的原始记录已不在（归档之前就被删了、来源已停用或不支持），只能查清洗日志。`;
  const groups = parseQuery(args.query);
  if (!groups.length) throw new UsageError('请提供至少一个关键词。');
  const count = groups.length;
  // 先在原始行上粗筛（大小写不计，每个字容许繁体），命中的行才解析、归一化后逐项核对。
  // 粗筛只能多放、不能漏放：含 \u 转义或全角字符的行，原样比对看不出来，直接放行去解析。
  const words = [...new Set(groups.flatMap(([, alts]) => alts))];
  const wideChars = words.some(w => /[!-/:-@[-`{-~]/.test(w)) ? '[！-～]' : '[０-９ａ-ｚ]';
  const probe = new RegExp([...words.map(loosely), '\\\\u[0-9a-f]{4}', wideChars].join('|'), 'u');
  const hits = [];
  for (const file of files) {
    let lines;
    try { lines = file.read().split('\n'); } catch { continue; }
    lines.forEach((line, i) => {
      const quick = probe.test(line.toLowerCase());
      if (file.kind === 'text') {
        if (!quick) return;
        const normalized = norm(line);
        const found = groups.filter(([, alts]) => alts.some(a => occurrences(normalized, a))).length;
        if (found) hits.push([found, file, i + 1, '', '工具输出全文', line, normalized, null]);
        return;
      }
      if (!quick) return;
      const e = parseJson(line);
      if (e === undefined) return;
      const ms = rawMs(e);
      let k = 0;
      for (const [label, value] of rawItems(file.kind, e)) {
        const index = k++;
        const text = value.replaceAll('\\n', '\n'); // 工具返回常是二次编码的 JSON 字符串
        const normalized = norm(text);
        const found = groups.filter(([, alts]) => alts.some(a => occurrences(normalized, a))).length;
        const id = file.archived && indexed(label) ? eventId(about.agent, file.name, i + 1, index) : null;
        if (found) hits.push([found, file, i + 1, ms === null ? '' : clock.stamp(ms), label, text, normalized, id]);
      }
    });
  }
  const main = files.find(f => f.main) || files[0]; // 旧版排在前面，主文件不一定是第一个
  const where = files.length === 1 ? main.label : `${main.label} 等 ${files.length} 个文件`;
  if (!hits.length) return `${where}\n${tag}原始记录｜未查到。`;
  const best = Math.max(...hits.map(h => h[0]));
  const shown = hits.filter(h => h[0] === best).sort((a, b) => (ORDER[a[4]] ?? 9) - (ORDER[b[4]] ?? 9));
  const kinds = new Map();
  for (const h of shown) kinds.set(h[4], (kinds.get(h[4]) || 0) + 1);
  const scope = best === count ? `${shown.length} 处含全部词` : `没有一处同时含全部词，列命中 ${best}/${count} 个词的 ${shown.length} 处`;
  const say = label => label === '用户' ? config.userLabel : label;
  const out = [`${where}\n${tag}原始记录｜${scope}（${[...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${say(k)} ${n}`).join(' · ')}）`
    + (shown.some(h => h[7]) ? '；带 [t…] 的可用 get 读全文与前后几步' : '')];
  const seen = new Set();
  for (const [, file, n, stamp, label, text, normalized, id] of shown) {
    const snippet = excerpt({ body: text, normalized }, groups, args.width);
    if (seen.has(snippet)) continue;
    seen.add(snippet);
    out.push(`${id ? `[${id}] ` : ''}${file === main ? '' : shortName(file.name, main.name) + ' '}L${n} ${stamp} ${say(label)}：${snippet}`);
  }
  return budgeted(out, args.budget, '处');
}

/** 附属文件、旧版文件在一场会话里的短名：主文件首行已写明，行里不重复，长长的编码路径也不抄。 */
function shortName(name, main) {
  const old = /\.~(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)\d\dZ\.zst$/.exec(name);
  const plainName = text => { try { return decodeURIComponent(text); } catch { return text; } }; // 有的不是编码过的名字
  let path = plainName(name.replace(/\.~\d+T\d+Z\.zst$|\.zst$/, ''));
  const stem = plainName(main).replace(/(\.jsonl)?(\.zstd?)*$/, '');
  path = path.startsWith(stem + '/') ? path.slice(stem.length + 1) : path.split('/').slice(-2).join('/');
  return old ? `旧版（${old[2]}-${old[3]} 换下）` : path;
}

/** 超长时留头尾（七三开），中间注明略去多少。 */
function headTail(text, room) {
  if (text.length <= room) return text;
  const note = `…（略 ${text.length - room} 字，用 raw 按词定位）…`, space = Math.max(40, room - note.length), tail = Math.floor(space * 0.3);
  return text.slice(0, safeAt(text, space - tail)) + note + text.slice(safeAt(text, text.length - tail));
}

/** get t…：从归档读一条工具记录的全文，附前后几步与所属的那轮对话。 */
export function getEvent(db, args, ctx) {
  const { config } = ctx;
  const clock = createClock(config);
  const t = String(args.id).replace(/^[\[\] ]+|[\[\] ]+$/g, '').toLowerCase();
  if (!/^t[0-9a-f]{6,11}$/.test(t)) throw new UsageError('工具记录 ID 形如 t 加 6–11 位十六进制。');
  const rows = db.prepare('SELECT e.*, f.file FROM events e JOIN evfiles f ON f.fid=e.fid WHERE e.id>=? AND e.id<? LIMIT 2').all(t, t + 'g');
  if (rows.length > 1) throw new UsageError('工具记录 ID 前缀不唯一，请多给几位。');
  if (!rows.length) throw new UsageError('工具记录不存在或已重建，请重新检索。');
  const ev = rows[0];
  const home = ctx.home || layoutHome();
  const dir = join(layout(home).archive, ev.agent);
  const manifest = loadManifest(dir);
  const entry = Object.values(manifest.files).find(e => versionsOf(e).includes(ev.file));
  const owner = entry?.of ? manifest.files[entry.of] : entry;
  const kind = entry ? kindOf(byFolder(ev.agent, config), owner?.virtual ? owner : entry) : 'claude';
  const about = resolveSessions(db, ev.session, ev.agent)[0];
  const privNote = isPrivate(ev.agent, ev.session, config.privateSessions) ? `｜${PRIVATE_HINT}` : '';
  const head = args.budget < 500 ? `${ev.agent} ${sessionLabeler(db)(ev.agent, ev.session)}${privNote}` // 分到的预算很小时只留会话
    : `archive/${ev.agent}/${ev.file} L${ev.line}｜${ev.agent} ${sessionLabeler(db)(ev.agent, ev.session)}「${about?.title || ''}」${privNote}`;
  const lines = readArchived(dir, ev.file, entry).toString('utf8').split('\n');
  // 目标附近的记录（同类别全收）。
  const items = [];
  let target = null;
  for (let i = Math.max(0, ev.line - 1 - 60); i < Math.min(lines.length, ev.line + 60); i++) {
    const e = parseJson(lines[i]);
    if (e === undefined) continue;
    let k = 0;
    for (const [label, value, tool] of rawItems(kind, e)) {
      const index = k++;
      if (!indexed(label) && !['用户', '助手'].includes(label)) continue;
      if (!String(value).trim()) continue;
      const id = indexed(label) ? eventId(ev.agent, ev.file, i + 1, index) : null;
      const item = { id, line: i + 1, ms: rawMs(e), label, tool, text: String(value).replaceAll('\\n', '\n').trim() };
      if (id === ev.id) target = items.length;
      items.push(item);
    }
  }
  if (target === null) return `${head}\n（归档里找不到这一条：归档可能已改写，请重新检索。）`;
  const say = label => label === '用户' ? config.userLabel : label;
  const when = item => item.ms ? clock.stamp(item.ms) : '';
  // 所属对话：这一步之前最近的一条日志发言。
  function ownerLine() {
    if (!ev.ms) return '';
    const at = clock.order(clock.day(ev.ms), clock.hm(ev.ms)); // 日志按日界归日，凌晨的发言记在前一天
    let chunk = null;
    for (const c of db.prepare('SELECT * FROM chunks WHERE agent=? AND session=? AND part=0 ORDER BY day, turn').all(ev.agent, ev.session)) {
      if (clock.order(c.day, c.clock) <= at) chunk = c; else break;
    }
    return chunk ? `所属对话：[${chunk.id.slice(0, 10)}] ${clock.at(chunk.day, chunk.clock)} ${speaker(chunk.role)}：${clip(plain(chunk.body), 120)}` : '';
  }
  const main = items[target];
  const title = `▶ [${ev.id}] L${main.line} ${when(main)} ${main.label}${main.tool ? ' ' + main.tool : ''}`;
  const near = item => `  ${item.id ? `[${item.id}] ` : ''}L${item.line} ${when(item)} ${say(item.label)}${item.tool ? ' ' + item.tool : ''}：${clip(item.text, 160)}`;
  const span_ = Math.min(Math.max(args.context ?? 1, 0), 5) * 2;
  const before = items.slice(Math.max(0, target - span_), target).map(near), after = items.slice(target + 1, target + 1 + span_).map(near);
  const owner_ = span_ ? ownerLine() : '';
  // 目标全文优先，最多让出两成给前后文；超长的留头尾，报错常在末尾。
  const extras = [...before, ...after, owner_].reduce((n, l) => n + l.length + 1, 0);
  const room = Math.max(80, args.budget - head.length - title.length - 3 - Math.min(extras, Math.floor(args.budget / 5)));
  const body = headTail(visible(main.text), room);
  let left = args.budget - head.length - title.length - body.length - 3;
  const fit = line => { if (!line || line.length + 5 > left) return false; left -= line.length + 5; return true; };
  // 离目标近的先放。
  const keep = new Set([...before].reverse().flatMap((l, i) => [l, after[i]]).concat(after.slice(before.length)).filter(fit));
  const pre = before.filter(l => keep.has(l)), post = after.filter(l => keep.has(l));
  return [head, ...(pre.length ? ['前：', ...pre] : []), title, body, ...(post.length ? ['后：', ...post] : []), ...(fit(owner_) ? [owner_] : [])].join('\n');

}
