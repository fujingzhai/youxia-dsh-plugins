// MiniMax Code（mcode）：~/.minimax/v2/sessions/<YYYY>/<MM>/<DD>/<时间戳-会话>/messages.jsonl（旁有 manifest.json），
// 可选只读查询 ~/.minimax/v2/sqlite/runtime-state.sqlite（local_runtime_sessions 表）补标题、工作目录并跳过子代理与隐藏会话。
// 技能默认扫描 ~/.minimax/skills，以及外部共享目录 ~/.agents/skills、~/.claude/skills、~/.codex/skills。
import { basename, dirname, join } from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { home, expand, entries, isDir, isFile } from '../files.js';
import { jsonLines, parseJson, sortPaths, strip, isObject } from '../py.js';
import { tidy } from '../markdown.js';
import { renderDays, tmpPrefix, dotTmp, excluded, str } from './common.js';
import { toMs } from '../clock.js';

const INJECT = ['<system-reminder', '<command-', '<local-command-', '<user-memory', 'Base directory for this skill:'];
const machinery = text => !text || INJECT.some(p => text.startsWith(p)) || text.startsWith('[Request interrupted');

export function locate(env = process.env) {
  const envDir = env.MINIMAX_DATA_DIR?.trim() || env.MAVIS_DATA_DIR?.trim();
  const base = envDir ? expand(envDir) : join(home(), '.minimax');
  const agents = env.AGENTS_HOME?.trim() ? expand(env.AGENTS_HOME.trim()) : join(home(), '.agents');
  const sessions = join(base, 'v2/sessions');
  const runtimeDb = join(base, 'v2/sqlite/runtime-state.sqlite');
  return {
    base,
    sessions,
    runtimeDb,
    roots: [sessions],
    marks: [base],
    skills: [join(base, 'skills'), join(agents, 'skills'), join(home(), '.claude/skills'), join(home(), '.codex/skills')],
  };
}

/** 扫描 v2/sessions 下的活跃会话文件 messages.jsonl，跳过 snapshots / reports 等历史快照目录。 */
export function files(paths) {
  const root = paths.sessions || paths.roots?.[0];
  if (!root || !isDir(root)) return [];
  const out = [];
  const scan = (dir, depth) => {
    for (const d of entries(dir)) {
      if (d.name.startsWith('.')) continue;
      const p = join(dir, d.name);
      if (d.name === 'messages.jsonl' && isFile(p)) out.push(p);
      else if (depth > 0 && isDir(p) && d.name !== 'snapshots' && d.name !== 'reports') scan(p, depth - 1);
    }
  };
  scan(root, 4);
  return sortPaths(out);
}

/** 从文件夹名 <hh-mm-ss-ms>-session_<base64> 解码会话 ID；解不开时沿用目录名。 */
function decodeFolderSid(name) {
  const idx = name.indexOf('-session_');
  if (idx === -1) return name;
  const enc = name.slice(idx + 9);
  if (!enc) return name;
  try {
    const raw = Buffer.from(enc.replaceAll('-', '+').replaceAll('_', '/'), 'base64').toString('utf8');
    if (raw && /^[\x21-\x7e]+$/.test(raw)) return raw;
  } catch { /* 回退 */ }
  return enc;
}

function readManifest(dir) {
  try {
    const d = parseJson(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    return isObject(d) ? d : {};
  } catch { return {}; }
}

function contentText(content, role) {
  if (typeof content === 'string') {
    const t = strip(content);
    return t && !(role === 'user' && machinery(t)) ? t : '';
  }
  if (!Array.isArray(content)) return '';
  const pieces = [];
  for (const b of content) {
    if (!isObject(b)) continue;
    if (b.type === 'text') {
      const t = strip(str(b.text));
      if (t && !(role === 'user' && machinery(t))) pieces.push(t);
    } else if (b.type === 'image') pieces.push('[🖼️ 图片]');
  }
  return pieces.join('\n\n');
}

export function parse(path) {
  const dir = dirname(path);
  const manifest = readManifest(dir);
  const sid = typeof manifest.sessionId === 'string' && manifest.sessionId ? manifest.sessionId : decodeFolderSid(basename(dir));
  let mtime = null;
  try { mtime = statSync(path).mtimeMs; } catch { /* 无 */ }
  const fallbackMs = toMs(manifest.createdAtMs) ?? mtime ?? 0;
  const turns = [];
  for (const line of jsonLines(readFileSync(path, 'utf8'))) {
    if (!strip(line)) continue;
    const e = parseJson(line);
    if (!isObject(e)) continue;
    const msg = isObject(e.message) ? e.message : e;
    const role = msg.role;
    if (role !== 'user' && role !== 'assistant') continue;
    const text = contentText(msg.content, role);
    if (!text) continue;
    const ms = toMs(msg.timestamp) ?? toMs(e.timestamp) ?? fallbackMs;
    if (ms) turns.push([ms, role, text]);
  }
  return { sid, folder: basename(dir), turns };
}

function loadSessionMeta(dbPath) {
  const meta = new Map();
  if (!dbPath || !isFile(dbPath)) return meta;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const cols = new Set(db.prepare('PRAGMA table_info(local_runtime_sessions)').all().map(c => c.name));
    if (!cols.has('session_id')) return meta;
    const sel = ['session_id',
      cols.has('title') ? 'title' : "'' AS title",
      cols.has('workspace_dir') ? 'workspace_dir' : "'' AS workspace_dir",
      cols.has('project_workspace_dir') ? 'project_workspace_dir' : "'' AS project_workspace_dir",
      cols.has('parent_session_id') ? 'parent_session_id' : 'NULL AS parent_session_id',
      cols.has('visibility') ? 'visibility' : "'visible' AS visibility",
      cols.has('session_kind') ? 'session_kind' : "'conversation' AS session_kind",
    ].join(', ');
    for (const r of db.prepare(`SELECT ${sel} FROM local_runtime_sessions`).all()) meta.set(r.session_id, r);
  } catch { /* 元数据库不可用时降级：只靠 manifest + messages.jsonl 照常整理 */ }
  finally { try { db?.close(); } catch { /* 忽略 */ } }
  return meta;
}

export function build(entries, options = {}, paths = {}) {
  const metaMap = loadSessionMeta(paths.runtimeDb);
  const all = [], titles = {};
  for (const { data } of entries) {
    if (!data.turns.length) continue;
    const meta = metaMap.get(data.sid);
    if (meta) {
      if (meta.parent_session_id || meta.visibility === 'hidden' || meta.session_kind === 'peek') continue;
      const cwd = meta.project_workspace_dir || meta.workspace_dir || '';
      if (tmpPrefix(cwd) || dotTmp(cwd) || excluded(cwd, options.excludeCwds)) continue;
      const title = tidy(meta.title);
      if (title) titles[data.sid] = title;
    }
    for (const [ms, role, text] of data.turns) all.push([ms, role, text, data.sid]);
  }
  return { turns: all, titles, count: all.length };
}

export function render(all, clock, userLabel, name = 'MiniMax Code') {
  return renderDays(all, clock, { user: `🧑 ${userLabel}`, assistant: `🤖 ${name}` });
}

export function rawFiles(paths, key) {
  return files(paths).filter(p => {
    const dir = dirname(p);
    const folder = basename(dir);
    if (folder.startsWith(key) || decodeFolderSid(folder).startsWith(key)) return true;
    const manifest = readManifest(dir);
    return typeof manifest.sessionId === 'string' && manifest.sessionId.startsWith(key);
  });
}

/** 附属文件：会话目录里的 manifest.json（会话 ID、标题）。 */
export const companions = path => [join(dirname(path), 'manifest.json')].filter(isFile);

export default { id: 'minimax', folder: 'MiniMax', name: 'MiniMax Code', version: 1, locate, files, parse, build, render, rawFiles, companions };
