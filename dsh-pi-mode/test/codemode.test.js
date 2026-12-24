import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { apply as applyChannel } from '../index.js'
import { apply, bareToolHint, codemodeDescription, codemodeRules, missingToolHints } from '../codemode.js'
import { discovery, hintedDescription, isScriptOnly, makeCatalog, mcpNamespace } from '../codemode-catalog.js'
import { modelTool } from '../codemode-models.js'
import { apply as applySettings, codemodeSettings } from '../settings.js'
import * as fileTools from '../files.js'

test('DSH-Pi 插件列表显示名和导出的本地化文件', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.equal(manifest.name, 'dsh-pi-mode')
  for (const language of ['zh', 'en']) {
    const file = manifest.exports['./locale/*.json'].replace('*', language)
    assert.equal(JSON.parse(readFileSync(new URL('../' + file, import.meta.url))).meta.title, 'DSH-Pi')
  }
})

test('Code Mode 说明只示范 tools.<name> 调用，宿主全局都带 await', () => {
  for (const shell of ['bash', 'pwsh']) {
    const text = codemodeDescription(shell, ' Keep small JSON across calls with store(key,value) and load(key).')
    assert.match(text, /await tools\.<name>\(/)
    assert.match(text, /ALL_TOOLS is \[\{name,description\}\]/)
    for (const name of ['read', shell, 'plugin_manager', 'write', 'edit', 'apply_patch', 'web_search', 'web_fetch']) {
      assert.doesNotMatch(text, new RegExp('(?<![.\\w])' + name + '\\('), name + ' must be shown as tools.' + name)
    }
    for (const fn of ['api', 'searchTools', 'describeTool', 'describeNamespace']) {
      assert.match(text, new RegExp('await ' + fn + '\\('))
    }
    assert.match(text, /Prefer direct file edits when available/)
    assert.doesNotMatch(text, /models\./)
    assert(text.length < 900)
  }
})

test('deferredMcp 支持通配符 "*"，隐藏全部 MCP 工具同时保留本地核心工具和加载器', () => {
  assert.deepEqual(codemodeSettings({ deferredMcp: ['*'] }).deferredMcp, ['*'])
  assert.deepEqual(codemodeSettings({ deferredMcp: '*' }).deferredMcp, ['*'])
  assert.deepEqual(codemodeSettings({ deferredMcp: ['*', 'docs', 'bad name!', '*'] }).deferredMcp, ['*', 'docs'])

  const allMcp = codemodeSettings({ deferredMcp: ['*'] })
  assert.equal(isScriptOnly('mcp__docs__find', allMcp), true)
  assert.equal(isScriptOnly('mcp__github__search', allMcp), true)
  assert.equal(isScriptOnly('mcp__docs__load_tools', allMcp), false)
  for (const local of ['read', 'write', 'edit', 'apply_patch', 'bash', 'web_search', 'codemode', 'present']) {
    assert.equal(isScriptOnly(local, allMcp), false, local + ' 不应被 deferredMcp 收纳')
  }
  assert.equal(mcpNamespace('mcp__my__srv__find', ['*', 'my__srv']), 'mcp__my__srv')
  assert.equal(mcpNamespace('mcp__docs__find', ['*']), 'mcp__docs')

  const single = codemodeSettings({ deferredMcp: ['docs'] })
  assert.equal(isScriptOnly('mcp__docs__find', single), true)
  assert.equal(isScriptOnly('mcp__other__find', single), false)
})

test('直调文件编辑工具不追加 Codemode result 诱导后缀，脚本目录内保留防整文件返回提示', () => {
  for (const name of ['read', 'bash', 'pwsh', 'plugin_manager']) {
    assert.match(hintedDescription({ name, description: 'desc' }), /\nCodemode result: /)
  }
  for (const name of ['write', 'edit', 'apply_patch']) {
    assert.equal(hintedDescription({ name, description: 'desc' }), 'desc')
    assert.match(hintedDescription({ name, description: 'desc' }, { includeFileEdits: true }),
      /\nCodemode result: .*avoid returning raw result/)
  }
})

test('联网与 MCP 直调声明只展示简短的实际返回结构，跳过文本及过长说明', () => {
  const schema = { type: 'object', properties: { sources: { type: 'array' }, truncated: { type: 'boolean' } }, required: ['sources'] }
  const describe = (name, schema) => hintedDescription({ name, description: 'desc', output: { schema } })
  assert.match(describe('web_search', schema), /sources, truncated\?/)
  assert.equal(describe('web_fetch', { type: 'string' }), 'desc')
  const envelope = { type: 'object', additionalProperties: false,
    properties: { content: { type: 'array' }, structuredContent: schema }, required: ['content', 'structuredContent'] }
  assert.match(describe('mcp__docs__get', envelope), /sources, truncated\?/)
  assert.equal(describe('mcp__docs__get', { ...envelope, required: ['content'] }), 'desc')
  assert.equal(describe('mcp__docs__get', { ...schema, properties: { ['s'.repeat(200)]: {} } }), 'desc')
  assert.equal(describe('cua_run_code', schema), 'desc')
})

test('原名与脚本别名冲突时，api、旧接口和 only 目录指向同一工具', () => {
  const defs = ['lookup-book', 'lookup_book'].map(name => ({ name, description: name,
    parameters: { type: 'object' }, output: { schema: { type: 'string' } } }))
  const config = codemodeSettings({ mode: 'only' })
  const globals = Object.fromEntries(discovery(makeCatalog(defs, d => d, config)).map(d => [d.name, d.execute]))
  assert.match(globals.api(['lookup-book']), /tools\.lookup_book_2\(/)
  assert.match(globals.api(['lookup_book']), /tools\.lookup_book\(/)
  assert.equal(globals.describeTool(['lookup-book']).name, 'lookup_book_2')
  assert.match(codemodeRules(config, defs), /lookup_book, lookup_book_2/)
})

test('Code Mode 提示词划清原生改文件边界，支持 off 关闭与 deferredMcp 提示', () => {
  const normal = codemodeRules(codemodeSettings())
  assert.match(normal, /手写代码／正文修改直接调用原生工具，不在脚本里拼大段内容改文件/)
  assert.doesNotMatch(normal, /已收纳的 MCP 工具/)

  const withMcp = codemodeRules(codemodeSettings({ deferredMcp: ['*'] }))
  assert.match(withMcp, /手写代码／正文修改直接调用原生工具/)
  assert.match(withMcp, /已收纳的 MCP 工具在脚本目录中查找和调用/)

  const only = codemodeRules(codemodeSettings({ mode: 'only', deferredMcp: ['*'] }))
  assert.match(only, /除独立声明的工具外，用脚本的工具目录查找和调用/)
  assert.doesNotMatch(only, /不在脚本里拼大段内容改文件/)

  const off = codemodeSettings({ mode: 'off', deferredMcp: ['*'] })
  assert.equal(off.mode, 'off')
  assert.equal(codemodeRules(off), '')
  assert.equal(isScriptOnly('read', off), false)
  assert.equal(isScriptOnly('mcp__docs__find', off), false)
  assert.equal(isScriptOnly(modelTool, off), false)
})

test('裸用目录里的工具名时，报错提示改用 tools.<name>', () => {
  const catalog = new Map([['read', {}]])
  assert.match(bareToolHint('ReferenceError: read is not defined\n    at <anonymous> (codemode.js:1:9)', catalog), /await tools\.read\(/)
  assert.equal(bareToolHint('ReferenceError: other is not defined', catalog), '')
  assert.equal(bareToolHint(undefined, catalog), '')
  assert.equal(bareToolHint('ReferenceError: read is not defined', undefined), '')
})

test('脚本里点名未加载的工具时补上加载方法，报错与 allSettled 收集的输出都能识别，且不重复', () => {
  const missing = name => ({ schedule_list: 'load schedule_list', 'mcp__docs.find': 'load find' })[name] ?? ''
  assert.equal(missingToolHints('TypeError: tools.schedule_list does not exist. Available: read.', missing), 'load schedule_list')
  assert.equal(missingToolHints('["tools.schedule_list does not exist. Did","tools.schedule_list does not exist. Did","tools.mcp__docs.find does not exist."]', missing),
    'load schedule_list\nload find')
  for (const text of ['tools.other does not exist.', 'mytools.schedule_list does not exist.', 'schedule_list does not exist.', '', undefined]) {
    assert.equal(missingToolHints(text, missing), '')
  }
})

test('api 查到未加载的工具时只说明怎么加载，不推荐名字相近的工具，其余查询照常', () => {
  const defs = ['read', 'job_list'].map(name => ({ name, description: name, parameters: { type: 'object' }, output: { schema: { type: 'string' } } }))
  const asked = []
  const api = discovery(makeCatalog(defs, d => d, codemodeSettings()), name => {
    asked.push(name)
    return name === 'schedule_list' ? 'load schedule_list' : ''
  }).find(d => d.name === 'api').execute
  assert.equal(api(['schedule_list']), '// load schedule_list')
  assert.equal(api([{ query: 'schedule_list' }, 'schedule_list']), '// load schedule_list')
  const mixed = api(['schedule_list', 'read'])
  assert.match(mixed, /load schedule_list[\s\S]*tools\.read\(/)
  assert.doesNotMatch(mixed, /job_list/)
  assert.match(api(['Job_List']), /tools\.job_list\(/)
  assert(!asked.includes('read') && !asked.includes('Job_List'))
  assert.equal(typeof api([]), 'string')
})

test('Pi 与 Pi-IM Code Mode 在真实 DSH 步骤中执行、开关与渠道隔离', { skip: process.env.DSH_PI_CODEMODE_TEST !== '1', timeout: 30_000 }, async t => {
  const { Context } = await import('@deepseek-ai/cordis')
  const { renderPrompt } = await import('@deepseek-ai/dsh-system-prompt')
  const { defineTool } = await import('@deepseek-ai/dsh-tools')
  const { ToolStep, AgentToolRegistry } = await import('@deepseek-ai/dsh-tools/pipeline')
  const modern = typeof ToolStep?.capture === 'function'
  const sessions = typeof (await import('@deepseek-ai/dsh-session')).appendPluginRecord === 'function'
    ? ['dsh-session'] : ['dsh-session-store', 'dsh-session-data-persisted']
  const root = new Context()
  const directory = fileURLToPath(new URL('../', import.meta.url))
  let handle
  try {
    for (const [name, config] of [
      ['dsh-system-prompt'], ...sessions.map(name => [name]), ['dsh-session-projection'], ['dsh-agent'], ['dsh-llm'],
      ['dsh-tools'], [modern ? 'dsh-tool-registry-native' : 'dsh-tool-executor-native'], ['dsh-agent-loop'], ['dsh-fs-local', { cwd: directory }],
      ['dsh-working-directory', { defaultDirectory: directory }],
    ]) {
      const module = await import('@deepseek-ai/' + name)
      await root.plugin(module.default ?? module, config ?? {})
    }
    await root.plugin(fileTools)
    handle = await root.agents.create({ sessionId: 'pi-plus-test', agentOptions: { provider: 'test', model: 'test' } })
    const agent = handle.agent, host = agent.ctx
    await apply(host)
    let id = 0
    async function admission(target, signal) {
      return modern ? { toolStep: ToolStep.capture(target.ctx.tools, target) }
        : { toolSet: await target.ctx.tools.resolve({ agent: target, modelSelection: target.options, signal }) }
    }
    async function invoke(name, args, signal = new AbortController().signal, target = agent, pinned) {
      const tools = target.ctx.tools, selection = pinned ?? await admission(target, signal)
      try {
        const batch = await tools.execute({ calls: [{ id: 'outer-' + ++id, type: 'tool-call',
          name, arguments: JSON.stringify(args) }], agent: target, ...selection, signal })
        return batch.results[0].result
      } finally { selection.toolSet?.dispose() }
    }
    const run = (code, signal, target) => invoke('codemode', { code }, signal, target)
    async function assemble(target) {
      const selected = await admission(target, new AbortController().signal)
      try {
        const assembly = await target.ctx.systemPrompt.assemble({ scope: target, agent: target, ...selected })
        return { prompt: renderPrompt(assembly), names: assembly.tools.map(t => t.name), rules: assembly.variables.codemode_rules }
      } finally { selected.toolSet?.dispose() }
    }
    const output = { schema: { type: 'string' }, render: (_args, v) => [{ type: 'text', text: v }] }
    await t.test('两次原生 read 只回传所需字段，子调用保留父子事件', async () => {
      const result = await run(`const docs = await Promise.all(["package.json","locale/zh.json"].map(file_path => tools.read({file_path})))
        return docs.map(d => JSON.parse(d.lines.map(l => l.text).join("\\n"))).map(d => d.version || d.meta.title)`)
      const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
      assert.deepEqual(JSON.parse(result.value.output), [version, 'DSH-Pi'])
      const events = agent.session.snapshotEvents().filter(e => e.type.startsWith('tool/ptc-dispatch'))
      assert.deepEqual(events.map(e => e.data.name), ['read','read','read','read'])
      assert.equal(new Set(events.map(e => e.data.subCallId)).size, 2)
      assert(events.every(e => e.data.rootCallId === 'outer-1' && e.data.parentCallId === 'outer-1'))
    })
    if (modern) await t.test('Tool Search 在 on、off、only 下按步加载，电脑指引随声明出现，脚本无法提前调用', async () => {
      for (const mode of ['on', 'only', 'off']) {
        const handle = await root.agents.create({ sessionId: 'pi-loader-' + mode, agentOptions: agent.options,
          setup: async ctx => {
            await apply(ctx, { mode, toolSearch: true })
            ctx.systemPrompt.section({ name: 'pi-complete', order: 1, complete: true,
              text: 'Pi\n{{tool_search_rules}}{{codemode_rules}}{{tool_guidance}}{{computer_use_rules}}' })
          } })
        const target = handle.agent
        try {
          const ctx = target.ctx
          ctx.systemPrompt.section({ name: 'computer-use:dsh-cua', order: 3, text: 'platform instructions' })
          for (const name of ['cua_run_code', 'subagent', 'schedule_list']) {
            ctx.tools.register(defineTool({ name, description: name, parameters: {}, output, execute: async () => name }))
          }
          const toolStep = ToolStep.capture(ctx.tools, target)
          const first = await ctx.systemPrompt.assemble({ scope: target, agent: target, toolStep })
          const before = renderPrompt(first)
          assert.match(before, /cua_run_code/)
          assert.match(before, /schedule_list/)
          assert.doesNotMatch(before, /platform instructions|subagent/)
          assert(!first.tools.some(d => ['cua_run_code', 'subagent', 'schedule_list'].includes(d.name)))
          const call = (name, args) => invoke(name, args, undefined, target, { toolStep })
          if (mode !== 'off') {
            const text = async code => { const r = await call('codemode', { code }); return r.isError ? r.error.message : r.value.output }
            const load = /schedule_list is not loaded\. Call tool_search outside the script with query "schedule_list", then use it from the next step/
            assert.match(await text('return await tools.schedule_list({})'), load)
            assert.match(await text('const r = await Promise.allSettled([1].map(async () => tools.Schedule_List({}))); return r[0].reason.message'), load)
            const looked = await text('return await api("schedule_list")')
            assert.match(looked, load)
            assert.doesNotMatch(looked, /best matches/)
            assert.match(await text('return await tools.cua_run_code({})'), /cua_run_code"?, then call it directly, not in a script/)
            // 本轮用户没有提出要求，不得借报错提示去加载子代理
            assert.doesNotMatch(await text('return await tools.subagent({})'), /tool_search/)
          }
          assert((await call('tool_search', { query: 'subagent' })).isError)
          assert.match((await call('tool_search', { query: 'cua_run_code,schedule_list' })).value, /schedule_list/)
          assert((await call('schedule_list', {})).isError)
          const code = 'return ALL_TOOLS.filter(t=>["schedule_list","subagent","cua_run_code","tool_search"].includes(t.name)).map(t=>t.name)'
          if (mode !== 'off') {
            assert.equal((await call('codemode', { code })).value.output, '[]')
            assert.match((await call('codemode', { code: 'return await tools.schedule_list({})' })).error.message, /schedule_list was just loaded: use it from the next step/)
          }
          const after = await assemble(target)
          assert.match(after.prompt, /platform instructions/)
          assert(after.names.includes('cua_run_code'))
          assert.equal(after.names.includes('schedule_list'), mode !== 'only')
          if (mode !== 'off') {
            assert.equal((await run(code, undefined, target)).value.output, '["schedule_list"]')
            assert.match((await run('return await tools.cua_run_code({})', undefined, target)).error.message, /cua_run_code is not available in scripts\. Call it directly/)
          }
          if (mode !== 'only') assert.equal((await invoke('schedule_list', {}, undefined, target)).value, 'schedule_list')
        } finally { await handle.dispose() }
      }
    })
    if (modern) await t.test('IM 渠道：Pi-IM 常驻回复与交付工具并保留 IM 宿主指引，Pi 模式不提供任何 IM 工具', async () => {
      const removals = ['im_reply', 'im_read', 'dsh_im_group_history', 'dsh_im_return_file'].map(name =>
        root.tools.register(defineTool({ name, description: name, parameters: {}, output, execute: async () => name })))
      const make = (sessionId, channel) => root.agents.create({ sessionId, agentOptions: agent.options, async setup(ctx) {
        applyChannel(ctx, { channel, deny: [], rules: '- 交付用 present\n- 回传用 dsh_im_return_file\n- 通用' })
        await apply(ctx, { toolSearch: true })
        ctx.systemPrompt.section({ name: 'pi-complete', order: 1, complete: true, text: 'Pi\n{{channel_rules}}\n{{tool_search_rules}}{{tool_guidance}}' })
        ctx.systemPrompt.section({ name: 'tool:im', order: 80, text: 'IM host guidance' })
        ctx.systemPrompt.section({ name: 'other-plugin', order: 2, text: 'other instructions' })
      } })
      const desktop = await make('pi-channel-desktop', 'desktop'), im = await make('pi-channel-im', 'im')
      try {
        const view = async target => {
          const toolStep = ToolStep.capture(target.ctx.tools, target)
          const assembly = await target.ctx.systemPrompt.assemble({ scope: target, agent: target, toolStep })
          return { prompt: renderPrompt(assembly), names: toolStep.declarations.map(d => d.name) }
        }
        const pi = await view(desktop.agent), bot = await view(im.agent)
        assert(!pi.names.some(n => n.startsWith('im_') || n.startsWith('dsh_im_')), pi.names.join())
        assert.doesNotMatch(pi.prompt, /im_read|im_reply|dsh_im_group_history|dsh_im_return_file|other instructions/)
        assert.match(pi.prompt, /IM host guidance/)
        assert(bot.names.includes('im_reply') && bot.names.includes('dsh_im_return_file'), bot.names.join())
        assert(!bot.names.includes('im_read') && !bot.names.includes('dsh_im_group_history'))
        assert.match(bot.prompt, /可按需加载：[^\n]*dsh_im_group_history[^\n]*im_read/)
        assert.match(bot.prompt, /IM host guidance/)
        assert.match(bot.prompt, /回传用 dsh_im_return_file/)
        assert.doesNotMatch(bot.prompt, /交付用 present|other instructions/)
      } finally { await desktop.dispose(); await im.dispose(); removals.forEach(remove => remove()) }
    })
    await t.test('电脑操作仅在当前作用域同时有工具和官方段落时注入，开关与脚本目录相互独立', async () => {
      for (const mode of ['on', 'only', 'off']) {
        const handle = await root.agents.create({ sessionId: 'pi-cua-' + mode, agentOptions: agent.options,
          setup: async ctx => {
            await apply(ctx, { mode })
            ctx.systemPrompt.section({ name: 'pi-complete', order: 1, complete: true,
              text: 'Pi\n{{codemode_rules}}{{computer_use_rules}}' })
            ctx.systemPrompt.section({ name: 'other-plugin', order: 2, text: 'other instructions' })
          } })
        const target = handle.agent
        try {
          let guide = 'fixture platform A'
          const removeGuide = target.ctx.systemPrompt.section({ name: 'computer-use:dsh-cua', order: 3, text: () => guide })
          assert.doesNotMatch((await assemble(target)).prompt, /fixture platform|电脑操作|other instructions/)
          const register = name => target.ctx.tools.register(defineTool({ name, description: name, parameters: {}, output,
            execute() { return 'direct' } }))
          const remove = register('cua_run_code')
          const { names, prompt } = await assemble(target)
          assert(names.includes('cua_run_code'))
          assert.equal(names.includes('codemode'), mode !== 'off')
          assert.match(prompt, /直接调用 cua_run_code[\s\S]*fixture platform A/)
          assert.equal(prompt.split('fixture platform A').length, 2)
          assert.doesNotMatch(prompt, /other instructions/)
          assert.equal((await invoke('cua_run_code', {}, undefined, target)).value, 'direct')
          if (mode !== 'off') {
            const catalog = await run('return ALL_TOOLS.some(t=>t.name==="cua_run_code")', undefined, target)
            assert.equal(catalog.value?.output, 'false', catalog.error?.message)
            const nested = await run('return await tools.cua_run_code({})', undefined, target)
            assert(nested.isError)
            assert.match(nested.error.message, /cua_run_code/)
          } else assert.doesNotMatch(prompt, /codemode/i)
          guide = 'fixture platform B'
          assert.match((await assemble(target)).prompt, /fixture platform B/)
          remove()
          assert.doesNotMatch((await assemble(target)).prompt, /fixture platform|电脑操作/)
          register('cua')
          assert.match((await assemble(target)).prompt, /直接调用 cua，[\s\S]*fixture platform B/)
          removeGuide()
          assert.doesNotMatch((await assemble(target)).prompt, /fixture platform|电脑操作/)
        } finally { await handle.dispose() }
      }
    })
    await t.test('真实管线保留审批策略、工具范围、条件激活与脚本部分失败', async () => {
      const hits = []
      let enabled = false
      const conditional = modern ? new AgentToolRegistry() : undefined
      if (conditional) root.tools.include(conditional)
      for (const name of ['masked', 'conditional', 'blocked', 'present', 'ask_user_question']) {
        const definition = defineTool({ name, description: name, parameters: {}, output,
          execute() { hits.push(name); return 'ok' } })
        if (name !== 'conditional') root.tools.register(definition)
        else if (modern) conditional.register(definition)
        else root.tools.register(definition, { when: () => enabled })
      }
      host.tools.restrict({ deny: ['masked'] })
      host.tools.guard(exec => exec.name === 'blocked' ? { kind: 'deny', reason: 'fixture policy' } : undefined)
      const catalog = await run('return ALL_TOOLS.map(t=>t.name)')
      const toolNames = JSON.parse(catalog.value.output)
      assert(toolNames.includes('apply_patch'))
      for (const name of ['masked','conditional','present','ask_user_question','codemode']) assert(!toolNames.includes(name))
      enabled = true
      conditional?.set(agent, ['conditional'])
      const result = await run('text((await describeTool("read")).parameters.required); text((await searchTools("conditional"))[0].name); return await Promise.allSettled([tools.conditional({}),tools.blocked({})]).then(x=>x.map(r=>r.status))')
      assert.match(result.value.output, /file_path/); assert.match(result.value.output, /conditional/); assert.match(result.value.output, /fulfilled","rejected/)
      assert.deepEqual(result.value.calls.map(c => c.status), ['ok', 'error'])
      assert.deepEqual(hits, ['conditional'])
      const silent = await run('// @options: {"max_output_tokens":0}\nreturn "long private intermediate"')
      assert.equal(silent.value.output, '[文本输出预算为 0]')
      const timeout = await run('// @options: {"timeout_ms":50}\nwhile (true) {}')
      assert(timeout.isError)
      const failure = await run('text("partial evidence"); throw Error("fixture failure")')
      assert(failure.isError); assert.match(failure.error.message, /fixture failure/); assert.match(failure.error.message, /partial evidence/)
      const bare = await run('return await read({file_path:"package.json"})')
      assert(bare.isError); assert.match(bare.error.message, /read is not defined/); assert.match(bare.error.message, /await tools\.read\(/)
    })
    await t.test('只读重叠，独占为屏障，已开始的操作在父调用退出前结算', async () => {
      const events = []
      const secondStarted = Promise.withResolvers()
      host.tools.register(defineTool({ name: 'work', description: 'work',
        parameters: { id: { type: 'string', required: true } }, output,
        isConcurrencySafe: ({ id }) => id !== 'exclusive',
        async execute({ id }, exec) {
          assert(exec.parent); assert.match(exec.rootCallId, /^outer-/)
          events.push('start ' + id)
          if (id === 'first') await secondStarted.promise
          if (id === 'second') secondStarted.resolve()
          events.push('end ' + id)
          return id
        } }))
      const result = await run('return await Promise.all(["first","second","exclusive","last"].map(id=>tools.work({id})))')
      assert.equal(result.value.output, '["first","second","exclusive","last"]')
      assert(events.indexOf('start second') < events.indexOf('end first'))
      assert(events.indexOf('start exclusive') > events.indexOf('end first'))
      assert(events.indexOf('end exclusive') < events.indexOf('start last'))
      const started = Promise.withResolvers()
      let stopped = false
      host.tools.register(defineTool({ name: 'wait_for_cancel', description: 'wait', parameters: {}, output,
        async execute(_args, exec) {
          started.resolve()
          await new Promise(resolve => exec.signal.addEventListener('abort', resolve, { once: true }))
          stopped = true
          return 'ended'
        } }))
      const ctrl = new AbortController()
      const call = run('store("cancelled", true); return await tools.wait_for_cancel({})', ctrl.signal)
      await started.promise
      ctrl.abort()
      assert((await call).isError); assert(stopped)
      // 工具说明写明沙箱里没有 Node、网络和定时器。
      assert.equal((await run('return [typeof process, typeof require, typeof fetch, typeof setTimeout].join()')).value.output, 'undefined,undefined,undefined,undefined')
      assert.equal((await run('return load("cancelled") === undefined')).value.output, 'true')
    })
    await t.test('only 和 MCP 延迟声明不扩大获准范围，仍通过宿主守卫', async () => {
      const names = ['mcp__docs__find', 'mcp__docs__get', 'mcp__other__find', 'mcp__docs__load_tools']
      const executions = []
      for (const name of names) root.tools.register(defineTool({
        name, description: 'Find a source', parameters: {}, output, execute() { executions.push(name); return name },
      }))
      const signal = new AbortController().signal
      const visible = async target => {
        const selected = await admission(target, signal)
        try {
          if (modern) return selected.toolStep.declarations.map(x => x.name)
          const assembled = await target.ctx.systemPrompt.assemble({ scope: target, toolSet: selected.toolSet })
          return assembled.tools.map(x => x.name)
        } finally { selected.toolSet?.dispose() }
      }
      const deferred = await root.agents.create({ sessionId: 'pi-plus-deferred', agentOptions: agent.options,
        setup: ctx => apply(ctx, { deferredMcp: ['docs'] }) })
      const deferredAll = await root.agents.create({ sessionId: 'pi-plus-deferred-all', agentOptions: agent.options,
        setup: ctx => apply(ctx, { deferredMcp: ['*'] }) })
      const only = await root.agents.create({ sessionId: 'pi-plus-only', agentOptions: agent.options,
        setup: ctx => apply(ctx, { mode: 'only' }) })
      try {
        const d = deferred.agent, da = deferredAll.agent, o = only.agent
        const exposed = await visible(d)
        assert(exposed.includes('read') && exposed.includes('mcp__other__find') && exposed.includes('mcp__docs__load_tools'))
        assert(!exposed.includes('mcp__docs__find'))
        const exposedAll = await visible(da)
        assert(exposedAll.includes('read') && exposedAll.includes('edit') && exposedAll.includes('apply_patch') && exposedAll.includes('mcp__docs__load_tools'))
        assert(!exposedAll.includes('mcp__docs__find') && !exposedAll.includes('mcp__other__find'))
        const directTools = async target => {
          const selected = await admission(target, signal)
          try {
            if (modern) return selected.toolStep.declarations
            return (await target.ctx.systemPrompt.assemble({ scope: target, toolSet: selected.toolSet })).tools
          } finally { selected.toolSet?.dispose() }
        }
        const decls = new Map((await directTools(d)).map(t => [t.name, t.description]))
        assert.match(decls.get('read'), /Codemode result:/)
        for (const name of ['write', 'edit', 'apply_patch']) assert.doesNotMatch(decls.get(name), /Codemode result:/)
        assert.match((await run('return (await describeTool("edit")).description', signal, d)).value.output, /Codemode result:/)
        assert.deepEqual((await visible(o)).sort(), ['ask_user_question', 'codemode', 'present'])
        const deferredRules = (await assemble(d)).rules
        assert.match(deferredRules, /mcp__docs/)
        assert.doesNotMatch(deferredRules, /mcp__other|脚本工具：/)
        assert.match(deferredRules, /describeNamespace[\s\S]*下一步/)
        const onlyRules = (await assemble(o)).rules
        assert.match(onlyRules, /脚本工具：.*\bread\b/)
        assert.match(onlyRules, /mcp__docs, mcp__other/)
        assert.doesNotMatch(onlyRules, /ask_user_question|present|pi_plus_model/)
        assert((await invoke('mcp__docs__find', {}, signal, d)).isError)
        assert((await invoke('mcp__other__find', {}, signal, da)).isError)
        assert((await invoke('read', { file_path: 'package.json' }, signal, o)).isError)
        assert.deepEqual(executions, [])
        d.ctx.tools.restrict({ deny: ['mcp__docs__get'] })
        d.ctx.tools.guard(exec => exec.name === 'mcp__docs__find' ? { kind: 'deny', reason: 'fixture guard' } : undefined)
        const api = await run(`return await api("read", "docs", {query:"find",namespace:"docs"})`, signal, d)
        assert.match(api.value.output, /tools\.read[\s\S]*file_path/)
        assert.match(api.value.output, /tools\.mcp__docs__find/)
        assert.doesNotMatch(api.value.output, /mcp__docs__get|mcp__other/)
        assert.deepEqual(api.value.calls, [])
        const catalog = await run(`return [
          (await describeNamespace("docs")).tools,
          await searchTools("find", {namespace:"mcp__docs",limit:1}).then(items=>items.map(x=>x.name)),
          (await describeTool("mcp__docs__find", {format:"typescript"})).includes("Promise<string>"),
          (await Promise.allSettled([tools.mcp__docs__find({})]))[0].status
        ]`, signal, d)
        assert.equal(catalog.isError, false, catalog.error?.message)
        assert.deepEqual(JSON.parse(catalog.value.output),
          [['mcp__docs__find', 'mcp__docs__load_tools'], ['mcp__docs__find'], true, 'rejected'])
        assert.deepEqual(executions, [])
        const fromAll = await run('return await tools.MCP__Other__Find({})', signal, da)
        assert.equal(fromAll.value.output, 'mcp__other__find')
        const result = await run('return await tools.mcp__docs__find({})', signal, o)
        assert.equal(result.value.output, 'mcp__docs__find')
        assert.deepEqual(executions, ['mcp__other__find', 'mcp__docs__find'])
        if (modern) {
          const pinned = await admission(o, signal)
          await o.ctx.systemPrompt.assemble({ scope: o, ...pinned })
          const code = 'return ALL_TOOLS.some(t => t.name === "late")'
          const added = root.tools.register(defineTool({ name: 'late', description: 'Late tool', parameters: {}, output,
            execute() { return 'late' } }))
          try {
            const before = await invoke('codemode', { code }, signal, o, pinned)
            assert.equal(before.value?.output, 'false', before.error?.message)
            assert.equal((await run(code, signal, o)).value?.output, 'true')
          } finally { added() }
        }
      } finally { await deferred.dispose(); await deferredAll.dispose(); await only.dispose() }
    })
    await t.test('Pi 的 api 与搜索能查参数、中文和规范化名称，兼容旧目录返回值', async () => {
      const local = host.tools.register(defineTool({ name: 'mcp__book__find_text', description: '查阅典籍',
        parameters: { edition: { type: 'string', description: '版本记录' } }, output, execute: () => 'ok' }))
      try {
        const r = await run(`return [
          await api("Book.Find_Text"), await api({query:"版本记录",namespace:"book"}),
          await searchTools("版本记录", { namespace: "MCP__Book" }),
          (await describeTool("MCP__BOOK__FindText")).name,
          await tools.MCP__BOOK__FindText({})
        ]`)
        assert.equal(r.isError, false, r.error?.message)
        const [named, searched, hits, name, value] = JSON.parse(r.value.output)
        for (const declaration of [named, searched]) assert.match(declaration, /mcp__book__find_text.*edition/)
        assert.deepEqual(hits, [{ name: 'mcp__book__find_text', description: '查阅典籍' }])
        assert.equal(name, 'mcp__book__find_text')
        assert.equal(value, 'ok')
        assert.deepEqual(r.value.calls.map(c => c.name), [name])
      } finally { local() }
    })
    await t.test('按 MCP 输出声明提供结构化值或文本，不解析普通字符串', async () => {
      for (const structured of [true, false]) {
        const name = structured ? 'mcp__schema__structured' : 'mcp__schema__plain'
        root.tools.register({ name, description: name, parameters: { type: 'object' },
          output: { schema: { type: 'object', additionalProperties: false, properties: {
            content: { type: 'array', items: {} }, structuredContent: structured ? {
              type: 'object', required: ['entries'], properties: { entries: { type: 'array', items: { type: 'string' } } },
            } : {},
          }, required: structured ? ['content', 'structuredContent'] : ['content'] },
          render: (_args, value) => value.content },
          async execute() { return { content: [{ type: 'text', text: '{"entries":["text"]}' }], structuredContent: { entries: ['data'] } } },
        })
      }
      const result = await run(`return [
        (await tools.mcp__schema__structured({})).entries,
        typeof await tools.mcp__schema__plain({}),
        (await describeTool("mcp__schema__structured")).output.required,
        (await describeTool("mcp__schema__plain")).output.type
      ]`)
      assert.equal(result.isError, false, result.error?.message)
      assert.deepEqual(JSON.parse(result.value.output), [['data'], 'string', ['entries'], 'string'])
    })
    await t.test('可选 models 全局仍以子调用经过宿主守卫', async () => {
      assert.equal((await run('return typeof models')).value.output, 'undefined')
      const enabled = await root.agents.create({ sessionId: 'pi-plus-models', agentOptions: agent.options,
        setup: ctx => apply(ctx, { models: [{ provider: 'radius', apiKeyEnv: 'PI_TEST_NO_FETCH' }] }) })
      try {
        const target = enabled.agent
        let seen
        target.ctx.tools.guard(exec => {
          if (exec.name === modelTool) { seen = exec.arguments; return { reason: 'provider policy' } }
        })
        const signal = new AbortController().signal
        const result = await run(`try {
          await models.classify({provider:"radius",id:"fixture",apiKey:"ignored"}, {})
        } catch (e) { return e.message }`, signal, target)
        assert.equal(result.isError, false, result.error?.message)
        assert.match(result.value.output, /provider policy/)
        assert.equal(seen.model.apiKey, undefined)
        assert.equal(result.value.calls[0].name, 'models.classify')
        assert.equal(result.value.calls[0].status, 'error')
        assert((await invoke(modelTool, seen, signal, target)).isError)
      } finally { await enabled.dispose() }
    })
    await t.test('脚本完成、子工具失败与非零退出各自可见', async () => {
      host.tools.register(defineTool({ name: 'bash', description: 'Fixture command', parameters: {},
        output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        execute() { return { exitCode: 1, stdout: { text: '' }, stderr: { text: 'fixture diagnosis' } } } }))
      const result = await run(`const v = await tools.bash({}); console.log(v.stderr.text); return v.exitCode`)
      assert.equal(result.isError, false, result.error?.message)
      assert.equal(result.value.calls[0].status, 'ok')
      assert.equal(result.value.calls[0].exitCode, 1)
      assert.match(result.content[0].text, /Script completed[\s\S]*bash: ok \(exit 1\)[\s\S]*<console_output>/)
      const broken = await run(`await tools.bash({}); throw Error("fixture crash")`)
      assert(broken.isError)
      assert.match(broken.error.message, /fixture crash[\s\S]*bash: ok \(exit 1\)/)
      assert(agent.session.snapshotEvents().some(e => e.type === 'plugin:dsh-pi-mode/codemode-result' &&
        e.ignorable && e.data.status === 'error' && e.data.calls[0]?.exitCode === 1))
    })
    await t.test('脚本只回传摘要，保存的结果可恢复且按会话隔离', async () => {
      assert.match(host.tools.get('codemode', agent).description, /store\(key,\s*value\) and load\(key\)/)
      const saved = await run('const hits = [{ line: 42, text: "原文命中" }]; store("hits", hits); return hits.length')
      assert.equal(saved.value.output, '1')
      assert.doesNotMatch(JSON.stringify(saved.content), /原文命中/)
      const event = agent.session.snapshotEvents().find(value => value.type === 'plugin:dsh-pi-mode/codemode-store')
      assert.equal(event.ignorable, true)
      assert.equal(agent.session.deriveEventMessage(event), null)
      assert.equal((await run('return load("hits")[0].text')).value.output, '原文命中')

      const failed = await run('store("hits", []); store("discard", true); throw Error("failed")')
      assert(failed.isError)
      assert.equal((await run('return [load("hits")[0].line, load("discard") === undefined]')).value.output, '[42,true]')

      const seed = JSON.parse(JSON.stringify(agent.session.snapshotEvents()))
      const start = { agentOptions: agent.options, setup: apply }
      // 0.4.0 起 create 只开空会话，带历史的会话先建数据再 createFromData；旧宿主仍用 seed。
      const restored = await root.agents.create({ sessionId: 'pi-plus-restored', seed, ...start }).catch(async error => {
        if (error.code !== 'AGENT_INVALID_OPTIONS') throw error
        return root.agents.createFromData(await root.get('sessionData').create({ ...agent.session.header, id: 'pi-plus-restored' }, { seed }), start)
      })
      try {
        assert.equal((await run('return load("hits")[0].line', undefined, restored.agent)).value.output, '42')
        const removed = await run('store("hits", undefined); return load("hits") === undefined', undefined, restored.agent)
        assert.equal(removed.value.output, 'true')
        assert.equal((await run('return load("hits") === undefined', undefined, restored.agent)).value.output, 'true')
        assert.equal((await run('return load("hits")[0].line')).value.output, '42')
      } finally { await restored.dispose() }

      const fresh = await root.agents.create({ sessionId: 'pi-new', agentOptions: agent.options, setup: apply })
      try {
        assert.equal((await run('return load("hits") === undefined', undefined, fresh.agent)).value.output, 'true')
      } finally { await fresh.dispose() }
    })
    await t.test('Code Mode 支持 off 关闭与实时切换，且 Pi-IM 独立使用 imDeny、保留直调回传并按 pi-im 上报统计', async () => {
      const signal = new AbortController().signal
      const recorded = []
      root.provide('piModeUsage', { record: (mode, used) => recorded.push({ mode, used }) })
      for (const name of ['dsh_im_return_file', 'im_only_tool', 'desktop_only_tool', 'mcp__im_only__ping', 'mcp__desk_only__ping']) {
        root.tools.register(defineTool({ name, description: name, parameters: {}, output, execute: () => name }))
      }
      const directDecls = async target => {
        const selected = await admission(target, signal)
        try {
          if (modern) return selected.toolStep.declarations
          return (await target.ctx.systemPrompt.assemble({ scope: target, toolSet: selected.toolSet })).tools
        } finally { selected.toolSet?.dispose() }
      }
      const desktopHandle = await root.agents.create({
        sessionId: 'pi-desktop-channel',
        agentOptions: agent.options,
        async setup(ctx) {
          applyChannel(ctx, { channel: 'desktop', deny: [] })
          await apply(ctx)
        },
      })
      const imHandle = await root.agents.create({
        sessionId: 'pi-im-channel',
        agentOptions: agent.options,
        async setup(ctx) {
          applyChannel(ctx, { channel: 'im', deny: [] })
          await apply(ctx)
        },
      })
      for (const { agent } of [desktopHandle, imHandle]) {
        agent.ctx.tools.register(defineTool({ name: 'cua_run_code', description: 'fixture', parameters: {}, output, execute: () => 'ok' }))
        agent.ctx.systemPrompt.section({ name: 'computer-use:dsh-cua', order: 5, text: 'scoped CUA guidance' })
        agent.ctx.systemPrompt.section({ name: 'test-persona', order: 1, complete: true, text: '{{computer_use_rules}}' })
      }
      let settingsFiber
      const mountSettings = async cfg => {
        if (settingsFiber) await settingsFiber.dispose()
        settingsFiber = root.plugin(applySettings, cfg)
      }
      try {
        await mountSettings({
          deny: ['im_only_tool', 'mcp__im_only__ping'],
          imDeny: ['desktop_only_tool', 'mcp__desk_only__ping', 'cua_run_code'],
          codemode: { mode: 'on', deferredMcp: ['*'] },
        })
        const desktop = await assemble(desktopHandle.agent)
        const im = await assemble(imHandle.agent)
        assert(desktop.names.includes('cua_run_code'))
        assert.match(desktop.prompt, /scoped CUA guidance/)
        assert(!im.names.includes('cua_run_code'))
        assert.doesNotMatch(im.prompt, /scoped CUA guidance/)
        assert((await invoke('cua_run_code', {}, signal, imHandle.agent)).isError)
        assert.doesNotMatch(im.rules, /mcp__desk_only/)
        assert.doesNotMatch(desktop.rules, /mcp__im_only/)
        const deskTools = JSON.parse((await run('return ALL_TOOLS.map(t => t.name)', signal, desktopHandle.agent)).value.output)
        const imTools = JSON.parse((await run('return ALL_TOOLS.map(t => t.name)', signal, imHandle.agent)).value.output)
        assert(deskTools.includes('desktop_only_tool') && deskTools.includes('mcp__desk_only__ping'))
        assert(!deskTools.includes('im_only_tool') && !deskTools.includes('mcp__im_only__ping'))
        assert(imTools.includes('im_only_tool') && imTools.includes('mcp__im_only__ping'))
        assert(!imTools.includes('desktop_only_tool') && !imTools.includes('mcp__desk_only__ping'))
        assert(!imTools.includes('dsh_im_return_file'), 'Pi-IM 的 dsh_im_return_file 应保持仅直调，不进脚本目录')
        assert.deepEqual(recorded, [{ mode: 'pi', used: true }, { mode: 'pi-im', used: true }])

        // Pi-IM 在 only 模式下仍保留 dsh_im_return_file 直调
        await mountSettings({
          deny: ['im_only_tool'],
          imDeny: ['desktop_only_tool'],
          codemode: { mode: 'only' },
        })
        const imOnlyNames = (await directDecls(imHandle.agent)).map(d => d.name)
        assert(imOnlyNames.includes('cua_run_code'))
        assert.match((await assemble(imHandle.agent)).prompt, /scoped CUA guidance/)
        assert(imOnlyNames.includes('codemode') && imOnlyNames.includes('dsh_im_return_file'))
        assert(!imOnlyNames.includes('read'))

        // 关闭 Code Mode：即时隐藏 codemode、去掉 Codemode result 提示、恢复被 deferredMcp 收纳的 MCP 工具、拒绝执行
        await mountSettings({
          deny: ['im_only_tool', 'mcp__im_only__ping'],
          imDeny: ['desktop_only_tool', 'mcp__desk_only__ping'],
          codemode: { mode: 'off', deferredMcp: ['*'] },
        })
        const imOffDecls = await directDecls(imHandle.agent)
        const imOffMap = new Map(imOffDecls.map(d => [d.name, d.description]))
        assert(!imOffMap.has('codemode'), '关闭后不得再向模型声明 codemode')
        assert(imOffMap.has('mcp__im_only__ping'), '关闭后原被 deferredMcp 收纳的工具应恢复直调')
        assert(!imOffMap.has('mcp__desk_only__ping'), '关闭后 imDeny 里的 MCP 工具仍保持屏蔽')
        assert.doesNotMatch(imOffMap.get('read') ?? '', /Codemode result:/)
        assert((await run('return 1', signal, imHandle.agent)).isError)

        // 重新打开 Code Mode：立即恢复
        await mountSettings({
          deny: ['im_only_tool', 'mcp__im_only__ping'],
          imDeny: ['desktop_only_tool', 'mcp__desk_only__ping'],
          codemode: { mode: 'on' },
        })
        assert.equal((await run('return await tools.im_only_tool({})', signal, imHandle.agent)).value.output, 'im_only_tool')
      } finally {
        if (settingsFiber) await settingsFiber.dispose()
        await desktopHandle.dispose()
        await imHandle.dispose()
      }
    })
  } finally { await handle?.dispose(); await root.fiber.dispose() }
})
