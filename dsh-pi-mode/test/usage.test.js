import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import vm from 'node:vm'
import { apply as applySettings, currentSettings } from '../settings.js'
import { createReporter, rejectRequest, settingsRoute } from '../usage.js'
import { chinaDay, usageUrl, weekStart } from '../usage-format.js'
import worker, { maintain } from '../usage-worker/index.js'

const SETTINGS_KEY = Symbol.for('dsh-pi-mode.settings')

function loadClientModule() {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let loaded
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(registration) { loaded = registration },
      },
    },
    fetch: () => Promise.reject(new Error('unexpected global fetch')),
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(loaded?.id, 'dsh-pi-mode')
  const React = { createElement() { return null } }
  return loaded.factory(name => {
    if (name === 'react') return React
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Switch() {}, Button() {} }
    throw new Error('Unexpected require: ' + name)
  })
}

function mockReq(method, body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  return {
    method,
    headers,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function mockRes() {
  let status, headers, body = ''
  return {
    writeHead(code, hdrs) { status = code; headers = hdrs },
    end(text = '') { body += text },
    get status() { return status },
    get headers() { return headers },
    json() { return JSON.parse(body) },
  }
}

test('统计只发送约定字段，合并多个模式，关闭时取消待发', async () => {
  let time = Date.parse('2026-11-29T15:59:00Z'), enabled = false
  const requests = []
  const reporter = createReporter({
    enabled: () => enabled,
    code: day => weekStart(day), now: () => time,
    post(url, options) {
      assert.equal(url, usageUrl)
      const body = JSON.parse(options.body)
      requests.push({ body, signal: options.signal })
      return new Promise(resolve => { requests.at(-1).resolve = resolve })
    },
  })
  reporter.record('pi')
  await setImmediate()
  assert.equal(requests.length, 0)
  enabled = true
  reporter.record('pi')
  await setImmediate()
  assert.deepEqual(Object.keys(requests[0].body).sort(), ['codeMode', 'day', 'modes', 'version', 'weekCode'])
  assert.deepEqual(requests[0].body.modes, ['pi'])
  reporter.record('pi', true)
  reporter.record('pi-im')
  requests[0].resolve({ ok: true })
  await setImmediate()
  assert.deepEqual(requests[1].body.modes, ['pi', 'pi-im'])
  assert.equal(requests[1].body.codeMode, true)
  enabled = false
  reporter.clear()
  assert.equal(requests[1].signal.aborted, true)
  requests[1].resolve({ ok: true })
  time += 60_000
  enabled = true
  reporter.record('pi-im', true)
  await setImmediate()
  assert.deepEqual(requests[2].body.modes, ['pi-im'])
  assert.equal(requests[2].body.codeMode, true)
  assert.equal(requests[2].body.weekCode, '2026-11-30')
  requests[2].resolve({ ok: true })
  await setImmediate()
  reporter.record('pi-im', true)
  await setImmediate()
  assert.equal(requests.length, 3)
})

test('接收端拒收额外字段，允许 Pi/Pi-IM 与旧版 Pi+ 上报 Code Mode，重复与升级按安装去重，过期明细归档', async () => {
  const sql = new DatabaseSync(':memory:')
  try {
    sql.exec(readFileSync(new URL('../usage-worker/schema.sql', import.meta.url), 'utf8'))
    const DB = {
      prepare(query) {
        const statement = sql.prepare(query)
        return { bind: (...args) => ({ run: () => statement.run(...args) }) }
      },
      async batch(statements) { for (const statement of statements) statement.run() },
    }
    const day = chinaDay(Date.now())
    const payload = { day, version: '1.0.0', weekCode: 'a'.repeat(32), modes: ['pi'], codeMode: false }
    const accept = data => worker.fetch(new Request(usageUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }), { DB })
    assert.equal((await accept({ ...payload, session: 'must not be stored' })).status, 400)
    assert.equal((await accept({ ...payload, modes: [], codeMode: true })).status, 400)
    assert.equal((await accept({ ...payload, modes: ['unknown'], codeMode: false })).status, 400)
    assert.equal((await accept({ ...payload, weekCode: 'a'.repeat(400) })).status, 400)
    assert.equal((await accept(payload)).status, 204)
    assert.equal((await accept({ ...payload, modes: ['pi'], codeMode: true })).status, 204)
    assert.equal((await accept({ ...payload, modes: ['pi-im'], codeMode: true })).status, 204)
    // 兼容 0.6.x 及更早客户端上报的 pi-plus
    assert.equal((await accept({ ...payload, version: '0.6.3', modes: ['pi-plus'], codeMode: true })).status, 204)
    const stats = () => sql.prepare("SELECT active, pi, pi_plus, pi_im, code_mode FROM usage_stats WHERE period = 'week' AND version = ''").get()
    const expected = { active: 1, pi: 1, pi_plus: 1, pi_im: 1, code_mode: 1 }
    assert.deepEqual({ ...stats() }, expected)
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM usage_day').get().n, 2)
    await maintain(DB, chinaDay(Date.now() + 15 * 86_400_000))
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM usage_day').get().n, 0)
    assert.deepEqual({ ...stats() }, expected)
  } finally { sql.close() }
})

test('设置接口兼容 0.2.2 与 0.2.3 认证，支持 Code Mode 开关并保留高级子字段，不暴露静默提醒开关且串行化写入', async () => {
  const req = mockReq('GET')
  assert.equal(rejectRequest(undefined, req, { principal: { kind: 'owner' } }), undefined)
  assert.equal(rejectRequest(undefined, req, { principal: { kind: 'guest' } }), 403)
  assert.equal(rejectRequest({ admit: () => ({ peer: { principal: { kind: 'owner' } } }) }, req), undefined)
  assert.equal(rejectRequest({ admit: () => ({ rejection: 401 }) }, req), 401)
  assert.equal(rejectRequest({ admit: () => ({ peer: { principal: { kind: 'guest' } } }) }, req), 403)
  assert.equal(rejectRequest({ requestRejection: () => 403 }, req), 403)
  assert.equal(rejectRequest({ requestRejection: () => undefined }, req), undefined)
  assert.equal(rejectRequest({}, req), 503)

  const previous = globalThis[SETTINGS_KEY]
  let currentConfig = { deny: [], imDeny: [], progressReminder: true }
  let activeEntry = { options: { id: 'pi-mode-settings', name: 'dsh-pi-mode/settings.js' } }
  let disposer = () => {}
  let editCalls = 0
  let releaseFirstEdit

  const editor = {
    entries: () => [activeEntry],
    async edit(entry, updater) {
      assert.equal(entry, activeEntry, '并发写入须在上一轮重载后重新取最新 entry')
      editCalls++
      const next = updater({ ...currentConfig })
      if (editCalls === 1) await new Promise(resolve => { releaseFirstEdit = resolve })
      currentConfig = next
      // 模拟 configEditor 重载插件条目并替换 entry 引用。
      disposer()
      activeEntry = { options: { id: 'pi-mode-settings', name: 'dsh-pi-mode/settings.js' } }
      mount(currentConfig)
    },
  }

  function mount(config) {
    applySettings({
      get: name => name === 'configEditor' ? editor : undefined,
      effect: fn => { disposer = fn() },
      emit() {},
    }, config)
  }

  try {
    mount(currentConfig)
    assert.equal(currentSettings().usageNoticeSeen, false)
    let globalOff = false
    const handler = settingsRoute({ get: () => undefined }, () => globalOff)
    const owner = { principal: { kind: 'owner' } }
    const patchHeaders = { 'content-type': 'application/json; charset=utf-8', 'x-dsh-pi-settings': '1' }

    const initial = mockRes()
    await handler(mockReq('GET'), initial, owner)
    assert.equal(initial.status, 200)
    assert.deepEqual(initial.json(), { codeMode: true, codeModeMode: 'on', shareUsage: true, showNotice: true, usageNotice: true, editable: true, globalOff: false })
    assert.equal('progressReminder' in initial.json(), false)

    // 不再通过插件页接口修改 progressReminder，也不允许把 usageNoticeSeen 重置为 false 或传入非法 codeMode。
    for (const invalidBody of [
      { tool: { name: '__proto__', policy: 'always' } },
      { tool: { mode: 'all', name: 'any', policy: 'deny' } },
      { tool: { mode: 'pi', name: 'codemode', policy: 'deny' } },
      { tool: { mode: 'pi-im', name: 'schedule_list', policy: 'allow' } },
      { progressReminder: false },
      { usageNoticeSeen: false },
      { codeMode: 'only' },
      { shareUsage: true, codeMode: false },
      { shareUsage: true, extra: 1 },
    ]) {
      const res = mockRes()
      await handler(mockReq('PATCH', invalidBody, patchHeaders), res, owner)
      assert.equal(res.status, 400)
    }

    // 两个并发 PATCH（如自动标记已看 + 用户点关闭统计）应串行完成，不因旧 entry 报 409。
    const ackRes = mockRes()
    const offRes = mockRes()
    const first = handler(mockReq('PATCH', { usageNoticeSeen: true }, patchHeaders), ackRes, owner)
    const second = handler(mockReq('PATCH', { shareUsage: false }, patchHeaders), offRes, owner)
    await setImmediate()
    releaseFirstEdit()
    await Promise.all([first, second])
    assert.equal(ackRes.status, 200)
    assert.equal(offRes.status, 200)
    assert.deepEqual(offRes.json(), { codeMode: true, codeModeMode: 'on', shareUsage: false, showNotice: false, usageNotice: false, editable: true, globalOff: false })
    assert.equal(currentConfig.shareUsage, false)
    assert.equal(currentConfig.usageNoticeSeen, true)
    assert.equal(currentConfig.noticeVersion, 2)

    const a = mockRes(), b = mockRes()
    await Promise.all([
      handler(mockReq('PATCH', { tool: { name: 'schedule_list', policy: 'always' } }, patchHeaders), a, owner),
      handler(mockReq('PATCH', { tool: { name: 'schedule_list', imDeny: true } }, patchHeaders), b, owner),
    ])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    assert.deepEqual(currentConfig.toolPolicy, { schedule_list: 'always' })
    assert.deepEqual(currentConfig.imDeny, ['schedule_list'])
    assert.deepEqual(currentConfig.deny, [])
    assert.equal(currentConfig.shareUsage, false)

    // 已经标记看过后，重复的确认（旧客户端的 usageNoticeSeen 或新的 noticeSeen）不再重复写盘。
    const callsBefore = editCalls
    for (const body of [{ usageNoticeSeen: true }, { noticeSeen: true }]) {
      const dupRes = mockRes()
      await handler(mockReq('PATCH', body, patchHeaders), dupRes, owner)
      assert.equal(dupRes.status, 200)
    }
    assert.equal(editCalls, callsBefore)

    // 1.x 里看过统计提示的用户：2.0 提示仍弹一次，但不再重复统计说明；确认后不再弹。
    disposer()
    currentConfig = { deny: [], imDeny: [], shareUsage: true, usageNoticeSeen: true }
    mount(currentConfig)
    const upgraded = mockRes()
    await handler(mockReq('GET'), upgraded, owner)
    assert.deepEqual([upgraded.json().showNotice, upgraded.json().usageNotice], [true, false])
    const seenRes = mockRes()
    await handler(mockReq('PATCH', { noticeSeen: true }, patchHeaders), seenRes, owner)
    assert.deepEqual([seenRes.json().showNotice, currentConfig.noticeVersion, currentConfig.shareUsage], [false, 2, true])

    // 切换 Code Mode 开关时保留 codemode 里的 deferredMcp 与 models 子字段。
    disposer()
    currentConfig = {
      deny: ['foo'],
      imDeny: ['bar'],
      progressReminder: true,
      codemode: { mode: 'only', deferredMcp: ['*'], models: [{ provider: 'openrouter', apiKeyEnv: 'OPENROUTER_API_KEY' }] },
    }
    mount(currentConfig)
    const onlyGet = mockRes()
    await handler(mockReq('GET'), onlyGet, owner)
    assert.equal(onlyGet.json().codeMode, true)
    assert.equal(onlyGet.json().codeModeMode, 'only')

    const cmOff = mockRes()
    await handler(mockReq('PATCH', { codeMode: false }, patchHeaders), cmOff, owner)
    assert.equal(cmOff.status, 200)
    assert.equal(cmOff.json().codeMode, false)
    assert.equal(cmOff.json().codeModeMode, 'off')
    assert.deepEqual(currentConfig.codemode, {
      mode: 'off',
      deferredMcp: ['*'],
      models: [{ provider: 'openrouter', apiKeyEnv: 'OPENROUTER_API_KEY' }],
    })
    assert.equal(currentConfig.usageNoticeSeen, undefined, '切换 Code Mode 不应改写统计提示状态')

    const cmOn = mockRes()
    await handler(mockReq('PATCH', { codeMode: true }, patchHeaders), cmOn, owner)
    assert.equal(cmOn.status, 200)
    assert.equal(cmOn.json().codeMode, true)
    assert.equal(cmOn.json().codeModeMode, 'on')
    assert.deepEqual(currentConfig.codemode.deferredMcp, ['*'])

    // 显式写 shareUsage: false（例如从 0.5.5 升级而来）也视为已看过提示。
    disposer()
    mount({ deny: [], imDeny: [], progressReminder: true, shareUsage: false })
    assert.equal(currentSettings().usageNoticeSeen, true)

    // DSH_TELEMETRY_DISABLED 生效时动态反映到接口，不影响 Code Mode 开关。
    globalOff = true
    const offByEnv = mockRes()
    await handler(mockReq('GET'), offByEnv, owner)
    // 2.0 提示与统计无关：关闭统计的用户也会看到一次，只是不带统计说明。
    assert.deepEqual(offByEnv.json(), { codeMode: true, codeModeMode: 'on', shareUsage: false, showNotice: true, usageNotice: false, editable: true, globalOff: true })
  } finally {
    disposer()
    if (previous === undefined) delete globalThis[SETTINGS_KEY]
    else globalThis[SETTINGS_KEY] = previous
  }
})

test('客户端文案明确插件归属与隐私边界，Code Mode 与统计开关各自乐观更新互不抖动，提示框仅出现一次', async () => {
  const client = loadClientModule()
  assert.equal(client.text.zh.codeMode, 'Code Mode')
  assert.match(client.text.zh.codeModeDesc, /Pi 模式.*Pi-IM/)
  assert.match(client.text.zh.share, /Pi 模式插件/)
  assert.match(client.text.zh.noticeTip, /插件 → DSH-Pi → 工具管理/)
  assert.match(client.text.en.noticeTip, /Plugins → DSH-Pi → Tools/)
  assert.match(client.text.zh.defaultOn, /DSH-Pi/)
  assert.match(client.text.zh.details, /不收集.*隐私/)
  assert.doesNotMatch(client.text.zh.details, /Pi\+/)
  assert.match(client.text.en.share, /Pi Mode plugin/)
  assert.match(client.text.en.details, /No conversations.*personal data/)
  assert.doesNotMatch(client.text.en.details, /Pi\+/)
  assert.equal('reminder' in client.text.zh, false)
  assert.equal('reminderHelp' in client.text.zh, false)

  // 1) 悬浮提示只弹出一次：后台落盘 usageNoticeSeen 后卡片仍停留，点知道了即时关闭且不再重弹。
  const calls = []
  let serverState = { codeMode: true, codeModeMode: 'on', shareUsage: true, showNotice: true, usageNotice: true, editable: true, globalOff: false }
  const ctrl = client.createController({
    async fetchImpl(url, options = {}) {
      assert.equal(url, '/dsh-pi-mode/settings')
      const body = options.body ? JSON.parse(options.body) : undefined
      calls.push({ method: options.method ?? 'GET', body })
      if (body?.noticeSeen) serverState = { ...serverState, showNotice: false, usageNotice: false }
      if (typeof body?.shareUsage === 'boolean') serverState = { ...serverState, shareUsage: body.shareUsage, showNotice: false }
      if (typeof body?.codeMode === 'boolean') serverState = { ...serverState, codeMode: body.codeMode, codeModeMode: body.codeMode ? 'on' : 'off' }
      return { ok: true, json: async () => ({ ...serverState }) }
    },
  })
  await ctrl.load()
  assert.equal(ctrl.openNoticeOnce(), true)
  assert.equal(ctrl.getSnapshot().noticeOpen, true)
  assert.equal(ctrl.openNoticeOnce(), false, '同一会话内不得重复打开')
  ctrl.ackNoticeInBackground()
  await setImmediate()
  assert.equal(ctrl.getSnapshot().data.showNotice, false)
  assert.equal(ctrl.getSnapshot().noticeOpen, true, '后台落盘后卡片仍应留在屏幕上供用户决定')
  assert.equal(ctrl.getSnapshot().noticeUsage, true, '后台落盘后统计说明不得从卡片上消失')
  const countBeforeDismiss = calls.length
  assert.equal(await ctrl.dismissNotice(), true)
  assert.equal(ctrl.getSnapshot().noticeOpen, false)
  assert.equal(calls.length, countBeforeDismiss, '已落盘后点知道了无需再次发请求')
  assert.equal(ctrl.openNoticeOnce(), false)

  // 2) 连续快速点击统计开关及并发切换 Code Mode：立即乐观切换、互不牵连抖动、合并中间态、失败时回滚。
  const pending = []
  let shouldFail = false
  const ctrl2 = client.createController({
    fetchImpl(_url, options = {}) {
      const body = options.body ? JSON.parse(options.body) : undefined
      return new Promise(resolve => pending.push({ method: options.method ?? 'GET', body, resolve }))
    },
  })
  const loadPromise = ctrl2.load()
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: true, showNotice: false, editable: true, globalOff: false }) })
  await loadPromise

  ctrl2.toggleShareUsage(false)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, false)
  ctrl2.toggleShareUsage(true)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, true)
  assert.equal(pending.length, 1, '前一次写入未完成时串行排队，不并发冲突')
  assert.deepEqual(pending[0].body, { shareUsage: false })
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: false, showNotice: false, editable: true, globalOff: false }) })
  await setImmediate()
  // 中间回包不会把乐观值抖回 false，随即发出最终意图 true。
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, true)
  assert.equal(pending.length, 1)
  assert.deepEqual(pending[0].body, { shareUsage: true })
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: true, showNotice: false, editable: true, globalOff: false }) })
  await setImmediate()
  assert.equal(ctrl2.getSnapshot().data.shareUsage, true)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, null)

  // 同时操作两个开关：Code Mode 乐观关闭期间再点统计关闭，两项互不覆盖并依次落盘。
  ctrl2.toggleCodeMode(false)
  ctrl2.toggleShareUsage(false)
  assert.equal(ctrl2.getSnapshot().optimisticCodeMode, false)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, false)
  assert.equal(pending.length, 1)
  assert.deepEqual(pending[0].body, { codeMode: false })
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: false, codeModeMode: 'off', shareUsage: true, showNotice: false, editable: true, globalOff: false }) })
  await setImmediate()
  assert.equal(ctrl2.getSnapshot().optimisticCodeMode, null)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, false, '统计开关乐观态不应被 Code Mode 回包抖回')
  assert.equal(pending.length, 1)
  assert.deepEqual(pending[0].body, { shareUsage: false })
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: false, codeModeMode: 'off', shareUsage: false, showNotice: false, editable: true, globalOff: false }) })
  await setImmediate()
  assert.equal(ctrl2.getSnapshot().data.codeMode, false)
  assert.equal(ctrl2.getSnapshot().data.shareUsage, false)
  assert.equal(ctrl2.getSnapshot().optimisticShareUsage, null)

  // Code Mode 快速 ON -> OFF -> ON 最终值与首包一致时跳过冗余写入。
  ctrl2.toggleCodeMode(true)
  ctrl2.toggleCodeMode(false)
  ctrl2.toggleCodeMode(true)
  pending.shift().resolve({ ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: false, showNotice: false, editable: true, globalOff: false }) })
  await setImmediate()
  assert.equal(pending.length, 0)
  assert.equal(ctrl2.getSnapshot().data.codeMode, true)
  assert.equal(ctrl2.getSnapshot().optimisticCodeMode, null)

  // 写入失败时回滚到服务端真实值并提示错误。
  shouldFail = true
  ctrl2.toggleCodeMode(false)
  assert.equal(ctrl2.getSnapshot().optimisticCodeMode, false)
  pending.shift().resolve({ ok: !shouldFail, json: async () => ({}) })
  await setImmediate()
  assert.equal(ctrl2.getSnapshot().optimisticCodeMode, null)
  assert.equal(ctrl2.getSnapshot().data.codeMode, true)
  assert.equal(ctrl2.getSnapshot().settingsError, 'save')

  // 3) 提示框点「关闭统计」失败时保持可见并报错，重试成功后关闭。
  let failTurnOff = true
  const ctrl3 = client.createController({
    async fetchImpl(_url, options = {}) {
      if (!options.body) return { ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: true, showNotice: true, editable: true, globalOff: false }) }
      if (failTurnOff) return { ok: false, json: async () => ({ error: 'save_failed' }) }
      return { ok: true, json: async () => ({ codeMode: true, codeModeMode: 'on', shareUsage: false, showNotice: false, editable: true, globalOff: false }) }
    },
  })
  await ctrl3.load()
  assert.equal(ctrl3.openNoticeOnce(), true)
  assert.equal(await ctrl3.turnOffFromNotice(), false)
  assert.equal(ctrl3.getSnapshot().noticeOpen, true)
  assert.equal(ctrl3.getSnapshot().noticeError, true)
  failTurnOff = false
  assert.equal(await ctrl3.turnOffFromNotice(), true)
  assert.equal(ctrl3.getSnapshot().noticeOpen, false)
  assert.equal(ctrl3.getSnapshot().data.shareUsage, false)
})

test('横向来源依次为官方、实验性和插件。按用途合并任务，同源的不同插件工具保持独立', () => {
  const { sourcesFor, toolGroups, commonValue } = loadClientModule()
  const rows = ['schedule_list', 'schedule_view', 'schedule_create', 'schedule_edit', 'todo_write',
    'subagent', 'subagent_fork', 'list_agents', 'team_task_get', 'team_task_create', 'workflow']
    .map(name => ({ name, group: 'official', policy: 'auto', deny: false, imDeny: false }))
  const all = sourcesFor([...rows, { group: 'zz', name: 'query' }, { group: 'abc', name: 'add' },
    { group: 'abc', name: 'remove' }, { group: 'experimental', name: 'enter_worktree' }])
  assert.deepEqual(Array.from(all, x => x[0]), ['official', 'experimental', 'abc', 'zz'])
  const groups = toolGroups('official', all[0][1])
  assert.deepEqual(Array.from(groups, g => g.members.length), [4, 1, 3, 2, 1])
  assert.equal(toolGroups('abc', all[2][1]).length, 2)
  const schedule = groups[0].members
  assert.equal(commonValue(schedule, 'policy'), 'auto')
  rows[0].deny = true
  rows[1].policy = 'manual'
  assert.equal(commonValue(schedule, 'deny'), 'mixed')
  assert.equal(commonValue(schedule, 'imDeny'), false)
  assert.equal(commonValue(schedule, 'policy'), 'mixed')
  assert.deepEqual(Array.from(sourcesFor([]), x => x[0]), ['official'])
})

test('连续操作同组和单项，界面立即显示后一次选择并依次保存，失败只撤回对应一项', async () => {
  const { createController, pendingRows } = loadClientModule()
  const rows = ['schedule_list', 'schedule_edit'].map(name => ({ name, policy: 'auto', deny: false, imDeny: false }))
  const waiting = []
  const controller = createController({ fetchImpl: async (_url, options) => {
    if (options.body) return new Promise(resolve => waiting.push({ resolve, body: JSON.parse(options.body) }))
    return { ok: true, json: async () => ({ editable: true, tools: rows }) }
  } })
  await controller.load()
  const view = () => {
    const state = controller.getSnapshot()
    return pendingRows(state.data.tools, state.pendingTools)
  }
  const both = { names: rows.map(r => r.name), deny: true }
  const save = controller.setPolicy({ change: both })
  controller.setPolicy({ change: { name: 'schedule_list', deny: false } })
  controller.setPolicy({ change: { name: 'schedule_edit', imDeny: true } })
  assert.deepEqual(waiting[0].body.tool, both)
  assert.deepEqual(view().map(r => r.deny), [false, true])
  assert.equal(view()[1].imDeny, true)
  const set = rows.map(r => ({ ...r, deny: true }))
  waiting.shift().resolve({ ok: true, json: async () => ({ editable: true, tools: set }) })
  await setImmediate()
  assert.equal(view()[0].deny, false)
  waiting.shift().resolve({ ok: false })
  await setImmediate()
  assert.equal(view()[0].deny, true)
  assert.equal(view()[1].imDeny, true)
  waiting.shift().resolve({ ok: true, json: async () => ({ editable: true, tools: [set[0], { ...set[1], imDeny: true }] }) })
  await save
  assert.equal(controller.getSnapshot().pendingTools.length, 0)
  assert.equal(controller.getSnapshot().toolError, true)
})

test('订阅插件的工具先经它自己的 RPC 打开，成功后才保存 Pi 的渠道设置', async () => {
  const { createController } = loadClientModule()
  const calls = []
  const stored = { codex: { displayName: 'GPT', tools: { image_generate: false, web_search: false } } }
  let reject = false
  const rpc = { async call(channel, method, payload) {
    calls.push([method, payload.provider])
    assert.equal(channel, '/api')
    if (reject || !stored[payload.provider]) return { ok: false, error: { message: 'not configured' } }
    if (method.endsWith('.providerSettings')) return { ok: true, value: { settings: structuredClone(stored[payload.provider]) } }
    stored[payload.provider] = payload.settings
    return { ok: true, value: { ok: true } }
  } }
  const patches = []
  const controller = createController({ rpc, fetchImpl: async (_url, options) => {
    if (options.body) patches.push(JSON.parse(options.body).tool)
    return { ok: true, json: async () => ({ editable: true, tools: [] }) }
  } })
  await controller.load()
  const fix = { kind: 'subscriptions', tool: 'image_generate', providers: ['codex', 'grok'] }
  const change = { name: 'image_generate', deny: false, imDeny: true, source: true }
  await controller.setPolicy({ change, subscriptions: [fix] })
  assert.deepEqual(JSON.parse(JSON.stringify(stored.codex)), { displayName: 'GPT', tools: { image_generate: true, web_search: false } })
  assert.deepEqual(calls.map(c => c.join(':')), ['subscriptions-auth.providerSettings:codex',
    'subscriptions-auth.setProviderSettings:codex', 'subscriptions-auth.providerSettings:grok'])
  assert.deepEqual(patches, [change])
  assert.equal(controller.getSnapshot().toolError, false)
  reject = true
  await controller.setPolicy({ change, subscriptions: [fix] })
  assert.equal(patches.length, 1)
  assert.equal(controller.getSnapshot().toolError, 'source')
  // 关掉最后一个渠道：先关订阅插件里的开关，成功后再清 Pi 的名单
  reject = false
  const off = { name: 'image_generate', deny: false, imDeny: false, source: false }
  await controller.setPolicy({ change: off, subscriptions: [fix] })
  assert.equal(stored.codex.tools.image_generate, false)
  assert.deepEqual(patches.at(-1), off)
  assert.equal(controller.getSnapshot().toolError, false)
})

test('关闭方向：另一侧已关时连同插件开关一起关，另一侧仍开时只关本侧', () => {
  const { disableChanges } = loadClientModule()
  const plain = value => JSON.parse(JSON.stringify(value))
  const fix = { kind: 'subscriptions', tool: 'image_generate', providers: ['codex', 'grok'] }
  const lastOpen = { name: 'image_generate', fix, deny: false, imDeny: true }
  const bothOpen = { name: 'ImageGen', fix: { kind: 'config' }, deny: false, imDeny: false }
  const official = { name: 'schedule_list', deny: false, imDeny: true }
  assert.deepEqual(plain(disableChanges([lastOpen, bothOpen, official], 'deny')), [
    { change: { names: ['ImageGen', 'schedule_list'], deny: true } },
    { change: { name: 'image_generate', deny: false, imDeny: false, source: false }, subscriptions: [fix] },
  ])
  assert.deepEqual(plain(disableChanges([{ ...bothOpen, imDeny: true }], 'deny')),
    [{ change: { name: 'ImageGen', deny: false, imDeny: false, source: false }, subscriptions: [] }])
})

test('工具与设置都使用官方组件，开关同步来源插件，两个渠道都关时只置灰加载方式', () => {
  const { controlState, enableChanges, translatedName, text } = loadClientModule()
  const plain = value => JSON.parse(JSON.stringify(value))
  const on = { name: 'schedule_list', policy: 'auto', deny: false, imDeny: true }
  const off = { name: 'schedule_edit', policy: 'always', deny: true, imDeny: true }
  const sourceOff = { name: 'ImageGen', policy: 'manual', blocked: 'source', fix: { kind: 'config' }, deny: false, imDeny: false }
  const pluginOff = { name: 'archive_read', policy: 'auto', blocked: 'source', deny: false, imDeny: false }
  const state = controlState([on, off, sourceOff, pluginOff])
  assert.equal(state.policy, 'auto')
  assert.deepEqual(state.available, [on, off, sourceOff])
  assert.deepEqual(state.active, [on])
  // 两个渠道都关（含来源插件里关掉的）仍可直接打开，只是加载方式没有作用对象
  assert.deepEqual(plain([controlState([off]).reason, controlState([off]).active, controlState([off]).policy]), [null, [], 'always'])
  assert.deepEqual([controlState([sourceOff]).reason, controlState([sourceOff]).active.length], [null, 0])
  assert.equal(controlState([pluginOff]).reason, 'pluginOff')
  assert.equal(controlState([{ name: 'x_search', blocked: 'unreadable' }]).reason, 'unreadable')
  // 打开 Pi：来源开着的只解除 Pi 禁用；来源关着的连同插件开关一起打开，并保持 IM 仍为关
  const subscription = { name: 'x_search', blocked: 'source', fix: { kind: 'subscriptions', tool: 'x_search', providers: ['grok'] }, deny: false, imDeny: false }
  assert.deepEqual(plain(enableChanges([off, sourceOff, subscription], 'deny')), [
    { change: { name: 'schedule_edit', deny: false } },
    { change: { names: ['ImageGen', 'x_search'], deny: false, imDeny: true, source: true }, subscriptions: [subscription.fix] },
  ])
  assert.deepEqual(plain(enableChanges([sourceOff], 'imDeny')), [{ change: { name: 'ImageGen', imDeny: false, deny: true, source: true }, subscriptions: [] }])
  for (const key of ['source', 'bothOff', 'session', 'inactive']) assert(!Object.hasOwn(text.zh, key), key)
  assert.equal(text.zh.auto, '自主加载')
  assert.match(text.zh.explain, /延迟加载/)
  assert.match(text.zh.explain, /不影响 DSH 其他模式/)
  assert.equal(translatedName({ name: 'dsh_subscriptions_x_search' }), '搜索 X')
  assert.equal(translatedName({ name: 'mcp__books__search_papers' }), '搜索论文')
  assert.equal(translatedName({ name: 'vendor_name', description: '读取条目。说明' }), '读取条目')
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.equal((source.match(/h\(Switch,/g) ?? []).length, 3)
  assert(!source.includes('yxpi-toggle'))
})
