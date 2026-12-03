// ZCode（智谱）：会话存在 SQLite 库 ~/.zcode/cli/db/db.sqlite（session／message／part 三表），只读打开。
// 与 OpenCode 表结构同源，但按 sequence 保序，并按 semantics.origin / synthetic 过滤运行时注入的系统提醒与子代理会话。
import { join } from 'node:path';
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { home, expand, isFile } from '../files.js';
import { parseJson, strip, isObject } from '../py.js';
import { demote, tidy } from '../markdown.js';
import { tmpPrefix, dotTmp, excluded, str, exportDbSessions } from './common.js';

const CHILD_TASKS = new Set(['subagent_child', 'workflow_child', 'nested_workflow_child']);
const THINK = /<think\b[^>]*>[\s\S]*?<\/think>\s*/g;

export function locate(env = process.env) {
  const base = env.ZCODE_HOME?.trim() ? expand(env.ZCODE_HOME.trim()) : join(home(), '.zcode');
  const agents = env.AGENTS_HOME?.trim() ? expand(env.AGENTS_HOME.trim()) : join(home(), '.agents');
  const dbDir = join(base, 'cli/db');
  return {
    base,
    db: join(dbDir, 'db.sqlite'),
    roots: [dbDir],
    marks: [base],
    skills: [join(base, 'skills'), join(agents, 'skills')],
  };
}

export function files(paths) {
  const candidates = [paths.db, paths.sessions && join(paths.sessions, 'db.sqlite'), join(paths.base || '', 'cli/db/db.sqlite')].filter(Boolean);
  for (const db of candidates) if (isFile(db)) return [db];
  return [];
}

/** WAL 模式下新写入可能在 -wal 里，签名把主库和 -wal 一起算上。 */
export function signature(path) {
  const parts = [];
  for (const p of [path, `${path}-wal`]) {
    try { const s = statSync(p, { bigint: true }); parts.push(`${s.mtimeNs}:${s.size}`); }
    catch { parts.push('-'); }
  }
  return parts.join('|');
}

function tableCols(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
}

function isRealUserMessage(m) {
  if (m.synthetic === true || m.visibility === 'model-only') return false;
  if (isObject(m.semantics)) {
    if (m.semantics.origin && m.semantics.origin !== 'real_user') return false;
    if (m.semantics.transcriptVisibility === 'hidden') return false;
  }
  if (isObject(m.anchor) && m.anchor.origin && m.anchor.origin !== 'realUser') return false;
  return true;
}

function isAssistantOutput(m) {
  if (m.summary === true) return false;
  if (isObject(m.semantics) && m.semantics.kind === 'compact_summary') return false;
  return true;
}

export function parse(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const sCols = tableCols(db, 'session');
    const mCols = tableCols(db, 'message');
    const pCols = tableCols(db, 'part');
    const hasTaskType = sCols.has('task_type');
    const sQuery = `SELECT id, directory, title,
      ${sCols.has('parent_id') ? 'parent_id' : 'NULL AS parent_id'},
      ${sCols.has('title_source') ? 'title_source' : "'' AS title_source"},
      ${hasTaskType ? 'task_type' : "'' AS task_type"},
      ${sCols.has('time_deleted') ? 'time_deleted' : 'NULL AS time_deleted'}
      FROM session`;
    const sessions = new Map();
    for (const r of db.prepare(sQuery).all()) {
      if (r.time_deleted != null) continue;
      if (hasTaskType && CHILD_TASKS.has(r.task_type)) continue;
      if (!hasTaskType && r.parent_id) continue;
      const title = r.title_source === 'default' ? '' : (r.title || '');
      sessions.set(r.id, { title, directory: r.directory || '' });
    }
    const mOrder = mCols.has('sequence') ? 'COALESCE(m.sequence, m.time_created), m.time_created' : 'm.time_created';
    const pOrder = pCols.has('sequence') ? 'COALESCE(p.sequence, p.time_created), p.time_created' : 'p.time_created';
    const rows = db.prepare(`SELECT m.id AS mid, m.session_id AS sid, m.time_created AS ms, m.data AS mdata, p.data AS pdata
      FROM part p JOIN message m ON p.message_id = m.id
      ORDER BY m.session_id, ${mOrder}, ${pOrder}`).all();

    const per = new Map();
    let cur = null, pieces = [];
    const flush = () => {
      if (cur && pieces.length) {
        if (!per.has(cur.sid)) per.set(cur.sid, []);
        per.get(cur.sid).push([cur.ms, cur.role, pieces.join('\n\n')]);
      }
      pieces = [];
    };

    const msgCache = new Map();
    for (const r of rows) {
      if (!sessions.has(r.sid)) continue;
      let m = msgCache.get(r.mid);
      if (m === undefined) {
        const parsed = parseJson(r.mdata);
        if (!isObject(parsed) || !['user', 'assistant'].includes(parsed.role)) m = null;
        else if (parsed.role === 'user' && !isRealUserMessage(parsed)) m = null;
        else if (parsed.role === 'assistant' && !isAssistantOutput(parsed)) m = null;
        else m = { role: parsed.role };
        msgCache.set(r.mid, m);
      }
      if (!m) continue;
      if (!cur || cur.mid !== r.mid) {
        flush();
        cur = { mid: r.mid, sid: r.sid, ms: Number(r.ms), role: m.role };
      }
      const d = parseJson(r.pdata);
      if (!isObject(d)) continue;
      if (d.type === 'text') {
        if (d.synthetic === true || d.ignored === true) continue;
        let t = strip(str(d.text));
        if (m.role === 'assistant') t = strip(t.replace(THINK, ''));
        if (t) pieces.push(t);
      } else if (d.type === 'file') {
        const name = d.filename || '';
        const isImg = typeof d.mime === 'string' && d.mime.startsWith('image/');
        pieces.push(isImg ? (name ? `[🖼️ 图片: ${name}]` : '[🖼️ 图片]') : (name ? `[📎 附件: ${name}]` : '[📎 附件]'));
      }
    }
    flush();

    const out = [];
    for (const [sid, turns] of per) {
      if (!turns.some(t => t[1] === 'user')) continue;
      const info = sessions.get(sid);
      out.push({ sid, title: info.title, directory: info.directory, turns });
    }
    return { sessions: out };
  } finally { db.close(); }
}

export function build(entries, options = {}) {
  const all = [], titles = {};
  for (const { data } of entries) for (const s of data.sessions) {
    if (tmpPrefix(s.directory) || dotTmp(s.directory) || excluded(s.directory, options.excludeCwds)) continue;
    const title = /^New session\b/.test(strip(s.title)) ? '' : tidy(s.title);
    if (title) titles[s.sid] = title;
    for (const [ms, role, text] of s.turns) all.push([ms, role, text, s.sid]);
  }
  return { turns: all, titles, count: all.length };
}

function merge(turns) {
  const out = [];
  for (const [ts, role, text] of turns) {
    const last = out[out.length - 1];
    if (last && last[1] === role) last[2] += '\n\n' + text;
    else out.push([ts, role, text]);
  }
  return out;
}

export function render(all, clock, userLabel, name = 'ZCode') {
  const days = new Map();
  for (const [ms, role, text, key] of all) {
    const day = clock.day(ms);
    if (!days.has(day)) days.set(day, new Map());
    const sessions = days.get(day);
    if (!sessions.has(key)) sessions.set(key, []);
    sessions.get(key).push([ms, role, text]);
  }
  const bodies = new Map();
  for (const [day, sessions] of days) {
    const out = [];
    for (const [key, turns] of [...sessions].sort((a, b) => a[1][0][0] - b[1][0][0])) {
      out.push(`# ${key}\n`);
      for (const [ms, role, text] of merge(turns)) {
        out.push(`## ${clock.hm(ms)}  ${role === 'user' ? `🧑 ${userLabel}` : `🤖 ${name}`}\n`);
        out.push(demote(text) + '\n');
      }
    }
    bodies.set(day, out.join('\n'));
  }
  return bodies;
}

// 原始记录在 SQLite 里，不是逐行的 JSONL；raw 暂不支持 ZCode。
export const rawFiles = () => [];

export const exportSessions = exportDbSessions;

export default { id: 'zcode', folder: 'ZCode', name: 'ZCode', raw: false, version: 1, locate, files, signature, parse, build, render, rawFiles, exportSessions };
