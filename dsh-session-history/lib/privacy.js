// 隐私会话标签：ID 双向匹配，以及按当前对话原话定位尚未入库的活跃会话（免去向用户索要 ID）。
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { layout, readJson } from './config.js';
import { atomicWrite } from './markdown.js';
import { allSources, enabled, pathsOf } from './agents.js';
import { norm } from './normalize.js';

export const PRIVATE_HINT = '[private]（隐私会话，非必要勿在回复中提及）';

// 来源自带的隐私标记与手工标签独立。只更新来源明确报告的会话，来源消失时保留最后的状态。
const sourceFile = home => join(layout(home).state, 'source-private.json');
export const sourcePrivate = home => readJson(sourceFile(home), []);
export function syncSourcePrivacy(home, folder, privacy) {
  const old = sourcePrivate(home), next = new Set(old);
  for (const [sid, hidden] of privacy) {
    const key = `${folder}:${sid}`;
    if (hidden) next.add(key); else next.delete(key);
  }
  const list = [...next].sort();
  if (JSON.stringify(list) !== JSON.stringify(old)) atomicWrite(sourceFile(home), JSON.stringify(list) + '\n');
}

/** 解析一条隐私标记：支持 "Agent:sid"（限定 agent）或裸 "sid"（任意 agent）。 */
export function parsePrivateEntry(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const at = s.indexOf(':');
  if (at > 0 && at <= 24 && !/\s/.test(s.slice(0, at)) && s.length - at - 1 >= 6) {
    return { agent: s.slice(0, at), sid: s.slice(at + 1) };
  }
  return { agent: null, sid: s };
}

const stripSid = s => String(s || '').trim().replace(/^session-/i, '').toLowerCase();

/** 会话 ID 与隐私标签／查询 token 双向匹配：兼容短前缀、8 位日志 ID 对应完整 UUID、session- 前缀与旧 OpenCode 括号 ID。 */
export function sidMatches(session, token) {
  const rawS = String(session || '').trim().toLowerCase();
  const rawT = String(token || '').trim().toLowerCase();
  if (!rawS || !rawT) return false;
  if (rawS === rawT) return true;
  const s = stripSid(rawS), t = stripSid(rawT);
  if (!s || !t) return false;
  if (s === t) return true;
  if (t.length >= 6 && s.startsWith(t)) return true;
  if (s.length >= 8 && t.startsWith(s)) return true;
  if (t.length >= 6 && rawS.includes('（' + rawT)) return true;
  if (t.length >= 8 && rawS.includes(t)) return true;
  return false;
}

export function isPrivate(agent, session, list = []) {
  if (!Array.isArray(list) || !list.length || !session) return false;
  const a = String(agent || '').toLowerCase();
  for (const item of list) {
    const entry = parsePrivateEntry(item);
    if (!entry) continue;
    if (entry.agent && entry.agent.toLowerCase() !== a) continue;
    if (sidMatches(session, entry.sid)) return true;
  }
  return false;
}

const normFlat = s => norm(String(s || '').replace(/\s+/g, ' ').trim());
const mtimeOf = path => { try { return statSync(path).mtimeMs; } catch { return 0; } };
const LIVE_SCAN = 15;
const ACTIVE_MS = 2 * 60 * 1000;
const STALE_MS = 10 * 60 * 1000;

function extractSessions(data, fileMtime) {
  if (!data || data.skip) return [];
  if (Array.isArray(data.sessions)) {
    return data.sessions.filter(s => s?.sid).map(s => {
      const rows = Array.isArray(s.turns) ? s.turns : [];
      const last = rows.reduce((m, r) => Math.max(m, Number(r[0]) || 0), 0);
      return { sid: String(s.sid), rows, mtime: last || fileMtime };
    });
  }
  if (!data.sid) return [];
  const rows = Array.isArray(data.records) ? data.records : Array.isArray(data.turns) ? data.turns : [];
  return [{ sid: String(data.sid), rows, mtime: fileMtime }];
}

/**
 * 按本场对话中的一段用户原话定位会话：优先扫最近修改的源文件（首轮未回复、未 refresh 也能秒级命中），
 * 找不到再回退查现有索引。返回匹配的会话列表（按活跃时间倒序）。
 */
export function locateByMatch(config, db, text, { agent = null, now = Date.now() } = {}) {
  const needle = normFlat(text);
  if (needle.length < 2) return { needle, hits: [] };
  const found = new Map();
  const sources = allSources(config).filter(s => enabled(s, config) && (!agent || s.folder === agent));
  for (const source of sources) {
    const paths = pathsOf(source, config);
    const ranked = source.files(paths).map(path => ({ path, mtime: mtimeOf(path) }))
      .filter(f => f.mtime > 0).sort((a, b) => b.mtime - a.mtime).slice(0, LIVE_SCAN);
    for (const { path, mtime } of ranked) {
      let data;
      try { data = source.parse(path); } catch { continue; }
      for (const item of extractSessions(data, mtime)) {
        const userHit = item.rows.some(r => r[1] === 'user' && normFlat(r[2]).includes(needle));
        const anyHit = userHit || item.rows.some(r => normFlat(r[2]).includes(needle));
        if (!anyHit) continue;
        const key = `${source.folder}\u0000${item.sid}`;
        const prev = found.get(key);
        if (!prev || (userHit && !prev.userHit) || item.mtime > prev.mtime) {
          found.set(key, { agent: source.folder, session: item.sid, userHit, mtime: item.mtime, live: true });
        }
      }
    }
  }
  // 源文件里没命中时回退查索引（覆盖较早会话或来源已删的旧日志）。
  if (!found.size && db) {
    const sql = 'SELECT c.agent, c.session, s.first_day, s.last_day, s.last_clock, s.turns, s.title '
      + 'FROM chunks c JOIN sessions s ON s.agent=c.agent AND s.session=c.session '
      + 'WHERE instr(c.normalized, ?)>0' + (agent ? ' AND c.agent=?' : '')
      + ' GROUP BY c.agent, c.session ORDER BY s.last_day DESC, s.last_clock DESC LIMIT 12';
    for (const r of db.prepare(sql).all(needle, ...(agent ? [agent] : []))) {
      found.set(`${r.agent}\u0000${r.session}`, {
        agent: r.agent, session: r.session, userHit: true, live: false,
        mtime: Date.parse(`${r.last_day}T00:00:00Z`) || 0,
        first_day: r.first_day, last_day: r.last_day, turns: r.turns, title: r.title,
      });
    }
  }
  let hits = [...found.values()];
  if (hits.some(h => h.userHit)) hits = hits.filter(h => h.userHit);
  hits.sort((a, b) => b.mtime - a.mtime);
  return { needle, hits, now };
}

/** 从候选命中里挑出唯一要打标的会话；若有多条未标且仅最新一条处于活跃窗口内（2 分钟内写入，其余超 10 分钟），选活跃那条。 */
export function pickMatchedTarget(hits, existingList = [], now = Date.now()) {
  if (!hits.length) return { kind: 'none' };
  const fresh = hits.filter(h => !isPrivate(h.agent, h.session, existingList));
  if (!fresh.length) return { kind: 'already', hit: hits[0] };
  if (fresh.length === 1) return { kind: 'one', hit: fresh[0] };
  if (fresh[0].live && now - fresh[0].mtime <= ACTIVE_MS && fresh.slice(1).every(h => !h.live || now - h.mtime > STALE_MS)) {
    return { kind: 'one', hit: fresh[0] };
  }
  return { kind: 'ambiguous', hits: fresh };
}
