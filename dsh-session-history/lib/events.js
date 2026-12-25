// 工具记录索引：从原始记录归档里抽出工具调用、工具返回、思考、报错与压缩摘要，按会话存进索引，检索时与对话一起查。
// 只存摘要（工具调用留开头，工具返回留头尾，思考截前段），全文仍在归档里，get t… 与 raw 去那里读。
// 全文索引只记行号（见 fts.js），四十万条约占 150 MB；逐行比对在索引文件没进内存缓存时要读几百 MB、花好几秒。
// 以往检索本技能时的命令和输出也是工具记录，里面全是查询词和旧结果的转述，不参与匹配（见 quiet）。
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
import { createFts, dropFts } from './fts.js';
import { visible } from './text.js';

// 3：检索自身的命令与输出不参与匹配，另建全文索引（0.8.0）；从 2 升级时就地改，不重读归档。
export const EVENTS_VERSION = 3;
/** 检索用的文本列表达式：归一化文本没另存的，原文的 ASCII 小写就是它。 */
export const TEXT = 'coalesce(e.normalized, lower(e.body))';
const asciiLower = s => s.replace(/[A-Z]+/g, m => m.toLowerCase());
export const KINDS = ['工具调用', '工具返回', '思考', '报错', '压缩摘要'];
const INDEXED = new Set(KINDS);
// [开头留多少字, 结尾留多少字]：工具返回的报错常在末尾。
// 某种格式的解析规则变了就加一：只重抽这种格式的归档。antigravity 2：工具调用与思考从「助手」里拆出来（0.8.0）。
const PARSER = { antigravity: 2 };
const CAPS = { 工具调用: [600, 0], 工具返回: [300, 200], 思考: [800, 0], 报错: [1200, 300], 压缩摘要: [1200, 0] };

/** 摘要：过长的截头尾，中间以 … 相连。 */
export function digest(label, text) {
  const [head, tail] = CAPS[label] || [600, 0];
  const t = visible(text).replace(/\s+\n/g, '\n').trim();
  if (t.length <= head + tail + 20) return t;
  return t.slice(0, head) + ' … ' + (tail ? t.slice(-tail) : '');
}

const blank = s => s.replace(/[^\n]/g, ' ');
const SUB = '(?:search|get|outline|raw|timeline|sql)';
const NAME = '(?:session-history(?:\\.js)?|amem|recall\\.py)';
// 一条命令的参数：到分号、&&、||、换行或反引号为止，引号里的不算。
const REST = `(?:\\d?>&\\d|\\\\"[^"]*\\\\"|"[^"]*"|'[^']*'|\\|(?!\\|)|[^;&|\\n\`])*`;
const ECHO_CALL = new RegExp(`(${NAME}|\\$\\{?\\w+\\}?)["']?\\s+${SUB}\\b${REST}`, 'g');
const ANY_CALL = new RegExp(`[^\\s;&|]+\\s+${SUB}\\b${REST}`, 'g');
// 检索输出的开头：search 的词频行、get 的日志路径行、raw 与 outline 的抬头。
const ECHO_HEAD = /词频 [^\n]*?(?:块|条)|archive\/\S+ L\d+｜|（\d{4}-\d\d-\d\d 起共 \d+ 个会话|\S*logs\/\S+-log\.md｜|「[^\n]*」(?:｜[^\n]*)?原始记录｜|「[^\n]*」｜\d{4}-\d\d-\d\d[^\n]*?轮（/;
// 检索输出里认得准的行：会话行、timeline 的一行、片段行、get t… 的前后几步、括注。
const ECHO_LINE = /^(?:[①-⑳] \d{4}-\d\d-\d\d|\s*(?:次日)?\d\d:\d\d \S+ \S+ (?:\[private\] )?\d+轮「|  (?:\[t[0-9a-f]{11}\] )?L\d+ (?:\d\d-\d\d )?(?:次日)?\d\d:\d\d |所属对话：\[|\s*(?:▶ |⚙ )?\[t?[0-9a-f]{10,11}\] |范围宽，|（(?:另有|本场也含|引号内|只列|\d+ 块因预算)|Claude 记忆（)/;
// 只是搭把手的命令：赋值、换目录、打印标签、循环。它们的输出不值得留。
const TRIVIAL = /^\s*(?:\S+\s+)?(?:\w+=|(?:cd|echo|printf|export|sleep|for|do|done|if|then|fi|while)\b)/;

/** 工具调用里检索自身的命令换成空格，同一条里别的命令照留。`$S search` 这种要看得到变量指向本工具才算。 */
function quietCall(body) {
  if (!new RegExp(NAME).test(body)) return body;
  return body.replace(ECHO_CALL, (all, who) => who[0] === '$' && !new RegExp(`\\b${/\w+/.exec(who)[0]}=["']?[^\\s;"']*${NAME}`).test(body) ? all : blank(all));
}

/** 可能是检索的调用（工具名各人不同，先宽着收，再拿输出对）。 */
export const mayEcho = call => call.search(ANY_CALL) >= 0;

/**
 * 这份返回是哪一次检索的输出：search 的要第一个词出现在命令里；get、outline、raw 的先按 ID 对，
 * ID 没露出来（摘要截掉了、命令里给的是别的 ID）时认最近一次同类命令，它们的抬头够特别。
 */
function echoOf(body, at, calls) {
  const text = body.slice(body.lastIndexOf('\n', at) + 1, at + 1500);
  const word = /词频 (.+?)…?(?: \d+块|＋工具\d|工具\d)/.exec(text)?.[1];
  if (word) return calls.find(call => call.replace(/\\/g, '').replace(/\s+/g, ' ').includes(word.replace(/\\/g, '')));
  const first = text.split('\n', 1)[0];
  const kind = /原始记录｜/.test(text.split('\n', 2).join('\n')) ? 'raw' : /起共 \d+ 个会话/.test(first) ? 'timeline'
    : /archive\/\S+ L\d+｜/.test(first) || (/-log\.md｜/.test(first) && !/轮（/.test(first)) ? 'get' : 'outline';
  const same = calls.filter(call => new RegExp(`\\s${kind}\\b`).test(call));
  const ids = (text.match(/(?<![0-9a-z])t?[0-9a-f]{8,}/g) || []).map(x => x.slice(0, 6));
  return same.find(call => ids.some(x => call.includes(x))) || same[0];
}

/**
 * 匹配用的文本：检索自身的命令与输出换成等长空格，免得把检索记录当成事情本身。原文仍可用 get、raw 读到。
 * calls：这条返回之前同一文件里的几条调用，近的在前。对得上才抹；那条命令里还有别的事时，只抹认得准的行。
 */
export function quiet(label, body, calls = []) {
  if (label === '工具调用') return quietCall(body);
  if (label !== '工具返回') return body;
  const at = ECHO_HEAD.exec(body)?.index;
  const call = at === undefined ? null : echoOf(body, at, calls);
  if (!call) return body;
  const others = call.replace(ANY_CALL, '\u0002').split(/;|&&|\|\||\n/).filter(part => /\w/.test(part) && !part.includes('\u0002') && !TRIVIAL.test(part));
  if (!others.length) return body.slice(0, at) + blank(body.slice(at));
  return body.slice(0, at) + body.slice(at).split('\n').map((line, i) => {
    if (i && !ECHO_LINE.test(line) && !ECHO_HEAD.test(line)) return line;
    const cut = line.indexOf(' … '); // 摘要在这里截过，后半行是别处的
    return cut < 0 ? blank(line) : blank(line.slice(0, cut)) + line.slice(cut);
  }).join('\n');
}

/** 另存的归一化文本；与原文的 ASCII 小写相同就不存。 */
const stored = (label, body, calls) => { const n = norm(quiet(label, body, calls)); return n === asciiLower(body) ? null : n; };
const NEAR = 12; // 往前看几条检索调用：并行调用时返回未必紧跟着自己的那条

/** 工具记录 ID：t 加 11 位十六进制，由所在归档文件、行号与行内序号决定，重建索引不变。 */
export const eventId = (agent, file, line, n) => 't' + createHash('sha256').update(`${agent}\u0000${file}\u0000${line}\u0000${n}`).digest('hex').slice(0, 11);

/** 归档条目用哪种格式解析。 */
export function kindOf(source, entry) {
  if (entry.virtual) return 'dbrows';
  if (/\.jsonl\.zstd$/.test(entry.src)) return 'dsh';
  if (!source) return 'claude';
  return source.custom ? source.format : source.id;
}

const FTS_ADD = `INSERT INTO evterms(rowid, normalized) SELECT e.rid, ${TEXT} || char(1,1) FROM events e WHERE e.fid=? AND e.rid>?`;
const FTS_DROP = `INSERT INTO evterms(evterms, rowid, normalized) SELECT 'delete', e.rid, ${TEXT} || char(1,1) FROM events e WHERE e.fid=?`;

/** 2 → 3：摘要照旧，抹掉检索回声并补建全文索引。 */
function upgradeEvents(db, get) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (get('events') === '2') {
      const save = db.prepare('UPDATE events SET body=?, normalized=? WHERE rid=?');
      const calls = db.prepare("SELECT rid, line, body FROM events WHERE fid=? AND kind='工具调用' ORDER BY line DESC, rid DESC");
      const rows = db.prepare(`SELECT rid, fid, line, kind, body FROM events WHERE instr(body, char(0))>0 OR instr(body, char(1))>0
        OR (kind='工具调用' AND (instr(body,'session-history')>0 OR instr(body,'recall.py')>0 OR instr(body,'amem')>0))
        OR (kind='工具返回' AND (instr(body,'词频 ')>0 OR instr(body,'-log.md｜')>0 OR instr(body,'原始记录｜')>0 OR instr(body,'轮（')>0 OR instr(body,'个会话')>0 OR instr(body,'archive/')>0)) ORDER BY fid`).all();
      let fid = null, near = [];
      for (const r of rows) {
        if (r.fid !== fid) { fid = r.fid; near = calls.all(fid).filter(c => mayEcho(c.body)); }
        const body = visible(r.body); // SQLite 的文本函数遇到 NUL 就停，后半段搜不到
        const before = r.kind === '工具返回' ? near.filter(c => c.line < r.line || (c.line === r.line && c.rid < r.rid)).slice(0, NEAR).map(c => c.body) : [];
        if (body !== r.body || quiet(r.kind, body, before) !== body) save.run(body, stored(r.kind, body, before), r.rid);
      }
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='reread'").get()) {
        db.exec("UPDATE evfiles SET rev='' WHERE fid IN (SELECT DISTINCT e.fid FROM events e JOIN reread r ON r.agent=e.agent AND r.session=e.session); DROP TABLE reread");
      }
      // 旧版不收没有换行的末行，也不再回头看：退回已读到的位置，下次核对时补读。
      db.exec('UPDATE evfiles SET size=done WHERE size>done');
      db.exec(`${dropFts('evterms')} ${createFts('evterms')}`);
      db.exec(`INSERT INTO evterms(rowid, normalized) SELECT e.rid, ${TEXT} || char(1,1) FROM events e`);
      db.prepare("UPDATE meta SET value=? WHERE key='events'").run(String(EVENTS_VERSION));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function ensureEvents(db, config) {
  db.exec('CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)');
  const get = key => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
  if (Number(get('events')) > EVENTS_VERSION) throw new Error('索引是更新版本的 session-history 建的，请更新本插件');
  if (get('events') === '2') upgradeEvents(db, get);
  const clockKey = `${config.timezone}|${config.dayStartHour}`;
  if (get('events') !== String(EVENTS_VERSION) || get('events_clock') !== clockKey) {
    db.exec(`DROP TABLE IF EXISTS events; DROP TABLE IF EXISTS evfiles; DROP TABLE IF EXISTS reread; ${dropFts('evterms')} ${createFts('evterms')}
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
  if (start && content[start - 1] !== 0x0a) { // 上次末行没有换行，这次补上了
    if (content[start] === 0x0d) start++;
    if (content[start] === 0x0a) start++;
  }
  // 末行没有换行：已是完整的 JSON 就收（会话收尾时常这样），没写完的留到下次。
  let end = content.lastIndexOf(0x0a) + 1;
  if (end < content.length && parseJson(content.subarray(end).toString('utf8')) !== undefined) end = content.length;
  if (end <= start) return { done: start, lines, lastMs, added: 0 };
  let added = 0, n = lines;
  const near = lines ? q.calls.all(fid).map(r => r.body).filter(mayEcho).slice(0, NEAR) : []; // 接着上次读：从库里找回之前的检索调用
  const rows = content.subarray(start, end).toString('utf8').split('\n');
  if (rows.at(-1) === '') rows.pop();
  for (const line of rows) {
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
      q.insert.run(eventId(agent, file, n, index), fid, n, agent, session, ms === null ? '' : clock.day(ms), ms, label, tool || '', body, stored(label, body, near));
      if (label === '工具调用' && mayEcho(body)) { near.unshift(body); near.length = Math.min(near.length, NEAR); }
      added++;
    }
  }
  return { done: end, lines: n, lastMs, added };
}

/**
 * 增量更新工具记录：按归档 manifest 逐个文件核对，新增或追加的部分抽出来入库。deadline 到了就停，下次接着做。
 * 每个文件一个事务，别的进程检索时不会被长时间挡住。返回 { files, added, pending }。
 */
export function updateEvents(home, config, db, { deadline = Infinity, beat = () => {} } = {}) {
  ensureEvents(db, config);
  const clock = createClock(config);
  const root = layout(home).archive;
  let folders = [];
  try { folders = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort(); } catch { /* 还没有归档 */ }
  const q = {
    state: db.prepare('SELECT * FROM evfiles WHERE agent=? AND file=?'),
    known: db.prepare('SELECT fid, file FROM evfiles WHERE agent=?'),
    add: db.prepare('INSERT INTO evfiles(agent, file, rev, size, done, lines, last_ms) VALUES(?,?,?,?,?,?,?)'),
    clear: { run: fid => { db.prepare(FTS_DROP).run(fid); db.prepare('DELETE FROM events WHERE fid=?').run(fid); } },
    calls: db.prepare(`SELECT body FROM events WHERE fid=? AND kind='工具调用' AND (instr(body,'search')>0 OR instr(body,'get')>0 OR instr(body,'outline')>0
      OR instr(body,'raw')>0 OR instr(body,'timeline')>0 OR instr(body,'sql')>0) ORDER BY line DESC, rid DESC`),
    // 进度之后的记录本不该有；有就是进度倒退过，连同全文索引一起清掉重抽，免得索引里留下找不到主的行。
    ahead: { run: (fid, line) => { db.prepare(`${FTS_DROP} AND e.line>?`).run(fid, line); db.prepare('DELETE FROM events WHERE fid=? AND line>?').run(fid, line); } },
    top: db.prepare('SELECT coalesce(max(rid), 0) n FROM events'),
    index: db.prepare(FTS_ADD),
    forget: db.prepare('DELETE FROM evfiles WHERE fid=?'),
    save: db.prepare('UPDATE evfiles SET rev=?, size=?, done=?, lines=?, last_ms=? WHERE fid=?'),
    insert: db.prepare('INSERT OR IGNORE INTO events(id,fid,line,agent,session,day,ms,kind,tool,body,normalized) VALUES(?,?,?,?,?,?,?,?,?,?,?)'),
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
        const rev = (latest ? String(entry.rev || 1) : `prev:${entry.rev || 1}`) + (PARSER[kind] ? `/p${PARSER[kind]}` : '');
        const size = latest ? entry.size : entry.prev[i].size;
        const st = q.state.get(agent, file);
        if (st && st.rev === rev && st.size === size) return;
        if (Date.now() >= deadline && st?.rev !== '') { pending++; return; } // 升级时点名要重抽的不拖到下次
        const content = readArchived(dir, file, entry);
        if (content.length < size) return; // 归档残缺：不动已抽出来的，也不记进度
        beat();
        db.exec('BEGIN IMMEDIATE');
        try {
          let start = 0, lines = 0, lastMs = null;
          const fid = st ? st.fid : Number(q.add.run(agent, file, rev, 0, 0, 0, null).lastInsertRowid);
          if (st && st.rev === rev && size > st.size) ({ done: start, lines, last_ms: lastMs } = st);
          else if (st) q.clear.run(fid);
          if (st) q.ahead.run(fid, lines);
          const skip = i < versions.length - 1 ? (current ??= new Set(readArchived(dir, entry.name, entry).toString('utf8').split('\n'))) : null;
          const before = q.top.get().n;
          const r = extract(db, q, { agent, session, file, fid, kind, content, start, lines, lastMs, clock, skip });
          q.index.run(fid, before);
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
