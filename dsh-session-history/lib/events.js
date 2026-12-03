// 工具记录索引：从原始记录归档里抽出工具调用、工具返回、思考、报错与压缩摘要，按会话存进索引，检索时与对话一起查。
// 只存摘要（工具调用留开头，工具返回留头尾，思考截前段），全文仍在归档里，get t… 与 raw 去那里读。
// 不建全文索引：逐行比对一亿字约 0.1 秒一个词，建 trigram 索引却要多占数倍空间。
// 归一化文本（繁转简、全角转半角、小写）只在与原文的 ASCII 小写不同时另存，其余检索时用 lower(body)：见 TEXT。
// 归档只增不改，这里按文件记到处理到第几字节，追加的部分接着抽；改写过的文件整份重抽。可以随时删掉重建。
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { layout } from './config.js';
import { byFolder } from './agents.js';
import { loadManifest, readArchived, versionsOf } from './archive.js';
import { rawItems, rawMs } from './raw.js';
import { parseJson } from './py.js';
import { norm } from './normalize.js';
import { createClock } from './clock.js';

export const EVENTS_VERSION = 2;
/** 检索用的文本列表达式：归一化文本没另存的，原文的 ASCII 小写就是它。 */
export const TEXT = 'coalesce(e.normalized, lower(e.body))';
const asciiLower = s => s.replace(/[A-Z]+/g, m => m.toLowerCase());
export const KINDS = ['工具调用', '工具返回', '思考', '报错', '压缩摘要'];
const INDEXED = new Set(KINDS);
// [开头留多少字, 结尾留多少字]：工具返回的报错常在末尾。
const CAPS = { 工具调用: [600, 0], 工具返回: [300, 200], 思考: [800, 0], 报错: [1200, 300], 压缩摘要: [1200, 0] };

/** 摘要：过长的截头尾，中间以 … 相连。 */
export function digest(label, text) {
  const [head, tail] = CAPS[label] || [600, 0];
  const t = String(text).replace(/\s+\n/g, '\n').trim();
  if (t.length <= head + tail + 20) return t;
  return t.slice(0, head) + ' … ' + (tail ? t.slice(-tail) : '');
}

/** 工具记录 ID：t 加 11 位十六进制，由所在归档文件、行号与行内序号决定，重建索引不变。 */
export const eventId = (agent, file, line, n) => 't' + createHash('sha256').update(`${agent}\u0000${file}\u0000${line}\u0000${n}`).digest('hex').slice(0, 11);

/** 归档条目用哪种格式解析。 */
export function kindOf(source, entry) {
  if (entry.virtual) return 'dbrows';
  if (/\.jsonl\.zstd$/.test(entry.src)) return 'dsh';
  if (!source) return 'claude';
  return source.custom ? source.format : source.id;
}

export function ensureEvents(db, config) {
  db.exec('CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)');
  const get = key => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
  const clockKey = `${config.timezone}|${config.dayStartHour}`;
  if (get('events') !== String(EVENTS_VERSION) || get('events_clock') !== clockKey) {
    db.exec(`DROP TABLE IF EXISTS events; DROP TABLE IF EXISTS evfiles;
      CREATE TABLE evfiles(fid INTEGER PRIMARY KEY, agent TEXT, file TEXT, rev TEXT, size INTEGER, done INTEGER, lines INTEGER, last_ms INTEGER,
        UNIQUE(agent, file));
      CREATE TABLE events(rid INTEGER PRIMARY KEY, id TEXT UNIQUE, fid INTEGER, line INTEGER, agent TEXT, session TEXT, day TEXT,
        ms INTEGER, kind TEXT, tool TEXT, body TEXT, normalized TEXT);
      CREATE INDEX event_file ON events(fid, line);
      CREATE INDEX event_session ON events(agent, session, ms);`);
    const set = db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)');
    set.run('events', String(EVENTS_VERSION));
    set.run('events_clock', clockKey);
  }
}

/** 抽取一份归档文件的 [start, 完整行末尾) 一段，逐行入库。返回新的进度。 */
function extract(db, q, { agent, session, file, fid, kind, content, start, lines, lastMs, clock, skip = null }) {
  const end = content.lastIndexOf(0x0a) + 1;
  if (end <= start) return { done: start, lines, lastMs, added: 0 };
  let added = 0, n = lines;
  for (const line of content.subarray(start, end).toString('utf8').split('\n').slice(0, -1)) {
    n++;
    if (!line || skip?.has(line)) continue;
    const e = parseJson(line.endsWith('\r') ? line.slice(0, -1) : line);
    if (e === undefined) continue;
    const ms = rawMs(e) ?? lastMs;
    lastMs = ms;
    let k = 0;
    for (const [label, value, tool] of rawItems(kind, e)) {
      const index = k++;
      if (!INDEXED.has(label)) continue;
      const body = digest(label, String(value).replaceAll('\\n', '\n'));
      if (!body) continue;
      const normalized = norm(body);
      q.insert.run(eventId(agent, file, n, index), fid, n, agent, session, ms === null ? '' : clock.day(ms), ms, label, tool || '', body,
        normalized === asciiLower(body) ? null : normalized);
      added++;
    }
  }
  return { done: end, lines: n, lastMs, added };
}

/**
 * 增量更新工具记录：按归档 manifest 逐个文件核对，新增或追加的部分抽出来入库。deadline 到了就停，下次接着做。
 * 每个文件一个事务，别的进程检索时不会被长时间挡住。返回 { files, added, pending }。
 */
export function updateEvents(home, config, db, { deadline = Infinity } = {}) {
  ensureEvents(db, config);
  const clock = createClock(config);
  const root = layout(home).archive;
  let folders = [];
  try { folders = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort(); } catch { /* 还没有归档 */ }
  const q = {
    state: db.prepare('SELECT * FROM evfiles WHERE agent=? AND file=?'),
    known: db.prepare('SELECT fid, file FROM evfiles WHERE agent=?'),
    add: db.prepare('INSERT INTO evfiles(agent, file, rev, size, done, lines, last_ms) VALUES(?,?,?,?,?,?,?)'),
    clear: db.prepare('DELETE FROM events WHERE fid=?'),
    forget: db.prepare('DELETE FROM evfiles WHERE fid=?'),
    save: db.prepare('UPDATE evfiles SET rev=?, size=?, done=?, lines=?, last_ms=? WHERE fid=?'),
    insert: db.prepare('INSERT OR REPLACE INTO events(id,fid,line,agent,session,day,ms,kind,tool,body,normalized) VALUES(?,?,?,?,?,?,?,?,?,?,?)'),
  };
  let files = 0, added = 0, pending = 0;
  for (const agent of folders) {
    const dir = join(root, agent);
    const manifest = loadManifest(dir);
    const source = byFolder(agent, config);
    const wanted = new Set();
    for (const [key, entry] of Object.entries(manifest.files)) {
      if (entry.of && !key.endsWith('.jsonl')) continue; // 附属文件只抽 JSONL（子代理记录）；工具输出全文、元数据留给 raw
      const owner = entry.of ? manifest.files[entry.of] : entry;
      const session = owner?.sids?.[0];
      if (!session) continue;
      const kind = kindOf(source, owner.virtual ? owner : entry);
      const versions = versionsOf(entry);
      let current = null; // 旧版里与当前版相同的行不重复入库
      versions.forEach((file, i) => {
        wanted.add(file);
        const latest = i === versions.length - 1;
        const rev = latest ? String(entry.rev || 1) : `prev:${entry.rev || 1}`;
        const size = latest ? entry.size : entry.prev[i].size;
        const st = q.state.get(agent, file);
        if (st && st.rev === rev && st.size === size) return;
        if (Date.now() >= deadline) { pending++; return; }
        db.exec('BEGIN IMMEDIATE');
        try {
          let start = 0, lines = 0, lastMs = null;
          const fid = st ? st.fid : Number(q.add.run(agent, file, rev, 0, 0, 0, null).lastInsertRowid);
          if (st && st.rev === rev && size > st.size) ({ done: start, lines, last_ms: lastMs } = st);
          else if (st) q.clear.run(fid);
          const content = readArchived(dir, file);
          const skip = i < versions.length - 1 ? (current ??= new Set(readArchived(dir, entry.name).toString('utf8').split('\n'))) : null;
          const r = extract(db, q, { agent, session, file, fid, kind, content, start, lines, lastMs, clock, skip });
          q.save.run(rev, size, r.done, r.lines, r.lastMs, fid);
          db.exec('COMMIT');
          files++; added += r.added;
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      });
    }
    // 归档里已不存在的文件（换了文件名的旧版等）：对应的工具记录去掉。
    for (const { fid, file } of q.known.all(agent)) if (!wanted.has(file)) { q.clear.run(fid); q.forget.run(fid); }
  }
  return { files, added, pending };
}
