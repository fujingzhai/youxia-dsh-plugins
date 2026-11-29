import { readFileSync } from 'node:fs'
import { findPackageJSON } from 'node:module'
import { pathToFileURL } from 'node:url'
import { SlotPool } from './codemode-slots.js'

export const modelTool = 'pi_plus_model'
const operations = { classify: 'classifier', generateImages: 'image' }
const types = new Set(['chat', 'image', 'classifier'])
const slots = new SlotPool(4)
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const image = block => object(block) && block.type === 'image' &&
  typeof block.data === 'string' && /^image\/(png|jpeg|webp|gif)$/.test(block.mimeType)
const info = model => ({ type: model.type ?? 'chat', provider: model.provider, id: model.id,
  name: model.name, api: model.api, input: model.input ?? ['text'],
  ...(model.contextWindow != null && { contextWindow: model.contextWindow }) })

const runtimes = new Map()
function loadModels(installAnchor) {
  const anchor = installAnchor ? pathToFileURL(installAnchor).href : import.meta.url
  if (!runtimes.has(anchor)) runtimes.set(anchor, (async () => {
    // Resolve from DSH's adapter, not the user profile's plugin node_modules.
    let builtinModels
    try {
      const owner = pathToFileURL(findPackageJSON('@deepseek-ai/dsh-llm-pi-ai', anchor))
      const manifest = pathToFileURL(findPackageJSON('@earendil-works/pi-ai', owner))
      const exports = JSON.parse(readFileSync(manifest, 'utf8')).exports
      // Pi AI only exports this entry under the ESM import condition.
      const entry = exports?.['./providers/all']?.import ?? exports?.['./providers/*']?.import?.replace('*', 'all')
      if (entry?.startsWith('./')) builtinModels = (await import(new URL(entry, manifest))).builtinModels
    } catch { /* The host may omit Pi AI or ship only the legacy chat API. */ }
    if (typeof builtinModels !== 'function') throw new Error('models requires a DSH installation with Pi AI model-registry support.')
    const models = builtinModels({ authContext: { env: async () => undefined, exists: async () => false } })
    if (typeof models.getModelsOfType !== 'function' || typeof models.classify !== 'function' || typeof models.generateImages !== 'function') {
      throw new Error('The host Pi AI does not provide classifier and image model APIs.')
    }
    return models
  })())
  return runtimes.get(anchor)
}

function classifierContext(context) {
  if (!object(context?.state) || !object(context?.questions) || !Object.keys(context.questions).length ||
      (context.images != null && (!Array.isArray(context.images) || !context.images.every(image)))) {
    throw new Error('models.classify() expects object state, typed questions and optional image blocks.')
  }
  for (const q of Object.values(context.questions)) {
    if (!object(q) || typeof q.instructions !== 'string' ||
        !(q.type === 'bool' && typeof q.criteria?.true === 'string' && typeof q.criteria?.false === 'string' ||
          q.type === 'score' && Array.isArray(q.criteria) && q.criteria.length >= 2 && q.criteria.every(x => typeof x === 'string') ||
          q.type === 'choice' && object(q.criteria) && Object.keys(q.criteria).length >= 2 && Object.values(q.criteria).every(x => typeof x === 'string'))) {
      throw new Error('Invalid classifier question (expected bool, choice or score with criteria).')
    }
  }
  return { state: context.state, questions: context.questions, ...(context.images && { images: context.images }) }
}

function imageInput(context, options) {
  if (!Array.isArray(context?.input) || !context.input.length || !context.input.every(b =>
    image(b) || object(b) && b.type === 'text' && typeof b.text === 'string')) {
    throw new Error('models.generateImages() expects a nonempty input array of text and image blocks.')
  }
  const safe = {}
  if (options != null) {
    if (!object(options)) throw new Error('Image options must be an object.')
    for (const [key, value] of Object.entries(options)) {
      if (!['size', 'aspectRatio'].includes(key) || typeof value !== 'string' || value.length > 40) {
        throw new Error('Image options accept only string size and aspectRatio.')
      }
      safe[key] = value
    }
  }
  return [{ input: context.input }, safe]
}

export function modelAccess(routes, { installAnchor, load = () => loadModels(installAnchor), env = process.env } = {}) {
  const providers = new Map(routes.map(r => [r.provider, r.apiKeyEnv]))
  const keyFor = provider => providers.has(provider) ? env[providers.get(provider)]?.trim() : undefined
  let ready
  const getRuntime = () => ready ??= load()
  function check(type, provider) {
    if (!types.has(type) || (provider != null && typeof provider !== 'string')) throw new Error('Expected chat, image or classifier and an optional provider.')
  }
  async function list(type, provider, available) {
    check(type, provider)
    if (provider && !providers.has(provider)) return []
    return (await getRuntime()).getModelsOfType(type, provider ?? undefined)
      .filter(m => providers.has(m.provider) && (!available || keyFor(m.provider))).map(info)
  }
  async function find(type, provider, id) {
    check(type, provider)
    if (typeof provider !== 'string' || typeof id !== 'string') throw new Error('Expected provider and id strings.')
    return providers.has(provider) ? (await getRuntime()).getModelOfType(type, provider, id) : undefined
  }
  return {
    globals(dispatch) {
      if (!providers.size || !dispatch) return []
      const call = method => ([model, context, options], child) => {
        const { provider, id } = model ?? {}
        if (typeof provider !== 'string' || typeof id !== 'string' || context === undefined) {
          throw new Error(`models.${method}() expects a model with provider and id, and a context.`)
        }
        return dispatch({ method, model: { provider, id }, context, ...(options !== undefined && { options }) }, child)
      }
      return [
        ['getModelsOfType', ([t, p]) => list(t, p, false)],
        ['getAvailableOfType', ([t, p]) => list(t, p, true)],
        ['getModelOfType', async ([t, p, id]) => { const model = await find(t, p, id); return model && info(model) }],
        ['classify', call('classify')], ['generateImages', call('generateImages')],
      ].map(([name, execute]) => ({ name: 'models.' + name, spread: true, execute }))
    },
    // Dispatch through the registered host tool only, after its policy and approval.
    async run({ method, model, context, options }, signal) {
      signal.throwIfAborted()
      if (!Object.hasOwn(operations, method)) throw new Error('Unknown Code Mode model method.')
      const type = operations[method], { provider, id } = model
      const key = keyFor(provider), resolved = key && await find(type, provider, id)
      if (!resolved) throw new Error(`Choose an explicitly configured model with models.getAvailableOfType("${type}").`)
      const [input, safeOptions] = type === 'image' ? imageInput(context, options) : [classifierContext(context), {}]
      const release = await slots.acquire(signal, Infinity)
      try {
        signal.throwIfAborted()
        const result = await (await getRuntime())[method](resolved, input, { ...safeOptions, apiKey: key, signal })
        return typeof result.errorMessage === 'string' ? { ...result, errorMessage: result.errorMessage.replaceAll(key, '[redacted]') } : result
      } catch (error) {
        throw new Error((error instanceof Error ? error.message : String(error)).replaceAll(key, '[redacted]'))
      } finally { release() }
    },
  }
}
