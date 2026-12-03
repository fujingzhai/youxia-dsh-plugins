// WorkBuddy（腾讯，内核是 CodeBuddy Code）：国内版 ~/.workbuddy/projects/<项目>/<会话>.jsonl，
// 国际版（WorkBuddy AI）~/.workbuddy-ai/projects/<项目>/<会话>.jsonl；旁有 <会话>.meta.json 记旧迁移会话的 cwd。
// 行格式为 OpenAI Agents SDK 的 message／reasoning／function_call／function_call_result 条目，及 custom-title／ai-title 标题。
// 同格式的 CodeBuddy Code（~/.codebuddy/projects）可经「自动查找」或手动添加收录。
import { basename, join } from 'node:path';
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { home, expand, filesTwoDeep, isDir, isFile } from '../files.js';
import { jsonLines, parseJson, sortPaths, strip, isObject } from '../py.js';
import { tidy } from '../markdown.js';
import { renderDays, excluded, str } from './common.js';
import { toMs } from '../clock.js';

const INJECT = ['<system-reminder', '<turn_aborted>', '<command-', '<local-command-', 'Caveat:', '<user-memory', 'Base directory for this skill:'];
const USER_QUERY = /<user_query>([\s\S]*?)<\/user_query>/g;
const SCENE = /^@[\w-]+:\S*$/;
const machinery = text => !text || INJECT.some(p => text.startsWith(p)) || text.startsWith('[Request interrupted');

const real = path => { try { return realpathSync(path); } catch { return path; } };

function uniqueDirs(list) {
  const out = [], seen = new Set();
  for (const dir of list) {
    if (!dir) continue;
    const key = real(dir);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(dir);
  }
  return out;
}

export function locate(env = process.env) {
  const cnEnv = env.WORKBUDDY_CONFIG_DIR?.trim() || env.WORKBUDDY_HOME?.trim();
  const intlEnv = env.WORKBUDDY_INTERNATIONAL_CONFIG_DIR?.trim();
  const cnBase = cnEnv ? expand(cnEnv) : join(home(), '.workbuddy');
  const intlBase = intlEnv ? expand(intlEnv) : join(home(), '.workbuddy-ai');
  const bases = uniqueDirs([cnBase, intlBase]);
  const active = bases.filter(isDir);
  const shown = active.length ? active : [cnBase];
  return {
    base: cnBase,
    projects: join(cnBase, 'projects'),
    roots: bases.map(b => join(b, 'projects')),
    marks: bases,
    skills: shown.map(b => join(b, 'skills')),
  };
}

export function files(paths) {
  const roots = uniqueDirs(paths.roots?.length ? paths.roots : paths.projects ? [paths.projects] : []);
  const out = [];
  for (const root of roots) out.push(...filesTwoDeep(root, name => name.endsWith('.jsonl')));
  return sortPaths(out);
}

/** 条目自身或 providerData 带的时刻；毫秒数或 ISO 都行。 */
function stamp(e) {
  for (const v of [e.timestamp, e.createdAt, e.created_at, e.providerData?.timestamp]) {
    const ms = toMs(v);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

const skipped = p => !!(p && (p.isMeta || p.skipRun || p.isCompactInternal || p.isCompacted || p.isSummary || typeof p.compactType === 'string' || p.teammateMessage));

/**
 * 清洗单段文本：WorkBuddy 常把 <system-reminder> 上下文和 <user_query> 原话写进同一个用户块，
 * 不能因开头是 <system-reminder> 就整块丢弃，优先抽出 <user_query> 里的用户原话。
 */
function cleanText(raw, role) {
  const t = strip(raw);
  if (!t) return '';
  if (role === 'user') {
    const queries = [];
    for (const m of t.matchAll(USER_QUERY)) {
      const q = strip(m[1]);
      if (q) queries.push(q);
    }
    if (queries.length) return queries.join('\n\n');
    if (SCENE.test(t) || machinery(t)) return '';
    return t;
  }
  return machinery(t) ? '' : t;
}

function text(content, role) {
  if (typeof content === 'string') return cleanText(content, role);
  if (!Array.isArray(content)) return '';
  const pieces = [];
  for (const b of content) {
    if (!isObject(b)) continue;
    if (['input_text', 'output_text', 'text'].includes(b.type)) {
      const t = cleanText(str(b.text), role);
      if (t) pieces.push(t);
    } else if (['input_image', 'image'].includes(b.type)) pieces.push(role === 'user' ? '[🖼️ 图片]' : '[🖼️ 已生成图片]');
    else if (['input_file', 'file', 'document'].includes(b.type)) {
      const n = b.filename || b.name || '';
      pieces.push(n ? `[📎 附件: ${n}]` : '[📎 附件]');
    }
  }
  return pieces.join('\n\n');
}

function metaCwd(path) {
  try {
    const meta = parseJson(readFileSync(path.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
    return isObject(meta) && typeof meta.cwd === 'string' ? meta.cwd : '';
  } catch { return ''; }
}

export function parse(path) {
  const pending = [], stamps = [], turns = [];
  let custom = null, ai = null, cwd = '', index = 0;
  for (const line of jsonLines(readFileSync(path, 'utf8'))) {
    if (!strip(line)) continue;
    const raw = parseJson(line);
    if (!isObject(raw)) continue;
    const e = isObject(raw.payload) && !raw.role && !raw.content ? raw.payload : raw;
    index++;
    if (!cwd && typeof e.cwd === 'string') cwd = e.cwd;
    const ms = stamp(e) ?? stamp(raw);
    if (ms) stamps.push([index, ms]);
    if (e.type === 'custom-title' && e.customTitle) custom = e.customTitle;
    if (e.type === 'ai-title' && e.aiTitle) ai = e.aiTitle;
    if (e.type !== 'message' || !['user', 'assistant'].includes(e.role) || skipped(e.providerData)) continue;
    const t = text(e.content, e.role);
    if (t) pending.push([ms, e.role, t, index]);
  }
  if (!cwd) cwd = metaCwd(path);
  // 没带时刻的条目：取其后最近一条（任何类型）的时刻；后面没有就取前面最近的；都没有用文件修改时间。
  let mtime = null;
  try { mtime = statSync(path).mtimeMs; } catch { /* 无 */ }
  for (const p of pending) {
    if (p[0]) continue;
    const after = stamps.find(([i]) => i > p[3]);
    const before = [...stamps].reverse().find(([i]) => i < p[3]);
    p[0] = after?.[1] ?? before?.[1] ?? mtime;
  }
  for (const [ms, role, t] of pending) if (ms) turns.push([new Date(ms).toISOString(), role, t]);
  return { sid: basename(path, '.jsonl').slice(0, 8), cwd, turns, custom, ai };
}

export function build(entries, options = {}) {
  const all = [], titles = {};
  for (const { data } of entries) {
    if (excluded(data.cwd, options.excludeCwds)) continue;
    if (!data.turns.length) continue;
    const title = tidy(data.custom) || tidy(data.ai);
    if (title) titles[data.sid] = title;
    for (const [ts, role, t] of data.turns) all.push([ts, role, t, data.sid]);
  }
  return { turns: all, titles, count: all.length };
}

export function render(all, clock, userLabel, name = 'WorkBuddy') {
  return renderDays(all, clock, { user: `🧑 ${userLabel}`, assistant: `🤖 ${name}` });
}

export function rawFiles(paths, key) {
  return files(paths).filter(p => basename(p, '.jsonl').startsWith(key));
}

/** 附属文件：同名的 .meta.json（工作目录等）。 */
export const companions = path => [path.replace(/\.jsonl$/, '.meta.json')].filter(p => p !== path && isFile(p));

export default { id: 'workbuddy', folder: 'WorkBuddy', name: 'WorkBuddy', version: 2, locate, files, parse, build, render, rawFiles, companions };
