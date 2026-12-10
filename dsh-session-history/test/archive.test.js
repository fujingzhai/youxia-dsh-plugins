import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, existsSync, readdirSync, realpathSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';

// 原始记录归档、工具记录、sql 与记忆出处。一切都在临时 HOME 里。
const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'shist-archive-')));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
after(() => rmSync(HOME, { recursive: true, force: true }));
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'DSH_HOME', 'DSH_AGENTS_HOME', 'AGENTS_HOME', 'SESSION_HISTORY_HOME']) delete process.env[k];

const DATA = join(HOME, '.session-history');
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const put = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
const CLAUDE = join(HOME, '.claude/projects/-work/aaaaaaaa-1111.jsonl');
const CLAUDE2 = join(HOME, '.claude/projects/-work/bbbbbbbb-2222.jsonl');
const CODEX = join(HOME, '.codex/sessions/2026/11/10/rollout-2026-11-10-cccccccc-3333.jsonl');

const claudeRows = [
  { type: 'user', cwd: '/work', timestamp: '2026-11-10T02:00:00.000Z', message: { role: 'user', content: '把 VPN 的守护脚本停掉' } },
  { type: 'assistant', timestamp: '2026-11-10T02:01:00.000Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '先看 LaunchAgent 状态', signature: 'x'.repeat(200) },
    { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'launchctl bootout gui/501/com.example.vpnguard', description: '停守护' } }] } },
  { type: 'user', timestamp: '2026-11-10T02:01:05.000Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'Boot-out failed: 5: Input/output error' }] } },
  { type: 'assistant', timestamp: '2026-11-10T02:02:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '已停掉。' }] } },
];

let lib;
before(async () => {
  put(CLAUDE, jsonl(claudeRows));
  // 子代理记录与存出去的大段工具输出：附属文件。
  put(join(HOME, '.claude/projects/-work/aaaaaaaa-1111/subagents/agent-1.jsonl'), jsonl([
    { type: 'assistant', isSidechain: true, timestamp: '2026-11-10T02:01:30.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 's1', name: 'Grep', input: { pattern: 'vpnguard-subagent' } }] } }]));
  put(join(HOME, '.claude/projects/-work/aaaaaaaa-1111/tool-results/tu1.txt'), 'line one\nfull output mentions plist-unique-word\n');
  put(CLAUDE2, jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-12T02:00:00.000Z', message: { role: 'user', content: '集韵的版本对比' } },
    { type: 'assistant', timestamp: '2026-11-12T02:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '好的，先列版本。' }] } },
  ]));
  put(CODEX, jsonl([
    { type: 'session_meta', payload: { id: 'cccccccc-3333', cwd: '/work' } },
    { type: 'response_item', timestamp: '2026-11-10T05:00:01.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '查 openconnect 断线' }] } },
    { type: 'response_item', timestamp: '2026-11-10T05:01:00.000Z', payload: { type: 'function_call', name: 'shell', arguments: '{"cmd":"openconnect --protocol=nc vpn.example.edu"}' } },
    { type: 'response_item', timestamp: '2026-11-10T05:02:00.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '是 DPD 超时。' }] } },
  ]));
  // Claude Code 记忆：出处是 aaaaaaaa 那场。
  put(join(HOME, '.claude/projects/-Users-x/memory/vpn-guard.md'),
    '---\nname: vpn-guard\ndescription: VPN 守护脚本怎么停\nmetadata:\n  type: project\n  originSessionId: aaaaaaaa-1111\n  modified: 2026-11-10T03:00:00Z\n---\n用 launchctl bootout。\n');
  lib = {
    config: await import('../lib/config.js'),
    refresh: await import('../lib/refresh.js'),
    store: await import('../lib/store.js'),
    recall: await import('../lib/recall.js'),
    raw: await import('../lib/raw.js'),
    archive: await import('../lib/archive.js'),
    sql: await import('../lib/sql.js'),
  };
  lib.config.saveConfig(DATA, { userLabel: '用户', timezone: '+08:00' });
});

const refresh = (extra = {}) => lib.refresh.refresh({ home: DATA, ...extra });
const manifest = folder => lib.archive.loadManifest(join(DATA, 'archive', folder));
const withDb = fn => { const db = lib.store.connect(DATA); try { lib.store.updateIndex(DATA, lib.config.loadConfig(DATA), db); return fn(db, { config: lib.config.loadConfig(DATA), home: DATA }); } finally { db.close(); } };
const base = { limit: 6, snippet: 220, budget: 3000, sort: 'relevance' };

test('归档：会话文件与附属文件原样存进 archive/，文件名不是隐藏文件；内容逐字节一致', () => {
  const status = refresh();
  assert.equal(status.agents.Claude.archive.new, 4, '两个会话＋子代理记录＋工具输出');
  const m = manifest('Claude');
  const main = m.files['projects/-work/aaaaaaaa-1111.jsonl'];
  assert.ok(main, Object.keys(m.files).join(','));
  assert.deepEqual(main.sids, ['aaaaaaaa']);
  assert.ok(!main.name.startsWith('.'));
  assert.equal(lib.archive.readArchived(join(DATA, 'archive/Claude'), main.name).toString(), readFileSync(CLAUDE, 'utf8'));
  assert.equal(m.files['projects/-work/aaaaaaaa-1111/subagents/agent-1.jsonl'].of, 'projects/-work/aaaaaaaa-1111.jsonl');
  // 临时目录里的会话不进日志，也不归档。
  put(join(HOME, '.claude/projects/-tmp/dddddddd-4444.jsonl'), jsonl([{ type: 'user', cwd: '/tmp/x', timestamp: '2026-11-10T03:00:00.000Z', message: { role: 'user', content: '临时' } }]));
  refresh();
  assert.ok(!manifest('Claude').files['projects/-tmp/dddddddd-4444.jsonl']);
  assert.ok(status.archive.Claude.bytes > 0);
});

test('归档：追加只存新增的一段；改写时旧内容被新内容涵盖就直接替换，否则另存旧版', () => {
  appendFileSync(CLAUDE, jsonl([{ type: 'user', timestamp: '2026-11-10T02:05:00.000Z', message: { role: 'user', content: '再确认一下' } }]));
  let s = refresh();
  assert.equal(s.agents.Claude.archive.append, 1);
  let m = manifest('Claude').files['projects/-work/aaaaaaaa-1111.jsonl'];
  assert.equal(m.frames, 2);
  assert.equal(lib.archive.readArchived(join(DATA, 'archive/Claude'), m.name).toString(), readFileSync(CLAUDE, 'utf8'));
  // 在中间插一行（旧行都在）：直接替换。
  const lines = readFileSync(CLAUDE, 'utf8').split('\n');
  lines.splice(1, 0, JSON.stringify({ type: 'summary', summary: '插入的一行' }));
  writeFileSync(CLAUDE, lines.join('\n'));
  s = refresh();
  m = manifest('Claude').files['projects/-work/aaaaaaaa-1111.jsonl'];
  assert.equal(s.agents.Claude.archive.rewrite, 1);
  assert.ok(!m.prev, '旧内容被涵盖，不另存');
  // 删掉一行：旧版另存。
  writeFileSync(CLAUDE, readFileSync(CLAUDE, 'utf8').replace(/.*再确认一下.*\n/, ''));
  refresh();
  m = manifest('Claude').files['projects/-work/aaaaaaaa-1111.jsonl'];
  assert.equal(m.prev?.length, 1);
  assert.match(lib.archive.readArchived(join(DATA, 'archive/Claude'), m.prev[0].name).toString(), /再确认一下/);
  assert.equal(m.rev, 3);
});

test('归档：来源删掉后，日志从归档重新整理出来（不靠旧日志段）；raw 照样能查', () => {
  const log = join(DATA, 'logs/Claude/2026-11-12-claude-log.md');
  assert.match(readFileSync(log, 'utf8'), /集韵的版本对比/);
  unlinkSync(CLAUDE2);
  unlinkSync(log);                                   // 日志也删掉
  rmSync(join(DATA, 'state'), { recursive: true });  // 解析缓存、索引都删掉
  const s = refresh();
  assert.equal(s.agents.Claude.restored, 1);
  assert.match(readFileSync(log, 'utf8'), /集韵的版本对比/, '从归档还原');
  assert.ok(manifest('Claude').files['projects/-work/bbbbbbbb-2222.jsonl'].gone);
  withDb((db, ctx) => {
    assert.match(lib.raw.raw(db, { target: 'bbbbbbbb', query: ['集韵'], width: 200, budget: 2000 }, ctx), /archive\/Claude\/[\s\S]*原始记录｜1 处含全部词/);
  });
});

test('Codex：明文变成 .zst、挪进 archived_sessions，归档不重复，日志不重复', () => {
  refresh();
  const before = Object.keys(manifest('Codex').files);
  // 闲置后压缩：同一位置的 .jsonl 变成 .jsonl.zst，键相同、内容相同。
  writeFileSync(CODEX + '.zst', zstdCompressSync(readFileSync(CODEX)));
  unlinkSync(CODEX);
  let s = refresh();
  assert.deepEqual(Object.keys(manifest('Codex').files), before);
  assert.equal(s.agents.Codex.archive.new + s.agents.Codex.archive.rewrite, 0);
  // 归档：挪到 archived_sessions。旧路径只剩归档，但会话由新位置提供，日志里只有一份。
  const moved = join(HOME, '.codex/archived_sessions/rollout-2026-11-10-cccccccc-3333.jsonl.zst');
  mkdirSync(join(moved, '..'), { recursive: true });
  renameSync(CODEX + '.zst', moved);
  s = refresh();
  assert.equal(s.agents.Codex.restored, 0);
  const log = readFileSync(join(DATA, 'logs/Codex/2026-11-10-codex-log.md'), 'utf8');
  assert.equal(log.match(/查 openconnect 断线/g).length, 1);
});

test('工具记录：命令、报错、思考进索引；对话里没有的词靠工具记录补位，--in tools 只查工具记录', () => {
  refresh();
  withDb((db, ctx) => {
    const out = lib.recall.search(db, { ...base, query: ['vpnguard'] }, ctx);
    assert.match(out, /Claude aaaaaaaa .*仅工具记录命中/);
    assert.match(out, /⚙ \[t[0-9a-f]{11}\] 11-10 10:01 工具调用 Bash：.*vpnguard/);
    const both = lib.recall.search(db, { ...base, query: ['守护脚本', 'bootout'] }, ctx);
    assert.match(both, /守护脚本 \d+块＋工具\d+条 · bootout 0块＋工具\d+条/);
    assert.match(both, /其中 1 个要算上工具记录/);
    assert.match(lib.recall.search(db, { ...base, query: ['Input/output error'], in: 'tools' }, ctx), /工具返回：.*Boot-out failed/);
    assert.match(lib.recall.search(db, { ...base, query: ['vpnguard'], in: 'talk' }, ctx), /未查到记录/);
    assert.match(lib.recall.search(db, { ...base, query: ['LaunchAgent'], in: 'tools' }, ctx), /思考：先看 LaunchAgent 状态/);
    // 子代理记录也抽进来，记在主会话名下。
    assert.match(lib.recall.search(db, { ...base, query: ['vpnguard-subagent'], in: 'tools' }, ctx), /Claude aaaaaaaa/);
    // 会话内定位：块与工具记录按时间排在一起。
    const inside = lib.recall.search(db, { ...base, query: ['vpnguard|守护'], session: 'aaaaaaaa' }, ctx);
    assert.ok(inside.indexOf('守护脚本') < inside.indexOf('⚙'), inside);
  });
});

test('get t…：从归档读工具记录全文，附前后几步与所属的那轮对话', () => {
  withDb((db, ctx) => {
    const id = /⚙ \[(t[0-9a-f]{11})\]/.exec(lib.recall.search(db, { ...base, query: ['vpnguard'], in: 'tools' }, ctx))[1];
    const out = lib.raw.getEvent(db, { id, context: 1, budget: 4000 }, ctx);
    assert.match(out, /^archive\/Claude\/projects%2F-work%2Faaaaaaaa-1111\.jsonl\.zst L\d+｜Claude aaaaaaaa/);
    assert.match(out, /▶ \[t[0-9a-f]{11}\] L\d+ 11-10 10:01 工具调用 Bash\nBash launchctl bootout gui\/501\/com\.example\.vpnguard/);
    assert.match(out, /前：\n[\s\S]*思考：先看 LaunchAgent 状态[\s\S]*▶/);
    assert.match(out, /后：\n.*工具返回：Boot-out failed/);
    assert.match(out, /所属对话：\[[0-9a-f]{10}\] 11-10 10:00 用户：把 VPN 的守护脚本停掉/);
    assert.throws(() => lib.raw.getEvent(db, { id: 'tzz', budget: 1000 }, ctx), /形如/);
  });
});

test('raw 读归档：含附属文件（大段工具输出全文），命中的工具记录附 ID', () => {
  withDb((db, ctx) => {
    const out = lib.raw.raw(db, { target: 'aaaaaaaa', query: ['plist-unique-word'], width: 200, budget: 2000 }, ctx);
    assert.match(out, /工具输出全文：.*plist-unique-word/);
    const cmd = lib.raw.raw(db, { target: 'aaaaaaaa', query: ['vpnguard'], width: 200, budget: 2000 }, ctx);
    assert.match(cmd, /\[t[0-9a-f]{11}\] .*工具调用：/);
  });
});

test('追加后工具记录增量抽取；整理时限到了，归档与工具记录留到下次', () => {
  appendFileSync(CLAUDE, jsonl([{ type: 'assistant', timestamp: '2026-11-10T02:10:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu9', name: 'Bash', input: { command: 'echo appended-step-word' } }] } }]));
  const s = refresh({ budgetMs: 0 });
  assert.ok(s.agents.Claude.archive.pending >= 1, JSON.stringify(s.agents.Claude.archive));
  withDb((db, ctx) => assert.match(lib.recall.search(db, { ...base, query: ['appended-step-word'], in: 'tools' }, ctx), /未查到记录/));
  const next = refresh();
  assert.equal(next.events.pending, 0);
  withDb((db, ctx) => assert.match(lib.recall.search(db, { ...base, query: ['appended-step-word'], in: 'tools' }, ctx), /echo appended-step-word/));
});

test('sql：只读，附 norm()，结果按行数截断；--schema 给表结构', () => {
  refresh();
  const out = lib.sql.sql(DATA, { query: "SELECT agent, count(*) n FROM sessions GROUP BY agent ORDER BY agent", limit: 50, width: 200, budget: 3000 });
  assert.match(out, /^agent\tn\nClaude\t2\nCodex\t1/);
  assert.match(lib.sql.sql(DATA, { query: "SELECT count(*) n FROM chunks WHERE instr(normalized, norm('集韻'))>0", limit: 5, width: 200, budget: 3000 }), /n\n1/);
  assert.match(lib.sql.sql(DATA, { query: 'SELECT id FROM events', limit: 1, width: 200, budget: 3000 }), /只列前 1 行/);
  assert.throws(() => lib.sql.sql(DATA, { query: 'DELETE FROM sessions', limit: 5, width: 200, budget: 3000 }), /readonly|只读/);
  const defaultSchema = lib.sql.sql(DATA, { schema: true });
  assert.match(defaultSchema, /events +工具记录/);
  assert.match(defaultSchema, /「🧑 用户」「用户」/);
  assert.match(defaultSchema, /Codex／Pi 不带 emoji，按用户发言筛用 instr\(role,'用户'\)>0/);
  assert.match(defaultSchema, /多数 agent 的工具失败记在「工具返回」里/);
  // 按实际配置的 userLabel 生成示例与筛选条件，避免照抄默认值查空；用带单引号的称呼一并验证转义。
  const customHome = join(HOME, 'sql-custom');
  lib.config.saveConfig(customHome, { userLabel: '主人' });
  const customSchema = lib.sql.sql(customHome, { schema: true });
  assert.match(customSchema, /「🧑 主人」「主人」/);
  assert.doesNotMatch(customSchema, /「🧑 用户」/);
  assert.match(customSchema, /旧日志可能含「用户」，按用户发言筛用 \(instr\(role,'主人'\)>0 OR instr\(role,'用户'\)>0\)/);
  // 用说明书给出的过滤写法，确实能同时命中带 emoji（Claude）和不带 emoji（Codex）的用户发言。
  assert.match(lib.sql.sql(DATA, { query: "SELECT count(DISTINCT agent) n FROM chunks WHERE instr(role,'用户')>0", limit: 5, width: 200, budget: 3000 }), /n\n2/);
  lib.config.saveConfig(customHome, { userLabel: "O'Brien" });
  assert.match(lib.sql.sql(customHome, { schema: true }), /instr\(role,'O''Brien'\)>0/);
});

test('记忆提示：附出处会话；之后还有同题会话时提醒以新的为准', () => {
  put(join(HOME, '.claude/projects/-work/eeeeeeee-5555.jsonl'), jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-20T02:00:00.000Z', message: { role: 'user', content: 'VPN 守护脚本又起来了，再停一次' } },
    { type: 'assistant', timestamp: '2026-11-20T02:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '已经换成新的停法。' }] } },
  ]));
  refresh();
  withDb((db, ctx) => {
    const out = lib.recall.search(db, { ...base, query: ['VPN', '守护'] }, ctx);
    assert.match(out, /vpn-guard\.md 11-10｜VPN 守护脚本怎么停（出处 Claude aaaaaaaa 11-10；之后另有 1 场相关会话，最近 11-20 Claude eeeeeeee）/);
  });
});

test('关掉归档：不再归档新内容，已有的保留；raw 回到来源现存的原始记录', () => {
  lib.config.saveConfig(DATA, { archive: false });
  put(join(HOME, '.claude/projects/-work/ffffffff-6666.jsonl'), jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-21T02:00:00.000Z', message: { role: 'user', content: '归档关掉以后的会话' } },
    { type: 'assistant', timestamp: '2026-11-21T02:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'z', name: 'Bash', input: { command: 'echo off-word' } }] } },
  ]));
  const s = refresh();
  assert.ok(!s.agents.Claude.archive);
  assert.ok(!manifest('Claude').files['projects/-work/ffffffff-6666.jsonl']);
  assert.ok(manifest('Claude').files['projects/-work/aaaaaaaa-1111.jsonl'], '已有归档保留');
  withDb((db, ctx) => assert.match(lib.raw.raw(db, { target: 'ffffffff', query: ['off-word'], width: 200, budget: 2000 }, ctx), /ffffffff-6666\.jsonl\n[\s\S]*工具调用：.*off-word/));
  lib.config.saveConfig(DATA, { archive: true });
});

test('归档文件名：开头的点转义，过长的保留尾部加散列；DSH 末尾写到一半的帧不影响归档', () => {
  assert.equal(lib.archive.storedName('.claude/x.jsonl'), '%2Eclaude%2Fx.jsonl.zst');
  const long = lib.archive.storedName('a/'.repeat(150) + 'tail-name.jsonl');
  assert.match(long, /^[0-9a-f]{16}~tail-name\.jsonl\.zst$/);
  const rows = [{ type: 'session', id: '12121212-7777', cwd: '/work' },
    { type: 'user/message', time: Date.parse('2026-11-22T07:00:01Z'), data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'DSH 写入中的会话' }] } },
    { type: 'assistant/message', time: Date.parse('2026-11-22T07:01:00Z'), data: { message: { content: [{ type: 'text', text: '收到。' }] } } }];
  const frames = rows.map(r => zstdCompressSync(Buffer.from(JSON.stringify(r) + '\n')));
  const partial = zstdCompressSync(Buffer.from(JSON.stringify({ type: 'assistant/message', data: {} }) + '\n')).subarray(0, 9);
  put(join(HOME, '.dsh/sessions/--work--/session-12121212-7777/session.v4.jsonl.zstd'), Buffer.concat([...frames, partial]));
  const s = refresh();
  assert.equal(s.agents.DSH.ok, true);
  const m = manifest('DSH');
  const entry = Object.values(m.files)[0];
  assert.equal(lib.archive.readArchived(join(DATA, 'archive/DSH'), entry.name).toString(), rows.map(r => JSON.stringify(r) + '\n').join(''));
  assert.ok(existsSync(join(DATA, 'archive/DSH', entry.name)));
  assert.deepEqual(readdirSync(join(DATA, 'archive')).sort(), ['Claude', 'Codex', 'DSH']);
});
