// 原始记录归档：把各家的会话文件原样存一份进数据目录 archive/<Agent>/，zstd 压缩，只增不改。
// 各家会清理旧会话、压缩或搬动文件；归档在它们动手之前留底。对话日志、工具记录索引与 raw 都以它为底本，
// 来源里的文件没了，日志照样能从归档重新整理出来。
//
// - 来源本身已压缩的（DSH 的 .jsonl.zstd、Codex 闲置后的 .jsonl.zst）存解压后的内容：同一会话从明文变成压缩文件，归档不变。
// - 追加写入的会话文件只追加新增的字节（一帧一段，攒多了合并成一帧）；内容被改写时，旧内容里有新内容缺的行，
//   旧版另存一份（name.~时刻.zst），否则直接换成新的。
// - 存放是平铺的：一个 agent 一个文件夹，文件名是原路径（相对家目录）编码而成；manifest.json 记来源路径、大小、
//   所属会话等。目录层级不跟着来源走，免得给按目录扫技能的 agent 添几千个目录。
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { zstdCompressSync } from 'node:zlib';
import { home, readRange, unzstdLenient } from './files.js';
import { atomicWrite, sections } from './markdown.js';
import { readJson } from './config.js';

export const ARCHIVE_VERSION = 1;
const TAIL = 65536;          // 判断"只是追加"时比对的末尾字节数
const MAX_FRAMES = 16;       // 追加满这么多帧就合并成一帧，压缩率回到正常水平
const COMPANION_MAX = 20 * 1024 * 1024; // 附属文件（子代理记录、大段工具输出等）单个上限

const sha = buf => createHash('sha256').update(buf).digest('hex');
const compressed = path => /\.zstd?$/.test(path);

const inside = (root, path) => { const rel = root ? relative(root, path) : ''; return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : null; };

/** 相对家目录的路径（/ 分隔）；家目录之外的写成 _abs/…。还原时按它摆放文件。 */
export function homeRel(path) {
  const rel = inside(home(), path) ?? '_abs/' + String(path).replace(/^([A-Za-z]):/, '$1').replace(/^[\\/]+/, '');
  return rel.replaceAll('\\', '/');
}

/**
 * 归档键：相对该 agent 配置目录（base）的路径，不在其中的相对家目录（~/ 开头）；/ 分隔，去掉压缩后缀。
 * 同一会话从明文变成压缩文件，键不变。
 */
export function keyOf(path, base = null) {
  const rel = inside(base, path);
  return (rel ? rel.replaceAll('\\', '/') : '~/' + homeRel(path)).replace(/\.zstd?$/, '');
}

/** 归档文件名：键里的 / 与各平台不允许的字符转义（开头的点也转，免得成了隐藏文件）；太长时保留尾部再加散列。 */
export function storedName(key) {
  let name = key.replace(/%/g, '%25').replace(/\//g, '%2F').replace(/^\./, '%2E')
    .replace(/[\\:*?"<>|\x00-\x1f]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase());
  if (Buffer.byteLength(name) > 220) {
    let tail = basename(key);
    while (Buffer.byteLength(tail) > 120) tail = tail.slice(1);
    name = `${sha(key).slice(0, 16)}~${tail.replace(/[\\/:*?"<>|\x00-\x1f%]/g, '_')}`;
  }
  return name + '.zst';
}

export const manifestPath = dir => join(dir, 'manifest.json');

export function loadManifest(dir) {
  const m = readJson(manifestPath(dir), null);
  return m && typeof m === 'object' && m.files && typeof m.files === 'object' ? m : { version: ARCHIVE_VERSION, files: {} };
}

export function saveManifest(dir, manifest, before) {
  const text = JSON.stringify(manifest, null, 1) + '\n';
  if (text === before) return false;
  atomicWrite(manifestPath(dir), text);
  return true;
}

/**
 * 一个归档文件的内容（解压后）。末尾不完整的帧丢掉。给了 entry 就只认清单记下的长度：
 * 追加被打断、或两次整理撞在一起时，文件尾会多出没登记的一段（多半是重复的），不能当成内容；下次追加前会截掉。
 */
export function readArchived(dir, name, entry = null) {
  const bytes = entry && (entry.name === name ? entry : entry.prev?.find(p => p.name === name))?.bytes;
  const size = entry && (entry.name === name ? entry : entry.prev?.find(p => p.name === name))?.size;
  try {
    const raw = readFileSync(join(dir, name));
    if (!bytes || bytes >= raw.length) return unzstdLenient(raw)[0];
    const known = unzstdLenient(raw.subarray(0, bytes))[0];
    if (size === undefined || known.length >= size) return known;
    // 整份重写之后清单还没存就断了：文件是新的、长度是旧的，截出来不完整。内容只增不减，取前面登记过的部分。
    return unzstdLenient(raw)[0].subarray(0, size);
  } catch { return Buffer.alloc(0); }
}

/** 归档文件丢了，或比清单登记的短（写坏了、被别的程序截断）。只看文件长度，每轮整理逐个查也不费时。 */
const broken = (dir, entry) => { if (!entry.bytes) return false; try { return statSync(join(dir, entry.name)).size < entry.bytes; } catch { return true; } };

/** 登记的内容长度；读出来的比它短就是残缺的，不能拿去重建日志或索引。 */
export const sizeOf = (entry, name = entry.name) => (entry.name === name ? entry : entry.prev?.find(p => p.name === name))?.size ?? 0;

/** 某条记录当前版本与旧版本的文件名（旧版在前）。 */
export const versionsOf = entry => [...(entry.prev || []).map(p => p.name), entry.name];

/** 旧内容的每一行在新内容里都有（末尾写到一半的行算前缀匹配）：新内容可以直接替换旧内容。 */
function covers(next, old) {
  const text = next.toString('utf8');
  const lines = new Set(text.split('\n'));
  const parts = old.toString('utf8').split('\n');
  const last = parts.pop();
  for (const line of parts) if (line && !lines.has(line)) return false;
  return !last || text.includes(last);
}

function stamp(now = Date.now()) {
  return new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

/** 整体写入（单帧），原子替换。 */
function writeWhole(dir, name, content) {
  atomicWrite(join(dir, name), zstdCompressSync(content));
  return statSync(join(dir, name)).size;
}

/**
 * 同步一个文件（或一份导出内容）进归档。item：{ key, src, sig, read?, content?, of?, virtual? }
 * read() 返回来源全文（Buffer）；没给时按 src 读（压缩的先解压，明文只读新增的一段）。
 * 返回动作：new / append / rewrite / same；出错返回 null（下次再试）。
 */
export function syncItem(dir, manifest, item, now = Date.now()) {
  const files = manifest.files;
  let entry = files[item.key];
  if (entry && entry.sig === item.sig && entry.src === item.src && !broken(dir, entry)) {
    if (entry.gone) delete entry.gone;
    return 'same';
  }
  let content = item.content || null, size;
  const full = () => content ??= item.read ? item.read() : compressed(item.src) ? unzstdLenient(readFileSync(item.src))[0] : readFileSync(item.src);
  try {
    if (item.content || item.read || compressed(item.src)) size = full().length;
    else size = Number(statSync(item.src).size);
  } catch { return null; }
  // 明文来源在 stat 之后还可能长；一律只认到 size 为止。
  const slice = (a, b) => content ? content.subarray(a, b) : readRange(item.src, a, b);
  const tailOf = n => sha(slice(Math.max(0, n - TAIL), n));
  const at = new Date(now).toISOString();
  const base = { src: item.src, sig: item.sig, ...(item.of ? { of: item.of } : {}), ...(item.virtual ? { virtual: true } : {}) };
  try {
    if (!entry) {
      if (!size) return 'same';
      const name = storedName(item.key);
      mkdirSync(dir, { recursive: true });
      const bytes = writeWhole(dir, name, full().subarray(0, size));
      files[item.key] = { ...base, name, size, bytes, tail: tailOf(size), frames: 1, rev: 1, first: at, ...(item.sids ? { sids: item.sids } : {}) };
      return 'new';
    }
    const path = join(dir, entry.name);
    if (size >= entry.size && entry.size > 0 && existsSync(path) && tailOf(entry.size) === entry.tail) {
      Object.assign(entry, base);
      delete entry.gone;
      // 文件长度与清单对不上（上次写到一半断了）：不在原处接着写，核对旧内容后整份重写。
      const odd = statSync(path).size !== entry.bytes;
      if (size === entry.size && !odd) return 'same';
      const delta = slice(entry.size, size);
      if (odd || entry.frames + 1 >= MAX_FRAMES) {
        const old = readArchived(dir, entry.name, entry);
        const whole = old.length === entry.size && sha(old.subarray(Math.max(0, old.length - TAIL))) === entry.tail;
        entry.bytes = writeWhole(dir, entry.name, whole ? Buffer.concat([old, delta]) : full().subarray(0, size)); // 来源开头到旧长度处没变过，可从来源补全
        entry.frames = 1;
      } else {
        const frame = zstdCompressSync(delta);
        appendFileSync(path, frame);
        entry.bytes += frame.length;
        entry.frames += 1;
      }
      entry.size = size;
      entry.tail = tailOf(size);
      entry.last = at;
      return 'append';
    }
    // 被改写了（或归档文件丢了）：旧内容里有新内容缺的行就另存旧版。
    const old = readArchived(dir, entry.name, entry);
    const next = full().subarray(0, size);
    if (old.length && !covers(next, old)) {
      let prev, t = now;
      do { prev = `${entry.name.slice(0, -4)}.~${stamp(t)}.zst`; t += 1000; } while (existsSync(join(dir, prev))); // 同一秒改写两次，不能盖掉前一份
      renameSync(path, join(dir, prev));
      (entry.prev ||= []).push({ name: prev, size: entry.size, bytes: entry.bytes, at });
    }
    Object.assign(entry, base);
    delete entry.gone;
    if (!size) { rmSync(path, { force: true }); entry.size = 0; entry.bytes = 0; entry.tail = sha(Buffer.alloc(0)); entry.frames = 0; entry.rev += 1; entry.last = at; return 'rewrite'; }
    entry.bytes = writeWhole(dir, entry.name, next);
    entry.size = size;
    entry.tail = tailOf(size);
    entry.frames = 1;
    entry.rev += 1;
    entry.last = at;
    return 'rewrite';
  } catch { return null; }
}

/** 一个会话文件渲染成日志后出现的会话 ID（日志标题行），即它在检索里的身份。 */
export function sidsOf(source, entry, options, clock, userLabel) {
  try {
    const { turns } = source.build([entry], options);
    if (!turns.length) return [];
    const out = new Set();
    for (const body of source.render(turns, clock, userLabel).values()) for (const key of sections(body).keys()) out.add(key);
    return [...out];
  } catch { return []; }
}

/**
 * 归档一家：entries 是本轮的来源文件（{ path, data }）。只收进了日志的会话（渲染得出会话 ID 的文件）及其附属文件；
 * 已归档的文件即使后来不再进日志也继续同步。deadline 到了就停，剩下的下次整理接着做。
 */
export function syncSource(source, { dir, base = null, entries, options, clock, userLabel, deadline = Infinity, now = Date.now(), beat = () => {} }) {
  const manifest = loadManifest(dir);
  const before = existsSync(manifestPath(dir)) ? readFileSync(manifestPath(dir), 'utf8') : '';
  const files = manifest.files;
  const stats = { new: 0, append: 0, rewrite: 0, failed: 0, pending: 0 };
  const count = action => { if (action === null) stats.failed++; else if (action !== 'same') stats[action]++; };
  const live = new Set();
  const signature = path => { try { const s = statSync(path, { bigint: true }); return `${s.mtimeNs}:${s.size}`; } catch { return null; } };
  for (const entry of entries) {
    if (Date.now() >= deadline) { stats.pending++; continue; }
    beat();
    if (source.exportSessions) {
      // 存在数据库里的来源：每个会话导出成一份 JSONL（session／message／part 原样），闲置半小时以上才收。
      const key = keyOf(entry.path, base);
      live.add(key);
      let sessions;
      try { sessions = source.exportSessions(entry.path, { idleMs: 30 * 60000, now }); } catch { stats.failed++; continue; }
      for (const s of sessions) {
        const k = `${key}#${s.id}.jsonl`;
        live.add(k);
        const text = Buffer.from(s.text);
        const sids = sidsOf(source, { path: entry.path, data: { sessions: entry.data.sessions?.filter(x => x.sid === s.id) || [] } }, options, clock, userLabel);
        if (!sids.length && !files[k]) continue;
        count(syncItem(dir, manifest, { key: k, src: entry.path, sig: sha(text), content: text, virtual: true, sids }, now));
        if (files[k] && sids.length) files[k].sids = sids;
      }
      continue;
    }
    const key = keyOf(entry.path, base);
    const sig = source.readRaw && 'sig' in entry ? entry.sig : (source.signature || signature)(entry.path);
    if (!sig) continue;
    live.add(key);
    const known = files[key];
    let sids = known?.sids;
    if (!known || known.sig !== sig || known.src !== entry.path) {
      sids = sidsOf(source, entry, options, clock, userLabel);
      if (!sids.length && !known) continue; // 没进日志的会话（临时目录、子代理等）不收
    } else if (known.gone) delete known.gone;
    if (!known || known.sig !== sig || known.src !== entry.path || broken(dir, known)) {
      // 一场会话一个数据库时按来源导出可回放的文本，不直接复制可能还没合并 WAL 的数据库。
      const read = source.readRaw ? () => Buffer.from(source.readRaw(entry.path, entry.info)) : undefined;
      const action = syncItem(dir, manifest, { key, src: entry.path, sig, sids, read }, now);
      count(action);
      if (action && entry.info && files[key]) files[key].info = entry.info;
      if (files[key] && sids.length) files[key].sids = sids;
    }
    for (const path of source.companions?.(entry.path) || []) {
      const k = keyOf(path, base);
      live.add(k);
      const s = signature(path);
      if (!s) continue;
      if (files[k]?.sig === s && !broken(dir, files[k])) { if (files[k].gone) delete files[k].gone; continue; }
      try { if (statSync(path).size > COMPANION_MAX) continue; } catch { continue; }
      count(syncItem(dir, manifest, { key: k, src: path, sig: s, of: key }, now));
    }
  }
  const at = new Date(now).toISOString();
  for (const [key, entry] of Object.entries(files)) if (!live.has(key) && !entry.gone && !existsSync(entry.src)) entry.gone = at;
  saveManifest(dir, manifest, before);
  const all = Object.values(files);
  const damaged = all.filter(e => broken(dir, e)).length; // 来源也没了、补不回来的
  return { ...stats, ...(damaged ? { damaged } : {}), files: all.length, gone: all.filter(e => e.gone).length,
    bytes: all.reduce((s, e) => s + (e.bytes || 0) + (e.prev || []).reduce((t, p) => t + (p.bytes || 0), 0), 0), manifest };
}

/**
 * 来源里已经没有、只剩归档的会话文件：返回 [{ key, entry }]。同一会话在来源里换了路径（Codex 挪进 archived_sessions、
 * 改成压缩文件）时，它的会话 ID 仍由在用的文件提供，旧路径的归档不再单独算一份。
 */
export function orphans(manifest, livePaths, liveSids) {
  const out = [];
  for (const [key, entry] of Object.entries(manifest.files)) {
    if (entry.of || entry.virtual || !entry.size || livePaths.has(entry.src) || !entry.sids?.length) continue;
    if (entry.sids.every(s => liveSids.has(s))) continue;
    out.push({ key, entry });
  }
  return out;
}

/**
 * 把只剩归档的会话文件还原到临时目录（按原来相对家目录的路径，附属文件一并还原），交给来源的解析函数。
 * 来源本是压缩文件的重新压缩，文件名与目录结构都与原来一致。返回 { path, cleanup }。
 */
export function materialize(dir, manifest, key, scratch) {
  const root = join(scratch, `restore-${randomBytes(4).toString('hex')}`);
  const place = (k, entry) => {
    const target = join(root, homeRel(entry.src));
    mkdirSync(dirname(target), { recursive: true });
    const content = readArchived(dir, entry.name, entry);
    if (content.length < entry.size) throw new Error('归档文件不完整，保留既有日志');
    writeFileSync(target, compressed(entry.src) ? zstdCompressSync(content) : content);
    return target;
  };
  const main = manifest.files[key];
  const path = place(key, main);
  for (const [k, e] of Object.entries(manifest.files)) if (e.of === key) { try { place(k, e); } catch { /* 附属文件缺了不影响主文件 */ } }
  return { path, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** 某个会话的归档文件（含附属文件与旧版），供 raw 逐行查：[{ name, src, of }]。 */
export function sessionFiles(dir, session) {
  const manifest = loadManifest(dir);
  const out = [];
  const mains = Object.entries(manifest.files).filter(([, e]) => !e.of && e.sids?.includes(session));
  for (const [key, e] of mains) {
    for (const name of versionsOf(e)) out.push({ name, src: e.src, key });
    for (const [, c] of Object.entries(manifest.files)) if (c.of === key) for (const name of versionsOf(c)) out.push({ name, src: c.src, key, companion: true });
  }
  return out;
}

/** 归档总览：各 agent 的文件数、只剩归档的文件数、占用字节（含旧版）。 */
export function summary(root) {
  const out = {};
  let folders = [];
  try { folders = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort(); } catch { /* 还没有归档 */ }
  for (const folder of folders) {
    const all = Object.values(loadManifest(join(root, folder)).files);
    if (!all.length) continue;
    out[folder] = { files: all.length, gone: all.filter(e => e.gone).length,
      bytes: all.reduce((s, e) => s + (e.bytes || 0) + (e.prev || []).reduce((t, p) => t + (p.bytes || 0), 0), 0) };
  }
  return out;
}
