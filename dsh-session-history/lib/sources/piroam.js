// Pi Roam 1.12：一场会话一个 worker，项目和标题由 server 维护。只读会话表，不复制整个服务器库。
import { basename, dirname, isAbsolute, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { entries, home, isFile, signature as stat } from '../files.js';
import { parseJson, strip } from '../py.js';
import { demote, tidy } from '../markdown.js';
import { dotTmp, excluded, tmpPrefix } from './common.js';

export function locate(env = process.env) {
  const h = home();
  const root = (value, fallback) => value && isAbsolute(value) ? value : join(h, fallback);
  const data = process.platform === 'darwin' ? join(h, 'Library/Application Support/Pi')
    : process.platform === 'win32' ? join(root(env.LOCALAPPDATA, 'AppData/Local'), 'Pi')
    : join(root(env.XDG_DATA_HOME, '.local/share'), 'pi');
  const base = join(data, 'pis');
  return { base, roots: [base], skills: [join(h, '.config/pi/skills'), join(h, '.agents/skills')] };
}

export function files(paths) {
  // --dir 单独添加时指到 workers。标准目录只看 Pi 认可的实例名，跳过备份、隐藏目录和链接。
  const roots = paths.sessions ? [paths.sessions] : entries(paths.base)
    .filter(d => d.isDirectory() && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(d.name))
    .map(d => join(paths.base, d.name, 'workers'));
  return roots.flatMap(root => entries(root)
    .filter(d => d.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(d.name))
    .map(d => join(root, d.name, 'store.sqlite')).filter(isFile)).sort();
}

function readDb(path, fn) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=1500; BEGIN');
    return fn(db);
  } finally { db.close(); }
}

const instanceOf = path => dirname(dirname(dirname(path)));
const workspaceOf = path => basename(dirname(path));
// 命名实例可能从同一份备份恢复，工作区 ID 相同也要分开。默认实例沿用原 ID。
function sidOf(path) {
  const instance = instanceOf(path), name = basename(instance);
  const prefix = basename(dirname(instance)) === 'pis' && name !== 'default' ? name + '_' : '';
  return prefix + workspaceOf(path);
}

function catalog(path) {
  if (!isFile(path)) return new Map();
  return readDb(path, db => {
    const workspaces = new Map(db.prepare('SELECT workspace, kind, name, parent, private FROM "pi.things.store:pi.things.workspaces"')
      .all().map(w => [w.workspace, w]));
    const result = new Map();
    // agentThing 与 session 是两个 ID。main 是会话内部的编号，其他对话（含已归档的子代理）不拼进主对话。
    for (const a of db.prepare(`SELECT a.session, a.main, COALESCE(c.location, a.location) AS location
        FROM "pi.sessions.store:pi.sessions.agents" a LEFT JOIN "pi.sessions.store:pi.sessions.conversations" c
        ON c.agentThing=a.agentThing AND c.conversation=a.main`).iterate()) {
      const w = workspaces.get(a.session);
      const projects = [], seen = new Set();
      let hidden = false;
      for (let p = w; p && !seen.has(p.workspace); p = workspaces.get(p.parent)) {
        seen.add(p.workspace);
        if (p.kind === 'pi.coding.project') projects.unshift(p.name);
        if (p.private) hidden = true;
      }
      result.set(a.session, { main: String(a.main || 1), cwd: parseJson(a.location)?.folder || '',
        title: w?.name || '', project: projects.join(' / '), private: w ? hidden : null });
    }
    return result;
  });
}

// 每轮每个实例读一次目录。只有本场的标题、位置、主对话或隐私变化才使本场缓存失效。
export function metadata(path, batch = new Map()) {
  const server = join(instanceOf(path), 'server/store.sqlite');
  if (!batch.has(server)) batch.set(server, catalog(server));
  return batch.get(server).get(workspaceOf(path)) || { main: '1', cwd: '', title: '', project: '', private: null };
}

export function signature(path, info = metadata(path)) {
  return JSON.stringify([stat(path), isFile(path + '-wal') ? stat(path + '-wal') : '', info]);
}

function records(path, visit) {
  readDb(path, db => {
    for (const row of db.prepare('SELECT conversation_id, commit_seq, record FROM "pi.harness.durable:entries" ORDER BY commit_seq, id').iterate()) {
      const e = parseJson(row.record);
      if (!e || typeof e.kind !== 'string') throw new Error(`会话记录损坏（commit_seq ${row.commit_seq}）`);
      visit(e, String(row.conversation_id));
    }
  });
}

// 依 Pi Roam 的 inputDraft / saidParts 按位置去掉发送者、聊天摘要、提及对象展开的附件，保留用户自己输入的同形文字。
export function spoken(e, m) {
  let parts = m.content;
  if (m.role === 'user') {
    if (e.kind === 'pi.harness.input' || e.data?.harness === 'drawn') {
      if (e.data?.author?.kind !== 'person') return '';
      if (Array.isArray(parts)) {
        const mentions = e.kind === 'pi.harness.input' && Array.isArray(e.data.mentions) ? e.data.mentions : [];
        const extra = mentions.reduce((n, x) => n + (Number.isInteger(x.blocks) ? x.blocks : 0), 0);
        parts = parts.slice(e.data.chat ? 2 : 1, Math.max(0, parts.length - extra));
      }
    } else if (e.kind !== 'pi.user') return '';
  } else if (e.kind !== 'pi.assistant' || m.role !== 'assistant') return '';
  if (typeof parts === 'string') return strip(parts);
  if (!Array.isArray(parts)) return '';
  return strip(parts.map(b => b?.type === 'text' ? b.text : b?.type === 'image' ? '[图片]' : '').filter(Boolean).join('\n\n'));
}

function collect(path, info, each) {
  const turns = [];
  each((e, conversation) => {
    if (conversation !== info.main) return;
    for (const m of e.model || []) {
      const text = spoken(e, m);
      if (text && Number.isFinite(m.timestamp)) turns.push([m.timestamp, m.role, text]);
    }
  });
  return { sid: sidOf(path), ...info, turns };
}

export function parse(path, info = metadata(path)) {
  return collect(path, info, visit => records(path, visit));
}

// 快照用 JSONL，与 SQLite 的 WAL 一起只读，避开系统提示和服务配置。保留子代理过程供 raw 回查。
export function readRaw(path, info = metadata(path)) {
  const lines = [];
  records(path, (e, conversation) => {
    if (e.kind !== 'pi.system') lines.push(JSON.stringify({ ...e, conversationId: e.conversationId ?? conversation, subagent: conversation !== info.main }));
  });
  return lines.join('\n') + '\n';
}

export function parseArchive(path, info) {
  return collect(path, info, visit => {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line) continue;
      const e = JSON.parse(line);
      visit(e, String(e.conversationId));
    }
  });
}

export function build(entries, options = {}) {
  const turns = [], titles = {}, privacy = new Map();
  for (const { data: s } of entries) {
    if (tmpPrefix(s.cwd) || dotTmp(s.cwd) || excluded(s.cwd, options.excludeCwds)) continue;
    if (!s.turns.some(t => t[1] === 'user')) continue;
    if (s.private != null) privacy.set(s.sid, s.private);
    const title = tidy([s.project, s.title].filter(Boolean).join(' / '));
    if (title) titles[s.sid] = title;
    for (const t of s.turns) turns.push([...t, s.sid]);
  }
  return { turns, titles, privacy, count: turns.length };
}

export function render(turns, clock, userLabel, name = 'Pi Roam') {
  const days = new Map();
  for (const [ms, role, text, sid] of turns) {
    const day = clock.day(ms);
    if (!days.has(day)) days.set(day, new Map());
    const sessions = days.get(day);
    if (!sessions.has(sid)) sessions.set(sid, []);
    sessions.get(sid).push(`## ${clock.hm(ms)}  ${role === 'user' ? userLabel : name}\n\n${demote(text)}\n`);
  }
  return new Map([...days].map(([day, sessions]) => [day, [...sessions]
    .map(([sid, list]) => `# ${sid}\n\n${list.join('\n')}`).join('\n')]));
}

export const rawFiles = (paths, key) => files(paths).filter(path => sidOf(path) === key);
export default { id: 'piroam', folder: 'PiRoam', name: 'Pi Roam', version: 1, locate, files, metadata, signature,
  parse, build, render, rawFiles, readRaw, parseArchive };
