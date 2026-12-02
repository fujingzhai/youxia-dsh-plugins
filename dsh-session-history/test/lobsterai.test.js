// 0.4.0：新版 LobsterAI 内嵌 DSH 引擎。模拟插件装在 LobsterAI 里运行（DSH_HOME 被改到 LobsterAI 的目录）。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, realpathSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'shist-lob-')));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.APPDATA = join(HOME, 'AppData', 'Roaming'); // Windows
process.env.XDG_CONFIG_HOME = join(HOME, '.config'); // Linux
after(() => rmSync(HOME, { recursive: true, force: true })); // 只删本测试自建的临时目录
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'DSH_HOME', 'DSH_AGENTS_HOME', 'AGENTS_HOME', 'SESSION_HISTORY_HOME']) delete process.env[k];

const DATA = join(HOME, '.session-history');
const BIN = fileURLToPath(new URL('../bin/session-history.js', import.meta.url));
const LINK = process.platform === 'win32' ? 'junction' : 'dir';
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const put = (path, data) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, data); };
const zst = rows => zstdCompressSync(Buffer.from(jsonl(rows)));
const at = s => Date.parse(`2026-11-20T${s}Z`);

let lib, BASE, PROFILE;
before(async () => {
  const home = await import('../lib/sources/lobster-home.js');
  BASE = home.lobsterBase();
  PROFILE = join(BASE, 'dsh-profile');
  // 新版 LobsterAI：DSH 格式。一场正常会话；一场从旧版迁来、开头带续接摘要的会话。
  put(join(PROFILE, 'sessions/--work--/session-aaaa1111-0000/session.v4.jsonl.zstd'), zst([
    { type: 'session', id: 'session-aaaa1111-0000', cwd: '/work' },
    { type: 'session/title', data: { title: '龙虾订票', source: { kind: 'model' } } },
    { type: 'user/message', time: at('01:00:00'), data: { source: { kind: 'runtime-context' }, content: '<system-reminder>\nCurrent working directory' } },
    { type: 'user/message', time: at('01:00:01'), data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我订明天去杭州的高铁' }] } },
    { type: 'assistant/message', time: at('01:01:00'), data: { message: { content: [{ type: 'tool-call', name: 'bash', arguments: { command: 'echo G7311' } }, { type: 'text', text: '已订好。' }] } } },
  ]));
  put(join(PROFILE, 'sessions/--work--/bbbb2222-3333-4444-5555-666677778888/session.v4.jsonl.zstd'), zst([
    { type: 'session', id: 'bbbb2222-3333-4444-5555-666677778888', cwd: '/work' },
    { type: 'user/message', time: at('02:00:00'), data: { source: { kind: 'user' }, content: [{ type: 'text', text: '<previous_conversation_summary>\n[LobsterAI continuity context after context compaction]\n旧任务' }] } },
    { type: 'user/message', time: at('02:00:01'), data: { source: { kind: 'user' }, content: '接着上次的继续' } },
    { type: 'assistant/message', time: at('02:01:00'), data: { message: { content: [{ type: 'text', text: '好的。' }] } } },
  ]));
  // 旧版 LobsterAI：OpenClaw 格式，同一 UUID 的旧记录（迁移前的历史）。
  put(join(BASE, 'openclaw/state/agents/main/sessions/bbbb2222-3333-4444-5555-666677778888.jsonl'), jsonl([
    { type: 'message', timestamp: '2026-11-19T03:00:00Z', message: { role: 'user', content: [{ type: 'text', text: '[LobsterAI system instructions]\nxx\n[Current user request]\n旧版里问的事' }] } },
    { type: 'message', timestamp: '2026-11-19T03:01:00Z', message: { role: 'assistant', content: [{ type: 'text', text: '旧版的回答' }] } },
  ]));
  // DSH 本身：一场会话。
  put(join(HOME, '.dsh/sessions/--work--/session-dddd4444-0000/session.v4.jsonl.zstd'), zst([
    { type: 'session', id: 'session-dddd4444-0000', cwd: '/work' },
    { type: 'user/message', time: at('03:00:00'), data: { source: { kind: 'user' }, content: 'DSH 本身的提问' } },
    { type: 'assistant/message', time: at('03:01:00'), data: { message: { content: [{ type: 'text', text: 'DSH 的回答' }] } } },
  ]));
  // 0.3.x 在 LobsterAI 里运行时误写进 DSH 日志的段：一天只有它，一天与真正的 DSH 会话混在一起。
  put(join(DATA, 'logs/DSH/2026-11-18-dsh-log.md'), '# session-aaaa1111-0000 · 龙虾订票\n\n## 09:00  🧑 用户\n\n误归的一段\n');
  put(join(DATA, 'logs/DSH/2026-11-20-dsh-log.md'), '# session-aaaa1111-0000 · 龙虾订票\n\n## 09:00  🧑 用户\n\n帮我订明天去杭州的高铁\n\n# session-dddd4444-0000\n\n## 11:00  🧑 用户\n\nDSH 本身的提问\n');
  mkdirSync(join(BASE, 'SKILLs'), { recursive: true });
  // 插件在 LobsterAI 里：引擎目录与共享技能根都被改到 LobsterAI 下。
  process.env.DSH_HOME = PROFILE;
  process.env.DSH_AGENTS_HOME = join(PROFILE, 'agents-home');
  lib = {
    home,
    config: await import('../lib/config.js'),
    refresh: await import('../lib/refresh.js'),
    links: await import('../lib/links.js'),
    provider: await import('../lib/provider.js'),
    markdown: await import('../lib/markdown.js'),
    dsh: (await import('../lib/sources/dsh.js')).default,
    lob: (await import('../lib/sources/lobsterai.js')).default,
    plugin: await import('../index.js'),
  };
  lib.config.saveConfig(DATA, { userLabel: '用户', timezone: '+08:00' });
});

test('认出 LobsterAI 的 DSH_HOME：DSH 来源照旧找 ~/.dsh，LobsterAI 来源读新旧两代会话', () => {
  assert.equal(lib.home.hostAgent(), 'lobsterai');
  assert.equal(lib.home.hostAgent({ DSH_HOME: join(HOME, 'other-dsh') }), 'dsh');
  assert.ok(lib.home.isLobsterDshHome(join(HOME, 'custom', 'LobsterAI', 'dsh-profile')), '改过应用数据目录也认得');
  const d = lib.dsh.locate();
  assert.equal(d.base, join(HOME, '.dsh'));
  assert.deepEqual(d.skills, [join(HOME, '.dsh/skills'), join(HOME, '.agents/skills')]);
  const custom = lib.dsh.locate({ DSH_HOME: join(HOME, 'my-dsh'), DSH_AGENTS_HOME: join(HOME, 'my-agents') });
  assert.deepEqual(custom.skills, [join(HOME, 'my-dsh/skills'), join(HOME, 'my-agents/skills')], '用户自己设的 DSH_HOME 照旧认');
  const files = lib.lob.files(lib.lob.locate());
  assert.equal(files.length, 3);
  assert.ok(files[0].endsWith('.zstd') && files[2].endsWith('.jsonl'));
});

test('整理：LobsterAI 新会话进 LobsterAI 日志，续接摘要不收；DSH 日志里误归的段去掉', () => {
  const status = lib.refresh.refresh({ home: DATA });
  assert.equal(status.agents.LobsterAI.ok, true);
  assert.equal(status.agents.LobsterAI.unfiled, 2);
  assert.equal(status.agents.LobsterAI.sids, undefined, '会话 ID 集合不写进状态文件');
  const day = readFileSync(join(DATA, 'logs/LobsterAI/2026-11-20-lobsterai-log.md'), 'utf8');
  assert.match(day, /^# session-aaaa1111-0000 · 龙虾订票\n\n## 09:00  🧑 用户\n\n帮我订明天去杭州的高铁\n\n## 09:01  🤖 LobsterAI\n\n已订好。\n/);
  assert.match(day, /# bbbb2222-3333-4444-5555-666677778888\n\n## 10:00  🧑 用户\n\n接着上次的继续\n/);
  assert.doesNotMatch(day, /previous_conversation_summary|旧任务|Current working directory/);
  const old = readFileSync(join(DATA, 'logs/LobsterAI/2026-11-19-lobsterai-log.md'), 'utf8');
  assert.match(old, /^# bbbb2222\n\n## 11:00  🧑 用户\n\n旧版里问的事\n/, '旧版 OpenClaw 会话照旧收');
  assert.ok(!existsSync(join(DATA, 'logs/DSH/2026-11-18-dsh-log.md')), '只剩误归段的日志移除');
  const dsh = readFileSync(join(DATA, 'logs/DSH/2026-11-20-dsh-log.md'), 'utf8');
  assert.doesNotMatch(dsh, /龙虾|杭州/);
  assert.match(dsh, /^# session-dddd4444-0000\n\n## 11:00  🧑 用户\n\nDSH 本身的提问\n/);
  // 再整理一次不再变动。
  const again = lib.refresh.refresh({ home: DATA });
  assert.equal(again.agents.LobsterAI.unfiled, undefined);
  assert.equal(again.agents.LobsterAI.changed, 0);
  assert.equal(again.agents.DSH.changed, 0);
});

test('检索与原始记录：新版 LobsterAI 会话可查，raw 按 DSH 格式读工具调用', () => {
  const run = (...args) => spawnSync(process.execPath, [BIN, ...args, '--home', DATA], { encoding: 'utf8', env: process.env });
  const found = run('search', '杭州', '高铁');
  assert.equal(found.status, 0, found.stderr);
  assert.match(found.stdout, /LobsterAI/);
  const raw = run('raw', 'session-aaaa1111', 'G7311');
  assert.equal(raw.status, 0, raw.stderr);
  assert.match(raw.stdout, /工具调用/);
});

test('旧版 8 位 ID 按前缀认同一会话，只限 Codex：LobsterAI 迁移后的新会话不顶掉旧段', () => {
  const { preserveMissing } = lib.markdown;
  assert.equal(preserveMissing('# bbbb2222\n\nold\n', '# bbbb2222-3333\n\nnew\n', 'lobsterai')[1], 1);
  assert.equal(preserveMissing('# bbbb2222\n\nold\n', '# bbbb2222-3333\n\nnew\n', 'codex')[1], 0);
});

test('技能直接提供给宿主：面板显示已接入；宿主自己的目录里已有软链时不重复提供', async () => {
  const p = lib.provider.createProvider(DATA, { host: 'lobsterai' });
  const [c] = await p.list({});
  assert.equal(c.name, 'session-history');
  assert.equal(c.provider, 'session-history');
  assert.equal(c.rank, lib.provider.RANK);
  assert.match(c.description, /LobsterAI/);
  const def = await p.get(c, {});
  assert.match(def.content, /^# Session History/);
  assert.doesNotMatch(def.content, /^---/);

  const hosted = lib.links.skillStatus(DATA, {}, { provided: 'lobsterai' });
  const lob = hosted.agents.find(a => a.id === 'lobsterai');
  assert.equal(lob.state, 'ready');
  assert.equal(lob.provided, true);
  assert.ok(!hosted.targets.some(t => t.agents.includes('LobsterAI')), '宿主不进待接入');
  assert.equal(lib.links.skillStatus(DATA, {}).agents.find(a => a.id === 'lobsterai').state, 'missing', '命令行不算宿主');

  symlinkSync(DATA, join(BASE, 'SKILLs', 'session-history'), LINK);
  assert.deepEqual(await p.list({}), []);
  const linked = lib.links.skillStatus(DATA, {}, { provided: 'lobsterai' }).agents.find(a => a.id === 'lobsterai');
  assert.equal(linked.provided, false);
  assert.match(linked.via, /SKILLs/);
  unlinkSync(join(BASE, 'SKILLs', 'session-history'));

  // 宿主目录里有同名的旧版副本：宿主会优先用它，算冲突，不算插件提供。
  put(join(BASE, 'SKILLs', 'session-history', 'SKILL.md'), '---\nname: session-history\ndescription: 旧版\n---\n');
  const copy = lib.links.skillStatus(DATA, {}, { provided: 'lobsterai' }).agents.find(a => a.id === 'lobsterai');
  assert.equal(copy.state, 'conflict');
  assert.equal(copy.provided, false);
  rmSync(join(BASE, 'SKILLs', 'session-history'), { recursive: true });
});

test('插件启动：向 ctx.skills 登记提供方；整理或建删软链后让注册表重新列举', async () => {
  let provider, invalidated = 0;
  const cleanups = [];
  const scoped = {
    skills: { registerProvider: create => { provider = create({ invalidate: () => invalidated++, signal: new AbortController().signal }); return () => {}; } },
    webServer: { register: () => () => {} },
    connection: {},
    effect: fn => { const d = fn(); if (typeof d === 'function') cleanups.push(d); },
  };
  const ctx = { inject: (_names, fn) => fn(scoped), effect: fn => { const d = fn(); if (typeof d === 'function') cleanups.push(d); } };
  try {
    lib.plugin.apply(ctx, { home: DATA });
    assert.equal(provider.name, 'session-history');
    assert.equal((await provider.list({})).length, 1);
    const runner = { running: false, run: async () => ({ ok: true }) };
    const options = { host: 'lobsterai', onChange: () => invalidated++ };
    const snap = lib.plugin.snapshot(DATA, runner, options);
    assert.equal(snap.host, 'lobsterai');
    assert.equal(snap.agents.find(a => a.id === 'lobsterai').provided, true);
    await lib.plugin.command(DATA, runner, { op: 'config', patch: { userLabel: '主人' } }, options);
    assert.equal(invalidated, 1);
  } finally { for (const d of cleanups) d(); }
});
