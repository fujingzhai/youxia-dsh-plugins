import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { installProgressReminder, SOURCE, REMINDER, ESCALATED_REMINDER } from '../progress.js'
import { apply as applyModel } from '../model.js'
import { shellRules, shellTool, dshRules } from '../shell.js'
import { FILE_RULES } from '../files.js'

// 显式选择当前安装的运行时；Desktop 须用 DSH_NODE_EXECUTABLE 的 Electron 执行。
// 不接真实供应商，不使用个人 profile、持久化或外部工具。
test('真实 AgentLoop：思考不解除升级，第三次仍提醒，正文与工具同次输出后继续并正常收尾', {
  skip: process.env.DSH_PI_RUNTIME_TEST !== '1', timeout: 15_000,
}, async () => {
  assert(process.env.DSH_INSTALL_DIR, '请由待验证的 DSH 环境提供 DSH_INSTALL_DIR')
  const require = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const load = name => import(pathToFileURL(require.resolve(name)))
  const { Context } = await load('@deepseek-ai/cordis')
  const { LlmAdapter, createUserMessage } = await load('@deepseek-ai/dsh-llm')
  const { defineTool } = await load('@deepseek-ai/dsh-tools')
  const { ToolStep } = await load('@deepseek-ai/dsh-tools/pipeline')
  const native = ToolStep ? '@deepseek-ai/dsh-tool-registry-native' : '@deepseek-ai/dsh-tool-executor-native'
  // 0.2.3-alpha.4 起 ctx.sessions 由 dsh-session-store 提供，dsh-session 只剩库
  const sessions = (() => { try { require.resolve('@deepseek-ai/dsh-session-store'); return ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session-data-persisted'] } catch { return ['@deepseek-ai/dsh-session'] } })()
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const prompt = patch.match(/prefix: \|-\r?\n([\s\S]*?)(?=\r?\n {14}- id: agent-instructions)/)[1]
    .split(/\r?\n/).map(line => line.trimStart()).join('\n').trimEnd()
    .replace('{{model_name}}', 'Fixture')
    .replace('{{file_rules}}', FILE_RULES)
    .replace('{{tool_search_rules}}', '').replace('{{tool_guidance}}', '')
    .replace('{{codemode_rules}}', '')
    .replace('{{computer_use_rules}}', '')
    .replace('{{shell_rules}}', shellRules()).replace('{{shell_tool}}', shellTool())
    .replace('{{dsh_rules}}', dshRules()).replace('{{channel_rules}}', '').replace('{{gui_rules}}', '')
  assert.doesNotMatch(prompt, /\{\{/)
  let requests = 0, executed = 0, clock = Date.now()
  const text = (type, value) => ({ type, text: value })

  class Mock extends LlmAdapter {
    async *stream() {
      assert(++requests <= 18, '模拟模型不得无限续跑')
      if (requests >= 17) {
        const block = text('text', requests === 17 ? '升级已申请，仍在等答复；我继续核对。' : '已核实模拟答复，测试结束。')
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: block.text }
        yield { type: 'block-end', index: 0, block }
      }
      if (requests === 18) {
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      const reasoning = text('reasoning', '需要汇报，但这里只是思考。')
      yield { type: 'block-start', index: 1, blockType: 'reasoning' }
      yield { type: 'reasoning-delta', index: 1, text: reasoning.text }
      yield { type: 'block-end', index: 1, block: reasoning }
      const block = { type: 'tool-call', id: `call-${requests}`, name: 'status_check', arguments: '{}' }
      yield { type: 'block-start', index: 2, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 2, id: block.id, name: block.name, argumentsDelta: '{}' }
      yield { type: 'block-end', index: 2, block }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    }
  }

  const root = new Context()
  let handle
  try {
    for (const [name, config] of [
      ['@deepseek-ai/dsh-system-prompt', { includeHarnessIdentity: false, personaPrefix: prompt }],
      ...sessions.map(name => [name]), ['@deepseek-ai/dsh-session-projection'], ['@deepseek-ai/dsh-agent'],
      ['@deepseek-ai/dsh-llm'], ['@deepseek-ai/dsh-tools'], [native],
      ['@deepseek-ai/dsh-agent-loop', {}],
    ]) {
      const module = await load(name)
      await root.plugin(module.default ?? module, config)
    }
    root.llm.registerAdapter(['fixture'], new Mock())
    handle = await root.agents.create({ sessionId: `pi-progress-test-${randomUUID()}`,
      agentOptions: { provider: 'fixture', model: 'fixture' } })
    const { agent } = handle
    installProgressReminder(agent.ctx, { createUserMessage, now: () => clock })
    agent.ctx.tools.register(defineTool({
      name: 'status_check', description: '无副作用模拟状态检查。', parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [text('text', value)] },
      async execute() { executed++; clock += 61_000; return '仍在等待模拟回复。' },
    }))
    agent.followup(createUserMessage({ content: [text('text', '开始模拟任务。')], source: { kind: 'user' } }))
    await agent.whenIdle()
    const events = agent.session.snapshotEvents()
    assert.equal(requests, 18)
    assert.equal(executed, 17)
    assert.deepEqual(events.filter(event => event.type === 'user/message' && event.data.source.kind === SOURCE)
      .map(event => event.data.content[0].text), [REMINDER, ESCALATED_REMINDER, ESCALATED_REMINDER])
    const visible = events.filter(event => event.type === 'assistant/message'
      && event.data.message.content.some(block => block.type === 'text' && block.text.trim()))
    assert.deepEqual(visible.map(event => event.data.step), [17, 18])
    assert(visible[0].data.message.content.some(block => block.type === 'tool-call'))
    assert(events.some(event => event.type === 'tool/result' && event.data.step === 17))
    assert.equal(events.findLast(event => event.type === 'turn/end').data.reason.kind, 'completed')
  } finally {
    await handle?.dispose()
    await root.fiber.dispose()
  }
})

test('真实 AgentLoop：Pi 模式提示词按选中模型注入公开名，支持 Qoder 代号、独立账号前缀、切换模型与宿主 pi-ai 目录', {
  skip: process.env.DSH_PI_RUNTIME_TEST !== '1', timeout: 15_000,
}, async () => {
  assert(process.env.DSH_INSTALL_DIR, '请由待验证的 DSH 环境提供 DSH_INSTALL_DIR')
  const installAnchor = path.join(process.env.DSH_INSTALL_DIR, 'package.json')
  const require = createRequire(installAnchor)
  const load = name => import(pathToFileURL(require.resolve(name)))
  const { Context } = await load('@deepseek-ai/cordis')
  const { LlmAdapter, createUserMessage } = await load('@deepseek-ai/dsh-llm')
  const { ToolStep } = await load('@deepseek-ai/dsh-tools/pipeline')
  const native = ToolStep ? '@deepseek-ai/dsh-tool-registry-native' : '@deepseek-ai/dsh-tool-executor-native'
  // 0.2.3-alpha.4 起 ctx.sessions 由 dsh-session-store 提供，dsh-session 只剩库
  const sessions = (() => { try { require.resolve('@deepseek-ai/dsh-session-store'); return ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session-data-persisted'] } catch { return ['@deepseek-ai/dsh-session'] } })()

  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const template = patch.match(/prefix: \|-\r?\n([\s\S]*?)(?=\r?\n {14}- id: agent-instructions)/)[1]
    .split(/\r?\n/).map(line => line.trimStart()).join('\n').trimEnd()
    .replace('{{file_rules}}', FILE_RULES)
    .replace('{{tool_search_rules}}', '').replace('{{tool_guidance}}', '')
    .replace('{{codemode_rules}}', '')
    .replace('{{computer_use_rules}}', '')
    .replace('{{shell_rules}}', shellRules()).replace('{{shell_tool}}', shellTool())
    .replace('{{dsh_rules}}', dshRules()).replace('{{channel_rules}}', '').replace('{{gui_rules}}', '')

  const seenSystems = []
  const text = value => ({ type: 'text', text: value })

  class MultiMock extends LlmAdapter {
    async resolveModel(provider, model) {
      if (provider === 'dsh-provider-qoder' && model === 'dfmodel') {
        return { provider, id: model, name: 'DeepSeek-Flash' }
      }
      if (provider === 'deepseek-account' && model === 'deepseek-flash') {
        return { provider, id: model, name: 'DeepSeek-V4.1-Flash' }
      }
      if (provider === 'codex' && model.startsWith('~account:')) {
        return { provider, id: model, name: '主号 · GPT-6.2-Sol' }
      }
      return { provider, id: model, name: model }
    }
    async *stream(options) {
      const systemMsgs = options.messages.filter(m => m.role === 'system')
      const latestSystem = systemMsgs[systemMsgs.length - 1]?.content?.map(b => b.text).join('\n') ?? ''
      seenSystems.push(latestSystem)
      const block = text('ok')
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: block.text }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  const root = new Context()
  root.provide('profileContext', { name: 'desktop', dir: process.cwd(), installAnchor })
  let handle
  try {
    for (const [name, config] of [
      ['@deepseek-ai/dsh-system-prompt', { includeHarnessIdentity: false }],
      ...sessions.map(name => [name]), ['@deepseek-ai/dsh-session-projection'], ['@deepseek-ai/dsh-agent'],
      ['@deepseek-ai/dsh-llm'], ['@deepseek-ai/dsh-tools'], [native],
      ['@deepseek-ai/dsh-agent-loop', {}],
      ['@deepseek-ai/dsh-persona', { complete: true, includeRuntimeContext: true, prefix: template }],
    ]) {
      const module = await load(name)
      await root.plugin(module.default ?? module, config)
    }
    root.llm.registerAdapter(['dsh-provider-qoder', 'deepseek-account', 'codex', 'custom-relay'], new MultiMock())
    handle = await root.agents.create({
      sessionId: `pi-model-test-${randomUUID()}`,
      agentOptions: { provider: 'dsh-provider-qoder', model: 'dfmodel' },
    })
    const { agent } = handle
    applyModel(agent.ctx)

    agent.followup(createUserMessage({ content: [text('turn 1')], source: { kind: 'user' } }))
    await agent.whenIdle()
    assert.match(seenSystems[0], /^你是由 DeepSeek Harness 驱动的 AI 助手（当前模型：DeepSeek-V4\.1-Flash）。/)

    agent.model.select({
      provider: 'codex',
      model: '~account:%5B%22acct-1%22%5D:gpt-6.2-sol',
    })
    agent.followup(createUserMessage({ content: [text('turn 2')], source: { kind: 'user' } }))
    await agent.whenIdle()
    // DSH 0.3.0 自带 pi-ai 1.9 目录收录了 gpt-6.2-sol，取其正式名「GPT-6.2 Sol」；旧目录没有时按 ID 格式化为「GPT-6.2-Sol」
    assert.match(seenSystems[1], /你是由 DeepSeek Harness 驱动的 AI 助手（当前模型：GPT-6\.2[- ]Sol）。/)

    agent.model.select({
      provider: 'custom-relay',
      model: 'accounts/fireworks/models/deepseek-v4p1-flash',
    })
    agent.followup(createUserMessage({ content: [text('turn 3')], source: { kind: 'user' } }))
    await agent.whenIdle()
    assert.match(seenSystems[2], /你是由 DeepSeek Harness 驱动的 AI 助手（当前模型：DeepSeek V4\.1 Flash）。/)

    agent.model.select({
      provider: 'custom-relay',
      model: 'vendor/gpt-7.2-astra',
    })
    agent.followup(createUserMessage({ content: [text('turn 4')], source: { kind: 'user' } }))
    await agent.whenIdle()
    assert.match(seenSystems[3], /你是由 DeepSeek Harness 驱动的 AI 助手（当前模型：GPT-7\.2-Astra）。/)
  } finally {
    await handle?.dispose()
    await root.fiber.dispose()
  }
})
