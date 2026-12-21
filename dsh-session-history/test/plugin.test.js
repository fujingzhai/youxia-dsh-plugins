import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, readFileSync, realpathSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'shist-plugin-')));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
after(() => rmSync(HOME, { recursive: true, force: true })); // 只删本测试自建的临时目录
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'DSH_HOME', 'DSH_AGENTS_HOME', 'AGENTS_HOME', 'SESSION_HISTORY_HOME',
  'KIMI_CODE_HOME', 'KIMI_SHARE_DIR', 'MINIMAX_DATA_DIR', 'MAVIS_DATA_DIR', 'ZCODE_HOME', 'QODER_CONFIG_DIR', 'QODERCN_CONFIG_DIR',
  'WORKBUDDY_CONFIG_DIR', 'WORKBUDDY_HOME', 'WORKBUDDY_INTERNATIONAL_CONFIG_DIR']) delete process.env[k];
mkdirSync(join(HOME, '.pi/agent/sessions'), { recursive: true });

test('插件页面板：注册到本包的 bundle 配置槽，读接口并渲染', async () => {
  const slots = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useSyncExternalStore: (_s, get) => get(),
    useEffect: () => {},
    useState: initial => [initial, () => {}],
  };
  let plugin;
  const requests = [];
  vm.runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load(spec) { plugin = spec.factory(name => (name === 'react' ? React : {})); } } },
    fetch: async (url, options) => { requests.push([url, options]); return { ok: true, json: async () => ({}) }; },
    JSON, Promise, Array, Set, Map, Number, String, Object,
  });
  const effects = [];
  plugin.apply({
    effect: fn => effects.push(fn),
    slots: { inject: (name, fn) => { slots.push(name); fn(); }, register: (options, component) => { slots.push(options); slots.component = component; return () => {}; } },
  });
  assert.equal(slots[0], 'plugins.bundle.config');
  assert.equal(slots[1].key, 'dsh-session-history');
  const view = slots.component({ view: 'page' });
  assert.ok(view, '页面视图有内容');
  assert.equal(slots.component({ view: 'summary' }) === null || slots.component({ view: 'summary' })?.props?.className?.includes('yxsh'), true);
});

test('插件页面板交互：切换收录乐观更新、不牵连建软链等按钮，连点不丢且失败回滚，建软链按项隔离', async () => {
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const defer = () => { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; };

  const makeSnap = (en = { claude: true, qoder: true }) => ({
    version: '0.5.1', home: '~/.session-history', homeAbs: '/tmp/sh', host: 'dsh',
    config: { userLabel: '用户', timezone: '', dayStartHour: 4, refreshMinutes: 60, staleMinutes: 30, memoryHints: true, gitSnapshots: false, excludeCwds: [], agents: { claude: { enabled: en.claude }, qoder: { enabled: en.qoder } }, custom: [] },
    last: null, problems: [], running: false,
    agents: [
      { id: 'claude', name: 'Claude Code', folder: 'Claude', custom: false, state: 'missing', enabled: en.claude, sessions: '~/.claude/projects', dirs: [], run: null, logDays: 0 },
      { id: 'qoder', name: 'Qoder', folder: 'Qoder', custom: false, state: 'missing', enabled: en.qoder, sessions: '~/.qoder-cn/projects', dirs: [], run: null, logDays: 0 },
    ],
    targets: [
      { key: '/skills/claude', path: '/skills/claude', display: '~/.claude/skills', create: false, agents: ['Claude Code'] },
      { key: '/skills/qoder', path: '/skills/qoder', display: '~/.qoder-cn/skills', create: false, agents: ['Qoder'] },
    ],
    links: [], conflicts: [], legacy: [],
    formats: [{ id: 'claude', label: 'Claude Code 格式', dir: 'projects', layout: '<项目>/<会话>.jsonl', example: '~/.claude-work/projects' }],
    git: false, skill: '# Session History',
  });

  const pendingFetches = [];
  const posted = [];
  let stateEnabled = { claude: true, qoder: true };
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    useSyncExternalStore: (_s, get) => get(),
    useEffect: fn => { if (!ranEffect) { ranEffect = true; cleanup = fn(); } },
    useState: initial => [initial, () => {}],
  };
  let ranEffect = false, cleanup = null, plugin;
  vm.runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load(spec) { plugin = spec.factory(name => (name === 'react' ? React : {})); } } },
    fetch: (_url, options) => {
      if (!options?.method) return Promise.resolve({ ok: true, json: async () => makeSnap(stateEnabled) });
      const cmd = JSON.parse(options.body);
      posted.push(cmd);
      const d = defer();
      pendingFetches.push({ cmd, ...d });
      return d.promise;
    },
    setInterval: () => 1, clearInterval: () => {},
    JSON, Promise, Array, Set, Map, Number, String, Object, Date,
  });
  let Panel;
  plugin.apply({
    effect: () => {},
    slots: { inject: (_name, fn) => fn(), register: (_opt, comp) => { Panel = comp; return () => {}; } },
  });

  const renderTree = node => {
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return renderTree(node.type(node.props));
    return { ...node, children: (node.children || []).map(renderTree) };
  };
  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (pred(node)) out.push(node);
    for (const c of node.children || []) findAll(c, pred, out);
    return out;
  };
  const textOf = node => !node ? '' : typeof node === 'string' || typeof node === 'number' ? String(node) : (node.children || []).map(textOf).join('');

  // 初次渲染触发 load()
  renderTree(Panel({ view: 'page' }));
  await flush();
  let tree = renderTree(Panel({ view: 'page' }));
  // Settings 不带随 config 变化的 key，防止切换收录时整块卸载重建。
  const rawPanel = Panel({ view: 'page' });
  const settingsEl = rawPanel.children.find(c => c && typeof c.type === 'function' && c.type.name === 'Settings');
  assert.ok(settingsEl && settingsEl.props.key === undefined, 'Settings 不因 data.config 改变而重挂载');

  // 1. 连续点击两个 agent 的「收录」复选框（第一个 POST 尚未返回前就点第二个）
  const boxes = () => findAll(tree, n => n.type === 'input' && n.props.type === 'checkbox').slice(0, 2);
  const buttons = () => findAll(tree, n => n.type === 'button');
  const linkBtns = () => buttons().filter(b => textOf(b) === '建软链');
  const linkAllBtn = () => buttons().find(b => textOf(b) === '全部接入');
  const openBtn = () => buttons().find(b => textOf(b) === '打开');
  const refreshBtn = () => buttons().find(b => textOf(b) === '立即整理');

  assert.equal(boxes()[0].props.checked, true);
  assert.equal(boxes()[1].props.checked, true);
  boxes()[0].props.onChange({ target: { checked: false } });
  boxes()[1].props.onChange({ target: { checked: false } });
  await flush();

  // 请求挂起中：两家勾选已立即乐观翻转为 false，且所有建软链/全部接入/打开/立即整理按钮均不被 disabled（绝不闪烁）！
  tree = renderTree(Panel({ view: 'page' }));
  assert.equal(boxes()[0].props.checked, false, 'Claude Code 立即乐观更新');
  assert.equal(boxes()[1].props.checked, false, 'Qoder 立即乐观更新，不丢点击');
  assert.ok(!boxes()[0].props.disabled && !boxes()[1].props.disabled, '收录复选框自身不闪烁置灰');
  assert.ok(linkBtns().every(b => !b.props.disabled), '建软链按钮不被收录切换牵连');
  assert.equal(linkAllBtn().props.disabled, false, '全部接入按钮不被牵连');
  assert.equal(openBtn().props.disabled, false, '打开按钮不被牵连');
  assert.equal(refreshBtn().props.disabled, false, '立即整理按钮不被牵连');
  assert.equal(pendingFetches.length, 1, '写请求串行排队，第一个未结束前不并发发第二个');
  assert.deepEqual(posted[0], { op: 'enable', agent: 'claude', enabled: false });

  // 第一个成功、第二个失败：第一个保留 false，第二个自动回滚为 true 并展示错误。
  stateEnabled = { claude: false, qoder: true };
  pendingFetches.shift().resolve({ ok: true, json: async () => makeSnap(stateEnabled) });
  await flush();
  assert.equal(pendingFetches.length, 1, '第一个完成后紧接着发第二个');
  assert.deepEqual(posted[1], { op: 'enable', agent: 'qoder', enabled: false });
  pendingFetches.shift().resolve({ ok: false, status: 500, json: async () => ({ error: '写入失败' }) });
  await flush();
  tree = renderTree(Panel({ view: 'page' }));
  assert.equal(boxes()[0].props.checked, false);
  assert.equal(boxes()[1].props.checked, true, '失败后自动回滚');
  assert.match(textOf(tree), /写入失败/);

  // 2. 点击第一条「建软链」时只锁它自己，不牵连第二条「建软链」、打开、立即整理。
  linkBtns()[0].props.onClick();
  await flush();
  tree = renderTree(Panel({ view: 'page' }));
  assert.equal(linkBtns()[0].props.disabled, true, '正在执行的建软链按钮禁用防重入');
  assert.equal(linkBtns()[1].props.disabled, false, '另一条建软链不被牵连');
  assert.equal(openBtn().props.disabled, false);
  assert.equal(refreshBtn().props.disabled, false);
  pendingFetches.shift().resolve({ ok: true, json: async () => makeSnap(stateEnabled) });
  await flush();
  cleanup?.();
});

test('宿主接口：快照含各 agent 的检测与技能状态', async () => {
  const { snapshot, command, nextSlot, Config } = await import('../index.js');
  const home = join(HOME, '.session-history');
  const runner = { running: false, run: async () => ({ ok: true }) };
  const s = snapshot(home, runner);
  assert.deepEqual(s.agents.map(a => a.id), ['pi'], '只列检测到的');
  assert.equal(s.undetected, undefined, '不再列未检测到的');
  assert.equal(s.agents[0].state, 'missing');
  assert.equal(s.targets.length, 1);
  assert.deepEqual(s.targets[0].agents, ['Pi']);
  assert.ok(s.formats.some(f => f.id === 'claude' && f.dir === 'projects'));
  assert.match(s.skill, /name: session-history/);
  const after = await command(home, runner, { op: 'config', patch: { userLabel: '主人', refreshMinutes: 30, privateSessions: ['Claude:priv0001', 'Claude:priv0001'], bogus: 1 } });
  assert.equal(after.config.userLabel, '主人');
  assert.equal(after.config.refreshMinutes, 30);
  assert.deepEqual(after.config.privateSessions, ['Claude:priv0001']);
  const linked = await command(home, runner, { op: 'linkTarget', key: s.targets[0].key });
  assert.equal(linked.agents.find(a => a.id === 'pi').state, 'ready');
  assert.equal(linked.links.length, 1);
  await assert.rejects(command(home, runner, { op: 'nope' }), /未知操作/);
  assert.equal(Config['~standard'].validate({ home: '~/x' }).value.home, '~/x');
  assert.ok(Config['~standard'].validate({ other: 1 }).issues);
  const t = new Date(2026, 10, 17, 21, 5).getTime();
  assert.equal(new Date(nextSlot(t, 60)).getHours(), 22);
  assert.equal(new Date(nextSlot(t, 30)).getMinutes(), 30);
});
