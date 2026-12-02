// LobsterAI 有两代存储，同在 LobsterAI 一个日志文件夹里：
// - 新版内嵌 DSH 引擎：<应用数据>/LobsterAI/dsh-profile/sessions/…/session.vN.jsonl.zstd，格式与 DSH 相同，借用 DSH 的解析；
// - 旧版基于 OpenClaw：<应用数据>/LobsterAI/openclaw/state/agents/*/sessions/*.jsonl*。
import { basename, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { entries, isDir, isFile } from '../files.js';
import { jsonLines, parseJson, sortPaths, strip, isObject } from '../py.js';
import { demote } from '../markdown.js';
import { excluded, str, mergeConsecutive as mergeTurns } from './common.js';
import { toMs } from '../clock.js';
import dsh from './dsh.js';
import { lobsterBase, lobsterDshHome } from './lobster-home.js';

const MACHINERY = ['[LobsterAI system instructions]', '[cron:', '[OpenClaw heartbeat poll]', '<<<BEGIN_OPENCLAW_INTERNAL_CONTEXT>>>',
  '[Subagent Context]', '[Subagent Task]', '[Session info]', 'Sender (untrusted metadata)'];
const REQUEST_MARKER = /^\[(?:Current|Scheduled) user request\]\s*$/;
const DSH_FILE = /\.jsonl\.zstd$/;

export function locate(env = process.env) {
  const base = lobsterBase(env);
  const agentsRoot = join(base, 'openclaw/state/agents');
  const sessions = join(lobsterDshHome(env), 'sessions');
  return { base, sessions, agentsRoot, roots: [sessions, agentsRoot], marks: [base], skills: [join(base, 'SKILLs')] };
}

/** 新版会话（DSH 格式）在前，旧版 OpenClaw 会话在后。 */
export function files(paths) {
  return [...(paths.sessions ? dsh.files(paths) : []), ...openclawFiles(paths)];
}

function openclawFiles(paths) {
  const out = [];
  for (const sessDir of sortPaths(entries(paths.agentsRoot).map(d => join(paths.agentsRoot, d.name, 'sessions')).filter(isDir))) {
    for (const path of sortPaths(entries(sessDir).map(d => join(sessDir, d.name)))) {
      const name = basename(path);
      if (!name.includes('.jsonl') || name.includes('.trajectory') || name.includes('.deleted.')) continue;
      if (!(name.endsWith('.jsonl') || name.includes('.jsonl.reset.')) || !isFile(path)) continue;
      out.push(path);
    }
  }
  return out;
}

/** 系统信封以 [Current user request] 结尾，真实请求在最后一个标记之后；无标记按机械前缀丢弃。 */
function cleanUserText(text) {
  const t = strip(text);
  if (!t) return '';
  const lines = t.split('\n');
  let keep = null;
  for (const line of lines) {
    if (REQUEST_MARKER.test(strip(line))) { keep = []; continue; }
    if (keep) keep.push(line);
  }
  if (keep) { const s = strip(keep.join('\n')); if (s) return s; }
  if (MACHINERY.some(p => t.startsWith(p)) || t.startsWith('[Request interrupted')) return '';
  return t;
}

export function parse(path) {
  if (DSH_FILE.test(path)) return { ...dsh.parse(path), kind: 'dsh' };
  const turns = [];
  for (const line of jsonLines(readFileSync(path, 'utf8'))) {
    if (!strip(line)) continue;
    const ev = parseJson(line);
    if (!isObject(ev) || ev.type !== 'message') continue; // session / model_change / custom_message 等内部事件
    const ts = ev.timestamp;
    const msg = isObject(ev.message) ? ev.message : {};
    const content = msg.content, pieces = [];
    if (msg.role === 'user') {
      if (typeof content === 'string') { const t = cleanUserText(content); if (t) pieces.push(t); }
      else if (Array.isArray(content)) for (const b of content) {
        if (!isObject(b)) continue;
        if (b.type === 'text') { const t = cleanUserText(str(b.text)); if (t) pieces.push(t); }
        else if (b.type === 'image') pieces.push('[🖼️ 图片]');
      }
      if (pieces.length) turns.push([ts, 'user', pieces.join('\n\n')]);
    } else if (msg.role === 'assistant' && Array.isArray(content)) {
      for (const b of content) {
        if (!isObject(b)) continue;
        if (b.type === 'text') { const t = strip(str(b.text)); if (t) pieces.push(t); }
        else if (b.type === 'image') pieces.push('[🖼️ 已生成图片]');
      }
      if (pieces.length) turns.push([ts, 'assistant', pieces.join('\n\n')]);
    }
  }
  // Path.stem 只去最后一个后缀（x.jsonl.reset.N → x.jsonl.reset），取前 8 位即会话 ID 前缀。
  return { sid: basename(path).replace(/\.[^.]*$/, '').slice(0, 8), turns, kind: 'openclaw' };
}

export function build(entriesList, options = {}) {
  const all = [], titles = {};
  const fresh = entriesList.filter(e => e.data.kind === 'dsh');
  if (fresh.length) {
    const built = dsh.build(fresh, options);
    Object.assign(titles, built.titles);
    for (const [ts, role, text, sid] of built.turns) all.push([ts, role, text, sid, 'dsh']);
  }
  for (const { data } of entriesList) {
    if (data.kind === 'dsh' || !data.turns.some(t => t[1] === 'user')) continue;
    for (const [ts, role, text] of data.turns) if (ts) all.push([ts, role, text, data.sid]);
  }
  return { turns: all, titles, count: all.length };
}

// 同一最终回复的两个版本（带／不带 MEDIA 行、图片标记）在合并时去重。
function core(text) {
  return text.split('\n').map(l => strip(l)).filter(s => s && !s.startsWith('MEDIA:') && !s.startsWith('[🖼️') && !s.startsWith('[📎')).join('\n');
}
function mergeConsecutive(turns) {
  const merged = [];
  for (const [ts, role, text] of turns) {
    const last = merged[merged.length - 1];
    if (last && last[1] === role) {
      const prev = core(last[2]), cur = core(text);
      if (cur === prev || (cur && prev.includes(cur))) continue;
      if (prev && cur.includes(prev)) { last[2] = text; continue; }
      last[2] = last[2] + '\n\n' + text;
    } else merged.push([ts, role, text]);
  }
  return merged;
}

export function render(all, clock, userLabel, name = 'LobsterAI') {
  const days = new Map(), fresh = new Set();
  for (const [ts, role, text, sid, kind] of all) {
    if (kind === 'dsh') fresh.add(sid);
    const day = clock.day(ts);
    if (!days.has(day)) days.set(day, new Map());
    const sessions = days.get(day);
    if (!sessions.has(sid)) sessions.set(sid, []);
    sessions.get(sid).push([ts, role, text]);
  }
  const bodies = new Map();
  for (const [day, sessions] of days) {
    const out = [];
    // 旧版时间是 ISO 字符串、新版是毫秒数，统一成毫秒再排。
    for (const [sid, turns] of [...sessions].sort((a, b) => toMs(a[1][0][0]) - toMs(b[1][0][0]))) {
      out.push(`# ${sid}\n`);
      // 新版照 DSH 的写法只拼接；旧版的去重合并专为 OpenClaw 流式重复的回复而设。
      for (const [ts, role, text] of (fresh.has(sid) ? mergeTurns : mergeConsecutive)(turns)) {
        out.push(`## ${clock.hm(ts)}  ${role === 'user' ? `🧑 ${userLabel}` : `🤖 ${name}`}\n`);
        out.push(demote(text) + '\n');
      }
    }
    bodies.set(day, out.join('\n'));
  }
  return bodies;
}

export function rawFiles(paths, key) {
  return [...(paths.sessions ? dsh.rawFiles(paths, key) : []), ...openclawFiles(paths).filter(p => basename(p).startsWith(key))];
}

export const _ms = toMs;
export default { id: 'lobsterai', folder: 'LobsterAI', name: 'LobsterAI', version: 2, locate, files, parse, build, render, rawFiles };
