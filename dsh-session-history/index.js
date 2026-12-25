// DSH 宿主半边：插件页的管理接口、DSH 运行期间的定时整理、启动时生成技能文件，并把技能直接提供给宿主。
// 宿主可以是 DSH，也可以是内嵌 DSH 引擎的新版 LobsterAI。
// 数据目录（默认 ~/.session-history）与插件包分开：卸载、更新、重装插件都不动日志与设置。
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveHome, loadConfig, saveConfig, layout, readJson } from './lib/config.js';
import { SOURCES, FORMATS, enabled, byId, allSources, customSource, folderFor } from './lib/agents.js';
import { installSkill, skillMarkdown, logFolders, findNode, gitExclude, VERSION } from './lib/skill.js';
import { engineFor } from './lib/engine.js';
import { skillStatus, linkTarget, linkAll, unlinkTarget } from './lib/links.js';
import { tilde, expand, isDir } from './lib/files.js';
import { hostAgent } from './lib/sources/lobster-home.js';
import { createProvider, readSkill } from './lib/provider.js';
import { scan } from './lib/scan.js';
import { problems } from './lib/refresh.js';

export const name = 'session-history';
export const ROUTE = '/youxia-session-history/api';

/** 插件配置只有一项：数据目录。其余设置存在数据目录的 config.json，跟数据走。 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-session-history',
    validate(value) {
      const v = value ?? {};
      if (typeof v !== 'object' || Array.isArray(v)) return { issues: [{ message: 'config must be an object' }] };
      for (const key of Object.keys(v)) if (key !== 'home') return { issues: [{ message: `unknown key "${key}"` }] };
      if (v.home !== undefined && (typeof v.home !== 'string' || !v.home.trim())) return { issues: [{ message: 'home must be a non-empty string' }] };
      return { value: { home: v.home?.trim() } };
    },
  },
};

const invalid = (message, status = 400) => Object.assign(new Error(message), { status });

// DSH 0.2.3 起 WebServer 先按路由准入（默认 required），handler 第三个参数就是准入的 Peer；
// 此时再调 connection.admit 还得另外注入 connection.authentication，所以直接认这个 Peer。旧版不传 Peer，仍自己 admit。
function authorize(ctx, req, peer) {
  if (peer !== undefined) {
    if (peer?.principal?.kind !== 'owner') throw invalid('仅限已认证的 owner', 403);
    return;
  }
  const connection = ctx.get('connection');
  if (!connection?.admit) throw invalid('认证服务不可用', 503);
  const admission = connection.admit(req);
  if (!admission || 'rejection' in admission || admission.peer?.principal?.kind !== 'owner') throw invalid('仅限已认证的 owner', 403);
}

async function body(req) {
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw invalid('只接受 application/json', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw invalid('请求体过大', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw invalid('JSON 格式错误'); }
}

/** 整理放子进程：要读几百 MB 会话、建索引，不能卡住 DSH 宿主。 */
export function createRunner(home, { node = findNode(), engine = null, onDone = () => {} } = {}) {
  let running = null;
  return {
    get running() { return !!running; },
    run() {
      if (running) return running;
      running = new Promise(resolve => {
        const child = spawn(node, [engine || engineFor(home), 'refresh', '--json', '--home', home], {
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        let out = '', err = '';
        child.stdout.on('data', c => { out += c; });
        child.stderr.on('data', c => { err = (err + c).slice(-4000); });
        child.on('error', error => resolve({ ok: false, error: error.message }));
        child.on('close', code => {
          let status = null;
          try { status = JSON.parse(out); } catch { /* 非 JSON 输出 */ }
          // 拿到状态就算跑完了：某一家或索引出错时引擎以 1 退出，问题写在状态里，由插件页显示。
          resolve(status ? { ok: true, status } : { ok: false, error: (err || out || `退出码 ${code}`).trim().slice(-800) });
        });
      }).finally(() => { running = null; try { onDone(); } catch { /* 通知失败不影响整理结果 */ } });
      return running;
    },
  };
}

/** host：插件所在宿主的 agent id，它经插件直接拿到技能，面板上显示已接入。 */
export function snapshot(home, runner, { host = null } = {}) {
  // 打开插件页时也同步一次技能文件：新装的 agent 立刻反映到 SKILL.md（内容没变不写盘）。
  try { installSkill(home); } catch { /* 写不了也不影响读状态 */ }
  const config = loadConfig(home);
  const last = readJson(layout(home).status, null);
  const status = skillStatus(home, config, { provided: host });
  const sources = new Map(allSources(config).map(source => [source.id, source]));
  const shown = status.agents.filter(a => a.installed || a.custom).map(a => {
    const source = sources.get(a.id);
    const run = last?.agents?.[a.folder] || null;
    return { ...a, enabled: enabled(source, config), sessions: (roots => roots.filter(isDir).map(tilde).join('、') || tilde(roots[0]))(source.locate(process.env, config.agents?.[a.id] || {}).roots),
      run: run && { ok: run.ok, files: run.files, days: run.days, error: run.error || null },
      logDays: logDays(home, a.folder),
      ...(a.custom ? { def: config.custom.find(c => c.id === a.id) } : {}) };
  });
  // 只剩旧日志：日志文件夹对应的 agent 不在列表里（已卸载，或来自不再支持的来源）。新用户一般没有。
  const listed = new Set(shown.map(a => a.folder));
  return {
    version: VERSION, home: tilde(home), homeAbs: home, host, config, last, problems: problems(last), running: runner?.running ?? false,
    agents: shown,
    targets: status.targets, links: status.links, conflicts: status.conflicts,
    legacy: logFolders(home).filter(f => !listed.has(f)),
    formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label, dir: f.dir, layout: f.layout, example: f.example })),
    git: existsSync(join(home, '.git')),
    skill: skillMarkdown(home, { config }),
  };
}

/** 日志里实际有的天数（含来源已删、照常保留的旧日志）。 */
function logDays(home, folder) {
  const dir = join(layout(home).logs, folder);
  try { return readdirSync(dir).filter(f => f.endsWith('-log.md')).length; } catch { return 0; }
}

/** 检查自定义 agent 的会话目录：存在与否、按所选格式能找到几个会话文件。 */
export function probe(format, sessions) {
  if (!FORMATS[format]) throw invalid('未知的会话格式');
  const path = expand(String(sessions || '').trim());
  if (!path) throw invalid('请填写会话目录');
  if (!isDir(path)) return { exists: false, files: 0, path: tilde(path) };
  const source = customSource({ id: 'probe', folder: 'probe', name: 'probe', format, sessions: path });
  const files = source.files(source.locate());
  // 只看文件名分不出格式（几家的目录结构相近），抽几个实际解析，能解析出对话才算对。
  let turns = 0;
  for (const file of files.slice(0, 5)) {
    try { const data = source.parse(file); turns += (data.turns || data.records || data.sessions || []).length; } catch { /* 解析失败按 0 计 */ }
  }
  return { exists: true, files: files.length, turns, path: tilde(path), sample: files[0] ? tilde(files[0]) : null };
}

function gitInit(home) {
  if (existsSync(join(home, '.git'))) return;
  return new Promise((resolve, reject) => {
    const r = spawn('git', ['init', '-q', home], { stdio: 'ignore', windowsHide: true });
    r.on('error', () => reject(invalid('找不到 git：请先安装 Git 再开启快照', 400)));
    r.on('close', code => {
      if (code !== 0) return reject(invalid(`git init 失败（退出码 ${code}）`, 500));
      gitExclude(home, { init: true });
      resolve();
    });
  });
}

function openFolder(path) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [path]] : process.platform === 'win32' ? ['explorer', [path]] : ['xdg-open', [path]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => {}); // 没有文件管理器（如精简 Linux）时静默
  child.unref();
}

/** onChange：技能文件或软链可能变了，提醒宿主的技能注册表重新列举。 */
export async function command(home, runner, input, { host = null, onChange = () => {} } = {}) {
  const op = input?.op;
  const config = loadConfig(home);
  const view = () => snapshot(home, runner, { host });
  switch (op) {
    case 'refresh': {
      const r = await runner.run();
      if (!r.ok) throw invalid(`整理失败：${r.error || '见状态'}`, 500);
      return view();
    }
    case 'linkTarget': linkTarget(home, String(input.key), config, { provided: host }); break;
    case 'linkAll': linkAll(home, config, { provided: host }); break;
    case 'unlinkTarget': unlinkTarget(home, String(input.key), config); break;
    case 'probe': return { probe: probe(input.format, input.sessions) };
    case 'scan': return { ...view(), found: scan(config) };
    case 'addCustom': {
      const name = String(input.name || '').trim();
      if (!name || name.length > 24 || /[\n#]/.test(name)) throw invalid('名称须为 1–24 个字，不含 # 与换行');
      const result = probe(input.format, input.sessions);
      if (!result.exists) throw invalid(`会话目录不存在：${result.path}`);
      const def = { name, format: input.format, sessions: String(input.sessions).trim(), ...(input.skills?.trim() ? { skills: input.skills.trim() } : {}) };
      saveConfig(home, { custom: [...config.custom, def] });
      installSkill(home);
      break;
    }
    case 'removeCustom': {
      if (!config.custom.some(c => c.id === input.id)) throw invalid('没有这个自定义 agent');
      saveConfig(home, { custom: config.custom.filter(c => c.id !== input.id) });
      installSkill(home);
      break;
    }
    case 'enable': {
      if (!byId(input.agent, config) || typeof input.enabled !== 'boolean') throw invalid('参数无效');
      saveConfig(home, { agents: { [input.agent]: { enabled: input.enabled } } });
      installSkill(home);
      break;
    }
    case 'config': {
      const patch = input.patch && typeof input.patch === 'object' ? input.patch : {};
      const allowed = ['userLabel', 'timezone', 'dayStartHour', 'refreshMinutes', 'staleMinutes', 'memoryHints', 'archive', 'gitSnapshots', 'excludeCwds', 'privateSessions'];
      const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
      if (clean.gitSnapshots === true) await gitInit(home);
      saveConfig(home, clean);
      installSkill(home);
      break;
    }
    case 'open': openFolder(home); return view();
    default: throw invalid('未知操作');
  }
  onChange();
  return view();
}

export function handler(ctx, home, runner, options = {}) {
  return async (req, res, peer) => {
    let status = 200, payload;
    try {
      authorize(ctx, req, peer);
      if (req.method === 'GET') payload = snapshot(home, runner, options);
      else if (req.method === 'POST') payload = await command(home, runner, await body(req), options);
      else throw invalid('不支持此请求方法', 405);
    } catch (error) {
      status = error.status ?? 500;
      payload = { error: error.message || '操作失败' };
      if (status === 500) console.error('[dsh-session-history]', error);
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(payload));
  };
}

/** 下一个整点对齐的时刻（间隔 60 分钟即每个整点）。 */
export function nextSlot(now, minutes) {
  const step = minutes * 60000;
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  return midnight.getTime() + (Math.floor((now - midnight.getTime()) / step) + 1) * step;
}

export function apply(ctx, rawConfig) {
  const home = resolveHome(rawConfig?.home);
  const host = hostAgent();
  // 技能注册表按需重新列举：描述随检测到的 agent 变，软链建删会改变宿主是否已自己读到本技能。
  let invalidate = () => {}, shown = null;
  const sync = (force = false) => {
    const now = readSkill(home)?.description ?? null;
    if (force || now !== shown) { shown = now; invalidate(); }
  };
  const runner = createRunner(home, { onDone: () => sync() });
  try { installSkill(home); } catch (error) { console.error('[dsh-session-history] 技能文件生成失败', error); }
  shown = readSkill(home)?.description ?? null;
  ctx.inject(['skills'], scoped => {
    if (typeof scoped.skills?.registerProvider !== 'function') return;
    scoped.effect(() => scoped.skills.registerProvider(control => {
      invalidate = control.invalidate;
      return createProvider(home, { host, config: () => loadConfig(home) });
    }));
  });
  ctx.inject(['webServer', 'connection'], scoped => {
    const options = { host, onChange: () => sync(true) };
    scoped.effect(() => scoped.webServer.register({ kind: 'exact', path: ROUTE, handler: handler(scoped, home, runner, options) }));
  });
  ctx.effect(() => {
    let timer = null, stopped = false;
    const schedule = () => {
      if (stopped) return;
      const minutes = loadConfig(home).refreshMinutes;
      if (!minutes) { timer = setTimeout(schedule, 10 * 60000); return; } // 关着也定期看看是否被打开
      timer = setTimeout(async () => { await runner.run(); schedule(); }, Math.max(1000, nextSlot(Date.now(), minutes) - Date.now()));
    };
    // 启动后若已过期、从没整理过，或上次是别的版本整理的（索引要升级，免得让第一次检索等），稍候补一次。
    const { run: last, version } = readJson(layout(home).status, null) || {};
    const minutes = loadConfig(home).refreshMinutes;
    const boot = minutes && (!last || version !== VERSION || Date.now() - Date.parse(last) > minutes * 60000) ? setTimeout(() => runner.run(), 20000) : null;
    schedule();
    return () => { stopped = true; clearTimeout(timer); clearTimeout(boot); };
  });
}
