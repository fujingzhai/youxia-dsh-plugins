// 整理：各 agent 会话 → 原始记录归档 → 每天一份清洗日志，再增量更新索引与工具记录。全程不调用模型。
// 只重解析变过的会话文件（按 mtime＋大小），其余用缓存；每次仍按全部会话重新渲染并与既有日志逐日比对，
// 内容有变化才原子替换——旧会话补写、迟到的历史消息都能发现。
// 来源里已没有的会话：归档里有就从归档还原后照常整理（清洗规则更新了也能重新生成）；归档之前就没了的，旧日志段原样保留。
import { mkdirSync, writeFileSync, readFileSync, unlinkSync, existsSync, statSync, readdirSync, utimesSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { allSources, pathsOf, enabled } from './agents.js';
import { layout, loadConfig, readJson } from './config.js';
import { createClock } from './clock.js';
import { retitle, preserveMissing, atomicWrite, dropSections } from './markdown.js';
import { signature } from './files.js';
import { strip } from './py.js';
import { updateIndex, connect } from './store.js';
import { installSkill } from './skill.js';
import { VERSION } from './engine.js';
import { syncSource, loadManifest, manifestPath, keyOf, orphans, materialize, sidsOf, summary } from './archive.js';
import { updateEvents } from './events.js';
import { syncSourcePrivacy } from './privacy.js';

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

const OLD_STALE_MS = 60 * 60 * 1000;

/** 把内容连同文件一起建好，已有同名文件就失败；别人看到它时内容总是完整的。 */
function publish(path, text) {
  const temp = `${path}.${process.pid}`;
  writeFileSync(temp, text);
  try { linkSync(temp, path); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    // 不支持硬链接的盘：退回直接新建。
    try { writeFileSync(path, text, { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  } finally { try { unlinkSync(temp); } catch { /* 已不在 */ } }
}

/**
 * 互斥：上一轮没结束就返回 null。真正的锁是 SQLite 的写锁，进程一退出系统就放掉，不靠猜谁还活着。
 * 旁边照旧放一份带 pid 的锁文件，与 0.7 及更早的版本互斥（两个宿主可能装着不同版本）：它们在跑就让，
 * 它们见锁文件十分钟没动静会来抢，所以整理途中不时 beat() 一下。
 */
export function acquireLock(path) {
  mkdirSync(join(path, '..'), { recursive: true });
  const db = new DatabaseSync(`${path}.sqlite3`, { timeout: 0 });
  const free = () => { try { db.close(); } catch { /* 已关 */ } };
  const ours = () => { const held = readJson(path, null); return held?.lock === 'sqlite' && held.pid === process.pid; };
  try {
    db.exec('BEGIN IMMEDIATE');
    const text = JSON.stringify({ pid: process.pid, at: Date.now(), lock: 'sqlite' });
    for (let attempt = 0; !publish(path, text); attempt++) {
      let age = Infinity;
      try { age = Date.now() - statSync(path).mtimeMs; } catch { /* 刚被放掉 */ }
      const held = readJson(path, {});
      // 新版写的必是残留（SQLite 锁在自己手里）。旧版的：进程还在就让；没有 pid 的是它刚建好、还没写进去。
      if (attempt > 3 || (held?.lock !== 'sqlite' && (held?.pid ? alive(held.pid) && age < OLD_STALE_MS : age < 10000))) { free(); return null; }
      try { unlinkSync(path); } catch { /* 已不在 */ }
    }
  } catch (error) { free(); if (/locked|busy/i.test(error.message)) return null; throw error; }
  let last = Date.now();
  const release = () => { try { if (ours()) unlinkSync(path); } catch { /* 已不在 */ } free(); };
  release.beat = () => {
    if (Date.now() - last < 30000) return;
    last = Date.now();
    try { if (ours()) utimesSync(path, new Date(), new Date()); } catch { /* 已不在 */ }
  };
  return release;
}

function openCache(path) {
  mkdirSync(join(path, '..'), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=60000;
    CREATE TABLE IF NOT EXISTS parsed(agent TEXT, path TEXT, sig TEXT, version INTEGER, data TEXT, PRIMARY KEY(agent, path));`);
  return db;
}

function logPath(dirs, source, day) {
  return join(dirs.logs, source.folder, `${day}-${source.folder.toLowerCase()}-log.md`);
}

/** 清洗一家：返回统计；单个文件解析失败时沿用缓存，不阻断其他文件。deadline 到了，归档留到下次接着做。 */
export function cleanSource(source, { home, config, cache, clock, log = () => {}, deadline = Infinity, beat = () => {} }) {
  const dirs = layout(home);
  const options = { ...(config.agents[source.id] || {}), excludeCwds: config.excludeCwds };
  const paths = pathsOf(source, config);
  const list = source.files(paths);
  const cached = new Map(cache.prepare('SELECT path, sig, version, data FROM parsed WHERE agent=?').all(source.id).map(r => [r.path, r]));
  const upsert = cache.prepare('INSERT OR REPLACE INTO parsed(agent, path, sig, version, data) VALUES(?,?,?,?,?)');
  const entries = [], warnings = [];
  const batch = new Map();
  let parsed = 0;
  cache.exec('BEGIN IMMEDIATE');
  try {
    for (const path of list) {
      let sig, info;
      const row = cached.get(path);
      let data;
      try {
        info = source.metadata?.(path, batch);
        sig = (source.signature || signature)(path, info);
        if (row && row.sig === sig && row.version === source.version) data = JSON.parse(row.data);
        else {
          data = source.parse(path, info);
          upsert.run(source.id, path, sig, source.version, JSON.stringify(data));
          parsed++;
        }
      } catch (error) {
        warnings.push(`解析失败 ${path}：${error.message}`);
        if (!row) continue;
        data = JSON.parse(row.data);
        sig = null;
      }
      if (data.warnings?.length) warnings.push(...data.warnings);
      entries.push({ path, data, sig, info });
    }
    cache.exec('COMMIT');
  } catch (error) {
    cache.exec('ROLLBACK');
    throw error;
  }
  // 原始记录归档：先把在用的会话文件存好，再看哪些会话只剩归档。
  const archiveDir = join(dirs.archive, source.folder);
  let archive = null;
  if (config.archive) {
    try { archive = syncSource(source, { dir: archiveDir, base: paths.base, entries, options, clock, userLabel: config.userLabel, deadline, beat }); }
    catch (error) { warnings.push(`归档出错：${error.message}`); }
  }
  const manifest = archive?.manifest || (existsSync(manifestPath(archiveDir)) ? loadManifest(archiveDir) : null);
  const present = new Set(list);
  let restored = 0;
  if (manifest) {
    const livePaths = new Set(list);
    const liveSids = new Set();
    const unknown = [];
    for (const e of entries) {
      const sids = manifest.files[keyOf(e.path, paths.base)]?.sids;
      if (sids) for (const s of sids) liveSids.add(s); else unknown.push(e);
    }
    let candidates = orphans(manifest, livePaths, liveSids);
    if (candidates.length && unknown.length) {
      // 在用但还没归档的文件（归档关着或这轮没做完）也可能就是那场会话的新位置，算上它们再判断。
      for (const e of unknown) for (const s of sidsOf(source, e, options, clock, config.userLabel)) liveSids.add(s);
      candidates = orphans(manifest, livePaths, liveSids);
    }
    if (candidates.length) {
      cache.exec('BEGIN IMMEDIATE');
      try {
        for (const { key, entry } of candidates) {
          const sig = `archive:${entry.rev}:${entry.size}:${String(entry.tail).slice(0, 16)}`;
          const row = cached.get(entry.src);
          let data;
          if (row && row.sig === sig && row.version === source.version) data = JSON.parse(row.data);
          else {
            let restore = null;
            try {
              restore = materialize(archiveDir, manifest, key, dirs.scratch);
              data = source.parseArchive ? source.parseArchive(restore.path, entry.info) : source.parse(restore.path);
              upsert.run(source.id, entry.src, sig, source.version, JSON.stringify(data));
              parsed++;
            } catch (error) { warnings.push(`从归档还原失败 ${entry.src}：${error.message}`); continue; }
            finally { restore?.cleanup(); }
          }
          present.add(entry.src);
          entries.push({ path: entry.src, data });
          restored++;
        }
        cache.exec('COMMIT');
      } catch (error) { cache.exec('ROLLBACK'); throw error; }
    }
  }
  const drop = cache.prepare('DELETE FROM parsed WHERE agent=? AND path=?');
  for (const path of cached.keys()) if (!present.has(path)) drop.run(source.id, path);
  const { turns, titles, count, privacy } = source.build(entries, options, paths);
  if (privacy) syncSourcePrivacy(home, source.folder, privacy);
  const bodies = source.render(turns, clock, config.userLabel);
  let changed = 0, kept = 0;
  for (const day of [...bodies.keys()].sort()) {
    let body = retitle(bodies.get(day), titles);
    const path = logPath(dirs, source, day);
    const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
    if (old) {
      const [merged, missing] = preserveMissing(old, body, source.format || source.id);
      if (missing) { warnings.push(`${day}：来源缺失 ${missing} 个既有会话，保留其旧日志。`); kept += missing; }
      body = merged;
    }
    if (strip(body) && old !== body) {
      if (body.length < old.length) log(`NOTICE ${day}: 正文缩短 ${old.length} -> ${body.length} 字符（来源修订或清洗规则变化）。`);
      atomicWrite(path, body);
      changed++;
    }
  }
  if (!bodies.size) warnings.push('无可提取内容；既有日志保持原样，请核查来源是否仍可用。');
  const sids = new Set(turns.map(t => t[3]));
  const archived = archive && (({ manifest: _, ...rest }) => rest)(archive);
  return { files: list.length, parsed, records: count, days: bodies.size, changed, preserved: kept, restored, warnings, sids, ...(archived ? { archive: archived } : {}) };
}

/**
 * 0.4.0 以前插件装在新版 LobsterAI 里时，DSH 来源跟着 LobsterAI 改过的 DSH_HOME 读到了 LobsterAI 的会话，写进了 DSH 日志。
 * 这些会话现在由 LobsterAI 来源从同一批原始文件整理进 LobsterAI 日志，DSH 日志里的同 ID 段去掉，免得检索出两份。
 * 只认这次刚整理进 LobsterAI 日志的会话 ID；段删光的日志文件一并移除。
 */
function unfileFromDsh(dirs, sids) {
  const folder = join(dirs.logs, 'DSH');
  if (!sids?.size || !existsSync(folder)) return 0;
  let removed = 0;
  for (const name of readdirSync(folder).filter(f => f.endsWith('-log.md')).sort()) {
    const path = join(folder, name);
    const [body, n] = dropSections(readFileSync(path, 'utf8'), sids);
    if (!n) continue;
    removed += n;
    if (strip(body)) atomicWrite(path, body); else unlinkSync(path);
  }
  return removed;
}

function snapshot(home, clock) {
  if (!existsSync(join(home, '.git'))) return { ok: false, reason: '数据目录不是 Git 仓库' };
  const git = args => spawnSync('git', ['-C', home, ...args], { encoding: 'utf8' });
  const spec = ':(glob)logs/**';
  if (git(['add', '-A', '--', spec]).status !== 0) return { ok: false, reason: 'git add 失败' };
  if (git(['diff', '--cached', '--quiet', '--', spec]).status === 0) return { ok: true, committed: false };
  const r = git(['commit', '-q', '-m', `日志快照 ${clock.iso().slice(0, 16).replace('T', ' ')}`, '--', spec]);
  return { ok: r.status === 0, committed: r.status === 0 };
}

/**
 * 整理全部（或 only 指定的）agent，然后更新索引、按需提交快照、重写 SKILL.md。
 * 返回状态对象；已有整理在跑时返回 { skipped: true }。
 */
export function refresh({ home, only = null, log = () => {}, engine = null, budgetMs = Infinity } = {}) {
  const dirs = layout(home);
  const release = acquireLock(dirs.lock);
  if (!release) return { skipped: true, reason: '已有整理在运行' };
  const started = Date.now();
  const deadline = started + budgetMs;
  try {
    const config = loadConfig(home);
    const clock = createClock(config);
    const cache = openCache(dirs.cache);
    const agents = {};
    try {
      for (const source of allSources(config)) {
        if (only && !only.includes(source.id)) continue;
        if (!enabled(source, config)) continue;
        const t = Date.now();
        release.beat();
        try {
          const { sids, ...stats } = cleanSource(source, { home, config, cache, clock, log, deadline, beat: release.beat });
          agents[source.folder] = { ok: true, ...stats, ms: Date.now() - t };
          if (source.id === 'lobsterai') {
            const moved = unfileFromDsh(dirs, sids);
            if (moved) { agents[source.folder].unfiled = moved; log(`DSH 日志里去掉 ${moved} 段归属 LobsterAI 的会话。`); }
          }
        } catch (error) { agents[source.folder] = { ok: false, error: error.message, ms: Date.now() - t }; }
        log(`${source.folder}: ${agents[source.folder].ok ? 'OK' : 'ERROR ' + agents[source.folder].error}`);
      }
    } finally { cache.close(); }
    const previous = readJson(dirs.status, {});
    release.beat();
    let index;
    try { index = { ok: true, ...updateIndex(home, config) }; }
    // 写入失败会整体回滚，检索仍用上次的索引；计数也沿用上次的，面板不至于显示成空。
    catch (error) { index = { ok: false, error: error.message, sessions: previous.index?.sessions, files: previous.index?.files }; }
    // 工具记录：从归档增量抽取。出错不影响对话检索。
    // 工具记录与对话索引同库：索引都打不开时不再另报一处问题。
    let events = index.ok ? undefined : { ok: true, skipped: true };
    release.beat();
    if (index.ok) try {
      const db = connect(home);
      try { events = { ok: true, ...updateEvents(home, config, db, { deadline, beat: release.beat }) }; } finally { db.close(); }
    } catch (error) { events = { ok: false, error: error.message }; }
    const archive = summary(dirs.archive);
    const git = config.gitSnapshots ? snapshot(home, clock) : null;
    let skill = null;
    try { skill = installSkill(home, { engine }); } catch (error) { skill = { ok: false, error: error.message }; }
    const status = { version: VERSION, run: clock.iso(), ms: Date.now() - started, agents, index, events, archive, ...(git ? { git } : {}), skill };
    if (only) status.agents = { ...(previous.agents || {}), ...agents };
    atomicWrite(dirs.status, JSON.stringify(status, null, 2) + '\n');
    return status;
  } finally { release(); }
}

/**
 * 一次整理留下的问题：CLI 的输出与退出码、status、插件页都按这一份判断是否正常。
 * scope：agent（某一家整理出错）、index（日志已写好、索引没更新上）、skill、git。
 */
export function problems(status) {
  if (!status || status.skipped) return [];
  const out = [];
  for (const [name, r] of Object.entries(status.agents || {})) {
    if (r && r.ok === false) out.push({ scope: 'agent', agent: name, text: `${name} 整理出错：${r.error}` });
    if (r?.archive?.damaged) out.push({ scope: 'archive', agent: name, text: `${name} 有 ${r.archive.damaged} 个归档文件不完整，来源也已不在，补不回来；已整理的日志照旧保留` });
  }
  if (status.index && status.index.ok === false) out.push({ scope: 'index', text: `日志已保存，检索索引更新失败（检索仍用上次的索引）：${status.index.error}` });
  if (status.events && status.events.ok === false) out.push({ scope: 'events', text: `工具记录索引更新失败（对话检索不受影响）：${status.events.error}` });
  if (status.skill && status.skill.ok === false) out.push({ scope: 'skill', text: `技能文件写入失败：${status.skill.error}` });
  if (status.git && status.git.ok === false) out.push({ scope: 'git', text: `日志快照失败：${status.git.reason || status.git.error || 'git 出错'}` });
  return out;
}

const FRESH_MINUTES = 2;
/** 距上次整理超过 staleMinutes（fresh：查当天内容时两分钟）才补整理；拿不到锁（别处正在整理）就直接用现有索引。 */
export function refreshIfStale({ home, log, engine, fresh = false } = {}) {
  const config = loadConfig(home);
  if (!config.staleMinutes) return null;
  const last = readJson(layout(home).status, {})?.run;
  if (last && Date.now() - Date.parse(last) < (fresh ? Math.min(FRESH_MINUTES, config.staleMinutes) : config.staleMinutes) * 60000) return null;
  // 检索前顺手补的这一次不让人久等：归档与工具记录做不完的留给下次（日志照常整理完）。
  return refresh({ home, log, engine, budgetMs: 8000 });
}
