import assert from 'node:assert/strict'
import test from 'node:test'
import {
  apply as applyModel,
  catalogLookupVariants,
  cleanModelDisplayName,
  fallbackPublicModelName,
  formatModelSlug,
  resolvePublicModelName,
  stripRawModelAffixes,
  unwrapAccountModelId,
} from '../model.js'

test('unwrapAccountModelId 拆解订阅独立账号前缀，非独立条目与异常串安全透传', () => {
  const codex = '~account:%5B%2254ab9a00-a522-499d-9517-fb52593b299b%22%2C%22user%22%2C%22user-On4VXz5EMaHloUzwlJwFLrE8%22%5D:gpt-6.2-sol'
  assert.deepEqual(unwrapAccountModelId(codex), {
    isAccountEntry: true,
    account: '["54ab9a00-a522-499d-9517-fb52593b299b","user","user-On4VXz5EMaHloUzwlJwFLrE8"]',
    modelId: 'gpt-6.2-sol',
  })
  assert.deepEqual(unwrapAccountModelId('~account:main%40example.com:gpt-6.5-astra'), {
    isAccountEntry: true,
    account: 'main@example.com',
    modelId: 'gpt-6.5-astra',
  })
  assert.deepEqual(unwrapAccountModelId('dfmodel'), { isAccountEntry: false, modelId: 'dfmodel' })
  assert.deepEqual(unwrapAccountModelId('~account:broken'), { isAccountEntry: true, modelId: '~account:broken' })
  assert.deepEqual(unwrapAccountModelId('~account:%E0%A4%A:gpt-6.2-sol'), {
    isAccountEntry: true,
    modelId: '~account:%E0%A4%A:gpt-6.2-sol',
  })
})

test('stripRawModelAffixes 与 catalogLookupVariants 剥离常见云商路径、区域与路由后缀', () => {
  assert.equal(stripRawModelAffixes('accounts/fireworks/models/deepseek-v4p1-flash'), 'deepseek-v4p1-flash')
  assert.equal(stripRawModelAffixes('@cf/deepseek-ai/deepseek-v4-flash-0731'), 'deepseek-v4-flash-0731')
  assert.equal(stripRawModelAffixes('global.anthropic.claude-opus-5-5-v1:0'), 'claude-opus-5-5')
  assert.equal(stripRawModelAffixes('us.anthropic.claude-sonnet-4-5-20250929-v1:0'), 'claude-sonnet-4-5-20250929')
  assert.equal(stripRawModelAffixes('global:claude-opus-5-5-thinking'), 'claude-opus-5-5-thinking')
  assert.equal(stripRawModelAffixes('anthropic/claude-fable-5:free'), 'claude-fable-5')
  assert.equal(stripRawModelAffixes('models/gemini-2.5-flash'), 'gemini-2.5-flash')

  assert.ok(catalogLookupVariants('accounts/fireworks/models/deepseek-v4p1-flash').includes('deepseek-v4.1-flash'))
  assert.ok(catalogLookupVariants('anthropic/claude-opus-5.5').includes('claude-opus-5-5'))
  assert.ok(catalogLookupVariants('global:claude-opus-5-5-thinking').includes('claude-opus-5-5'))
})

test('cleanModelDisplayName 清理账号头、OpenRouter 厂商头、路由器括注与区域/版本指针标签', () => {
  assert.equal(cleanModelDisplayName('主号 · GPT-6.2-Sol', { isAccountEntry: true }), 'GPT-6.2-Sol')
  assert.equal(cleanModelDisplayName('team · sub · GPT-7.0-Astra', { isAccountEntry: true }), 'GPT-7.0-Astra')
  assert.equal(cleanModelDisplayName('主号 · GPT-6.2-Sol', { isAccountEntry: false }), '主号 · GPT-6.2-Sol')
  assert.equal(cleanModelDisplayName('Anthropic: Claude Fable 5'), 'Claude Fable 5')
  assert.equal(cleanModelDisplayName('DeepSeek: DeepSeek V4.1 Flash'), 'DeepSeek V4.1 Flash')
  assert.equal(cleanModelDisplayName('DeepSeek: R1'), 'DeepSeek R1')
  assert.equal(cleanModelDisplayName('Z.ai: GLM 5.3 Flash'), 'GLM 5.3 Flash')
  assert.equal(cleanModelDisplayName('GLM Flash Latest (GLM 5.3 Flash)'), 'GLM 5.3 Flash')
  assert.equal(cleanModelDisplayName('Qwen Max Latest (Qwen3.8 Max)'), 'Qwen3.8 Max')
  assert.equal(cleanModelDisplayName('Claude Opus 5.5 (Global)'), 'Claude Opus 5.5')
  assert.equal(cleanModelDisplayName('Claude Haiku 4.5 (latest)'), 'Claude Haiku 4.5')
  assert.equal(cleanModelDisplayName('DeepSeek V4 Pro (New)'), 'DeepSeek V4 Pro')
  assert.equal(cleanModelDisplayName('Pixtral Large (25.02) (EU)'), 'Pixtral Large (25.02)')
  assert.equal(cleanModelDisplayName('Cantus (Qoder)'), 'Cantus')
  assert.equal(cleanModelDisplayName('Step-5 系列（Qoder）'), 'Step-5')
  assert.equal(cleanModelDisplayName('Qoder Auto'), 'Qoder Auto')
})

test('formatModelSlug 按品牌惯例格式化未来或未收录的裸模型 ID', () => {
  assert.equal(formatModelSlug('gpt-7.1-astra'), 'GPT-7.1-Astra')
  assert.equal(formatModelSlug('gpt-4o'), 'GPT-4o')
  assert.equal(formatModelSlug('gpt-oss-120b'), 'GPT-OSS-120B')
  assert.equal(formatModelSlug('o3'), 'o3')
  assert.equal(formatModelSlug('o3-mini'), 'o3-mini')
  assert.equal(formatModelSlug('o4-mini'), 'o4-mini')
  assert.equal(formatModelSlug('claude-sonnet-6-5-20270301'), 'Claude Sonnet 6.5')
  assert.equal(formatModelSlug('gemini-5-pro'), 'Gemini 5 Pro')
  assert.equal(formatModelSlug('deepseek-v5.2-flash'), 'DeepSeek-V5.2-Flash')
  assert.equal(formatModelSlug('accounts/fireworks/models/deepseek-v4p1-flash'), 'DeepSeek-V4.1-Flash')
  assert.equal(formatModelSlug('qwen5-max'), 'Qwen5-Max')
  assert.equal(formatModelSlug('qwen3.8-27b'), 'Qwen3.8-27B')
  assert.equal(formatModelSlug('glm-6.1-flashx'), 'GLM-6.1-FlashX')
  assert.equal(formatModelSlug('kimi-for-coding'), 'Kimi For Coding')
  assert.equal(formatModelSlug('minimax-m5'), 'MiniMax-M5')
  assert.equal(formatModelSlug('mimo-v3-pro'), 'MiMo-V3-Pro')
  assert.equal(formatModelSlug('grok-5'), 'Grok 5')
  assert.equal(formatModelSlug('hy4std'), 'Hy4')
  assert.equal(formatModelSlug('grok-code-fast-1'), 'Grok Build 0.1')
})

test('resolvePublicModelName：Qoder dfmodel 查活体 DeepSeek 适配器以跟进未来更新，且不触发无谓 listModels', async () => {
  let qoderListCalled = 0
  const ctx = {
    get: name => name === 'llm' ? {
      listProviders: () => [{ id: 'dsh-provider-qoder', name: 'Qoder' }, { id: 'deepseek-account', name: 'DeepSeek' }],
      resolveModelInfo: async (provider, model) => {
        if (provider === 'dsh-provider-qoder' && model === 'dfmodel') return { provider, id: model, name: 'DeepSeek-Flash' }
        if (provider === 'deepseek-account' && model === 'deepseek-flash') return { provider, id: model, name: 'DeepSeek-V4.2-Flash' }
        throw new Error('unexpected')
      },
      listModels: async () => { qoderListCalled++; return [] },
    } : undefined,
  }
  const resolved = await resolvePublicModelName(ctx, {
    modelSelection: { provider: 'dsh-provider-qoder', model: 'dfmodel' },
  })
  assert.equal(resolved, 'DeepSeek-V4.2-Flash')
  assert.equal(qoderListCalled, 0, 'Qoder 已返回展示名时不应调用 listModels 触发目录刷新')
})

test('resolvePublicModelName：Qoder 自身返回带版本号的新名字时直接信任，不被旧映射覆盖', async () => {
  const ctx = {
    get: name => name === 'llm' ? {
      listProviders: () => [{ id: 'dsh-provider-qoder' }],
      resolveModelInfo: async (provider, model) => {
        if (model === 'dfmodel') return { provider, id: model, name: 'DeepSeek-V5-Flash' }
        if (model === 'qmodel_latest') return { provider, id: model, name: 'Qwen5-Max' }
        return { provider, id: model, name: model }
      },
    } : undefined,
  }
  assert.equal(
    await resolvePublicModelName(ctx, { modelSelection: { provider: 'dsh-provider-qoder', model: 'dfmodel' } }),
    'DeepSeek-V5-Flash',
  )
  assert.equal(
    await resolvePublicModelName(ctx, { modelSelection: { provider: 'dsh-provider-qoder', model: 'qmodel_latest' } }),
    'Qwen5-Max',
  )
})

test('resolvePublicModelName：Codex 独立账号前缀自动剥离账号名，未入池或离线也正确还原', async () => {
  const accountModel = '~account:%5B%2254ab9a00-a522-499d-9517-fb52593b299b%22%2C%22user%22%2C%22user-On4VXz5EMaHloUzwlJwFLrE8%22%5D:gpt-6.2-sol'
  const ctxIndependentOnly = {
    get: name => name === 'llm' ? {
      resolveModelInfo: async (provider, model) => {
        if (model === accountModel) return { provider, id: model, name: 'work@example.com · GPT-6.2-Sol' }
        throw new Error('Account route unavailable')
      },
    } : undefined,
  }
  assert.equal(
    await resolvePublicModelName(ctxIndependentOnly, { modelSelection: { provider: 'codex', model: accountModel } }),
    'GPT-6.2-Sol',
  )

  const ctxFutureOffline = { get: () => undefined }
  assert.equal(
    await resolvePublicModelName(ctxFutureOffline, {
      modelSelection: { provider: 'codex', model: '~account:team-a:gpt-7.1-astra' },
    }),
    'GPT-7.1-Astra',
  )
})

test('resolvePublicModelName：缺失或异常适配器、仅回显原始 ID 与空上下文均可安全降级', async () => {
  const ctxBroken = {
    get: name => name === 'llm' ? {
      resolveModelInfo: async () => { throw new Error('offline') },
      listModels: async provider => [{ provider, id: 'mmodel_latest', name: 'MiniMax-M4.5' }],
    } : undefined,
  }
  assert.equal(
    await resolvePublicModelName(ctxBroken, { modelSelection: { provider: 'dsh-provider-qoder', model: 'mmodel_latest' } }),
    'MiniMax-M4.5',
  )
  assert.equal(
    await resolvePublicModelName({ get: () => undefined }, {
      modelSelection: { provider: 'dsh-provider-qoder', model: 'qmodel_latest' },
    }),
    'Qwen4-Max',
  )
  assert.equal(
    await resolvePublicModelName({ get: () => undefined }, {
      modelSelection: { provider: 'dsh-provider-qoder', model: 'auto' },
    }),
    'Qoder Auto',
  )
  assert.equal(
    await resolvePublicModelName({ get: () => undefined }, {}),
    '未知模型',
  )
})

test('apply 登记同步 variable 兜底并在 system-prompt/assemble 瀑布流异步写入公开模型名', async () => {
  const variables = new Map()
  const handlers = []
  const ctx = {
    get: name => name === 'llm' ? {
      resolveModelInfo: async (provider, model) => ({ provider, id: model, name: 'Anthropic: Claude Fable 5' }),
    } : undefined,
    systemPrompt: { variable: (name, provider) => variables.set(name, provider) },
    on: (event, fn) => {
      assert.equal(event, 'system-prompt/assemble')
      handlers.push(fn)
    },
  }
  applyModel(ctx)
  const syncValue = variables.get('model_name')?.({
    modelSelection: { provider: 'openrouter', model: 'anthropic/claude-fable-5' },
  })
  assert.equal(syncValue, 'Claude Fable 5')
  assert.equal(fallbackPublicModelName(ctx, {
    modelSelection: { provider: 'codex', model: '~account:u1:gpt-6.2-sol' },
  }), 'GPT-6.2-Sol')

  const assembly = { sections: [], contexts: [], variables: { model_name: syncValue } }
  const result = await handlers[0](assembly, {
    modelSelection: { provider: 'openrouter', model: 'anthropic/claude-fable-5' },
  }, async () => assembly)
  assert.equal(result.variables.model_name, 'Claude Fable 5')
})
