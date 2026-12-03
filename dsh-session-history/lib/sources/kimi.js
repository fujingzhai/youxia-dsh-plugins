// Kimi Code：~/.kimi-code/sessions/<工作区>/<会话>/agents/main/wire.jsonl（旁有 state.json 记标题与 cwd）；
// 同时兼容 Kimi 桌面端 Work（daimon/runtime/kimi-code/home/sessions）与旧版 Python kimi-cli（~/.kimi/sessions/<md5>/<会话>/context.jsonl）。
// 只收主 agent（agents/main/wire.jsonl），子代理（agents/agent-N/wire.jsonl）不混入主会话日志。
import { basename, dirname, isAbsolute, join } from 'node:path';
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { home, expand, entries, isDir, isFile } from '../files.js';
import { jsonLines, parseJson, sortPaths, strip, isObject } from '../py.js';
import { tidy } from '../markdown.js';
import { renderDays, tmpPrefix, dotTmp, excluded, str } from './common.js';

const INJECT = ['<system-reminder', '<command-', '<local-command-', '<user-memory', 'Base directory for this skill:'];
const machinery = text => !text || INJECT.some(p => text.startsWith(p)) || text.startsWith('[Request interrupted');

const real = path => { try { return realpathSync(path); } catch { return path; } };
const toMs = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? (v < 1e12 ? Math.round(v * 1000) : v) : null;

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

function desktopUserData(env = process.env, platform = process.platform) {
  if (platform === 'darwin') return join(home(), 'Library/Application Support/kimi-desktop');
  if (platform === 'win32') return join(env.APPDATA ? expand(env.APPDATA) : join(home(), 'AppData/Roaming'), 'kimi-desktop');
  return join(env.XDG_CONFIG_HOME ? expand(env.XDG_CONFIG_HOME) : join(home(), '.config'), 'kimi-desktop');
}

function workHomes(env = process.env, legacyBase) {
  const shares = [];
  const ud = desktopUserData(env);
  try {
    const cfg = parseJson(readFileSync(join(ud, 'daimon-storage.json'), 'utf8'));
    if (isObject(cfg) && typeof cfg.shareDir === 'string' && isAbsolute(cfg.shareDir)) shares.push(cfg.shareDir);
  } catch { /* 无桌面版配置 */ }
  shares.push(join(ud, 'daimon-share'));
  if (legacyBase) shares.push(legacyBase);
  return uniqueDirs(shares.map(s => join(s, 'daimon/runtime/kimi-code/home')));
}

export function locate(env = process.env, options = {}) {
  const base = env.KIMI_CODE_HOME?.trim() ? expand(env.KIMI_CODE_HOME.trim()) : join(home(), '.kimi-code');
  const legacyBase = env.KIMI_SHARE_DIR?.trim() ? expand(env.KIMI_SHARE_DIR.trim()) : join(home(), '.kimi');
  const agents = env.AGENTS_HOME?.trim() ? expand(env.AGENTS_HOME.trim()) : join(home(), '.agents');
  const desktopHomes = workHomes(env, legacyBase);
  const existingWork = desktopHomes.filter(isDir);
  const roots = uniqueDirs([
    join(base, 'sessions'),
    ...existingWork.map(h => join(h, 'sessions')),
    ...(isDir(join(legacyBase, 'sessions')) ? [join(legacyBase, 'sessions')] : []),
    ...(options.extraRoots || []).map(expand),
  ]);
  const marks = uniqueDirs([base, ...desktopHomes, legacyBase]);
  const skills = uniqueDirs([
    join(base, 'skills'),
    join(agents, 'skills'),
    ...(!isDir(base) && isDir(legacyBase) ? [join(legacyBase, 'skills')] : []),
  ]);
  return { base, sessions: join(base, 'sessions'), roots, marks, skills };
}

/** 扫描 sessions/<workdir>/<sessionId>/：新版取 agents/main/wire.jsonl，旧版回退 context.jsonl。 */
export function files(paths) {
  const roots = uniqueDirs(paths.roots?.length ? paths.roots : paths.sessions ? [paths.sessions] : []);
  const out = [];
  for (const root of roots) {
    if (!isDir(root)) continue;
    for (const ws of entries(root)) {
      if (ws.name.startsWith('.')) continue;
      const wsDir = join(root, ws.name);
      if (!isDir(wsDir)) continue;
      for (const sess of entries(wsDir)) {
        if (sess.name.startsWith('.')) continue;
        const sessDir = join(wsDir, sess.name);
        if (!isDir(sessDir)) continue;
        const wire = join(sessDir, 'agents/main/wire.jsonl');
        const ctx = join(sessDir, 'context.jsonl');
        if (isFile(wire)) out.push(wire);
        else if (isFile(ctx)) out.push(ctx);
      }
    }
  }
  return sortPaths(out);
}

function sessionDirOf(path) {
  return basename(path) === 'wire.jsonl' ? dirname(dirname(dirname(path))) : dirname(path);
}

/** 标题改在 state.json 里，签名把它一并算上。 */
export function signature(path) {
  const state = join(sessionDirOf(path), 'state.json');
  const parts = [];
  for (const p of [path, state]) {
    try { const s = statSync(p, { bigint: true }); parts.push(`${s.mtimeNs}:${s.size}`); }
    catch { parts.push('-'); }
  }
  return parts.join('|');
}

function extractParts(content, role) {
  if (typeof content === 'string') {
    const t = strip(content);
    return t && !(role === 'user' && machinery(t)) ? t : '';
  }
  if (!Array.isArray(content)) return '';
  const pieces = [];
  for (const p of content) {
    if (!isObject(p)) continue;
    if (p.type === 'text') {
      const t = strip(str(p.text));
      if (t && !(role === 'user' && machinery(t))) pieces.push(t);
    } else if (p.type === 'image_url' || p.type === 'image') pieces.push('[🖼️ 图片]');
    else if (p.type === 'audio_url' || p.type === 'audio') pieces.push('[🔊 音频]');
    else if (p.type === 'video_url' || p.type === 'video') pieces.push('[🎬 视频]');
  }
  return pieces.join('\n\n');
}

function readState(sessDir) {
  try {
    const d = parseJson(readFileSync(join(sessDir, 'state.json'), 'utf8'));
    return isObject(d) ? d : {};
  } catch { return {}; }
}

export function parse(path) {
  const sessDir = sessionDirOf(path);
  const sid = basename(sessDir);
  const state = readState(sessDir);
  const title = state.custom_title || (state.titleKind === 'replaceable' ? '' : state.title) || '';
  const cwd = typeof state.cwd === 'string' && state.cwd ? state.cwd : (typeof state.environmentCwd === 'string' ? state.environmentCwd : '');
  let mtime = null;
  try { mtime = statSync(path).mtimeMs; } catch { /* 无 */ }
  const baseMs = toMs(state.createdAt) ?? toMs(state.created_at) ?? mtime ?? 0;
  const turns = [];
  const raw = readFileSync(path, 'utf8');

  if (basename(path) === 'context.jsonl') {
    // 旧版 Python kimi-cli 的 context.jsonl：每行一条 { role, content }。
    let seq = 0;
    for (const line of jsonLines(raw)) {
      if (!strip(line)) continue;
      const e = parseJson(line);
      if (!isObject(e) || !['user', 'assistant'].includes(e.role)) continue;
      const text = extractParts(e.content, e.role);
      if (!text) continue;
      const ms = toMs(e.timestamp) ?? toMs(e.time) ?? (baseMs + seq++);
      if (ms) turns.push([ms, e.role, text]);
    }
    return { sid, cwd, title, turns };
  }

  // 新版 wire.jsonl（protocol 1.4 / 1.5 及导入的 1.0 记录）。
  let lastMs = baseMs;
  let hasV2User = false;
  for (const line of jsonLines(raw)) {
    if (!strip(line)) continue;
    const e = parseJson(line);
    if (!isObject(e)) continue;
    const t = toMs(e.time);
    if (t) lastMs = t;

    if (e.type === 'turn.prompt' || e.type === 'turn.steer') {
      const origin = isObject(e.origin) ? e.origin.kind : undefined;
      if (origin && origin !== 'user') continue;
      const text = extractParts(e.input, 'user');
      if (text && (t || lastMs)) { turns.push([t || lastMs, 'user', text]); hasV2User = true; }
    } else if (e.type === 'context.append_loop_event') {
      const ev = isObject(e.event) ? e.event : null;
      if (ev?.type === 'content.part' && isObject(ev.part) && ev.part.type === 'text') {
        const text = strip(str(ev.part.text));
        if (text && (t || lastMs)) turns.push([t || lastMs, 'assistant', text]);
      }
    } else if (e.type === 'context.append_message') {
      // Kimi Code 自身的 context.append_message 带 time，内容与 turn.prompt / content.part 重复，跳过；
      // 无 time 的是从旧版 kimi-cli 迁移进来的协议 1.0 记录，照收。
      if (t) continue;
      const m = isObject(e.message) ? e.message : null;
      if (!m || !['user', 'assistant'].includes(m.role)) continue;
      const text = extractParts(m.content, m.role);
      if (text && lastMs) turns.push([lastMs, m.role, text]);
    } else if (e.type === 'turn_begin' && !hasV2User) {
      const text = extractParts(e.userInput, 'user');
      if (text && (t || lastMs)) turns.push([t || lastMs, 'user', text]);
    }
  }
  return { sid, cwd, title, turns };
}

export function build(entries, options = {}) {
  const all = [], titles = {};
  for (const { data } of entries) {
    if (tmpPrefix(data.cwd) || dotTmp(data.cwd) || excluded(data.cwd, options.excludeCwds)) continue;
    if (!data.turns.length) continue;
    const title = tidy(data.title);
    if (title) titles[data.sid] = title;
    for (const [ms, role, text] of data.turns) all.push([ms, role, text, data.sid]);
  }
  return { turns: all, titles, count: all.length };
}

export function render(all, clock, userLabel, name = 'Kimi Code') {
  return renderDays(all, clock, { user: `🧑 ${userLabel}`, assistant: `🤖 ${name}` });
}

export function rawFiles(paths, key) {
  return files(paths).filter(p => basename(sessionDirOf(p)).startsWith(key));
}

/** 附属文件：会话目录里的 state.json（标题、工作目录）。 */
export const companions = path => [join(sessionDirOf(path), 'state.json')].filter(isFile);

export default { id: 'kimi', folder: 'Kimi', name: 'Kimi Code', version: 1, locate, files, signature, parse, build, render, rawFiles, companions };
