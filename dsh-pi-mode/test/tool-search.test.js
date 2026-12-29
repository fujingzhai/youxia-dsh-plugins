import assert from 'node:assert/strict'
import test from 'node:test'
import { enableTool, setTool, sourceCatalog, sourceFilter, watchSources } from '../tool-sources.js'
import { createGate } from '../tool-search.js'
import { defaultPolicy, editPolicy, setSources, inventory, policyMap, policyOf, validChange, registerReader } from '../tool-policy.js'

const user = (text, kind = 'user') => ({ source: { kind }, content: [{ type: 'text', text }] })
const stepFor = agent => ({ agent, declarations: [{ name: 'tool_search' }] })
const definitions = (...names) => names.map(name => ({ name, description: 'not part of the directory' }))

test('目录只给名称，禁止模糊命中、混合越权、同名替换及跨 Agent 复用', () => {
  const [one, two, delegated, blocked, core] = definitions('schedule_list', 'tool_extra', 'subagent', 'blocked', 'read')
  const all = [one, two, delegated, blocked, core], agent = {}, other = {}
  const gate = createGate(() => ({ deny: ['blocked'] }))
  const toolStep = stepFor(agent)
  const query = (names, pool = all, scope = agent) => gate.load(names, { agent: scope, toolStep }, () => pool)
  assert.equal(gate.visible(agent, core), true)
  const prompt = gate.directory(toolStep, all)
  assert.match(prompt, /schedule_list, tool_extra/)
  assert.doesNotMatch(prompt, /blocked|subagent|read|not part/)
  for (const request of ['schedule', '工具', 'schedule_list,subagent', 'blocked', 'read', '*', '']) assert.throws(() => query(request))
  assert.equal(gate.visible(agent, one), false)
  assert.throws(() => query(one.name, [{ ...one }]))
  assert.throws(() => query(one.name, []))
  assert.throws(() => query(one.name, all, other))
  query('select:schedule_list,tool_extra')
  for (const d of [one, two]) {
    assert(gate.visible(agent, d))
    assert(!gate.visible(other, d))
    assert(!gate.visible(agent, { ...d }))
  }
  assert.equal(gate.directory(stepFor(agent), all), '')
  gate.reset()
  assert(!gate.visible(agent, one))
})

test('仅用户要求时由模型理解自然语言，加载器核对当轮原句，下一轮不继承', () => {
  const defs = definitions('subagent', 'workflow', 'mcp__book__read', 'schedule_create')
  const config = { deny: ['workflow'], policy: { mcp__book__read: 'manual' } }
  const gate = createGate(() => config)
  const agent = {}
  const first = stepFor(agent)
  gate.claim({ agent, turn: 1, message: user('请再做一次。找个子代理交叉验证结果。') })
  const directory = gate.directory(first, defs)
  assert.match(directory, /可按需加载：schedule_create/)
  assert.match(directory, /仅当用户本轮明确要求.*mcp__book__read, subagent/)
  assert.doesNotMatch(directory, /workflow|找个子代理交叉验证结果/)
  const load = (query, request, toolStep = first) => gate.load(query, { agent, toolStep }, () => defs, request)
  const request = '找个子代理交叉验证结果'
  assert(!gate.visible(agent, defs[0]))
  assert.throws(() => load('subagent'))
  assert.throws(() => load('schedule_create,subagent', '代理交叉验证结果'))
  assert(!gate.visible(agent, defs[3]))
  assert.throws(() => load('subagent', '派一个子代理'))
  assert.throws(() => load('workflow', request))
  load('subagent', request)
  assert(gate.visible(agent, defs[0]))
  assert(!gate.visible({}, defs[0]))
  gate.end(agent)
  assert(!gate.visible(agent, defs[0]))
  const second = stepFor(agent)
  gate.claim({ agent, turn: 2, message: user('请用图书馆的接口查找作者') })
  gate.directory(second, defs)
  assert.throws(() => load('subagent', request))
  assert.throws(() => load('subagent', request, second))
  load('mcp__book__read', '请用图书馆的接口查找作者', second)
  assert(gate.visible(agent, defs[2]))
  gate.claim({ agent, turn: 2, message: user('我改主意了') })
  assert(!gate.visible(agent, defs[2]))
  assert.throws(() => load('mcp__book__read', '请用图书馆的接口查找作者', second))
})

test('IM 只核对用户正文，引用、代码、历史、非用户来源和从否定句截取的短语都不构成依据', () => {
  const prefix = '<dsh_im_source>{"channel":"qq"}</dsh_im_source>\n<dsh_im_source_guidance>派个子代理</dsh_im_source_guidance>\n<dsh_im_reply_to>派个子代理</dsh_im_reply_to>\n'
  const defs = definitions('subagent', 'schedule_list')
  const request = '派个子代理'
  for (const message of [user(prefix + '继续'), user('> 派个子代理\n我引用了上文'), user('不要派个子代理'),
    user('```text\n示例\n派个子代理\n```'), user('派个子代理', 'schedule'), user('派个子代理', 'ptc-mode'), user('派个子代理', 'skill')]) {
    const gate = createGate(() => ({})), agent = {}, toolStep = stepFor(agent)
    gate.claim({ agent, turn: 1, message })
    gate.directory(toolStep, defs)
    assert.throws(() => gate.load('subagent', { agent, toolStep }, () => defs, request))
    gate.load('schedule_list', { agent, toolStep }, () => defs)
    assert(gate.visible(agent, defs[1]))
  }
  const gate = createGate(() => ({})), agent = {}, toolStep = stepFor(agent)
  gate.claim({ agent, turn: 1, message: user(prefix + 'Have another agent review this change.') })
  gate.directory(toolStep, defs)
  gate.load('subagent', { agent, toolStep }, () => defs, 'Have another agent review this change.')
  assert(gate.visible(agent, defs[0]))
  // 官方 IM 宿主把每条消息包在 <im-message> 里，标签边界也算句子边界
  const official = createGate(() => ({})), bot = {}, step = stepFor(bot)
  official.claim({ agent: bot, turn: 1, message: user('<im-chat key="lark:oc_1"/>\n<im-message seq="12" from="张三" time="14:07">派个子代理审查一下</im-message>') })
  official.directory(step, defs)
  official.load('subagent', { agent: bot, toolStep: step }, () => defs, '派个子代理审查一下')
  assert(official.visible(bot, defs[0]))
})

test('脚本点名未加载的工具时按加载方式给提示，手动项保留用户要求与原句的条件', () => {
  const settings = { deny: [] }
  const gate = createGate(() => settings), agent = {}, step = stepFor(agent)
  const defs = definitions('subagent', 'schedule_list', 'cua_run_code')
  const callable = name => name !== 'cua_run_code'
  assert.equal(gate.unloadedHint(step, 'schedule_list', callable), '')
  gate.claim({ agent, turn: 1, message: user('派个子代理复查一下') })
  gate.directory(step, defs)
  assert.match(gate.unloadedHint(step, 'ScheduleList', callable), /^schedule_list is not loaded\. Call tool_search outside the script/)
  assert.match(gate.unloadedHint(step, 'cua_run_code', callable), /call it directly, not in a script/)
  const manual = gate.unloadedHint(step, 'subagent', callable)
  assert.match(manual, /Only if the user explicitly asked for it in this turn[\s\S]*full sentence in request[\s\S]*Otherwise proceed without it/)
  assert.equal(gate.unloadedHint(step, 'read', callable), '')
  gate.load('schedule_list', { agent, toolStep: step }, () => defs)
  assert.match(gate.unloadedHint(step, 'schedule_list', callable), /just loaded/)
  settings.deny = ['cua_run_code']
  assert.equal(gate.unloadedHint(step, 'cua_run_code', callable), '')
})

test('插件页按来源列出扩展，核心工具不出现在清单，设置接口不接受核心工具修改', () => {
  const ctx = { get(key) {
    if (key === 'configEditor') return { entries: () => ['@xmanrui/dsh-im', 'dsh-plugin-subscriptions', 'dsh-archive'].map(name => ({ options: { name } })) }
    if (key === 'tools') return { getAll: () => definitions('read', 'web_search', 'skill', 'document_render', 'codemode', 'tool_search',
      'schedule_list', 'subagent', 'session_event_search', 'enter_worktree', 'image_generate', 'dsh_im_return_file', 'dsh_im_group_history', 'dsh_archive_read', 'unknown') }
  } }
  const list = inventory(ctx, { deny: ['read'], imDeny: [], toolPolicy: { skill: 'auto' } })
  assert.deepEqual(Object.fromEntries(list.map(x => [x.name, x.group])), {
    schedule_list: 'official', subagent: 'official', session_event_search: 'experimental', enter_worktree: 'experimental',
    image_generate: 'dsh-plugin-subscriptions', dsh_im_group_history: '@xmanrui/dsh-im', dsh_archive_read: 'dsh-archive', unknown: 'other',
  })
  // IM 回传是 Pi-IM 的交付工具，与 present 一样常驻，不进工具管理；Pi 模式由预设自身禁用
  assert.equal(policyOf('dsh_im_return_file', { deny: ['dsh_im_return_file'] }), 'deny')
  const im = createGate(() => ({ deny: [] })), pi = createGate(() => ({ deny: ['dsh_im_return_file'] }))
  assert(im.visible({}, { name: 'dsh_im_return_file' }))
  assert(!pi.visible({}, { name: 'dsh_im_return_file' }))
  for (const name of ['read', 'skill', 'web_search', 'document_render', 'tool_search', 'codemode', 'dsh_im_return_file']) {
    assert(!validChange({ name, deny: true }))
    assert.equal(policyOf(name, { policy: { [name]: 'manual' } }), 'always')
  }
})

test('IM 渠道工具：回复与交付在 Pi-IM 常驻、不入清单，其余标为仅 Pi-IM，Pi 模式一律拒绝', () => {
  const ctx = { get(key) {
    if (key === 'tools') return { getAll: () => definitions('im_send', 'im_reply', 'im_send_file', 'im_read', 'im_history', 'dsh_im_return_file', 'dsh_im_group_file', 'schedule_list') }
  } }
  const rows = inventory(ctx, { deny: [], imDeny: [], toolPolicy: {} })
  assert.deepEqual(rows.map(r => [r.name, Boolean(r.imOnly)]),
    [['schedule_list', false], ['dsh_im_group_file', true], ['im_history', true], ['im_read', true]])
  for (const name of ['im_send', 'im_reply', 'im_send_file', 'dsh_im_return_file']) {
    assert.equal(policyOf(name, { channel: 'im' }), 'always', name)
    assert.equal(policyOf(name, { channel: 'desktop' }), 'deny', name)
  }
  for (const name of ['im_read', 'dsh_im_group_file']) {
    assert.equal(policyOf(name, { channel: 'im' }), 'auto')
    assert.equal(policyOf(name, { channel: 'desktop', policy: { [name]: 'always' } }), 'deny')
  }
  assert.equal(policyOf('schedule_list', { channel: 'desktop' }), 'auto')
})

test('加载方式共用，两份禁用名单独立更新，不改动加载方式或其他设置', () => {
  const base = { deny: ['x'], imDeny: ['foo'], codemode: { mode: 'only' }, toolPolicy: { subagent: 'auto' } }
  const edit = (settings, patch) => editPolicy(settings, { name: 'foo', ...patch })
  const next = edit(base, { policy: 'always' })
  assert.deepEqual(next, { ...base, toolPolicy: { subagent: 'auto', foo: 'always' } })
  assert.equal(policyOf('foo', { policy: next.toolPolicy, deny: next.deny }), 'always')
  assert.equal(policyOf('foo', { policy: next.toolPolicy, deny: next.imDeny }), 'deny')
  const both = edit(next, { deny: true })
  const pi = edit(both, { imDeny: false })
  assert.deepEqual(pi, { ...next, deny: ['x', 'foo'], imDeny: [] })
  assert.deepEqual(edit(pi, { deny: true }), pi)
  assert.deepEqual(edit(both, { policy: 'auto' }), { ...base, deny: ['x', 'foo'] })
  assert(!validChange({ name: 'foo', policy: 'deny' }))
  assert(!validChange({ name: 'foo', policy: 'always', imDeny: false }))
  assert(!validChange({ name: 'foo', imDeny: 'no' }))
  assert.deepEqual(policyMap({ abc: 'invalid', constructor: 'auto', foo: 'manual' }), { foo: 'manual' })
  assert.equal(defaultPolicy('cua_run_code'), 'auto')
  assert.equal(defaultPolicy('schedule_create'), 'auto')
  assert.equal(defaultPolicy('list_agents'), 'manual')
  for (const name of ['tool_search', 'pi_plus_model', '__proto__', 'constructor', 'a,b', '', 'ab\ncd']) {
    assert(!validChange({ name, policy: 'auto' }))
  }
})

test('实时清单区分全局、已卸载、MCP 和电脑操作，卸载后不列旧名字但保留个人设置', () => {
  const global = definitions('fixture', 'mcp__books__list')
  const provider = { providerName: 'dsh-cua' }
  const ctx = { get(key) { return { tools: { getAll: () => global }, computerUse: provider }[key] } }
  const collect = () => inventory(ctx, { deny: [], imDeny: ['fixture'], toolPolicy: {} })
  const before = collect()
  assert.equal(before.find(r => r.name === 'fixture').policy, 'auto')
  assert.equal(before.find(r => r.name === 'cua_run_code').group, 'official')
  assert.equal(before.find(r => r.name.startsWith('mcp__')).group, 'MCP · books')
  provider.providerName = undefined
  global.shift()
  assert(!collect().some(r => r.name === 'cua_run_code'))
  assert(!collect().some(r => r.name === 'fixture'))
  global.unshift(...definitions('fixture'))
  assert.deepEqual(collect().filter(r => r.name === 'fixture').map(r => [r.policy, r.deny, r.imDeny]), [['auto', false, true]])
})

test('宿主按需 MCP 加载器的二级目录也只列名称，并排除禁用和手动项', async () => {
  const { mcpDirectory } = await import('../tool-policy.js')
  const { makeCatalog, discovery } = await import('../codemode-catalog.js')
  const text = '### On-demand tools from MCP server docs\n\nLoad when needed\n\n- find: find documents\n- edit: edit documents\n- drop: delete documents'
  const name = 'mcp__docs__load_tools'
  const settings = { mode: 'on', deny: ['mcp__docs__drop'], policy: { mcp__docs__edit: 'manual' } }
  const directory = mcpDirectory(name, text, settings)
  assert.match(directory, /find$/)
  assert.doesNotMatch(directory, /documents|drop|edit/)
  const catalog = makeCatalog([{ name, description: 'loader', parameters: {}, output: { schema: { type: 'string' } },
    guidance: { text: () => text } }], d => d, settings)
  const loading = discovery(catalog).find(t => t.name === 'describeNamespace').execute('docs').loading
  assert.equal(loading, directory)
})

test('合并两个预设及当前会话的工具，去除重复项，已禁用的工具仍可管理', () => {
  const ctx = { get() {}, effect: fn => fn() }
  const read = names => (_agents, add) => { for (const def of definitions(...names)) add(def) }
  const a = registerReader(ctx, read(['pi_extra', 'both']))
  const b = registerReader(ctx, read(['im_extra', 'both']))
  try {
    const rows = inventory(ctx, { deny: ['pi_extra'], imDeny: ['both'], toolPolicy: { im_extra: 'manual' } })
    assert.deepEqual(rows.map(r => [r.name, r.policy, r.deny, r.imDeny, r.blocked]), [
      ['both', 'auto', false, true, undefined], ['im_extra', 'manual', false, false, undefined], ['pi_extra', 'auto', true, false, undefined],
    ])
  } finally { a(); b() }
})

test('整组设置只写一个字段，保留其他策略，允许单独开启查询，非法批次整体拒绝', () => {
  const names = ['schedule_list', 'schedule_view', 'schedule_create', 'schedule_edit']
  const base = { toolPolicy: { schedule_edit: 'manual', subagent: 'always' }, deny: ['x'], imDeny: ['y'] }
  const pinned = editPolicy(base, { names, policy: 'always' })
  for (const name of names) assert.equal(pinned.toolPolicy[name], 'always')
  const blocked = editPolicy(pinned, { names, deny: true })
  const listOnly = editPolicy(blocked, { name: 'schedule_list', deny: false })
  assert.deepEqual(listOnly.deny, ['x', ...names.slice(1)])
  assert.deepEqual(listOnly.imDeny, ['y'])
  assert.deepEqual(editPolicy(listOnly, { names, policy: 'auto' }).toolPolicy, { subagent: 'always' })
  const defs = definitions(...names)
  const gate = createGate(() => ({ policy: listOnly.toolPolicy, deny: listOnly.deny }))
  assert.deepEqual(defs.filter(d => gate.visible({}, d)).map(d => d.name), ['schedule_list'])
  for (const invalid of [[], 'foo', [null], [...names, 'read'], [...names, '__proto__']]) {
    assert.throws(() => editPolicy(base, { names: invalid, deny: true }))
  }
  assert.deepEqual(base.deny, ['x'])
})

function sourceContext(entries, defs = []) {
  const services = {
    configEditor: { entries: () => entries.map(options => ({ options })) },
    tools: { getAll: () => defs },
    agents: { list: () => [] },
  }
  return { get: name => services[name], on() {} }
}

test('订阅工具取当前来源偏好，图片生成取 Codex 与 Grok 的并集，支持插件别名', () => {
  const config = {}
  const ctx = sourceContext([{ name: 'dsh-plugin-subscriptions', config }])
  const flags = { codex: { image_generate: false }, grok: { image_generate: false, video_generate: false, x_search: false } }
  const get = name => sourceCatalog(ctx, () => flags).inspect({ name })
  for (const name of ['image_generate', 'video_generate', 'x_search', 'dsh_subscriptions_x_search']) {
    assert.equal(get(name).blocked, 'source')
    assert.equal(get(name).group, 'dsh-plugin-subscriptions')
  }
  flags.grok.x_search = true
  assert(!get('x_search').blocked)
  flags.codex.image_generate = true
  assert(!get('image_generate').blocked)
  config.providers = ['grok']
  assert.equal(get('image_generate').blocked, 'source')
  flags.grok.image_generate = true
  assert(!get('dsh_subscriptions_image_generate').blocked)
  assert.equal(sourceCatalog(ctx, () => null).inspect({ name: 'x_search' }).blocked, 'unreadable')
  assert.equal(sourceCatalog(sourceContext([]), () => flags).inspect({ name: 'video_generate' }).blocked, undefined)
})

test('同名工具冲突时只对订阅插件持有的别名应用来源开关', () => {
  const [other, alias] = definitions('x_search', 'dsh_subscriptions_x_search')
  const ctx = sourceContext([{ name: 'dsh-plugin-subscriptions' }], [other, alias])
  watchSources(ctx)
  const rules = sourceCatalog(ctx, () => ({ grok: { x_search: false } }))
  assert(!rules.inspect(other).blocked)
  assert.equal(rules.inspect(alias).blocked, 'source')
})

test('第三方工具使用原插件的配置及注册变化，来源重新开启时保留个人设置', async () => {
  const config = { tools: { unique_tool: false, another_tool: { enabled: true } },
    disabledTools: ['archive_write'], archiveReadEnabled: false }
  const qoder = { imageSearchEnabled: false, imageGenEnabled: false }
  const defs = definitions('unique_tool', 'another_tool', 'archive_write', 'archive_read', 'fresh_feature')
  const ctx = sourceContext([{ name: 'archive', config }, { name: 'dsh-subscription-qoder', config: qoder }], defs)
  const settings = { deny: ['unique_tool'], toolPolicy: { unique_tool: 'always' } }
  const row = name => inventory(ctx, settings).find(item => item.name === name)
  const allowed = sourceFilter(ctx)
  for (const name of ['unique_tool', 'archive_write', 'archive_read', 'ImageSearch', 'ImageGen']) {
    assert.equal(row(name).blocked, 'source', name)
    assert(!allowed({ name }))
  }
  assert(!row('another_tool').blocked)
  assert.equal(row('fresh_feature').policy, 'auto')
  assert(!row('fresh_feature').deny && !row('fresh_feature').imDeny)
  assert.equal(defaultPolicy('team_task_custom_extension'), 'auto')
  config.tools.unique_tool = true
  config.tools.another_tool.enabled = false
  await Promise.resolve()
  assert(allowed(defs[0]))
  assert(!allowed(defs[1]))
  assert(!row('unique_tool').blocked)
  assert.equal(row('unique_tool').policy, 'always')
  assert(row('unique_tool').deny && !row('unique_tool').imDeny)
  qoder.imageGenEnabled = true
  assert(!row('ImageGen'))
  defs.push({ name: 'ImageGen' })
  assert(!row('ImageGen').blocked)
  assert(!JSON.stringify(inventory(ctx, settings)).includes('archiveReadEnabled'))
})

test('会话里暂未提供的工具（如未开团队模式）照常可设置，不按在线会话推测为不可用', () => {
  const ctx = sourceContext([], definitions('team_task_list', 'only_im'))
  ctx.effect = fn => fn()
  const unregister = registerReader(ctx, (_agents, add) => definitions('only_im', 'agent_level').forEach(add))
  try {
    const rows = inventory(ctx, { deny: [], imDeny: [] })
    assert.deepEqual(rows.map(r => [r.name, r.blocked]), [['agent_level', undefined], ['only_im', undefined], ['team_task_list', undefined]])
  } finally { unregister() }
})

test('来源插件开关双向同步：改写原插件读取的同一个键，插件整体停用时不代为启用', async () => {
  const config = { tools: { a: false, b: { enabled: false }, c: { disabled: true } }, disabledTools: ['d'], enabledTools: ['x', 'd2'] }
  for (const name of ['a', 'b', 'c', 'd2', 'eEnabled']) assert(!enableTool({}, name).tools)
  assert.deepEqual(enableTool(config, 'a').tools.a, true)
  assert.deepEqual(enableTool(config, 'b').tools.b, { enabled: true })
  assert.deepEqual(enableTool(config, 'c').tools.c, { disabled: false })
  const d = enableTool(config, 'd')
  assert.deepEqual([d.disabledTools, d.enabledTools], [[], ['x', 'd2', 'd']])
  assert.deepEqual(enableTool(config, 'e').enabledTools, ['x', 'd2', 'e'])
  assert.equal(enableTool({ eEnabled: false }, 'e').eEnabled, true)
  assert.equal(enableTool({ imageGenEnabled: false }, 'ImageGen').imageGenEnabled, true)
  assert.equal(config.tools.a, false)

  const qoder = { imageSearchEnabled: false, imageGenEnabled: false, model: 'keep' }
  const rows = [{ options: { name: 'dsh-subscription-qoder', config: qoder } }, { options: { name: 'archive', disabled: true, config: { tools: { archive_read: false } } } }]
  const edits = []
  const ctx = { get: key => ({
    configEditor: { entries: () => rows, edit: async (row, fn) => { edits.push(row.options.name); row.options.config = fn(row.options.config) } },
    tools: { getAll: () => [] }, agents: { list: () => [] },
  })[key] }
  const list = inventory(ctx, { deny: [], imDeny: [] })
  assert.deepEqual(list.map(r => [r.name, r.blocked, r.fix?.kind]), [['ImageGen', 'source', 'config'], ['ImageSearch', 'source', 'config']])
  assert(validChange({ name: 'ImageGen', deny: false, imDeny: true, source: true }))
  for (const bad of [{ name: 'ImageGen', deny: true, source: true }, { name: 'ImageGen', source: true }, { name: 'ImageGen', policy: 'auto', source: true },
    { name: 'ImageGen', deny: false, extra: 1 }]) assert(!validChange(bad))
  await setSources(ctx, ['ImageGen', 'archive_read'], true)
  assert.deepEqual(edits, ['dsh-subscription-qoder'])
  assert.deepEqual(rows[0].options.config, { imageSearchEnabled: false, imageGenEnabled: true, model: 'keep' })
  assert.deepEqual(rows[1].options.config.tools, { archive_read: false })
  assert.deepEqual(editPolicy({ deny: ['y'] }, { name: 'ImageGen', deny: false, imDeny: true, source: true }), { deny: ['y'], imDeny: ['ImageGen'] })

  // 关掉最后一个渠道：插件开关一并关闭，两份名单清掉该工具，之后只看插件自己的开关
  assert(validChange({ name: 'ImageGen', deny: false, imDeny: false, source: false }))
  for (const bad of [{ name: 'ImageGen', deny: true, imDeny: false, source: false }, { name: 'ImageGen', deny: false, source: false }]) assert(!validChange(bad))
  assert.deepEqual(editPolicy({ deny: ['ImageGen', 'y'], imDeny: ['ImageGen'] }, { name: 'ImageGen', deny: false, imDeny: false, source: false }),
    { deny: ['y'], imDeny: [] })
  await setSources(ctx, ['ImageGen', 'ImageSearch'], false)
  assert.deepEqual(rows[0].options.config, { imageSearchEnabled: false, imageGenEnabled: false, model: 'keep' })
  assert.equal(edits.length, 2)
  // Qoder 默认不写这两个键：按其默认开启处理，关闭时写入它自己读取的键
  rows[0].options.config = { model: 'keep' }
  assert.deepEqual(inventory(ctx, { deny: [], imDeny: [] }).map(r => r.name), [])
  await setSources({ get: key => key === 'tools' ? { getAll: () => [{ name: 'ImageGen' }] } : ctx.get(key) }, ['ImageGen'], false)
  assert.deepEqual(rows[0].options.config, { model: 'keep', imageGenEnabled: false })
  for (const [config, name, on, expected] of [
    [{ tools: { a: true } }, 'a', false, { tools: { a: false } }],
    [{ tools: { b: { enabled: true, x: 1 } } }, 'b', false, { tools: { b: { enabled: false, x: 1 } } }],
    [{ tools: { c: { disabled: false } } }, 'c', false, { tools: { c: { disabled: true } } }],
    [{ enabledTools: ['d', 'x'] }, 'd', false, { enabledTools: ['x'] }],
    [{ disabledTools: ['x'] }, 'e', false, { disabledTools: ['x', 'e'] }],
    [{ fEnabled: true }, 'f', false, { fEnabled: false }],
    [{}, 'g', false, {}],
  ]) assert.deepEqual(setTool(config, name, on), expected, name)
})

test('按预设挂载时忽略旧的 agentPreset 名称，保留明确要求原生工具的 false', () => {
  let agentPreset = 'pi'
  const services = {
    tools: { getAll: () => [] },
    computerUse: { providerName: 'dsh-cua' },
    configEditor: { entries: () => ['cua-macos', 'cua-windows'].map(id => ({ options: { id, config: { agentPreset } } })) },
  }
  const names = () => inventory({ get: key => services[key] }, { deny: [], imDeny: [], toolPolicy: {} })
    .map(r => r.name).filter(n => n.startsWith('cua')).sort()
  assert.deepEqual(names(), ['cua', 'cua_run_code'])
  services.cuaTools = { mount() {} }
  assert.deepEqual(names(), ['cua_run_code'])
  agentPreset = false
  assert.deepEqual(names(), ['cua'])
  services.computerUse.providerName = undefined
  assert.deepEqual(names(), [])
})
