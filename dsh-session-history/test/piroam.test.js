// 模拟 Pi Roam 的 server 和独立 worker，保持 WAL 打开，走实际整理、检索、归档和技能接入。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { byId, customSource, enabled, pathsOf } from '../lib/agents.js';
import { layout, saveConfig, loadConfig } from '../lib/config.js';
import { refresh } from '../lib/refresh.js';
import { skillStatus, link } from '../lib/links.js';
import { loadManifest, readArchived } from '../lib/archive.js';
import { locateByMatch, sourcePrivate } from '../lib/privacy.js';
import { probe } from '../index.js';

const cli = fileURLToPath(new URL('../bin/session-history.js', import.meta.url));
const roam = byId('piroam');
const text = text => ({ type: 'text', text });
const input = (body, kind = 'person') => ({ kind: 'pi.harness.input', data: { author: { kind } },
  model: [{ role: 'user', content: [text('<sender kind="person"/>'), text(body)] }] });
const assistant = (...content) => ({ kind: 'pi.assistant', model: [{ role: 'assistant', content }] });
const time = Date.parse('2026-12-25T06:00:00Z');

function fixture(t) {
  const h = realpathSync(mkdtempSync(join(tmpdir(), 'shist-roam-')));
  process.env.HOME = process.env.USERPROFILE = h;
  process.env.LOCALAPPDATA = join(h, 'AppData/Local');
  process.env.XDG_DATA_HOME = join(h, 'xdg');
  const home = join(h, '.session-history');
  const run = (...args) => execFileSync(process.execPath, [cli, '--home', home, '--no-refresh', ...args], { encoding: 'utf8' });
  const dbs = [];
  const open = dir => {
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, 'store.sqlite'));
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
    dbs.push(db);
    return db;
  };
  function closeStores() {
    for (const db of dbs.splice(0)) db.close();
  }
  t.after(() => {
    closeStores();
    rmSync(h, { recursive: true, force: true });
  });
  function server(instance) {
    const db = open(join(instance, 'server'));
    db.exec(`CREATE TABLE "pi.things.store:pi.things.workspaces"(workspace TEXT, kind TEXT, name TEXT, parent TEXT, private INTEGER);
      CREATE TABLE "pi.sessions.store:pi.sessions.agents"(agentThing TEXT, session TEXT, main TEXT, location TEXT);
      CREATE TABLE "pi.sessions.store:pi.sessions.conversations"(agentThing TEXT, conversation TEXT, location TEXT);`);
    const place = db.prepare('INSERT INTO "pi.things.store:pi.things.workspaces" VALUES(?,?,?,?,?)');
    const project = (id, name, hidden = 0) => place.run(id, 'pi.coding.project', name, '', hidden);
    const session = (sid, name, parent, folder, main = '1') => {
      place.run(sid, 'pi.sessions.session', name, parent, 0);
      db.prepare('INSERT INTO "pi.sessions.store:pi.sessions.agents" VALUES(?,?,?,?)').run('agent-' + sid, sid, main, JSON.stringify({ folder }));
      db.prepare('INSERT INTO "pi.sessions.store:pi.sessions.conversations" VALUES(?,?,?)').run('agent-' + sid, main, JSON.stringify({ folder }));
    };
    return { db, project, session };
  }
  function worker(instance, sid) {
    const db = open(join(instance, 'workers', sid));
    db.exec('CREATE TABLE "pi.harness.durable:entries"(id INTEGER PRIMARY KEY, conversation_id INTEGER, commit_seq INTEGER, record TEXT)');
    const add = db.prepare('INSERT INTO "pi.harness.durable:entries" VALUES(?,?,?,?)');
    return (seq, e, conv = 1) => {
      for (const m of e.model || []) m.timestamp = time + seq * 60000;
      add.run(10000 - seq, conv, seq, JSON.stringify({ ...e, conversationId: conv }));
    };
  }
  const base = pathsOf(roam).base;
  return { h, home, base, run, server, worker, closeStores, clean: () => {
    const result = refresh({ home, only: ['piroam'] });
    const a = result.agents.PiRoam;
    assert.ok(a?.ok && result.index.ok && result.events.ok, JSON.stringify(result));
    assert.deepEqual(a.warnings, []);
    return a;
  } };
}

test('自动发现各实例、多个项目与无项目会话，按会话隔离，排除指定工作目录，复用共用技能', t => {
  const { h, home, base, server, worker, clean, run } = fixture(t);
  assert.equal(enabled(roam), false);
  assert.equal(byId('pi').folder, 'Pi');
  const instance = join(base, 'default');
  const s = server(instance);
  s.project('alpha', '甲项目');
  s.project('beta', '乙项目');
  for (const [id, project, cwd, word] of [['aaaaaaaa', 'alpha', '/work/a', '桃花'], ['bbbbbbbb', 'beta', '/work/b', '梅花'],
    ['cccccccc', '', '/Library/Application Support/Pi/scratch/cccccccc', '无项目'], ['dddddddd', '', null, '无目录'],
    ['eeeeeeee', 'alpha', '/work/skip/sub', '目录排除']]) {
    s.session(id, '同名会话', project, cwd);
    worker(instance, id)(1, input(word));
  }
  worker(join(base, 'office-2'), 'aaaaaaaa')(1, input('另一实例'));
  worker(join(base, '.hidden'), 'xxxxxxxx')(1, input('忽略隐藏目录'));
  assert.equal(enabled(roam), true);
  assert.equal(roam.files(pathsOf(roam)).length, 6);
  saveConfig(home, { excludeCwds: ['/work/skip'], timezone: '+00:00' });
  const a = clean();
  assert.equal(a.records, 5);
  assert.equal(a.archive.files, 5);
  assert.equal(clean().parsed, 0);
  const log = readFileSync(join(home, 'logs/PiRoam/2026-12-25-piroam-log.md'), 'utf8');
  assert.match(log, /# aaaaaaaa · 甲项目 \/ 同名会话/);
  assert.match(log, /# bbbbbbbb · 乙项目 \/ 同名会话/);
  assert.match(log, /# cccccccc · 同名会话/);
  assert.match(log, /无目录/);
  assert.match(log, /# office-2_aaaaaaaa[^]*另一实例/);
  assert.doesNotMatch(log, /目录排除|忽略隐藏目录/);
  assert.match(run('search', '桃花', '--agent', 'Pi Roam'), /PiRoam aaaaaaaa/);
  assert.doesNotMatch(run('outline', 'office-2_aaaaaaaa', '--agent', 'pi-roam'), /桃花/);
  process.env.PI_ROAM_SESSION_ID = 'aaaaaaaa';
  try {
    assert.doesNotMatch(run('search', '桃花', '--agent', 'PiRoam'), /PiRoam aaaaaaaa/);
    assert.match(run('search', '桃花', '--agent', 'PiRoam', '--session', 'aaaaaaaa'), /桃花/);
  } finally { delete process.env.PI_ROAM_SESSION_ID; }
  assert.match(run('search', '无项目', '--agent', 'PiRoam'), /cccccccc/);
  assert.doesNotMatch(run('search', '桃花', '--agent', 'Pi'), /aaaaaaaa/);
  assert.match(readFileSync(layout(home).skill, 'utf8'), /Pi Roam.*--agent PiRoam/);
  mkdirSync(join(h, '.agents/skills'), { recursive: true });
  assert.equal(link(home, 'piroam', loadConfig(home)).changed, true);
  assert.equal(skillStatus(home).agents.find(a => a.id === 'piroam').via, join('~', '.agents', 'skills'));
  assert.equal(link(home, 'piroam').changed, false);
  const workers = join(instance, 'workers');
  assert.equal(probe('piroam', workers).files, 5);
  const custom = customSource({ id: 'other', folder: 'Other', name: 'Other', format: 'piroam', sessions: workers });
  assert.equal(custom.files(custom.locate()).length, 5);
});

test('主对话按提交次序还原，正确区分原话、内部消息、子代理、工具、思考与摘要，归档可回放', t => {
  const { home, base, server, worker, closeStores, clean, run } = fixture(t);
  const instance = join(base, 'default'), sid = '12345678-abcd-4123-89ab-cccccccccccc';
  server(instance).session(sid, '核对原话', '', '/work', '7');
  const add = worker(instance, sid);
  add(1, input('子代理任务'), 1);
  add(2, assistant(text('子代理回复')), 1);
  add(3, { kind: 'pi.system', model: [{ role: 'system', sections: { prompt: '系统提示' } }] }, 7);
  add(5, input('插件自动输入', 'plugin'), 7);
  add(6, { kind: 'pi.harness.input', data: { author: { kind: 'person' }, chat: { messages: 2 }, mentions: [{ blocks: 2 }] },
    model: [{ role: 'user', content: [text('发送者'), text('聊天摘要'), text('保留原话<sender/>'), { type: 'image', data: 'base64' }, text('技能展开'), text('文件展开')] }] }, 7);
  add(7, { kind: 'pi.things.request-status', model: [{ role: 'user', content: '系统回执' }] }, 7);
  add(8, assistant({ type: 'thinking', thinking: '推敲细节' }, { type: 'toolCall', id: 'abc', name: 'run', arguments: { code: '查找古本' } }), 7);
  add(9, { kind: 'pi.tool-result', model: [{ role: 'toolResult', content: [text('具体报错')], isError: true }] }, 7);
  add(10, { kind: 'pi.compaction', model: [{ role: 'user', content: [text('压缩正文')] }] }, 7);
  add(11, assistant(text('核对结果')), 7);
  const a = clean();
  assert.equal(a.records, 2);
  const file = join(home, 'logs/PiRoam/2026-12-25-piroam-log.md');
  const before = readFileSync(file, 'utf8');
  assert.match(before, /保留原话<sender\/>\s+\[图片\][^]*Pi Roam[^]*核对结果/);
  assert.doesNotMatch(before, /发送者|聊天摘要|系统|压缩|技能展开|文件展开|插件自动|子代理|推敲|查找古本|具体报错/);
  assert.equal(locateByMatch(loadConfig(home), null, '保留原话', { agent: 'PiRoam' }).hits[0].session, sid);
  const dir = join(home, 'archive/PiRoam'), entry = Object.values(loadManifest(dir).files)[0];
  const raw = readArchived(dir, entry.name, entry).toString();
  assert.doesNotMatch(raw, /系统提示/);
  assert.match(raw, /子代理回复/);
  assert.match(run('raw', sid, '子代理回复'), /子代理：子代理回复/);
  assert.match(run('raw', sid, '压缩正文'), /压缩摘要/);
  assert.match(run('raw', sid, '推敲细节'), /思考/);
  assert.match(run('search', '具体报错', '--in', 'tools'), /报错/);
  const tool = run('raw', sid, '查找古本').match(/\[(t[0-9a-f]+)\]/);
  assert.ok(tool);
  assert.match(run('get', tool[1]), /工具调用 run[^]*查找古本/);
  add(12, { kind: 'pi.user', model: [{ role: 'user', content: '继续核查' }] }, 7);
  assert.equal(clean().archive.append, 1);
  assert.equal(clean().changed, 0);
  closeStores(); // 模拟退出后移走数据，Windows 不允许重命名仍有 SQLite 句柄的目录。
  renameSync(join(instance, 'workers'), join(instance, 'retired'));
  renameSync(file, file + '.old');
  const restored = clean();
  assert.equal(restored.restored, 1);
  assert.match(readFileSync(file, 'utf8'), /继续核查/);
  assert.match(run('raw', sid, '查找古本'), /工具调用/);
});

test('仅改 server 的标题和 Private 也能更新，手动标签独立，关闭归档时仍能查原始记录', t => {
  const { home, base, server, worker, clean, run } = fixture(t);
  const instance = join(base, 'default'), s = server(instance);
  s.project('proj', '旧名称', 1);
  s.session('aaaaaaaa', '会话标题', 'proj', '/work');
  s.session('bbbbbbbb', '公开标题', '', '/work');
  const add = worker(instance, 'aaaaaaaa');
  add(1, input('隐私测试词'));
  add(2, assistant({ type: 'toolCall', id: 'a', name: 'read', arguments: { path: '原库关键词' } }));
  worker(instance, 'bbbbbbbb')(1, input('公开测试词'));
  saveConfig(home, { archive: false, privateSessions: ['Pi:aaaaaaaa'] });
  clean();
  assert.deepEqual(sourcePrivate(home), ['PiRoam:aaaaaaaa']);
  assert.deepEqual(loadConfig(home).privateSessions, ['Pi:aaaaaaaa']);
  assert.match(run('private', 'list'), /PiRoam:aaaaaaaa（来源标记）/);
  assert.doesNotMatch(run('timeline', '--all', '--since', '2026-12-24'), /会话标题|旧名称|隐私测试词/);
  assert.match(run('timeline', '--all', '--since', '2026-12-24', '--include-private'), /旧名称/);
  assert.match(run('search', '隐私测试词'), /private|隐私会话/);
  s.db.exec(`UPDATE "pi.things.store:pi.things.workspaces" SET private=0, name='新名称' WHERE workspace='proj'`);
  assert.equal(clean().parsed, 1);
  assert.deepEqual(sourcePrivate(home), []);
  assert.deepEqual(loadConfig(home).privateSessions, ['Pi:aaaaaaaa']);
  assert.match(run('timeline', '--all', '--since', '2026-12-24'), /新名称/);
  assert.match(run('raw', 'aaaaaaaa', '原库关键词'), /工具调用/);
});
