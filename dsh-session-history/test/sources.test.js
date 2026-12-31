// WorkBuddy 路径与真实格式验证，以及新增默认 agent（Kimi Code、MiniMax Code、ZCode、Qoder）全链路测试。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'shist-sources-')));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.APPDATA = join(HOME, 'AppData', 'Roaming');
process.env.XDG_CONFIG_HOME = join(HOME, '.config');
after(() => rmSync(HOME, { recursive: true, force: true }));
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'DSH_HOME', 'DSH_AGENTS_HOME', 'AGENTS_HOME', 'SESSION_HISTORY_HOME',
  'KIMI_CODE_HOME', 'KIMI_SHARE_DIR', 'MINIMAX_DATA_DIR', 'MAVIS_DATA_DIR', 'ZCODE_HOME', 'QODER_CONFIG_DIR', 'QODERCN_CONFIG_DIR',
  'WORKBUDDY_CONFIG_DIR', 'WORKBUDDY_HOME', 'WORKBUDDY_INTERNATIONAL_CONFIG_DIR']) delete process.env[k];

const DATA = join(HOME, '.session-history');
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const put = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };

let lib;
before(async () => {
  lib = {
    agents: await import('../lib/agents.js'),
    config: await import('../lib/config.js'),
    refresh: await import('../lib/refresh.js'),
    store: await import('../lib/store.js'),
    recall: await import('../lib/recall.js'),
    raw: await import('../lib/raw.js'),
    skill: await import('../lib/skill.js'),
    links: await import('../lib/links.js'),
    workbuddy: (await import('../lib/sources/workbuddy.js')).default,
    qoder: (await import('../lib/sources/qoder.js')).default,
    kimi: (await import('../lib/sources/kimi.js')).default,
    minimax: (await import('../lib/sources/minimax.js')).default,
    zcode: (await import('../lib/sources/zcode.js')).default,
  };

  // 1. WorkBuddy：国内版（~/.workbuddy）+ 国际版（~/.workbuddy-ai），含真实 <user_query>、@scene: 与 .meta.json cwd。
  put(join(HOME, '.workbuddy/projects/proj-cn/wb111111-aa.jsonl'), jsonl([
    {
      type: 'message', role: 'user', timestamp: Date.parse('2026-11-25T01:00:00Z'),
      content: [
        { type: 'input_text', text: '@scene:office' },
        { type: 'input_text', text: '<system-reminder>上下文提示</system-reminder>\n<user_query>帮我整理 WorkBuddy 报表</user_query>' },
      ],
    },
    { type: 'function_call', name: 'excel_read', arguments: '{"sheet":"Q4_REVENUE"}', timestamp: Date.parse('2026-11-25T01:00:30Z') },
    { type: 'function_call_output', output: 'total=9800', timestamp: Date.parse('2026-11-25T01:00:40Z') },
    { type: 'message', role: 'assistant', timestamp: Date.parse('2026-11-25T01:01:00Z'), content: [{ type: 'output_text', text: '报表已整理完成。' }] },
    { type: 'ai-title', aiTitle: 'Q4 报表整理' },
  ]));
  put(join(HOME, '.workbuddy/projects/proj-cn/wb111111-aa.meta.json'), JSON.stringify({ cwd: '/work/cn' }));
  put(join(HOME, '.workbuddy-ai/projects/proj-intl/wb222222-bb.jsonl'), jsonl([
    { type: 'message', role: 'user', cwd: '/work/intl', timestamp: Date.parse('2026-11-25T02:00:00Z'), content: [{ type: 'input_text', text: '国际版 WorkBuddy 测试' }] },
    { type: 'message', role: 'assistant', timestamp: Date.parse('2026-11-25T02:01:00Z'), content: [{ type: 'output_text', text: '收到国际版测试。' }] },
  ]));
  // 子代理目录（projects/<p>/<id>/subagents/*.jsonl）不应混入主会话。
  put(join(HOME, '.workbuddy/projects/proj-cn/wb111111-aa/subagents/agent-1.jsonl'), jsonl([
    { type: 'message', role: 'user', cwd: '/work/cn', timestamp: Date.parse('2026-11-25T01:00:10Z'), content: [{ type: 'input_text', text: '子代理内部任务' }] },
  ]));

  // 2. Qoder：国际版（~/.qoder）+ 国内版（~/.qoder-cn）。
  put(join(HOME, '.qoder/projects/-work/qd111111-aa.jsonl'), jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-25T03:00:00.000Z', message: { role: 'user', content: 'Qoder 国际版查构建' } },
    { type: 'assistant', timestamp: '2026-11-25T03:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'qoder_build_flag=1' } }, { type: 'text', text: '构建通过。' }] } },
    { type: 'ai-title', aiTitle: 'Qoder 国际版构建' },
  ]));
  put(join(HOME, '.qoder-cn/projects/-work/qd222222-bb.jsonl'), jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-25T04:00:00.000Z', isMeta: true, message: { role: 'user', content: '<local-command-caveat>跳过' } },
    { type: 'user', cwd: '/work', timestamp: '2026-11-25T04:00:05.000Z', message: { role: 'user', content: 'Qoder 国内版查日志' } },
    { type: 'assistant', timestamp: '2026-11-25T04:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '已查清国内版日志。' }] } },
  ]));

  // 3. Kimi Code：新版 wire.jsonl（1.4/1.5 + 跳过带 time 的 context.append_message 避免重复）+ 子代理跳过 + 旧版 context.jsonl。
  const kimiSess = join(HOME, '.kimi-code/sessions/ws-main/km-session-1');
  put(join(kimiSess, 'state.json'), JSON.stringify({ title: 'Kimi 接口联调', titleKind: 'generated', cwd: '/work/kimi', createdAt: Date.parse('2026-11-25T05:00:00Z') }));
  put(join(kimiSess, 'agents/main/wire.jsonl'), jsonl([
    { type: 'metadata', protocol_version: '1.5' },
    { type: 'turn.prompt', time: Date.parse('2026-11-25T05:00:00Z'), origin: { kind: 'injection' }, input: [{ type: 'text', text: '系统注入提示' }] },
    { type: 'turn.prompt', time: Date.parse('2026-11-25T05:00:01Z'), origin: { kind: 'user' }, input: [{ type: 'text', text: '排查 Kimi 接口超时' }] },
    { type: 'context.append_loop_event', time: Date.parse('2026-11-25T05:00:10Z'), event: { type: 'content.part', part: { type: 'think', think: '先看超时配置' } } },
    { type: 'context.append_loop_event', time: Date.parse('2026-11-25T05:00:20Z'), event: { type: 'tool.call', toolCallId: 'tc1', name: 'shell', args: { cmd: 'curl --max-time 5 kimi-endpoint' } } },
    { type: 'context.append_loop_event', time: Date.parse('2026-11-25T05:00:25Z'), event: { type: 'tool.result', toolCallId: 'tc1', result: { output: 'HTTP 504' } } },
    { type: 'context.append_loop_event', time: Date.parse('2026-11-25T05:01:00Z'), event: { type: 'content.part', part: { type: 'text', text: '是上游网关 504。' } } },
    // 带 time 的 context.append_message 是同一轮副本，必须跳过防止重复。
    { type: 'context.append_message', time: Date.parse('2026-11-25T05:01:01Z'), message: { role: 'assistant', content: [{ type: 'text', text: '是上游网关 504。' }] } },
  ]));
  put(join(kimiSess, 'agents/agent-1/wire.jsonl'), jsonl([
    { type: 'turn.prompt', time: Date.parse('2026-11-25T05:00:15Z'), origin: { kind: 'user' }, input: [{ type: 'text', text: 'Kimi 子代理内部消息' }] },
  ]));
  // 旧版 Python kimi-cli（~/.kimi/sessions/<md5>/<sid>/context.jsonl）
  const legacyKimi = join(HOME, '.kimi/sessions/md5work/km-legacy-2');
  put(join(legacyKimi, 'state.json'), JSON.stringify({ custom_title: '旧版 Kimi 会话', created_at: Date.parse('2026-11-25T06:00:00Z') }));
  put(join(legacyKimi, 'context.jsonl'), jsonl([
    { role: 'user', content: '旧版 kimi-cli 对话' },
    { role: 'assistant', content: [{ type: 'text', text: '旧版回复成功。' }] },
  ]));

  // 4. MiniMax Code：v2/sessions/YYYY/MM/DD/<folder>/messages.jsonl + manifest.json + runtime-state.sqlite。
  const mmDir = join(HOME, '.minimax/v2/sessions/2026/11/25/07-00-00-000-session_bXZzXzEwMDE');
  put(join(mmDir, 'manifest.json'), JSON.stringify({ schemaVersion: 1, sessionId: 'mvs_1001', createdAtMs: Date.parse('2026-11-25T07:00:00Z') }));
  put(join(mmDir, 'messages.jsonl'), jsonl([
    { message_id: 'msg-1', turn_id: 't1', message: { role: 'user', content: [{ type: 'text', text: '用 MiniMax 优化索引脚本' }], timestamp: Date.parse('2026-11-25T07:00:00Z') } },
    { message_id: 'msg-2', turn_id: 't1', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '分析索引慢的原因' }, { type: 'toolCall', id: 'c1', name: 'bash', arguments: { cmd: 'mcode_bench --runs=3' } }, { type: 'text', text: '改成批量事务快了十倍。' }], timestamp: Date.parse('2026-11-25T07:01:00Z') } },
    { message_id: 'msg-3', turn_id: 't1', message: { role: 'toolResult', toolCallId: 'c1', content: [{ type: 'text', text: 'bench_ok=12ms' }], timestamp: Date.parse('2026-11-25T07:01:05Z') } },
  ]));
  // snapshots 里的压缩快照不应重复收录；子代理会话由 runtime-state.sqlite 过滤。
  put(join(mmDir, 'snapshots/g000000000001--c1.jsonl'), jsonl([
    { message_id: 'msg-old', turn_id: 't0', message: { role: 'user', content: '快照里的旧记录', timestamp: Date.parse('2026-11-25T06:50:00Z') } },
  ]));
  const mmSubDir = join(HOME, '.minimax/v2/sessions/2026/11/25/07-02-00-000-session_bXZzX3N1Yg');
  put(join(mmSubDir, 'manifest.json'), JSON.stringify({ schemaVersion: 1, sessionId: 'mvs_sub', createdAtMs: Date.parse('2026-11-25T07:02:00Z') }));
  put(join(mmSubDir, 'messages.jsonl'), jsonl([
    { message_id: 'msg-s1', turn_id: 'ts1', message: { role: 'user', content: 'MiniMax 子代理任务', timestamp: Date.parse('2026-11-25T07:02:00Z') } },
  ]));
  const mmDbDir = join(HOME, '.minimax/v2/sqlite');
  mkdirSync(mmDbDir, { recursive: true });
  const mmDb = new DatabaseSync(join(mmDbDir, 'runtime-state.sqlite'));
  mmDb.exec(`CREATE TABLE local_runtime_sessions(
    session_id TEXT PRIMARY KEY, title TEXT, workspace_dir TEXT, project_workspace_dir TEXT,
    parent_session_id TEXT, visibility TEXT, session_kind TEXT
  );`);
  mmDb.prepare('INSERT INTO local_runtime_sessions VALUES(?,?,?,?,?,?,?)').run('mvs_1001', '索引脚本优化', '/work/mm', '/work/mm', null, 'visible', 'conversation');
  mmDb.prepare('INSERT INTO local_runtime_sessions VALUES(?,?,?,?,?,?,?)').run('mvs_sub', '子任务', '/work/mm', '/work/mm', 'mvs_1001', 'visible', 'task');
  mmDb.close();

  // 5. ZCode：~/.zcode/cli/db/db.sqlite，验证 sequence 排序、real_user 过滤、子代理与已删除跳过、default 标题忽略。
  const zcDir = join(HOME, '.zcode/cli/db');
  mkdirSync(zcDir, { recursive: true });
  const zcDb = new DatabaseSync(join(zcDir, 'db.sqlite'));
  zcDb.exec(`CREATE TABLE session(id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, title_source TEXT, task_type TEXT, time_deleted INTEGER);
    CREATE TABLE message(id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT, sequence INTEGER);
    CREATE TABLE part(id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT, sequence INTEGER);`);
  zcDb.prepare('INSERT INTO session VALUES(?,?,?,?,?,?,?)').run('zc_main_001', null, '/work/zc', 'ZCode SQLite 解析', 'generated', 'interactive', null);
  zcDb.prepare('INSERT INTO session VALUES(?,?,?,?,?,?,?)').run('zc_def_002', null, '/work/zc', 'New Session', 'default', 'interactive', null);
  zcDb.prepare('INSERT INTO session VALUES(?,?,?,?,?,?,?)').run('zc_sub_003', 'zc_main_001', '/work/zc', '子代理', 'generated', 'subagent_child', null);
  zcDb.prepare('INSERT INTO session VALUES(?,?,?,?,?,?,?)').run('zc_del_004', null, '/work/zc', '已删会话', 'custom', 'interactive', Date.parse('2026-11-25T09:00:00Z'));
  const t0 = Date.parse('2026-11-25T08:00:00Z');
  // 故意让 sequence=1 的消息 time_created 比 sequence=0 小，测试严格按 sequence 排序。
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm1', 'zc_main_001', t0 + 5000, JSON.stringify({ role: 'user', semantics: { origin: 'real_user' } }), 0);
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm_sys', 'zc_main_001', t0 + 6000, JSON.stringify({ role: 'user', synthetic: true, semantics: { origin: 'agent_runtime', kind: 'todo_reminder' } }), 1);
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm2', 'zc_main_001', t0 + 1000, JSON.stringify({ role: 'assistant' }), 2);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp1', 'zm1', 'zc_main_001', t0 + 5000, JSON.stringify({ type: 'text', text: '验证 ZCode 会话读取' }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp_sys', 'zm_sys', 'zc_main_001', t0 + 6000, JSON.stringify({ type: 'text', text: '系统自动提醒不该出现' }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp2', 'zm2', 'zc_main_001', t0 + 1000, JSON.stringify({ type: 'text', text: '<think>内心思考</think>ZCode 读取正常。' }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp3', 'zm2', 'zc_main_001', t0 + 1100, JSON.stringify({ type: 'file', mime: 'image/png', filename: 'shot.png' }), 1);
  // 默认标题会话（title_source='default' 不应作为标题）
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm_d1', 'zc_def_002', t0 + 60000, JSON.stringify({ role: 'user', semantics: { origin: 'real_user' } }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp_d1', 'zm_d1', 'zc_def_002', t0 + 60000, JSON.stringify({ type: 'text', text: '默认标题会话正文' }), 0);
  // 子代理与已删会话
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm_sub', 'zc_sub_003', t0, JSON.stringify({ role: 'user', semantics: { origin: 'real_user' } }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp_sub', 'zm_sub', 'zc_sub_003', t0, JSON.stringify({ type: 'text', text: 'ZCode 子代理内容' }), 0);
  zcDb.prepare('INSERT INTO message VALUES(?,?,?,?,?)').run('zm_del', 'zc_del_004', t0, JSON.stringify({ role: 'user', semantics: { origin: 'real_user' } }), 0);
  zcDb.prepare('INSERT INTO part VALUES(?,?,?,?,?,?)').run('zp_del', 'zm_del', 'zc_del_004', t0, JSON.stringify({ type: 'text', text: 'ZCode 已删内容' }), 0);
  zcDb.close();

  lib.config.saveConfig(DATA, { userLabel: '用户', timezone: '+08:00' });
});

test('内置顺序与元数据：13 家默认 agent 按既定顺序排列，无实验性标记', () => {
  assert.deepEqual(
    lib.agents.SOURCES.map(s => s.id),
    ['claude', 'codex', 'antigravity', 'opencode', 'pi', 'piroam', 'dsh', 'kimi', 'minimax', 'zcode', 'qoder', 'workbuddy', 'lobsterai'],
  );
  assert.equal(lib.workbuddy.experimental, undefined, 'WorkBuddy 不再标实验性');
  assert.ok(lib.agents.SOURCES.every(s => !s.experimental));
});

test('整理与检索：WorkBuddy、Qoder、Kimi Code、MiniMax Code、ZCode 全链路跑通', () => {
  const status = lib.refresh.refresh({ home: DATA });
  for (const folder of ['WorkBuddy', 'Qoder', 'Kimi', 'MiniMax', 'ZCode']) {
    assert.equal(status.agents[folder]?.ok, true, `${folder}: ${JSON.stringify(status.agents[folder])}`);
  }
  assert.equal(status.index.ok, true);

  // WorkBuddy
  const wbLog = readFileSync(join(DATA, 'logs/WorkBuddy/2026-11-25-workbuddy-log.md'), 'utf8');
  assert.match(wbLog, /# wb111111 · Q4 报表整理\n\n## 09:00  🧑 用户\n\n帮我整理 WorkBuddy 报表\n\n## 09:01  🤖 WorkBuddy\n\n报表已整理完成。/);
  assert.match(wbLog, /# wb222222\n\n## 10:00  🧑 用户\n\n国际版 WorkBuddy 测试/);
  assert.doesNotMatch(wbLog, /上下文提示|@scene:|子代理内部任务/);

  // Qoder
  const qdLog = readFileSync(join(DATA, 'logs/Qoder/2026-11-25-qoder-log.md'), 'utf8');
  assert.match(qdLog, /# qd111111 · Qoder 国际版构建\n\n## 11:00  🧑 用户\n\nQoder 国际版查构建\n\n## 11:01  🤖 Qoder\n\n构建通过。/);
  assert.match(qdLog, /# qd222222\n\n## 12:00  🧑 用户\n\nQoder 国内版查日志/);
  assert.doesNotMatch(qdLog, /local-command-caveat/);

  // Kimi Code
  const kmLog = readFileSync(join(DATA, 'logs/Kimi/2026-11-25-kimi-log.md'), 'utf8');
  assert.match(kmLog, /# km-session-1 · Kimi 接口联调\n\n## 13:00  🧑 用户\n\n排查 Kimi 接口超时\n\n## 13:01  🤖 Kimi Code\n\n是上游网关 504。/);
  assert.equal((kmLog.match(/是上游网关 504/g) || []).length, 1, '带 time 的 context.append_message 不重复写入');
  assert.match(kmLog, /# km-legacy-2 · 旧版 Kimi 会话\n\n## 14:00  🧑 用户\n\n旧版 kimi-cli 对话/);
  assert.doesNotMatch(kmLog, /系统注入提示|先看超时配置|Kimi 子代理内部消息/);

  // MiniMax Code
  const mmLog = readFileSync(join(DATA, 'logs/MiniMax/2026-11-25-minimax-log.md'), 'utf8');
  assert.match(mmLog, /# mvs_1001 · 索引脚本优化\n\n## 15:00  🧑 用户\n\n用 MiniMax 优化索引脚本\n\n## 15:01  🤖 MiniMax Code\n\n改成批量事务快了十倍。/);
  assert.doesNotMatch(mmLog, /分析索引慢的原因|快照里的旧记录|MiniMax 子代理任务/);

  // ZCode
  const zcLog = readFileSync(join(DATA, 'logs/ZCode/2026-11-25-zcode-log.md'), 'utf8');
  assert.match(zcLog, /# zc_main_001 · ZCode SQLite 解析\n\n## 16:00  🧑 用户\n\n验证 ZCode 会话读取\n\n## 16:00  🤖 ZCode\n\nZCode 读取正常。\n\n\[🖼️ 图片: shot\.png\]/);
  assert.match(zcLog, /# zc_def_002\n\n## 16:01  🧑 用户\n\n默认标题会话正文/, 'title_source=default 不当作会话标题');
  assert.doesNotMatch(zcLog, /New Session|系统自动提醒|内心思考|ZCode 子代理内容|ZCode 已删内容/);

  // raw 回查：WorkBuddy / Qoder / Kimi Code / MiniMax Code 支持 raw；ZCode 暂不支持。
  const config = lib.config.loadConfig(DATA);
  const db = lib.store.connect(DATA);
  try {
    const ctx = { config };
    assert.match(lib.raw.raw(db, { target: 'wb111111', query: ['Q4_REVENUE'], width: 200, budget: 2000 }, ctx), /工具调用：.*Q4_REVENUE/);
    assert.match(lib.raw.raw(db, { target: 'wb111111', query: ['9800'], width: 200, budget: 2000 }, ctx), /工具返回：.*9800/);
    assert.match(lib.raw.raw(db, { target: 'qd111111', query: ['qoder_build_flag'], width: 200, budget: 2000 }, ctx), /工具调用：.*qoder_build_flag/);
    assert.match(lib.raw.raw(db, { target: 'km-session-1', query: ['kimi-endpoint'], width: 200, budget: 2000 }, ctx), /工具调用：.*kimi-endpoint/);
    assert.match(lib.raw.raw(db, { target: 'km-session-1', query: ['504'], width: 200, budget: 2000 }, ctx), /工具返回：.*504/);
    assert.match(lib.raw.raw(db, { target: 'mvs_1001', query: ['mcode_bench'], width: 200, budget: 2000 }, ctx), /工具调用：.*mcode_bench/);
    assert.match(lib.raw.raw(db, { target: 'mvs_1001', query: ['12ms'], width: 200, budget: 2000 }, ctx), /工具返回：.*12ms/);
    // 存在数据库里的会话归档时导出成 JSONL，raw 读归档：库里的原始记录也能逐行查。
    assert.match(lib.raw.raw(db, { target: 'zc_main_001', query: ['ZCode'], width: 200, budget: 2000 }, ctx), /archive\/ZCode\/cli%2Fdb%2Fdb\.sqlite#zc_main_001\.jsonl\.zst[\s\S]*助手：.*ZCode 读取正常/);
  } finally { db.close(); }

  // SKILL.md 准确列出在用 agent；开着归档时 raw 读归档（数据库类也能查），关掉归档才说数据库类不支持 raw。
  const md = readFileSync(join(DATA, 'SKILL.md'), 'utf8');
  assert.match(md, /Kimi Code、MiniMax Code、ZCode、Qoder、WorkBuddy/);
  assert.match(md, /工具记录，索引里是摘要，全文在归档/);
  const off = lib.skill.skillMarkdown(DATA, { config: { ...lib.config.loadConfig(DATA), archive: false } });
  assert.match(off, /ZCode 存在数据库里暂不支持/);
});

test('环境变量与技能目录：WorkBuddy / Qoder / Kimi Code / MiniMax Code / ZCode', () => {
  const wbCustom = lib.workbuddy.locate({ WORKBUDDY_CONFIG_DIR: join(HOME, 'wb-env') });
  assert.equal(wbCustom.base, join(HOME, 'wb-env'));
  assert.ok(wbCustom.roots.includes(join(HOME, 'wb-env/projects')));
  assert.ok(wbCustom.roots.includes(join(HOME, '.workbuddy-ai/projects')));

  const qdSkills = lib.qoder.locate().skills;
  assert.deepEqual(qdSkills, [join(HOME, '.qoder/skills'), join(HOME, '.qoder-cn/skills')], 'Qoder 不把默认关闭的 ~/.agents/skills 列入技能目录');

  const kmSkills = lib.kimi.locate().skills;
  assert.deepEqual(kmSkills, [join(HOME, '.kimi-code/skills'), join(HOME, '.agents/skills')]);

  const mmSkills = lib.minimax.locate().skills;
  assert.deepEqual(mmSkills, [join(HOME, '.minimax/skills'), join(HOME, '.agents/skills'), join(HOME, '.claude/skills'), join(HOME, '.codex/skills')]);

  const zcSkills = lib.zcode.locate().skills;
  assert.deepEqual(zcSkills, [join(HOME, '.zcode/skills'), join(HOME, '.agents/skills')]);

  // Kimi state.json 标题改动会改变 signature，确保缓存失效重解析。
  const wire = join(HOME, '.kimi-code/sessions/ws-main/km-session-1/agents/main/wire.jsonl');
  const sig1 = lib.kimi.signature(wire);
  put(join(HOME, '.kimi-code/sessions/ws-main/km-session-1/state.json'), JSON.stringify({ title: 'Kimi 新标题', titleKind: 'custom', cwd: '/work/kimi', createdAt: Date.parse('2026-11-25T05:00:00Z') }));
  const sig2 = lib.kimi.signature(wire);
  assert.notEqual(sig1, sig2, '改 state.json 会触发签名变化');
});
