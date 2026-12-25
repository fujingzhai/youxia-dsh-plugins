import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync, mkdirSync, writeFileSync, appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, cpSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 0.8.0：索引查法、写法变体、折叠本场、检索回声、预算、日界、Antigravity 工具调用、独立引擎。全用合成数据。
const HOME = realpathSync(mkdtempSync(join(tmpdir(), 'shist-search-')));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
after(() => rmSync(HOME, { recursive: true, force: true }));
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'PI_CODING_AGENT_DIR', 'DSH_HOME', 'DSH_AGENTS_HOME', 'AGENTS_HOME', 'SESSION_HISTORY_HOME',
  'CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID', 'PI_SESSION_ID', 'DSH_SESSION_ID', 'ANTIGRAVITY_CONVERSATION_ID']) delete process.env[k];

const DATA = join(HOME, '.session-history');
const BIN = fileURLToPath(new URL('../bin/session-history.js', import.meta.url));
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const put = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
const claude = (id, turns) => put(join(HOME, `.claude/projects/-work/${id}.jsonl`), jsonl(turns.map(([ts, role, content], i) => ({
  type: role, ...(i ? {} : { cwd: '/work' }), timestamp: ts, message: { role, content } }))));
const text = t => [{ type: 'text', text: t }];
const bash = command => [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command } }];
const result = content => [{ type: 'tool_result', tool_use_id: 'x', content }];
const AGY = join(HOME, '.gemini/antigravity-cli/brain/77777777-aaaa/.system_generated/logs/transcript_full.jsonl');

let lib;
before(async () => {
  claude('11111111-0001', [['2026-11-02T02:00:00.000Z', 'user', '额度 5 小时一刷新，Colab额度够用吗'], ['2026-11-02T02:01:00.000Z', 'assistant', text('够用。computer use 与 pi mode 都不占额度。延迟 3 µs，λόγος。搜\u{10ffff}')]]);
  claude('22222222-0002', [['2026-11-03T02:00:00.000Z', 'user', '占位主题先不管'], ['2026-11-03T02:01:00.000Z', 'assistant', text(`${'api '.repeat(90)}最后才是 pi 本体`)]]);
  claude('33333333-0003', [['2026-11-05T15:30:00.000Z', 'user', '夜里谈日界甲'], ['2026-11-05T15:34:00.000Z', 'assistant', text('好')]]); // 23:30
  claude('44444444-0004', [['2026-11-05T19:20:00.000Z', 'user', '夜里谈日界甲，更晚'], ['2026-11-05T19:25:00.000Z', 'assistant', text('好')]]); // 次日 03:20，仍归 11-05
  // 一场检索历史的会话：命令与输出里全是别处的词。
  claude('55555555-0005', [['2026-11-06T02:00:00.000Z', 'user', '查一下以前怎么弄的'],
    ['2026-11-06T02:01:00.000Z', 'assistant', bash(`~/.session-history/bin/session-history search "回声词甲|乙" --budget 900; ls /tmp/保留词丙`)],
    ['2026-11-06T02:01:05.000Z', 'user', result('词频 回声词甲|乙 3块＋工具1条｜1 个会话含全部词：Claude 1｜2026-10-01\n① 2026-10-01 Claude 99999999 2轮 命中3块「回声词甲」')],
    ['2026-11-06T02:02:00.000Z', 'assistant', text('没有。')]]);
  claude('66666666-0006', [['2026-11-07T02:00:00.000Z', 'user', '跑一下部署脚本'], ['2026-11-07T02:01:00.000Z', 'assistant', bash('python3 deploy-x.py --port 5959')],
    ['2026-11-07T02:01:05.000Z', 'user', result('deploy-x.py: Permission denied')], ['2026-11-07T02:01:20.000Z', 'user', result(`前半\u0000后半隐藏词丁 ${'长'.repeat(900)} 尾部报错`)]]);
  put(AGY, jsonl([
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-11-08T02:00:00Z', content: '<USER_REQUEST>\n连一下校园网\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-11-08T02:00:10Z', content: '我先连。', thinking: '想想用哪个客户端', tool_calls: [{ name: 'run_command', args: { CommandLine: 'openconnect vpn.example', Port: 8443 } }] },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', created_at: '2026-11-08T02:00:20Z', content: 'Connected as tun0' }]));
  lib = { config: await import('../lib/config.js'), refresh: await import('../lib/refresh.js'), store: await import('../lib/store.js'), recall: await import('../lib/recall.js'),
    raw: await import('../lib/raw.js'), events: await import('../lib/events.js'), clock: await import('../lib/clock.js'), fts: await import('../lib/fts.js'),
    archive: await import('../lib/archive.js'), engine: await import('../lib/engine.js'), skill: await import('../lib/skill.js') };
  lib.config.saveConfig(DATA, { userLabel: '用户', timezone: '+08:00', memoryHints: false });
  lib.refresh.refresh({ home: DATA });
});
const withDb = (fn, home = DATA) => { const db = lib.store.connect(home); try { return fn(db, { config: lib.config.loadConfig(home), home }); } finally { db.close(); } };
const find = (query, extra = {}) => withDb((db, ctx) => lib.recall.search(db, { query, snippet: 180, budget: 3000, sort: 'relevance', ...extra }, ctx));
const cli = (args, env = {}) => spawnSync(process.execPath, [BIN, '--home', DATA, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('写法变体：中英文间空不空格、复合词用什么连接，都算同一个词', () => {
  assert.match(find(['5小时']), /Claude 11111111/);
  assert.match(find(['Colab 额度']), /Claude 11111111/);
  assert.match(find(['computer-use']), /Claude 11111111/);
  assert.match(find(['pi_mode']), /Claude 11111111/);
  assert.deepEqual(lib.recall.spellings('更新失败'), ['更新失败']);
  for (const w of ['1-2', '12-20', '2026-12-20', '--port', 'a/b-c']) assert.deepEqual(lib.recall.spellings(w), [w], `${w} 照原样`);
  assert.equal(lib.recall.parseQuery(['pi-mode', 'pi_mode']).length, 1);
});

test('一个参数一组：引号里有 | 时空格属于短语；没有 | 时空格仍是分词', () => {
  assert.deepEqual(lib.recall.parseQuery(['cf deploy|wrangler']).length, 1);
  assert.ok(lib.recall.parseQuery(['deploy\\.py\\|2 ?MB'])[0][1].includes('deploy.py'));
  assert.ok(lib.recall.parseQuery(['deploy\\.py\\|2 ?MB'])[0][1].includes('2mb'));
  assert.deepEqual(lib.recall.parseQuery(['插件 更新失败']).map(g => g[0]), ['插件', '更新失败']);
  assert.match(find(['cf deploy|没这个说法']), /「cf deploy」按短语查，没有命中/);
  assert.doesNotMatch(find(['pi mode|没这个说法']), /按短语查/, '短语有命中就不提');
  assert.ok(lib.recall.parseQuery(['2 ?MB'])[0][1].includes('2 mb'), '没有 | 时也不把正则拆开');
});

test('全文索引与逐行比对命中一致：一个字到长词、块末尾的词、特殊字符', () => {
  withDb(db => {
    for (const [table, fts, column] of [['chunks', 'terms', 'normalized'], ['events', 'evterms', 'coalesce(normalized, lower(body))']]) {
      for (const w of ['额', '额度', '够用吗', 'pi', '本体', 'permission denied', '5959', '"', '-', "'", 'x.p', '好', '没有这个词啊', 'µ', 'µs', 'ς', '搜']) {
        const pick = lib.fts.candidates(db, fts, 'rid', w);
        const scan = db.prepare(`SELECT count(*) n FROM ${table} WHERE instr(${column}, ?)>0`).get(w).n;
        const fast = pick.never ? 0 : db.prepare(`SELECT count(*) n FROM ${table} WHERE ${[...pick.cond, `instr(${column}, ?)>0`].join(' AND ')}`).get(...pick.params, w).n;
        assert.equal(fast, scan, `${table} ${w}`);
      }
    }
  });
});

test('0.7 的索引就地升级：不丢会话，工具记录 ID 不变，回声抹掉，全文索引建好', () => {
  const home = join(HOME, 'old');
  cpSync(DATA, home, { recursive: true });
  const ids = withDb(db => {
    const before = db.prepare('SELECT id FROM events ORDER BY id').all().map(r => r.id);
    db.exec(lib.fts.dropFts('terms') + lib.fts.dropFts('evterms'));
    db.exec("CREATE VIRTUAL TABLE terms USING fts5(normalized, content='chunks', content_rowid='rid', tokenize='trigram'); INSERT INTO terms(terms) VALUES('rebuild')");
    db.exec("UPDATE events SET normalized=NULL; UPDATE meta SET value='2' WHERE key='events'; PRAGMA user_version=2");
    return before;
  }, home);
  withDb((db, ctx) => {
    assert.match(lib.recall.search(db, { query: ['回声词甲'], in: 'tools', budget: 3000 }, ctx), /工具[1-9]条/, '还没升级工具记录时照旧逐行比对，不当成没有');
    lib.events.ensureEvents(db, ctx.config);
    assert.deepEqual(db.prepare('SELECT id FROM events ORDER BY id').all().map(r => r.id), ids);
    assert.match(lib.recall.search(db, { query: ['回声词甲'], in: 'tools', budget: 3000 }, ctx), /未查到记录/);
    assert.match(lib.recall.search(db, { query: ['额度', '够用'], budget: 3000 }, ctx), /Claude 11111111/);
  }, home);
});

test('检索回声：以往检索的命令与输出不参与匹配；同一条里别的命令照查；get 仍读得到原文', () => {
  assert.match(find(['回声词甲']), /未查到记录/);
  assert.match(find(['保留词丙']), /仅工具记录命中1条/);
  const id = /\[(t[0-9a-f]{11})\]/.exec(find(['保留词丙']))[1];
  assert.match(withDb((db, ctx) => lib.raw.getEvent(db, { id, context: 0, budget: 2000 }, ctx)), /回声词甲/);
});

test('检索回声与别的命令混在一起：只抹认得准的检索输出，拿不准的留着', () => {
  const { quiet } = lib.events, trim = s => s.replace(/\s+/g, ' ').trim(), back = (body, ...calls) => trim(quiet('工具返回', body, calls));
  assert.equal(trim(quiet('工具调用', 'Bash session-history search "a|b" | head -5 || mine --only-here')), 'Bash || mine --only-here');
  assert.equal(trim(quiet('工具调用', 'Bash SH=~/.session-history/bin/session-history; $SH get abcdef0123; $GIT get ConfigKey')), 'Bash SH=~/.session-history/bin/session-history; ; $GIT get ConfigKey');
  const out = '词频 甲 2块｜1 个会话含全部词\n① 2026-10-01 Claude 99999999 2轮\n   [0123456789] 甲\n';
  assert.equal(back(`${out}[ERROR] missingFactory\n  File "x.py"`, 'Bash session-history search 甲; npm run test'), '[ERROR] missingFactory File "x.py"');
  assert.equal(back(`${out}随便什么`, 'Bash cd ~ && session-history search 甲 | head -40'), '', '命令只有检索：整段都是它的输出');
  assert.equal(back(`${out}随便什么`, 'Bash ls', 'Bash session-history search 甲'), '', '并行调用：不紧挨着也对得上');
  assert.equal(back('本次词频 2 条: freshmarker', 'Bash echo "词频 2 条: freshmarker"'), '本次词频 2 条: freshmarker');
  assert.match(back('logs/Claude/2026-12-16-claude-log.md｜Claude abcd\n▶ [abcdef0123] L1 用户\n正文\nvaluableMarker', 'Bash session-history get abcdef0123; make build'), /valuableMarker/);
  const cut = '词频 甲 2块｜1 个会话\n① 2026-10-01 Claude 99999999 … 尾段';
  assert.equal(back(cut, 'Bash session-history search 甲'), '');
  assert.equal(back(cut, 'Bash session-history search 甲; ps -ax'), '… 尾段');
});

test('同一批记录，一次读入、分几次读入、从旧版升级，工具记录索引都一样', () => {
  const file = join(HOME, '.claude/projects/-work/99999999-0009.jsonl');
  const rows = [{ type: 'user', cwd: '/work', timestamp: '2026-11-10T02:00:00.000Z', message: { role: 'user', content: '查两件事' } },
    { type: 'assistant', timestamp: '2026-11-10T02:01:00.000Z', message: { role: 'assistant', content: bash('~/.session-history/bin/session-history search 甲甲') } },
    { type: 'assistant', timestamp: '2026-11-10T02:01:01.000Z', message: { role: 'assistant', content: bash('ls -la') } },
    { type: 'user', timestamp: '2026-11-10T02:01:05.000Z', message: { role: 'user', content: result(`词频 甲甲 2块｜1 个会话含全部词\n① 2026-10-01 Claude 99999999 2轮\n${'x'.repeat(620)} 尾巴词庚\u0000`) } }];
  const seen = () => withDb(db => db.prepare("SELECT e.id, e.body, e.normalized FROM events e JOIN evfiles f ON f.fid=e.fid WHERE e.session='99999999' ORDER BY e.id").all().map(r => ({ ...r })));
  for (let i = 1; i <= rows.length; i++) { put(file, jsonl(rows.slice(0, i))); lib.refresh.refresh({ home: DATA }); }
  const steps = seen();
  assert.equal(steps.length, 3);
  assert.match(find(['尾巴词庚'], { in: 'tools' }), /未查到记录/);
  withDb((db, ctx) => { db.exec("UPDATE meta SET value='0' WHERE key='events'"); lib.events.updateEvents(DATA, ctx.config, db); });
  assert.deepEqual(seen(), steps, '全部重抽');
  withDb((db, ctx) => { db.exec("UPDATE events SET normalized=NULL; UPDATE meta SET value='2' WHERE key='events'"); lib.events.ensureEvents(db, ctx.config); });
  assert.deepEqual(seen(), steps, '从 2 升级');
});

test('0.7 重建过工具记录、全文索引过期：照旧查得到；进度倒退也不留多余的索引行', () => {
  withDb((db, ctx) => {
    db.exec("UPDATE meta SET value='2' WHERE key='events'; INSERT INTO events(id,fid,line,agent,session,day,ms,kind,tool,body) SELECT 'tffffffffff1',fid,900,agent,session,day,ms,'工具调用','Bash','Bash 旧版写入词辛' FROM events WHERE session='66666666' LIMIT 1");
    assert.match(lib.recall.search(db, { query: ['旧版写入词辛'], in: 'tools', budget: 2000 }, ctx), /Claude 66666666/);
    lib.events.ensureEvents(db, ctx.config);
    db.exec("UPDATE evfiles SET size=0, done=0, lines=0 WHERE fid=(SELECT fid FROM events WHERE id='tffffffffff1')");
    lib.events.updateEvents(DATA, ctx.config, db);
    const rows = db.prepare('SELECT count(*) n FROM events').get().n;
    db.exec("CREATE VIRTUAL TABLE temp.v USING fts5vocab(main, 'evterms', 'instance')");
    assert.equal(db.prepare("SELECT count(DISTINCT doc) n FROM temp.v").get().n, rows);
    assert.match(lib.recall.search(db, { query: ['旧版写入词辛'], in: 'tools', budget: 2000 }, ctx), /未查到记录/);
  });
});

test('本场自己不列，末尾提一句；--session 照查', () => {
  const env = { CLAUDE_CODE_SESSION_ID: '11111111-0001' };
  const out = cli(['search', 'Colab', '--no-refresh'], env).stdout;
  assert.doesNotMatch(out, /① /);
  assert.match(out, /本场也含这些词，未列；要找本场早先的内容加 --session 11111111/);
  assert.match(cli(['search', 'Colab', '--session', '11111111', '--no-refresh'], env).stdout, /最相关的 1\/1 块/);
  assert.match(cli(['search', 'Colab', '--no-refresh'], { CODEX_THREAD_ID: '11111111-0001' }).stdout, /① .*11111111/, 'ID 相同但不是同一家的，不算本场');
  assert.doesNotMatch(cli(['search', 'Colab', '本体', '--no-refresh'], { ...env, CODEX_THREAD_ID: '22222222-0002' }).stdout, /本场也含/, '两场各含一个词，不算哪一场全含');
  assert.match(cli(['search', 'Colab', '--no-refresh']).stdout, /① .*11111111/);
});

test('--limit 是硬上限；预算说多少就最多多少，再小也给得出首场 ID', () => {
  assert.equal((find(['好|够用|没有|pi|额度'], { limit: 2 }).match(/^[①-⑳] /gm) || []).length, 2);
  for (const budget of [200, 300, 700, 1500]) {
    const out = find(['好|够用|没有|pi|额度'], { budget });
    assert.ok(out.length <= budget, `${budget} → ${out.length}`);
    assert.match(out, /① \S+ Claude \d{8}/);
  }
  const id = /⚙ \[(t[0-9a-f]{11})\]/.exec(find(['隐藏词丁'], { in: 'tools' }))[1];
  for (const budget of [300, 600]) {
    const out = withDb((db, ctx) => lib.raw.getEvent(db, { id, context: 2, budget }, ctx));
    assert.ok(out.length <= budget, `get ${budget} → ${out.length}`);
    assert.match(out, /▶ \[t/);
    assert.match(out, /尾部报错/, '超长的留头尾');
  }
  for (const budget of [200, 400]) {
    const out = cli(['get', ...['够用', '本体', '没有。', '更晚'].map(w => /\[([0-9a-f]{10})\]/.exec(find([w]))[1]), '--budget', String(budget), '--no-refresh']).stdout.trim();
    assert.ok(out.length <= budget, `get×4 ${budget} → ${out.length}`);
    assert.match(out, /另有 \d 个未读/);
  }
  for (const q of [['好|够用|没有|pi|额度'], ['x'.repeat(150)], ['够用', '没这个', '也没有', '当前会话', '查询条件'], ['够用', 'y'.repeat(108)]]) {
    const out = find(q, { budget: 200 });
    assert.ok(out.length <= 200, `${q} → ${out.length}`);
    assert.match(out, /① \S+ Claude \d{8}|未查到记录/);
  }
  const outline = withDb((db, ctx) => lib.recall.outline(db, { target: '11111111', width: 100, budget: 120 }, ctx));
  assert.doesNotMatch(outline, /中间 -|中间 0/);
});

test('一次 get 几个 ID；有一个不对不影响其余', () => {
  const ids = [...find(['够用|本体']).matchAll(/^ {3}\[([0-9a-f]{10})\]/gm)].map(m => m[1]);
  assert.ok(ids.length >= 2);
  const out = cli(['get', ids[0], 'ffffffffff', ids[1], '--no-refresh']);
  assert.equal(out.status, 0, out.stderr);
  assert.equal((out.stdout.match(/▶ \[/g) || []).length, 2);
  assert.match(out.stdout, /ffffffffff：ID 不存在/);
});

test('限定发言人时，题目不替正文补词', () => {
  assert.match(find(['占位主题', '本体'], { role: 'assistant' }), /没有会话同时含全部词|未查到记录/);
});

test('摘录落在整词上：pi 不会停在 api 里', () => {
  assert.match(find(['pi', '本体'], { snippet: 60 }), /才是 pi 本体/);
});

test('摘录落在几个词挨着的那一句，不取各自第一次出现的地方', () => {
  const pad = '无关的话说了一遍又一遍。'.repeat(20);
  const row = { body: `先谈甲词。${pad}再谈乙词。${pad}甲词和乙词的答案是四十二。${pad}` };
  row.normalized = row.body;
  const out = lib.recall.excerpt(row, [['甲词', ['甲词']], ['乙词', ['乙词']]], 120);
  assert.match(out, /甲词和乙词的答案是四十二/);
  // 挨不到一起时，各给一处。
  const apart = { body: `先谈甲词。${pad}再谈乙词。` }; apart.normalized = apart.body;
  assert.match(lib.recall.excerpt(apart, [['甲词', ['甲词']], ['乙词', ['乙词']]], 120), /甲词[^]*乙词/);
});

test('对话里提到、命令里也有同样的词：预算有余就把那条命令列出来，没有余地就不列', () => {
  claude('88888888-0008', [['2026-11-09T02:00:00.000Z', 'user', '别让电脑睡着'], ['2026-11-09T02:01:00.000Z', 'assistant', text('用 caffeinatex 保持唤醒。')],
    ['2026-11-09T02:01:05.000Z', 'assistant', bash('nohup caffeinatex -i -w 4242 &')]]);
  lib.refresh.refresh({ home: DATA });
  assert.match(find(['caffeinatex']), /⚙ \[t\w+\][^\n]*caffeinatex -i -w 4242/);
  assert.doesNotMatch(find(['caffeinatex'], { budget: 260 }), /⚙/);
});

test('数量与短选项看边界：5小时 不中 15小时，-w 不中 -work，2mb 与 2 mb 互通', () => {
  claude('99999999-0009', [['2026-11-10T02:00:00.000Z', 'user', '等了 15小时零件乙'], ['2026-11-10T02:01:00.000Z', 'assistant', text('限速 2 MB/s，见 /tmp/-work/零件乙')],
    ['2026-11-10T02:02:00.000Z', 'assistant', bash('keepawake -w 77')]]);
  lib.refresh.refresh({ home: DATA });
  assert.doesNotMatch(find(['5小时', '零件乙']), /① .*99999999/);
  assert.match(find(['15小时', '零件乙']), /① .*99999999/);
  assert.match(find(['2MB/s', '零件乙']), /① .*99999999/);
  assert.match(find(['-w', '零件乙']), /⚙ [^\n]*keepawake -w 77/);
  claude('13131313-0017', [['2026-11-17T02:00:00.000Z', 'user', '零件丙：10月9日换过，用了5小时50分，3.2MB，Codex7天额度，速率 2mbps']]);
  lib.refresh.refresh({ home: DATA });
  for (const w of ['10月', '5小时', '5 小时', '7天', '3.2mb']) assert.match(find([w, '零件丙']), /① .*13131313/, w);
  for (const w of ['0月', '2MB', '2 mb']) assert.match(find([w, '零件丙']), new RegExp(`词频 ${w} (?:0|1)块[^]*缺：${w}|没有会话同时含全部词`), w);
  assert.doesNotMatch(find(['-w', '零件乙']), /-w 1块/);
});

test('上下文压缩摘要不算用户原话，工具记录里仍查得到；Pi 的技能正文只留名字', () => {
  const sum = 'This session is being continued from a previous conversation that ran out of context. The summary below covers 摘要独有词丙。';
  put(join(HOME, '.claude/projects/-work/aaaaaaaa-0010.jsonl'), jsonl([
    { type: 'user', cwd: '/work', timestamp: '2026-11-11T02:00:00.000Z', message: { role: 'user', content: '原话丙' } },
    { type: 'assistant', timestamp: '2026-11-11T02:01:00.000Z', message: { role: 'assistant', content: text('好') } },
    { type: 'user', isCompactSummary: true, isVisibleInTranscriptOnly: true, timestamp: '2026-11-11T02:02:00.000Z', message: { role: 'user', content: sum } },
    { type: 'user', timestamp: '2026-11-11T02:03:00.000Z', message: { role: 'user', content: '接着做丙' } }]));
  put(join(HOME, '.pi/agent/sessions/--work--/2026-11-11T03-00-00-000Z_bbbbbbbb-0011.jsonl'), jsonl([
    { type: 'session', id: 'bbbbbbbb-0011', cwd: '/work', timestamp: '2026-11-11T03:00:00.000Z' },
    { type: 'message', id: 'a1', timestamp: '2026-11-11T03:00:01.000Z', message: { role: 'user', content: [{ type: 'text', text: '<skill name="demo" location="/x/SKILL.md">\n技能正文独有词丁\n</skill>\n\n帮我跑一遍丁' }] } },
    { type: 'message', id: 'a2', timestamp: '2026-11-11T03:00:02.000Z', message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'c', name: 'bash', arguments: { command: 'ls' } }] } },
    { type: 'message', id: 'a3', timestamp: '2026-11-11T03:00:03.000Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: '跑完了' }] } }]));
  lib.refresh.refresh({ home: DATA });
  const outline = withDb((db, ctx) => lib.recall.outline(db, { target: 'aaaaaaaa', budget: 3000, width: 100 }, ctx));
  assert.match(outline, /原话丙[^]*接着做丙/); assert.doesNotMatch(outline, /being continued/);
  assert.match(find(['摘要独有词丙']), /⚙ [^\n]*压缩摘要/);
  assert.match(find(['帮我跑一遍丁']), /技能 demo\][^\n]*帮我跑一遍丁/);
  assert.match(find(['技能正文独有词丁']), /未查到/);
  const pi = withDb(db => db.prepare("SELECT turns FROM sessions WHERE session LIKE 'bbbbbbbb%'").get());
  assert.equal(pi.turns, 2, '只有工具调用、没有正文的轮次不进日志');
});

test('要最新的：先列对话里就谈全的，再列靠工具记录凑齐的', () => {
  claude('cccccccc-0012', [['2026-11-12T02:00:00.000Z', 'user', '谈戊词与己词'], ['2026-11-12T02:01:00.000Z', 'assistant', text('戊词、己词都谈了')]]);
  claude('dddddddd-0013', [['2026-11-13T02:00:00.000Z', 'user', '别的事，提到戊词'], ['2026-11-13T02:01:00.000Z', 'assistant', bash('cat 己词.txt')]]);
  lib.refresh.refresh({ home: DATA });
  assert.match(find(['戊词', '己词'], { sort: 'recent' }), /① [^\n]*cccccccc[^]*② [^\n]*dddddddd/);
});

test('日界前的凌晨写作「次日」，对话与工具记录同一写法', () => {
  claude('eeeeeeee-0014', [['2026-11-14T18:10:00.000Z', 'user', '半夜说庚词'], ['2026-11-14T18:11:00.000Z', 'assistant', bash('echo 庚词')]]); // 11-15 02:10，归 11-14
  lib.refresh.refresh({ home: DATA });
  const out = find(['庚词'], { session: 'eeeeeeee' });
  assert.match(out, /\] 11-14 L\d+ 次日02:10 用户/); assert.match(out, /⚙ \[t\w+\] 11-14 次日02:11 /);
});

test('get：命中块之后放不下整段时给开头一截，不白白空着预算', () => {
  claude('ffffffff-0015', [['2026-11-15T02:00:00.000Z', 'user', '讲辛词'], ['2026-11-15T02:01:00.000Z', 'assistant', text(`辛词${'说明文字。'.repeat(600)}`)]]);
  lib.refresh.refresh({ home: DATA });
  const out = withDb((db, ctx) => { const id = db.prepare("SELECT id FROM chunks WHERE session LIKE 'ffffffff%' AND part=0 AND instr(body,'说明文字')>0").get().id; return lib.recall.get(db, { id, context: 1, budget: 2000 }, ctx); });
  assert.ok(out.length > 1700 && out.length <= 2000, String(out.length));
  // 下一段整段放得下就不截；开头是 emoji 也不会截空。
  claude('14141414-0018', [['2026-11-18T02:00:00.000Z', 'user', '讲壬词'], ['2026-11-18T02:01:00.000Z', 'assistant', text(`壬词${'甲乙丙丁戊。'.repeat(170)}${'😀'.repeat(400)}完`)]]);
  lib.refresh.refresh({ home: DATA });
  const at = budget => withDb((db, ctx) => lib.recall.get(db, { id: db.prepare("SELECT id FROM chunks WHERE session LIKE '14141414%' AND part=0 AND instr(body,'甲乙丙丁')>0").get().id, context: 0, budget }, ctx));
  assert.match(at(4000), /完$/); assert.doesNotMatch(at(4000), /未显示/);
  assert.match(at(1900), /😀{20,}…\n（\d+ 块因预算未显示/u);
});

test('检索回声：timeline 与 get t… 的输出也认得', () => {
  const { quiet } = lib.events;
  assert.equal(quiet('工具返回', '（2026-12-18 起共 211 个会话）\n2026-12-25\n  13:51 Codex abc「测试」', ['Bash session-history timeline --since 12-18']).trim(), '');
  assert.equal(quiet('工具返回', '（2026-12-18 起共 211 个会话）\n2026-12-25', ['Bash node /x/session-history.js timeline']).trim(), '');
  assert.equal(quiet('工具返回', 'archive/Claude/foo.jsonl.zst L461｜Claude d0cde4f4「微信」\n▶ [t0a4b98a5e17] 内容', ['Bash session-history get t0a4b98a5e17']).trim(), '');
  assert.match(quiet('工具返回', '（2026-12-18 起共 211 个会话）', ['Bash ls']), /211/, '没有对应的检索命令就不动');
  // 那条命令里还有别的事：检索输出的行抹掉，别的输出留着。
  const mixed = quiet('工具返回', '（2026-12-18 起共 2 个会话）\n  13:51 Codex 01a2adbd-43be 8轮「甲」\n  次日01:20 Claude c0abdc48 [private] 3轮「乙」\nbuild ok 12:30 done', ['Bash session-history timeline --since 12-18; npm run build']);
  assert.doesNotMatch(mixed, /甲|乙/); assert.match(mixed, /build ok 12:30 done/);
});

test('经技能目录的软链调用，认回数据目录本身', { skip: process.platform === 'win32' }, () => {
  const link = join(HOME, 'skills-x/session-history'); mkdirSync(join(link, '..'), { recursive: true }); symlinkSync(DATA, link);
  assert.equal(lib.config.resolveHome(link), DATA);
});

test('选项写到 -- 后面：提醒；--home 写错直接报错', () => {
  assert.match(cli(['search', '--no-refresh', '--', '-w', '--since', '11-01']).stdout, /-- 之后的 --since 当成了要查的词/);
  assert.match(spawnSync(process.execPath, [BIN, 'search', '--', '-w', '--home', DATA], { encoding: 'utf8' }).stderr, /--home 要写在 -- 前面/);
  assert.match(cli(['search', '--no-refresh', '--', '--home', '额度']).stdout, /词频 --home/, '前面已经给过数据目录，就当作要查的词');
});

test('会话内查：命中很多时，失败的返回不会被挤掉', () => {
  const steps = Array.from({ length: 12 }, (_, i) => ['2026-11-16T02:0' + (i % 10) + ':00.000Z', 'assistant', bash(`cat patch-y.py patch-y.py | head -${i}`)]);
  claude('12121212-0016', [['2026-11-16T01:59:00.000Z', 'user', '打补丁'], ...steps, ['2026-11-16T02:30:00.000Z', 'user', result('patch-y.py: Permission denied')]]);
  lib.refresh.refresh({ home: DATA });
  assert.match(find(['patch-y.py'], { session: '12121212' }), /工具返回[^\n]*Permission denied/);
});

test('只在工具里命中时，补上同样含这些词的失败返回', () => {
  assert.match(find(['deploy-x.py'], { in: 'tools' }), /python3 deploy-x\.py[\s\S]*Permission denied/);
  assert.match(find(['部署脚本', 'deploy-x.py']), /Permission denied/, '对话里缺的词靠工具记录补时，同样先要失败返回');
});

test('日界：要最新时，凌晨的会话排在前一晚的后面发生；today 在凌晨仍指前一天', () => {
  assert.match(find(['日界甲'], { sort: 'recent' }), /① \S+ Claude 44444444[\s\S]*② \S+ Claude 33333333/);
  const clock = lib.clock.createClock({ timezone: '+08:00', dayStartHour: 4 });
  assert.equal(clock.today(Date.parse('2026-11-05T18:00:00Z')), '2026-11-05', '11-06 02:00 仍算 11-05');
});

test('日期：不写年份取最近的一个，一月里说 12-20 是去年；不存在的日期报错', () => {
  const at = today => ({ today: () => today });
  assert.equal(lib.recall.parseDay('12-20', at('2027-01-03')), '2026-12-20');
  assert.equal(lib.recall.parseDay('12-31', at('2026-12-25')), '2026-12-31');
  assert.equal(lib.recall.parseDay('02-29', at('2027-03-10')), '2024-02-29');
  assert.throws(() => lib.recall.parseDay('13-45', at('2026-12-25')), /日期应为/);
  assert.throws(() => lib.recall.parseDay('2026-02-30', at('2026-12-25')), /日期应为/);
});

test('写错的选项当场报错，不悄悄忽略；要查的词像选项时放在 -- 之后', () => {
  for (const [args, message] of [[['search', '额度', '--role', 'xyz'], /--role 可选/], [['search', '额度', '--sort', 'new'], /--sort 可选/],
    [['search', '额度', '--port', '5959'], /没有选项 --port；要查这个词本身/], [['get', 'abcdef', '--limit', '2'], /get 没有选项 --limit/]]) {
    const r = cli(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, message);
  }
  assert.match(cli(['search', '--in', 'tools', '--no-refresh', '--', '--port']).stdout, /Claude 66666666/);
});

test('Antigravity：工具调用与思考进索引，数字参数也查得到；工具返回的 ID 与旧版相同', () => {
  assert.match(find(['openconnect'], { in: 'tools' }), /工具调用 run_command：run_command openconnect/);
  assert.match(find(['8443'], { in: 'tools' }), /Antigravity 77777777/);
  assert.match(find(['哪个客户端'], { in: 'tools' }), /思考：/);
  withDb(db => {
    const row = db.prepare("SELECT e.id, e.line, f.file FROM events e JOIN evfiles f ON f.fid=e.fid WHERE e.agent='Antigravity' AND e.kind='工具返回'").get();
    assert.equal(row.id, lib.events.eventId('Antigravity', row.file, row.line, 0));
  });
});

test('raw：全角字符与 \\u 转义的行也查得到', () => {
  put(join(HOME, '.claude/projects/-work/88888888-0008.jsonl'), jsonl([{ type: 'user', cwd: '/work', timestamp: '2026-11-09T02:00:00.000Z', message: { role: 'user', content: '看两条命令' } },
    { type: 'assistant', timestamp: '2026-11-09T02:01:00.000Z', message: { role: 'assistant', content: bash('echo ＡＢＣ１２３ 頭發　樣式 say "hi" c:\\\\dir') } }])
    + '{"type":"assistant","timestamp":"2026-11-09T02:02:00.000Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"y","name":"Bash","input":{"command":"echo \\u6d4b\\u8bd5\\u7f16\\u7801"}}]}}');
  lib.refresh.refresh({ home: DATA });
  withDb((db, ctx) => {
    for (const w of ['abc123', '测试编码', '头发 样式', 'say "hi"', 'c:\\\\dir']) assert.match(lib.raw.raw(db, { target: '88888888', query: [w], width: 200, budget: 2000 }, ctx), /1 处含全部词/, w);
  });
  // 末行没有换行：当时就收；之后追加，行号与 ID 接得上，不重不漏。
  assert.match(find(['测试编码'], { in: 'tools' }), /工具1条/);
  appendFileSync(join(HOME, '.claude/projects/-work/88888888-0008.jsonl'), '\r\n' + jsonl([{ type: 'assistant', timestamp: '2026-11-09T02:03:00.000Z', message: { role: 'assistant', content: bash('echo 追加词戊') } }]));
  lib.refresh.refresh({ home: DATA });
  assert.match(find(['测试编码'], { in: 'tools' }), /工具1条/);
  withDb(db => assert.equal(db.prepare("SELECT line FROM events WHERE instr(body,'追加词戊')>0").get().line, 4));
});

test('归档文件尾多出没登记的一段：不当成内容', () => {
  const dir = join(DATA, 'archive/Claude'), entry = Object.values(lib.archive.loadManifest(dir).files).find(e => e.sids?.[0] === '66666666');
  const full = lib.archive.readArchived(dir, entry.name, entry).toString();
  appendFileSync(join(dir, entry.name), readFileSync(join(dir, entry.name)));
  assert.equal(lib.archive.readArchived(dir, entry.name, entry).toString(), full);
  assert.equal(lib.archive.readArchived(dir, entry.name).length, 2 * Buffer.byteLength(full));
  // 再有新增时整份重写，尾巴不留；文件比清单短（写坏了）时从来源补全，不填零。
  const src = join(HOME, '.claude/projects/-work/66666666-0006.jsonl');
  const step = damage => {
    damage?.();
    appendFileSync(src, jsonl([{ type: 'assistant', timestamp: '2026-11-07T02:03:00.000Z', message: { role: 'assistant', content: text('又一句') } }]));
    lib.refresh.refresh({ home: DATA });
    assert.equal(lib.archive.readArchived(dir, entry.name).toString(), readFileSync(src, 'utf8'));
  };
  step();
  step(() => writeFileSync(join(dir, entry.name), readFileSync(join(dir, entry.name)).subarray(0, 40)));
});

test('归档文件被截短：来源还在就补全；来源没了，已整理的日志与工具记录不动，并报告', () => {
  const dir = join(DATA, 'archive/Claude'), src = join(HOME, '.claude/projects/-work/22222222-0002.jsonl');
  appendFileSync(src, jsonl([{ type: 'assistant', timestamp: '2026-11-03T02:05:00.000Z', message: { role: 'assistant', content: [...text('后半场词壬'), ...bash('echo 后半场词癸')] } }]));
  lib.refresh.refresh({ home: DATA });
  const entry = Object.values(lib.archive.loadManifest(dir).files).find(e => e.sids?.[0] === '22222222'), path = join(dir, entry.name), whole = readFileSync(path);
  const first = lib.archive.readArchived(dir, entry.name, entry).toString();
  writeFileSync(path, whole.subarray(0, 60));
  lib.refresh.refresh({ home: DATA });
  assert.equal(lib.archive.readArchived(dir, entry.name).toString(), first, '来源没变过也要补');
  writeFileSync(path, readFileSync(path).subarray(0, 60));
  const gone = readFileSync(src);
  rmSync(src);
  const status = lib.refresh.refresh({ home: DATA });
  assert.ok(lib.refresh.problems(status).some(p => p.scope === 'archive'), JSON.stringify(status.agents.Claude));
  assert.match(find(['后半场词壬']), /Claude 22222222/);
  assert.match(find(['后半场词癸'], { in: 'tools' }), /Claude 22222222/);
  writeFileSync(src, gone);
  assert.deepEqual(lib.refresh.problems(lib.refresh.refresh({ home: DATA })), []);
});

test('同一秒内改写两次：两份旧版都留着', () => {
  const dir = join(HOME, 'twice'), src = join(HOME, 'twice.jsonl'), manifest = lib.archive.loadManifest(dir), now = Date.parse('2026-12-01T12:00:00Z');
  ['甲版', '乙版', '丙版'].forEach((t, i) => { writeFileSync(src, `{"v":"${t}"}\n`); lib.archive.syncItem(dir, manifest, { key: 'demo.jsonl', src, sig: String(i) }, now + i * 100); });
  const entry = manifest.files['demo.jsonl'];
  assert.deepEqual(lib.archive.versionsOf(entry).map(n => JSON.parse(lib.archive.readArchived(dir, n, entry)).v), ['甲版', '乙版', '丙版']);
});

test('控制字符：不截断检索，也不混进输出', () => {
  const out = find(['隐藏词丁'], { in: 'tools' });
  assert.match(out, /Claude 66666666/);
  assert.doesNotMatch(out, /\u0000/);
});

test('引擎存在数据目录里：入口用相对路径，插件与 DSH 都没了照样能查；旧版本不覆盖新版本', { skip: process.platform === 'win32' }, () => {
  const shell = join(DATA, 'bin/session-history');
  assert.match(readFileSync(shell, 'utf8'), /ENGINE="\$HERE\/\.engine\//);
  const moved = join(HOME, '搬走 的数据');
  cpSync(DATA, moved, { recursive: true });
  const r = spawnSync('/bin/sh', [join(moved, 'bin/session-history'), 'search', '本体', '--no-refresh'], { encoding: 'utf8', env: { HOME, PATH: '/usr/bin:/bin' } });
  assert.match(r.stdout, /Claude 22222222/, r.stderr);
  // 从存下的那份引擎里整理：原地使用，不再往里套一层。
  const again = spawnSync('/bin/sh', [join(moved, 'bin/session-history'), 'refresh'], { encoding: 'utf8', env: { HOME, PATH: '/usr/bin:/bin' } });
  assert.equal(again.status, 0, again.stderr);
  const root = join(moved, '.engine'), [name] = readdirSync(root);
  assert.equal(readdirSync(root).length, 1);
  // 数据目录里已有更新的一份：旧版不覆盖它写的文件，定时整理也用它；不是自己起名的目录不碰。
  cpSync(join(root, name), join(root, '99.0.0-0123abcd'), { recursive: true });
  put(join(root, '别的东西/留着.txt'), 'x');
  writeFileSync(join(moved, 'SKILL.md'), '新版写的');
  assert.deepEqual(lib.skill.installSkill(moved).changed, []);
  assert.equal(readFileSync(join(moved, 'SKILL.md'), 'utf8'), '新版写的');
  assert.match(lib.engine.engineFor(moved), /99\.0\.0-0123abcd/);
  rmSync(join(root, '99.0.0-0123abcd'), { recursive: true });
  for (const v of ['0.1.0', '0.2.0', '0.3.0']) cpSync(join(root, name), join(root, `${v}-0123abcd`), { recursive: true });
  lib.engine.installEngine(moved);
  assert.deepEqual(readdirSync(root).filter(n => n !== name).sort(), ['0.3.0-0123abcd', '别的东西'], '旧版只留最近一份');
  assert.ok(lib.engine.newer('0.10.0', '0.9.9') && lib.engine.newer('0.8.0', '0.8.0-rc.1') && !lib.engine.newer('0.8.0', '0.8.0'));
});

test('整理的锁：拿着不放的不抢，进程一退出就能接管；旧版本的锁文件也认', async () => {
  const { utimesSync } = await import('node:fs');
  const lock = join(HOME, 'lock/refresh.lock');
  const held = lib.refresh.acquireLock(lock);
  assert.equal(typeof held, 'function');
  assert.equal(lib.refresh.acquireLock(lock), null, '同时只有一个');
  utimesSync(lock, new Date(0), new Date(0));
  assert.equal(lib.refresh.acquireLock(lock), null, '跑多久都不抢');
  held();
  assert.ok(!existsSync(lock));
  // 拿着锁的进程被杀掉，锁文件还在：直接接管。
  const url = new URL('../lib/refresh.js', import.meta.url).href;
  spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const { acquireLock } = await import(${JSON.stringify(url)}); acquireLock(${JSON.stringify(lock)}); process.kill(process.pid, 'SIGKILL');`]);
  assert.ok(existsSync(lock));
  lib.refresh.acquireLock(lock)();
  // 0.7 及更早的版本只有锁文件：在跑的不抢，刚建好还没写 pid 的也不抢，进程已不在的接管。
  put(lock, JSON.stringify({ pid: process.ppid, at: 0 }));
  assert.equal(lib.refresh.acquireLock(lock), null);
  put(lock, '');
  assert.equal(lib.refresh.acquireLock(lock), null);
  put(lock, JSON.stringify({ pid: 2 ** 30, at: 0 }));
  lib.refresh.acquireLock(lock)();
  // 锁文件写不了：报错，但不占着锁。
  mkdirSync(lock); utimesSync(lock, new Date(0), new Date(0));
  assert.equal(lib.refresh.acquireLock(lock), null);
  rmSync(lock, { recursive: true });
  lib.refresh.acquireLock(lock)();
});

test('几个整理同时发起：新增内容只归档一次', async () => {
  const { spawn } = await import('node:child_process');
  const file = join(HOME, '.claude/projects/-work/11111111-0001.jsonl');
  appendFileSync(file, jsonl([{ type: 'assistant', timestamp: '2026-11-02T02:09:00.000Z', message: { role: 'assistant', content: text('同时整理词己') } }]));
  await Promise.all(Array.from({ length: 5 }, () => new Promise(resolve => spawn(process.execPath, [BIN, 'refresh', '--home', DATA], { stdio: 'ignore' }).on('close', resolve))));
  lib.refresh.refresh({ home: DATA });
  const dir = join(DATA, 'archive/Claude'), entry = Object.values(lib.archive.loadManifest(dir).files).find(e => e.sids?.[0] === '11111111');
  assert.equal(readFileSync(join(dir, entry.name)).length, entry.bytes);
  assert.equal(lib.archive.readArchived(dir, entry.name).toString(), readFileSync(file, 'utf8'));
});

test('timeline：日界前的凌晨会话排在当天末尾', () => {
  const out = withDb((db, ctx) => lib.recall.timeline(db, { since: '2026-11-05', until: '2026-11-05', all: true, budget: 2000 }, ctx));
  assert.match(out, /23:30 Claude 33333333[\s\S]*03:20 Claude 44444444/);
});
