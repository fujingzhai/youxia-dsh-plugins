#!/usr/bin/env node
// Session History 命令行：检索各 agent 的历史对话，并管理整理、索引与技能接入。不调用模型。
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`Session History 需要 Node 22.15 以上（推荐 24，内置 SQLite 与 zstd），当前 ${process.version}。`);
  process.exit(3);
}
// node:sqlite 在 Node 22/23 会打一行 ExperimentalWarning，混进输出没用。
const emit = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
  if (type === 'ExperimentalWarning' && /SQLite/i.test(String(warning))) return;
  return emit.call(process, warning, ...rest);
};

const { resolveHome, loadConfig, saveConfig, layout, readJson, DEFAULTS } = await import('../lib/config.js');
const { connect, updateIndex } = await import('../lib/store.js');
const { search, get, parseDay, outline, timeline, resolveSessions, findChunk, parsePrivateEntry, sidMatches, isPrivate, UsageError } = await import('../lib/recall.js');
const { createClock } = await import('../lib/clock.js');
const { currentSessions } = await import('../lib/current.js');
const { locateByMatch, pickMatchedTarget, sourcePrivate } = await import('../lib/privacy.js');
const { raw, getEvent } = await import('../lib/raw.js');
const { sql } = await import('../lib/sql.js');
const { refresh, refreshIfStale, problems } = await import('../lib/refresh.js');
const { allSources, byId, byFolder, enabled } = await import('../lib/agents.js');
const { installSkill, logFolders, VERSION } = await import('../lib/skill.js');
const { skillStatus, link, linkAll, unlink } = await import('../lib/links.js');
const { tilde } = await import('../lib/files.js');
const { sessionLabeler, span } = await import('../lib/text.js');
const { existsSync, readdirSync } = await import('node:fs');
const { join } = await import('node:path');

const HELP = `Session History ${VERSION} — 各 agent 的历史对话检索（不调用模型）

检索
  search <词…> [--in all|talk|tools] [--agent A] [--since D] [--until D] [--session ID] [--role user|assistant]
         [--sort relevance|recent] [--limit 6] [--snippet 220] [--snippets] [--include-private] [--budget 2000]
  outline <会话ID|块ID> [--agent A] [--all] [--width 100] [--budget 3000]
  get <块ID|t工具记录ID…> [--context 1] [--budget 4000]
  raw <会话ID|块ID> <词…> [--agent A] [--width 200] [--budget 2000]
  timeline [--since D] [--until D] [--agent A] [--all] [--include-private] [--budget 3000]
  sql "<SELECT …>" [--limit 50] [--width 200] [--budget 3000] | sql --schema

管理
  private [list|add|remove] [ID…] [--agent A] [--match 文本] [--titles]  管理隐私会话标签（支持当前活跃会话）
  refresh [--agent A]     整理会话为日志并更新索引（只重读变过的会话）
  index                   只增量更新索引
  status                  数据目录、各 agent 与技能接入情况
  setup                   生成技能文件（SKILL.md、入口），首次使用先跑
  link <agent|all>        在 agent 的技能目录里建指向数据目录的软链
  unlink <agent>          移除上述软链
  config [键 [值]]        查看或修改设置

通用：--home DIR（数据目录，默认 ~/.session-history 或 $SESSION_HISTORY_HOME）  --no-refresh（检索前不补整理）
日期：YYYY-MM-DD、MM-DD、today、7d；--until 含当天。
词：一个参数一组，各组都要有；组内用 | 列任选其一的说法，这时空格属于短语。以 - 开头的词放在 -- 之后，选项写在 -- 前面：search --since 09-24 -- -w caffeinate。
凌晨 4 点（可设）前算前一天，时刻写作「次日01:30」；--since、--until 按同一口径。`;

// 各命令认的选项。写错的选项要当场说，不能悄悄忽略：结果看着正常，其实没按意思查。
const COMMON = ['home', 'no-refresh', 'help', 'agent'];
const OPTIONS = {
  search: ['in', 'since', 'until', 'session', 'role', 'sort', 'limit', 'snippet', 'snippets', 'include-private', 'budget'],
  outline: ['all', 'width', 'budget', 'include-private'], get: ['context', 'budget', 'include-private'], raw: ['width', 'budget', 'include-private'],
  timeline: ['since', 'until', 'all', 'include-private', 'budget'], sql: ['limit', 'width', 'budget', 'schema'],
  private: ['match', 'titles', 'json'], refresh: ['json'], status: ['json'],
};
const CHOICES = { in: ['all', 'talk', 'tools'], role: ['user', 'assistant'], sort: ['relevance', 'recent'] };
const BOOL = new Set(['snippets', 'all', 'no-refresh', 'json', 'help', 'schema', 'include-private', 'titles']);
const NUM = { limit: 6, snippet: 220, budget: null, context: 1, width: null };

const isOption = key => COMMON.includes(key) || Object.values(OPTIONS).some(list => list.includes(key));

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      const rest = argv.slice(i + 1), known = rest.filter(x => /^--/.test(x) && isOption(x.slice(2).split('=')[0]));
      // 选项写到 -- 后面就成了检索词。只查一个选项名是正常用法；换数据目录的写错了会查到别处去，直接报错。
      if (!args.home && rest.length > 1 && known.some(x => /^--home\b/.test(x))) throw new UsageError('--home 要写在 -- 前面');
      if (rest.length > 1 && known.length) args.swallowed = known;
      args._.push(...rest); break;
    }
    if (a.startsWith('--')) {
      const [key, inline] = a.slice(2).split(/=(.*)/s);
      if (BOOL.has(key)) { args[key] = true; continue; }
      if (!isOption(key)) { args[key] = true; continue; } // 不认识的不吃掉下一个词，稍后报错
      const value = inline ?? argv[++i];
      if (value === undefined) throw new UsageError(`--${key} 需要一个值`);
      args[key] = value;
    } else if (a === '-h') args.help = true;
    else args._.push(a);
  }
  for (const key of Object.keys(NUM)) if (args[key] !== undefined) {
    const n = Number(args[key]);
    if (!Number.isInteger(n)) throw new UsageError(`--${key} 应为整数`);
    args[key] = n;
  }
  return args;
}

/** --agent 收 Claude／claude／Claude Code 等写法，统一成日志文件夹名。 */
function findSource(value, config) {
  const v = String(value).toLowerCase().replace(/\s+/g, '');
  if (v === 'pi-roam') return byId('piroam', config);
  return allSources(config).find(s => s.id === v || s.folder.toLowerCase() === v || s.name.toLowerCase().replace(/\s+/g, '') === v);
}

function agentFolder(value, home, config) {
  if (!value) return null;
  const v = String(value).toLowerCase().replace(/\s+/g, '');
  const folders = [...new Set([...allSources(config).map(s => s.folder), ...logFolders(home)])];
  const hit = findSource(value, config)?.folder
    || folders.find(f => f.toLowerCase() === v);
  if (!hit) throw new UsageError(`--agent 可选：${folders.join('、')}`);
  return hit;
}

const mb = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`;

function withIndex(home, config, fn) {
  const db = connect(home);
  try { updateIndex(home, config, db); return fn(db); } finally { db.close(); }
}

/** 索引或日志存在时打开索引，否则传 null（允许在尚未整理的新数据目录里预先打隐私标签）。 */
function maybeIndex(home, config, fn) {
  if (!existsSync(layout(home).index) && !logFolders(home).length) return fn(null);
  return withIndex(home, config, fn);
}

function handlePrivate(home, config, rest, { agent, match, titles, json }) {
  const action = rest[0] || 'list';
  const targets = rest.slice(1);
  if (action === 'list') {
    const auto = new Set(sourcePrivate(home));
    const list = [...new Set([...config.privateSessions, ...auto])];
    if (json) return console.log(JSON.stringify(list, null, 2));
    if (!list.length) return console.log('当前没有隐私会话标记。\n用法：session-history private add <会话ID|块ID> [--agent A] 或 --match "<本场用户原话>"');
    return console.log(maybeIndex(home, config, db => {
      const label = db ? sessionLabeler(db) : null;
      const all = db ? db.prepare('SELECT * FROM sessions').all() : [];
      const lines = [`已标记 ${list.length} 条隐私会话${titles ? '' : '（默认不显示标题，加 --titles 查看）'}：`];
      if (auto.size) lines.push('  来源标记随原应用更新，private remove 只移除手工标签。');
      for (const item of list) {
        const key = auto.has(item) ? item + '（来源标记）' : item;
        const hits = all.filter(r => isPrivate(r.agent, r.session, [item]));
        if (!hits.length) lines.push(`  ${key}（尚未入库，整理后自动生效）`);
        else for (const r of hits) {
          lines.push(`  ${key}  →  ${span(r.first_day, r.last_day)} ${r.agent} ${label(r.agent, r.session)} ${r.turns}轮${titles ? `「${r.title}」` : ''}`);
        }
      }
      return lines.join('\n');
    }));
  }
  if (action === 'add') {
    if (!targets.length && !match) throw new UsageError('用法：private add <会话ID|块ID> […] [--agent A] 或 private add --match "<本场用户原话>" [--agent A]');
    const next = [...(config.privateSessions || [])];
    const report = maybeIndex(home, config, db => {
      const lines = [];
      if (match) {
        const { needle, hits, now } = locateByMatch(config, db, match, { agent });
        if (needle.length < 2) throw new UsageError('--match 文本太短，请提供本场对话里的一句具体原话');
        const res = pickMatchedTarget(hits, next, now);
        if (res.kind === 'none') throw new UsageError('未找到包含该句的会话；请确认 --agent 正确，或换一句本场用户原话。');
        if (res.kind === 'ambiguous') {
          throw new UsageError('匹配到多场未标记会话，请直接传 ID 或换一句本场更具体的原话：\n' + res.hits.slice(0, 8)
            .map(h => `  ${h.agent} ${h.session}${h.first_day ? ' ' + span(h.first_day, h.last_day) : ''}`).join('\n'));
        }
        const entry = `${res.hit.agent}:${res.hit.session}`;
        if (res.kind === 'already') lines.push(`已在隐私列表中：${entry}`);
        else {
          next.push(entry);
          const inDb = db ? resolveSessions(db, res.hit.session, res.hit.agent)[0] : null;
          lines.push(inDb
            ? `已标记隐私：${entry}（${span(inDb.first_day, inDb.last_day)} ${inDb.turns}轮）`
            : `已标记隐私：${entry}（尚未入库，整理后自动生效）`);
        }
      }
      for (const rawTarget of targets) {
        const clean = String(rawTarget).replace(/^[\[\] ]+|[\[\] ]+$/g, '');
        const parsed = parsePrivateEntry(clean);
        const scopedAgent = agent || (parsed?.agent ? agentFolder(parsed.agent, home, config) : null);
        const token = parsed?.agent ? parsed.sid : clean;
        if (!token || token.length < 6 || /\s/.test(token)) throw new UsageError(`无效的会话 ID（至少 6 位且不含空白）：${rawTarget}`);
        let hit = null;
        if (db) {
          let keys = resolveSessions(db, token, scopedAgent);
          if (!keys.length) { const chunk = findChunk(db, token, false); if (chunk) keys = resolveSessions(db, chunk.session, scopedAgent || chunk.agent); }
          if (keys.length > 1) {
            throw new UsageError(`有多个会话匹配 ${rawTarget}，请多给几位或加 --agent：\n` + keys.slice(0, 10)
              .map(k => `  ${k.agent} ${k.session} ${span(k.first_day, k.last_day)}${isPrivate(k.agent, k.session, next) ? ' [private]' : `「${k.title}」`}`).join('\n'));
          }
          hit = keys[0] || null;
        }
        const entry = hit ? `${hit.agent}:${hit.session}` : (scopedAgent ? `${scopedAgent}:${token}` : token);
        const dup = hit ? isPrivate(hit.agent, hit.session, next)
          : next.some(x => x.toLowerCase() === entry.toLowerCase() || (scopedAgent ? isPrivate(scopedAgent, token, [x]) : sidMatches(parsePrivateEntry(x)?.sid || x, token) && !parsePrivateEntry(x)?.agent));
        if (dup) { lines.push(`已在隐私列表中：${entry}`); continue; }
        next.push(entry);
        lines.push(hit
          ? `已标记隐私：${entry}（${span(hit.first_day, hit.last_day)} ${hit.turns}轮）`
          : `已标记隐私：${entry}（尚未入库，整理后自动生效）`);
      }
      return lines;
    });
    saveConfig(home, { privateSessions: next });
    return console.log(report.join('\n'));
  }
  if (action === 'remove' || action === 'rm' || action === 'del') {
    if (!targets.length && !match) throw new UsageError('用法：private remove <会话ID|块ID> […] [--agent A] 或 private remove --match "<原话>" [--agent A]');
    let list = [...(config.privateSessions || [])];
    const report = maybeIndex(home, config, db => {
      const lines = [];
      const removeTargets = [...targets];
      if (match) {
        const { needle, hits } = locateByMatch(config, db, match, { agent });
        if (needle.length < 2) throw new UsageError('--match 文本太短，请提供本场对话里的一句具体原话');
        const marked = hits.filter(h => isPrivate(h.agent, h.session, list));
        if (!marked.length) lines.push('未在隐私列表中找到匹配该句的会话');
        else if (marked.length > 1) {
          throw new UsageError('匹配到多场已标记隐私会话，请直接传 ID：\n' + marked.slice(0, 8).map(h => `  ${h.agent} ${h.session}`).join('\n'));
        } else removeTargets.push(`${marked[0].agent}:${marked[0].session}`);
      }
      for (const rawTarget of removeTargets) {
        const clean = String(rawTarget).replace(/^[\[\] ]+|[\[\] ]+$/g, '');
        const parsed = parsePrivateEntry(clean);
        const scopedAgent = agent || (parsed?.agent ? agentFolder(parsed.agent, home, config) : null);
        const token = parsed?.agent ? parsed.sid : clean;
        let hit = null;
        if (db) {
          let keys = resolveSessions(db, token, scopedAgent);
          if (!keys.length) { const chunk = findChunk(db, token, false); if (chunk) keys = resolveSessions(db, chunk.session, scopedAgent || chunk.agent); }
          if (keys.length === 1) hit = keys[0];
        }
        const removed = [];
        list = list.filter(item => {
          const sameRaw = item.toLowerCase() === clean.toLowerCase();
          const p = parsePrivateEntry(item);
          const agentOk = !scopedAgent || !p?.agent || p.agent.toLowerCase() === scopedAgent.toLowerCase();
          const matchHit = hit && isPrivate(hit.agent, hit.session, [item]);
          const matchToken = agentOk && p && sidMatches(p.sid, token);
          if (sameRaw || matchHit || matchToken) { removed.push(item); return false; }
          return true;
        });
        lines.push(removed.length ? `已取消隐私标记：${removed.join('、')}` : `未在隐私列表中找到：${rawTarget}`);
      }
      return lines;
    });
    saveConfig(home, { privateSessions: list });
    return console.log(report.join('\n'));
  }
  throw new UsageError(`未知子命令 private ${action}；用法：private [list|add|remove] [ID…] [--agent A] [--match 文本] [--titles]`);
}

function statusText(home) {
  const logDaysOf = folder => { try { return readdirSync(join(layout(home).logs, folder)).filter(f => f.endsWith('-log.md')).length; } catch { return 0; } };
  const config = loadConfig(home);
  const last = readJson(layout(home).status, null);
  const { agents, targets, links } = skillStatus(home, config);
  const lines = [`Session History ${VERSION}｜数据目录 ${tilde(home)}`];
  lines.push(last ? `最近整理 ${last.run}（${(last.ms / 1000).toFixed(1)} 秒）｜索引 ${last.index?.sessions ?? '?'} 个会话、${last.index?.files ?? '?'} 份日志` : '尚未整理过：先跑 refresh');
  const totals = Object.values(last?.archive || {});
  lines.push(!config.archive ? '原始记录归档：已关闭' : totals.length ? `原始记录归档：${totals.reduce((s, a) => s + a.files, 0)} 个文件（来源已删 ${totals.reduce((s, a) => s + a.gone, 0)}）· ${mb(totals.reduce((s, a) => s + a.bytes, 0))}` : '原始记录归档：待首次整理');
  // 与插件页同一份判定；各家的整理错误在下面各自那行显示，这里列其余的。
  const issues = problems(last);
  if (last) lines.push(issues.length ? `状态：${issues.length} 处问题` : '状态：正常');
  for (const p of issues.filter(x => x.scope !== 'agent')) lines.push(`  ${p.text}`);
  for (const a of agents.filter(x => x.installed || x.custom)) {
    const run = last?.agents?.[a.folder];
    const src = !a.installed ? '未检测到' : enabled(byId(a.id, config), config) ? (run ? (run.ok ? `${run.files} 个会话文件 · 日志 ${logDaysOf(a.folder)} 天` : `整理出错：${run.error}`) : '已启用，待整理') : '已检测到，未启用整理';
    const skill = { ready: `已接入（经 ${a.via}）`, missing: '待接入', conflict: `冲突：${a.conflict?.path}`, nodir: '不接入（未设技能目录）' }[a.state];
    lines.push(`  ${a.name.padEnd(12)} ${src}｜${skill}`);
  }
  for (const t of targets) lines.push(`  → 在 ${t.display} 建软链，${t.agents.join('、')} 即可接入：session-history link all`);
  for (const l of links) lines.push(`  软链 ${l.entry} → 数据目录（${l.agents.join('、')}）`);
  // 与插件页同一口径：日志文件夹对应的 agent 不在列表里（已卸载或不再支持）。
  const listed = new Set(agents.filter(x => x.installed || x.custom).map(x => x.folder));
  const legacy = logFolders(home).filter(f => !listed.has(f));
  if (legacy.length) lines.push(`  另有旧日志：${legacy.join('、')}（对应的 agent 已不在，日志照常检索）`);
  return lines.join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const [cmd, ...rest] = args._;
  if (!cmd || args.help || cmd === 'help') { console.log(HELP); return; }
  for (const key of Object.keys(args)) if (key !== '_' && key !== 'swallowed' && OPTIONS[cmd] && !COMMON.includes(key) && !OPTIONS[cmd].includes(key)) {
    throw new UsageError(`${cmd} 没有选项 --${key}${cmd === 'search' || cmd === 'raw' ? `；要查这个词本身，把它放在 -- 之后：${cmd} … -- --${key}` : ''}`);
  }
  for (const [key, list] of Object.entries(CHOICES)) if (args[key] !== undefined && !list.includes(args[key])) throw new UsageError(`--${key} 可选 ${list.join('、')}`);
  if (args.swallowed) console.log(`（-- 之后的 ${args.swallowed.join('、')} 当成了要查的词；选项要写在 -- 前面）`);
  const home = resolveHome(args.home);
  const config = loadConfig(home);
  const log = message => console.error(message);
  const ctx = { config, cmd: 'session-history', home };
  const agent = agentFolder(args.agent, home, config);
  // 查今天、昨天的事，半小时前的整理结果不够新：两分钟内没整理过就补一次（通常一两秒）。
  const recent = !!args.since && parseDay(args.since, createClock(config)) >= parseDay('1d', createClock(config));
  const ensure = () => {
    if (!args['no-refresh']) refreshIfStale({ home, fresh: recent });
    config.privateSessions.push(...sourcePrivate(home));
  };
  const budget = d => args.budget ?? d;
  if (args.budget !== undefined && args.budget < 200) throw new UsageError('budget 至少 200');
  if (args.limit !== undefined && args.limit < 1) throw new UsageError('limit 为正数');
  if (args.snippet !== undefined && args.snippet < 20) throw new UsageError('snippet 至少 20');
  switch (cmd) {
    case 'search':
      ensure();
      return console.log(withIndex(home, config, db => search(db, { query: rest, agent, since: args.since, until: args.until, session: args.session,
        role: args.role, in: args.in, sort: args.sort || 'relevance', limit: args.limit ?? null, snippet: args.snippet ?? 220, snippets: !!args.snippets,
        includePrivate: !!args['include-private'], current: currentSessions(), budget: budget(2000) }, ctx)));
    case 'get': {
      const ids = [...new Set(rest)];
      if (!ids.length) throw new UsageError('用法：get <块ID> [块ID…]');
      ensure();
      // 一次给几个 ID：预算平分，每个至少 240；放不下的列出来，不硬挤。有一个不对不影响其余。
      const total = budget(4000), fits = Math.max(1, Math.floor(total / 240));
      const now = ids.slice(0, fits), left = ids.length - now.length;
      const note = left ? `（预算只够读 ${now.length} 个，另有 ${left} 个未读：加 --budget 或分几次）` : '';
      const each = Math.floor((total - note.length) / now.length) - 2;
      const one = (db, id) => (/^\[?t/i.test(id) ? getEvent : get)(db, { id, context: args.context ?? (ids.length > 1 ? 0 : 1), budget: each }, ctx);
      return console.log(withIndex(home, config, db => ids.length === 1 ? one(db, ids[0]) : [...now.map(id => {
        try { return one(db, id); } catch (error) { if (error instanceof UsageError) return `${id}：${error.message}`; throw error; }
      }), ...(note ? [note] : [])].join('\n\n')));
    }
    case 'outline':
      if (!rest[0]) throw new UsageError('用法：outline <会话ID|块ID>');
      ensure();
      return console.log(withIndex(home, config, db => outline(db, { target: rest[0], agent, all: !!args.all, includePrivate: !!args['include-private'], width: args.width ?? 100, budget: budget(3000) }, ctx)));
    case 'raw':
      if (rest.length < 2) throw new UsageError('用法：raw <会话ID|块ID> <词…>');
      ensure();
      return console.log(withIndex(home, config, db => raw(db, { target: rest[0], query: rest.slice(1), agent, includePrivate: !!args['include-private'], width: args.width ?? 200, budget: budget(2000) }, ctx)));
    case 'sql':
      if (!args.schema && !rest.length) throw new UsageError('用法：sql "SELECT …"；sql --schema 看表结构与示例');
      if (!args.schema) { ensure(); withIndex(home, config, () => null); }
      return console.log(sql(home, { query: rest.join(' '), schema: !!args.schema, limit: args.limit ?? 50, width: args.width ?? 200, budget: budget(3000) }));
    case 'timeline':
      ensure();
      return console.log(withIndex(home, config, db => timeline(db, { since: args.since, until: args.until, agent, all: !!args.all, includePrivate: !!args['include-private'], budget: budget(3000) }, ctx)));
    case 'private':
      return handlePrivate(home, config, rest, { agent, match: args.match, titles: !!args.titles, json: !!args.json });
    case 'index':
      return console.log(JSON.stringify(updateIndex(home, config)));
    case 'refresh': {
      const only = agent ? [byFolder(agent, config)?.id].filter(Boolean) : null;
      const status = refresh({ home, only, log });
      const issues = problems(status);
      // 与插件页、status 同一份判定：有任何一处问题就以 1 退出（--json 也一样，宿主据输出内容显示问题）。
      if (issues.length) process.exitCode = 1;
      if (args.json) return console.log(JSON.stringify({ ...status, problems: issues }, null, 2));
      if (status.skipped) return console.log(status.reason);
      const archived = a => a && (a.new || a.append || a.rewrite || a.pending) ? ` · 归档 ${[a.new && `新增 ${a.new}`, a.append && `追加 ${a.append}`, a.rewrite && `改写 ${a.rewrite}`, a.pending && `待补 ${a.pending}`].filter(Boolean).join('、')}` : '';
      for (const [name, r] of Object.entries(status.agents)) console.log(`${name}: ${r.ok ? `OK 会话文件 ${r.files}（重读 ${r.parsed}）· 日志 ${r.days} 天 · 变更 ${r.changed} 天${r.restored ? ` · 从归档还原 ${r.restored}` : ''}${archived(r.archive)}` : 'ERROR ' + r.error}`);
      console.log(`索引: ${status.index.ok ? `${status.index.sessions} 个会话 · 更新 ${status.index.updated} 份` : 'ERROR 日志已保存，索引没更新上：' + status.index.error}｜${(status.ms / 1000).toFixed(1)} 秒`);
      const totals = Object.values(status.archive || {});
      if (totals.length) console.log(`归档: ${totals.reduce((s, a) => s + a.files, 0)} 个文件 · ${mb(totals.reduce((s, a) => s + a.bytes, 0))}${status.events?.ok && !status.events.skipped ? `｜工具记录新增 ${status.events.added} 条${status.events.pending ? `，待补 ${status.events.pending} 个文件` : ''}` : ''}`);
      for (const p of issues.filter(x => x.scope === 'events')) console.log(p.text);
      for (const p of issues.filter(x => x.scope === 'skill' || x.scope === 'git')) console.log(p.text);
      const warnings = Object.values(status.agents).flatMap(r => r.warnings || []);
      if (warnings.length) console.error(warnings.slice(0, 20).join('\n') + (warnings.length > 20 ? `\n……另有 ${warnings.length - 20} 条` : ''));
      return;
    }
    case 'status':
      return console.log(args.json ? JSON.stringify({ home, config, last: readJson(layout(home).status, null), agents: skillStatus(home, config) }, null, 2) : statusText(home));
    case 'setup': {
      const r = installSkill(home);
      console.log(`技能文件已${r.changed.length ? '更新：' + r.changed.join('、') : '是最新'}｜${tilde(layout(home).skill)}`);
      console.log(statusText(home));
      if (!readJson(layout(home).status)) console.log('\n下一步：session-history refresh（首次整理全部历史，可能要一两分钟）');
      return;
    }
    case 'link': {
      if (!rest[0]) throw new UsageError('用法：link <agent|all>');
      installSkill(home);
      const results = rest[0] === 'all' ? linkAll(home, config) : [link(home, findSource(rest[0], config)?.id || rest[0], config)];
      if (!results.length) console.log('所有检测到的 agent 技能都已生效。');
      for (const r of results) console.log(r.error ? `失败：${r.error}` : r.changed ? `已建软链 ${r.entry}（${r.agents.join('、')} 生效）` : `已生效（经 ${r.via}）`);
      return;
    }
    case 'unlink': {
      if (!rest[0]) throw new UsageError('用法：unlink <agent>');
      const id = findSource(rest[0], config)?.id || rest[0];
      const r = unlink(home, id, config);
      return console.log(`已移除 ${r.removed.join('、')}${r.affects.length ? `；共用该目录的 ${r.affects.join('、')} 也随之看不到` : ''}`);
    }
    case 'config': {
      if (!rest.length) return console.log(JSON.stringify(config, null, 2));
      const [key, ...value] = rest;
      if (!(key in DEFAULTS) || key === 'agents') throw new UsageError(`可改的键：${Object.keys(DEFAULTS).filter(k => k !== 'agents').join('、')}（agents 请直接编辑 config.json）`);
      if (!value.length) return console.log(JSON.stringify(config[key]));
      let parsed = value.join(' ');
      try { parsed = JSON.parse(parsed); } catch { /* 当字符串 */ }
      const next = saveConfig(home, { [key]: parsed });
      installSkill(home);
      return console.log(`${key} = ${JSON.stringify(next[key])}`);
    }
    default:
      throw new UsageError(`未知命令 ${cmd}；session-history help 查看用法`);
  }
}

try { await main(); }
catch (error) {
  if (error instanceof UsageError) { console.error(error.message); process.exit(2); }
  console.error(`Session History 出错：${error.stack || error.message}`);
  process.exit(1);
}
