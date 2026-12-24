/**
 * 为 Pi 模式与 Pi-IM 解析并规范化当前模型名称（{{model_name}}）。
 *
 * 优先级：
 * 1. 实时调用当前 provider 的 llm.resolveModelInfo（自带热更新与最新发现目录）；
 *    若是订阅插件的 ~account:... 独立账号条目，剥离账号前缀与「标签 · 」头；
 *    同时清理 OpenRouter 厂商前缀、Bedrock 区域后缀、(latest)/(New) 等路由噪点。
 * 2. 若返回仍为无版本号别名（如 Qoder 的 DeepSeek-Flash）或原始代号（如 dfmodel），
 *    优先查活体 DeepSeek 适配器及 DSH 自带目录（dsh-llm-deepseek / pi-ai），自动随宿主跟进新版本。
 * 3. 仍未命中时，使用已知代号映射与按品牌规则的兜底格式化，兼容未来新型号。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { findPackageJSON } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const name = 'pi-mode-model'
export const inject = ['systemPrompt']

const ACCOUNT_MODEL_PREFIX = '~account:'
const FALLBACK_MODEL_NAME = '未知模型'
const LIVE_LOOKUP_TIMEOUT_MS = 800

const FIRST_PARTY_PI_AI_FILES = [
  'deepseek', 'openai', 'openai-codex', 'anthropic', 'google', 'google-vertex',
  'xai', 'moonshotai', 'moonshotai-cn', 'zai', 'zai-coding-cn',
  'minimax', 'minimax-cn', 'xiaomi', 'mistral',
  'qwen-token-plan', 'qwen-token-plan-cn', 'qwen-token-plan-individual',
  'ant-ling', 'meta',
]

const PROVIDER_TO_PI_AI = {
  codex: ['openai-codex', 'openai'],
  claude: ['anthropic'],
  grok: ['xai'],
  antigravity: ['google', 'anthropic'],
  copilot: ['github-copilot'],
  'deepseek-account': ['deepseek'],
  'deepseek-official': ['deepseek'],
  'deepseek-api-key': ['deepseek'],
}

// 仅作无版本号别名或适配器未返回展示名时的最后兜底；绝不覆盖适配器给出的具体带版本名称。
const UNVERSIONED_DEEPSEEK_ALIASES = {
  dfmodel: { lookupId: 'deepseek-flash', fallback: 'DeepSeek-V4.1-Flash' },
  'deepseek-flash': { lookupId: 'deepseek-flash', fallback: 'DeepSeek-V4.1-Flash' },
  'deepseek flash': { lookupId: 'deepseek-flash', fallback: 'DeepSeek-V4.1-Flash' },
  'deepseek flash latest': { lookupId: 'deepseek-flash', fallback: 'DeepSeek-V4.1-Flash' },
  dmodel: { lookupId: 'deepseek-v4-pro', fallback: 'DeepSeek-V4-Pro' },
  'deepseek-pro': { lookupId: 'deepseek-v4-pro', fallback: 'DeepSeek-V4-Pro' },
  'deepseek pro': { lookupId: 'deepseek-v4-pro', fallback: 'DeepSeek-V4-Pro' },
  'deepseek pro latest': { lookupId: 'deepseek-v4-pro', fallback: 'DeepSeek-V4-Pro' },
  'deepseek-reasoner': { lookupId: 'deepseek-v4-pro', fallback: 'DeepSeek-V4-Pro' },
}

const STATIC_CODENAME_FALLBACKS = {
  kmodel_latest: 'Kimi-K3.1-Pro',
  kmodel: 'Kimi-K2.8-Preview',
  gmodel_latest: 'GLM-5.4',
  gmodel: 'GLM-5.3',
  gfmodel: 'GLM-5.3-Flash',
  qmodel_latest: 'Qwen4-Max',
  qmodel_38max: 'Qwen3.8-Max',
  qfmodel: 'Qwen3.8-Flash',
  mmodel_latest: 'MiniMax-M4',
  mmodel: 'MiniMax-M3.1-Flash',
  jmodel: 'Step-5',
  cmodel: 'Cantus',
  'grok-code-fast-1': 'Grok Build 0.1',
  hy4: 'Hy4',
  hy4std: 'Hy4',
  'hy4-preview': 'Hy4',
}

const QODER_TIER_FALLBACKS = {
  auto: 'Qoder Auto',
  ultimate: 'Qoder Ultimate',
  performance: 'Qoder Performance',
  efficient: 'Qoder Efficient',
  lite: 'Qoder Lite',
}

const EXACT_LOWERCASE_MODELS = new Set(['o1', 'o1-pro', 'o3', 'o3-mini', 'o3-pro', 'o4-mini'])
const UPPERCASE_TOKENS = new Set(['ai', 'api', 'oss', 'vl', 'it', 'gguf', 'fp8', 'bf16'])

const nonEmpty = value => typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

/** 拆解 dsh-plugin-subscriptions 的 `~account:<encodedAccount>:<encodedModel>` 独立账号模型 ID。 */
export function unwrapAccountModelId(id) {
  if (typeof id !== 'string' || !id.startsWith(ACCOUNT_MODEL_PREFIX)) {
    return { isAccountEntry: false, modelId: typeof id === 'string' ? id : '' }
  }
  const rest = id.slice(ACCOUNT_MODEL_PREFIX.length)
  const parts = rest.split(':')
  if (parts.length !== 2) return { isAccountEntry: true, modelId: id }
  try {
    const account = decodeURIComponent(parts[0])
    const modelId = decodeURIComponent(parts[1])
    if (!modelId) return { isAccountEntry: true, modelId: id }
    return { isAccountEntry: true, ...(account ? { account } : {}), modelId }
  } catch {
    return { isAccountEntry: true, modelId: id }
  }
}

/** 剥离各家模型 ID 中的账户路径、区域、供应商前缀与路由标签，得到裸模型标识。 */
export function stripRawModelAffixes(rawId) {
  let id = unwrapAccountModelId(rawId).modelId.trim()
  if (!id) return ''
  id = id.replace(/^(?:global|cn|us|eu|apac|au|ca|in|jp):/i, '')
  id = id.replace(/:(?:free|beta|exacto|nitro|floor|extended|thinking|batch)$/i, '')
  if (id.includes('/')) id = id.slice(id.lastIndexOf('/') + 1)
  id = id.replace(/^(?:apac|au|ca|eu|global|in|jp|us|us-gov)\./i, '')
  id = id.replace(/^(?:ai21|amazon|anthropic|cohere|deepseek|google|meta|mistral|moonshot|moonshotai|openai|qwen|stability|twelvelabs|writer|xai|zai)\./i, '')
  id = id.replace(/(?:-v\d+)?:\d+$/i, '')
  return id.trim()
}

/** 生成用于匹配目录的候选小写 ID（处理 v4p1、点号/横杠混写及后缀变体）。 */
export function catalogLookupVariants(rawId) {
  const base = stripRawModelAffixes(rawId).toLowerCase()
  if (!base) return []
  const variants = []
  const add = value => {
    if (value && !variants.includes(value)) variants.push(value)
  }
  add(base)
  add(base.replace(/(\d)p(\d)/g, '$1.$2'))
  for (const value of [...variants]) {
    if (value.startsWith('claude-')) {
      add(value.replace(/(\d)\.(\d)/g, '$1-$2'))
      add(value.replace(/(\d)-(\d)(?!\d{2})/g, '$1.$2'))
    }
  }
  for (const value of [...variants]) {
    if (/^(?:claude|gemini|gpt|deepseek)-/.test(value)) {
      add(value.replace(/-(?:thinking|free|sg)$/, ''))
    }
  }
  for (const value of [...variants]) {
    add(value.replace(/-\d{8}$/, ''))
  }
  return variants
}

/** 清理适配器或目录返回的展示名里的账号前缀、OpenRouter 厂商前缀、区域与指针标签。 */
export function cleanModelDisplayName(displayName, { isAccountEntry = false } = {}) {
  let text = typeof displayName === 'string' ? displayName.trim() : ''
  if (!text) return ''

  if (isAccountEntry && text.includes(' · ')) {
    text = text.slice(text.lastIndexOf(' · ') + 3).trim()
  }

  const vendorPrefix = /^([A-Za-z][A-Za-z0-9. -]{1,24}):\s+(.+)$/.exec(text)
  if (vendorPrefix) {
    const vendor = vendorPrefix[1].trim()
    const rest = vendorPrefix[2].trim()
    text = /^deepseek$/i.test(vendor) && /^r\d/i.test(rest) ? `DeepSeek ${rest}` : rest
  }

  const routerLatest = /^.+?\bLatest\s*\(([^)]+)\)$/i.exec(text)
  if (routerLatest) text = routerLatest[1].trim()

  while (true) {
    const next = text
      .replace(/\s*\((?:APAC|AU|CA|EU|Global|GovCloud|India|JP|US|US Gov|latest|New|free|Beta|batch)\)$/i, '')
      .replace(/\s*(?:系列)?\s*[（(]Qoder[)）]$/i, '')
      .trim()
    if (next === text) break
    text = next
  }

  return text
}

function isExactLowercaseModel(text) {
  return EXACT_LOWERCASE_MODELS.has(text) || /^o\d+(?:-(?:mini|pro|preview))?$/i.test(text)
}

function needsEnrichmentOrFormatting(cleanedName, rawId, underlyingId) {
  if (!cleanedName) return true
  if (cleanedName.includes('/') || cleanedName.includes(':') || cleanedName.startsWith(ACCOUNT_MODEL_PREFIX)) return true
  const lower = cleanedName.toLowerCase()
  if (Object.hasOwn(UNVERSIONED_DEEPSEEK_ALIASES, lower)) return true
  if (Object.hasOwn(STATIC_CODENAME_FALLBACKS, lower)) return true
  if (isExactLowercaseModel(lower)) return false
  if (lower === rawId.toLowerCase() || lower === underlyingId.toLowerCase()) {
    return cleanedName === cleanedName.toLowerCase()
  }
  return cleanedName === cleanedName.toLowerCase()
}

function titleToken(token) {
  if (!token) return ''
  const lower = token.toLowerCase()
  if (UPPERCASE_TOKENS.has(lower)) return lower.toUpperCase()
  if (/^\d+(?:\.\d+)?[bm]$/i.test(lower)) return lower.toUpperCase()
  if (/^a\d+b$/i.test(lower)) return lower.toUpperCase()
  if (/^v\d+(?:\.\d+)?$/i.test(lower)) return lower.toUpperCase()
  if (/^r\d+(?:\.\d+)?$/i.test(lower)) return lower.toUpperCase()
  if (/^k\d+(?:\.\d+)?$/i.test(lower)) return lower.toUpperCase()
  if (/^m\d+(?:\.\d+)?$/i.test(lower)) return lower.toUpperCase()
  if (lower === 'flashx') return 'FlashX'
  if (lower === 'highspeed') return 'HighSpeed'
  return token[0].toUpperCase() + token.slice(1)
}

/** 按主流模型系列命名惯例，将未命中的裸模型 ID 规范化为可读公开名称。 */
export function formatModelSlug(rawId) {
  let id = stripRawModelAffixes(rawId)
  if (!id) return ''
  if (/^(?:claude|gemini|gpt|deepseek)-/i.test(id)) {
    id = id.replace(/-(?:thinking|free|sg)$/i, '')
  }
  const lower = id.toLowerCase()
  if (/^o\d+(?:-(?:mini|pro|preview))?$/i.test(lower)) return lower
  if (Object.hasOwn(STATIC_CODENAME_FALLBACKS, lower)) return STATIC_CODENAME_FALLBACKS[lower]

  const cleaned = id.replace(/(\d)p(\d)/gi, '$1.$2')
  const parts = cleaned.split(/[-_]+/).filter(Boolean)
  if (!parts.length) return id
  const head = parts[0].toLowerCase()

  if (head === 'gpt') {
    const rest = parts.slice(1).map(token => {
      if (/^\d+o$/i.test(token)) return token.toLowerCase()
      return titleToken(token)
    })
    return ['GPT', ...rest].join('-')
  }

  if (head === 'claude') {
    const trimmed = /^\d{8}$/.test(parts[parts.length - 1]) ? parts.slice(0, -1) : parts
    const joined = trimmed.slice(1).join('-').replace(/(\d)-(\d)(?!\d{2})/g, '$1.$2')
    return ['Claude', ...joined.split('-').map(titleToken)].join(' ')
  }

  if (head === 'gemini') {
    return ['Gemini', ...parts.slice(1).map(titleToken)].join(' ')
  }

  if (head === 'deepseek') {
    return ['DeepSeek', ...parts.slice(1).map(titleToken)].join('-')
  }

  if (head.startsWith('qwen')) {
    const ver = head.slice(4)
    const first = ver ? `Qwen${ver}` : 'Qwen'
    const rest = parts.slice(1)
    if (!ver && rest.length > 0 && /^\d+(?:\.\d+)?$/.test(rest[0])) {
      return [`Qwen${rest[0]}`, ...rest.slice(1).map(titleToken)].join('-')
    }
    return [first, ...rest.map(titleToken)].join('-')
  }

  if (head === 'glm') return ['GLM', ...parts.slice(1).map(titleToken)].join('-')
  if (head === 'kimi') {
    if (parts[1]?.toLowerCase() === 'for') return ['Kimi', ...parts.slice(1).map(titleToken)].join(' ')
    return ['Kimi', ...parts.slice(1).map(titleToken)].join('-')
  }
  if (head === 'minimax') return ['MiniMax', ...parts.slice(1).map(titleToken)].join('-')
  if (head === 'mimo') return ['MiMo', ...parts.slice(1).map(titleToken)].join('-')
  if (head === 'step') return ['Step', ...parts.slice(1).map(titleToken)].join('-')
  if (head === 'grok') return ['Grok', ...parts.slice(1).map(titleToken)].join(' ')

  return parts.map(titleToken).join(' ')
}

const catalogCache = new Map()

function readPiAiCatalogData(anchor) {
  const byProvider = new Map()
  const byId = new Map()
  try {
    let piAiManifest
    try {
      const owner = pathToFileURL(findPackageJSON('@deepseek-ai/dsh-llm-pi-ai', anchor))
      piAiManifest = findPackageJSON('@earendil-works/pi-ai', owner)
    } catch {
      piAiManifest = findPackageJSON('@earendil-works/pi-ai', anchor)
    }
    if (!piAiManifest) return { byProvider, byId }
    const dataDir = join(dirname(piAiManifest), 'dist', 'providers', 'data')
    if (!existsSync(dataDir)) return { byProvider, byId }
    const files = readdirSync(dataDir).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
    const ordered = [
      ...FIRST_PARTY_PI_AI_FILES.filter(name => files.includes(name)),
      ...files.filter(name => !FIRST_PARTY_PI_AI_FILES.includes(name)).sort(),
    ]
    for (const providerName of ordered) {
      let data
      try {
        data = JSON.parse(readFileSync(join(dataDir, `${providerName}.json`), 'utf8'))
      } catch {
        continue
      }
      const table = new Map()
      for (const group of Object.values(data ?? {})) {
        for (const [key, entry] of Object.entries(group ?? {})) {
          if (!key.startsWith('chat:') || (entry?.type ?? 'chat') !== 'chat') continue
          const id = nonEmpty(entry?.id)?.toLowerCase()
          const rawName = nonEmpty(entry?.name)
          if (!id || !rawName) continue
          const clean = cleanModelDisplayName(rawName)
          if (!clean) continue
          if (clean.toLowerCase() === id && clean === clean.toLowerCase() && !isExactLowercaseModel(id)) continue
          if (!table.has(id)) table.set(id, clean)
          if (!byId.has(id)) byId.set(id, clean)
        }
      }
      byProvider.set(providerName, table)
    }
  } catch { /* 宿主未随包提供 pi-ai 数据时退回在线适配器与兜底逻辑。 */ }
  return { byProvider, byId }
}

async function loadDeepSeekDefaults(anchor) {
  const map = new Map()
  try {
    const manifest = findPackageJSON('@deepseek-ai/dsh-llm-deepseek', anchor)
    if (!manifest) return map
    const mod = await import(pathToFileURL(join(dirname(manifest), 'lib', 'index.js')).href)
    const models = mod?.resolveAdapterOptions?.({})?.models ?? []
    for (const entry of models) {
      const id = nonEmpty(entry?.id)?.toLowerCase()
      const clean = cleanModelDisplayName(entry?.name)
      if (id && clean) map.set(id, clean)
    }
  } catch { /* 缺少官方 deepseek 包时改走 pi-ai 或兜底表。 */ }
  return map
}

async function getInstalledCatalogs(installAnchor) {
  const anchor = installAnchor ? pathToFileURL(installAnchor).href : import.meta.url
  if (!catalogCache.has(anchor)) {
    catalogCache.set(anchor, (async () => {
      const [deepseekDefaults, piAi] = await Promise.all([
        loadDeepSeekDefaults(anchor),
        Promise.resolve(readPiAiCatalogData(anchor)),
      ])
      return { deepseekDefaults, ...piAi }
    })())
  }
  return catalogCache.get(anchor)
}

function lookupInInstalledCatalogs(catalogs, provider, candidateId) {
  const variants = catalogLookupVariants(candidateId)
  if (!variants.length) return undefined

  for (const variant of variants) {
    const ds = catalogs.deepseekDefaults.get(variant)
    if (ds) return ds
  }

  const providerKey = nonEmpty(provider)?.toLowerCase()
  const hintedProviders = providerKey
    ? [...(PROVIDER_TO_PI_AI[providerKey] ?? []), providerKey]
    : []
  for (const name of hintedProviders) {
    const table = catalogs.byProvider.get(name)
    if (!table) continue
    for (const variant of variants) {
      const hit = table.get(variant)
      if (hit) return hit
    }
  }

  for (const variant of variants) {
    const hit = catalogs.byId.get(variant)
    if (hit) return hit
  }
  return undefined
}

async function withBoundedSignal(signal, run) {
  if (signal?.aborted) throw signal.reason
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('model lookup timeout')), LIVE_LOOKUP_TIMEOUT_MS)
  timer.unref?.()
  try {
    return await Promise.race([
      Promise.resolve().then(() => run(controller.signal)),
      new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
      }),
    ])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function resolveSafe(llm, provider, modelId, signal) {
  if (typeof llm?.resolveModelInfo !== 'function' || !provider || !modelId) return undefined
  try {
    return await withBoundedSignal(signal, bounded => llm.resolveModelInfo(provider, modelId, bounded))
  } catch (error) {
    if (signal?.aborted) throw error
    return undefined
  }
}

async function resolveFromLiveDeepSeek(llm, lookupId, signal) {
  if (typeof llm?.listProviders !== 'function') return undefined
  let providers
  try {
    providers = llm.listProviders()
  } catch {
    return undefined
  }
  const candidates = providers
    .map(entry => entry?.id)
    .filter(id => typeof id === 'string' && /^(?:deepseek-account|deepseek-official|deepseek-api-key|deepseek)$/i.test(id))
  for (const dsProvider of candidates) {
    const info = await resolveSafe(llm, dsProvider, lookupId, signal)
    const cleaned = cleanModelDisplayName(info?.name)
    if (cleaned && /\d/.test(cleaned) && cleaned.toLowerCase() !== lookupId.toLowerCase()) {
      return cleaned
    }
  }
  return undefined
}

async function resolveFromListModels(llm, provider, targetIds, signal) {
  if (typeof llm?.listModels !== 'function' || !provider) return undefined
  try {
    const listed = await withBoundedSignal(signal, () => llm.listModels(provider))
    if (!Array.isArray(listed)) return undefined
    for (const id of targetIds) {
      const match = listed.find(item => item?.id === id && nonEmpty(item?.name))
      if (match) return match.name
    }
  } catch (error) {
    if (signal?.aborted) throw error
  }
  return undefined
}

function echoedRawId(name, rawId, underlying) {
  if (!name) return true
  const lower = name.toLowerCase()
  return lower === rawId.toLowerCase() || lower === underlying.toLowerCase()
}

function extractSelection(ctx, context) {
  const header = context?.session?.requestHeader?.()?.config
  const current = context?.agent?.model?.current?.()
  const fallbackDefault = (!context?.modelSelection && !current && !context?.agent?.options && !header)
    ? ctx?.get?.('agentDefaultModel')?.currentSelection?.()
    : undefined
  const provider = nonEmpty(context?.modelSelection?.provider)
    ?? nonEmpty(current?.provider)
    ?? nonEmpty(context?.agent?.options?.provider)
    ?? nonEmpty(header?.provider)
    ?? nonEmpty(fallbackDefault?.provider)
  const rawModel = nonEmpty(context?.modelSelection?.model)
    ?? nonEmpty(current?.model)
    ?? nonEmpty(context?.agent?.options?.model)
    ?? nonEmpty(header?.model)
    ?? nonEmpty(fallbackDefault?.model)
  return { provider, rawModel }
}

/** 同步兜底：在异步 assemble 之外直接读取 variable('model_name') 时提供可读名称。 */
export function fallbackPublicModelName(ctx, context) {
  const { provider, rawModel } = extractSelection(ctx, context)
  if (!rawModel) return FALLBACK_MODEL_NAME
  const { isAccountEntry, modelId: underlying } = unwrapAccountModelId(rawModel)
  const lower = stripRawModelAffixes(underlying).toLowerCase()
  if (/qoder/i.test(provider ?? '') && Object.hasOwn(QODER_TIER_FALLBACKS, lower)) {
    return QODER_TIER_FALLBACKS[lower]
  }
  if (Object.hasOwn(UNVERSIONED_DEEPSEEK_ALIASES, lower)) {
    return UNVERSIONED_DEEPSEEK_ALIASES[lower].fallback
  }
  if (Object.hasOwn(STATIC_CODENAME_FALLBACKS, lower)) {
    return STATIC_CODENAME_FALLBACKS[lower]
  }
  if (isAccountEntry || lower === rawModel.toLowerCase() || rawModel.includes('/')) {
    return formatModelSlug(underlying) || FALLBACK_MODEL_NAME
  }
  return cleanModelDisplayName(rawModel, { isAccountEntry }) || formatModelSlug(underlying) || FALLBACK_MODEL_NAME
}

/** 异步解析当前模型的公开通行名称（实时适配器优先，再回退宿主目录与规则格式化）。 */
export async function resolvePublicModelName(ctx, context, { installAnchor } = {}) {
  const { provider, rawModel } = extractSelection(ctx, context)
  if (!rawModel) return FALLBACK_MODEL_NAME

  const signal = context?.signal
  const { isAccountEntry, modelId: underlying } = unwrapAccountModelId(rawModel)
  const llm = ctx?.get?.('llm')

  let resolvedName = ''
  if (llm && provider) {
    if (isAccountEntry) {
      // 优先查当前选中的独立账号条目并剥离「标签 · 」，失败或只回显原始 ID 时再尝试底层 pooled 条目。
      const accountInfo = await resolveSafe(llm, provider, rawModel, signal)
      const accountClean = cleanModelDisplayName(accountInfo?.name, { isAccountEntry: true })
      if (accountClean && !echoedRawId(accountClean, rawModel, underlying)) {
        resolvedName = accountClean
      } else {
        const pooledInfo = await resolveSafe(llm, provider, underlying, signal)
        const pooledClean = cleanModelDisplayName(pooledInfo?.name)
        resolvedName = pooledClean || accountClean
      }
    } else {
      const info = await resolveSafe(llm, provider, rawModel, signal)
      resolvedName = cleanModelDisplayName(info?.name)
    }

    // 仅在 resolveModelInfo 缺失或仅回显裸 ID 时才回查 listModels，避免每次都触发目录网络刷新。
    if (!resolvedName || echoedRawId(resolvedName, rawModel, underlying)) {
      const targets = isAccountEntry ? [underlying, rawModel] : [rawModel]
      const listedName = await resolveFromListModels(llm, provider, targets, signal)
      const listedClean = cleanModelDisplayName(listedName, { isAccountEntry })
      if (listedClean && !echoedRawId(listedClean, rawModel, underlying)) {
        resolvedName = listedClean
      }
    }
  }

  if (resolvedName && !needsEnrichmentOrFormatting(resolvedName, rawModel, underlying)) {
    return resolvedName
  }

  const anchor = installAnchor ?? ctx?.get?.('profileContext')?.installAnchor
  const aliasKey = (resolvedName || stripRawModelAffixes(underlying)).toLowerCase()
  const deepSeekAlias = UNVERSIONED_DEEPSEEK_ALIASES[aliasKey]
  if (deepSeekAlias) {
    const liveDs = llm ? await resolveFromLiveDeepSeek(llm, deepSeekAlias.lookupId, signal) : undefined
    if (liveDs) return liveDs
    const catalogs = await getInstalledCatalogs(anchor)
    const catalogHit = lookupInInstalledCatalogs(catalogs, 'deepseek', deepSeekAlias.lookupId)
    if (catalogHit) return catalogHit
    return deepSeekAlias.fallback
  }

  // Qoder 的档位名（auto 等）会与公开目录里同名的别家模型撞上，先认自己的。
  const lower = stripRawModelAffixes(underlying).toLowerCase()
  if (/qoder/i.test(provider ?? '') && Object.hasOwn(QODER_TIER_FALLBACKS, lower)) {
    return QODER_TIER_FALLBACKS[lower]
  }

  const catalogs = await getInstalledCatalogs(anchor)
  const catalogHit = lookupInInstalledCatalogs(catalogs, provider, underlying)
  if (catalogHit) return catalogHit

  if (Object.hasOwn(STATIC_CODENAME_FALLBACKS, lower)) {
    return STATIC_CODENAME_FALLBACKS[lower]
  }

  return formatModelSlug(underlying) || resolvedName || underlying || FALLBACK_MODEL_NAME
}

export function apply(ctx) {
  ctx.systemPrompt.variable('model_name', context => fallbackPublicModelName(ctx, context))
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const modelName = await resolvePublicModelName(ctx, context)
    if (assembly?.variables && typeof assembly.variables === 'object') {
      assembly.variables.model_name = modelName
    }
    const result = await next()
    if (result?.variables && typeof result.variables === 'object' && !nonEmpty(result.variables.model_name)) {
      result.variables.model_name = modelName
    }
    return result
  })
}
