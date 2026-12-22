import { discovery, makeCatalog, scriptIndex } from './codemode-catalog.js'
import { installExposure } from './codemode-exposure.js'
import { modelAccess, modelTool } from './codemode-models.js'
import { boundOutput, errorText, reportText, scriptText } from './codemode-output.js'
import { DispatchQueue } from './codemode-queue.js'
import { SlotPool } from './codemode-slots.js'
import { codemodeSettings, currentSettings, findPresetChannel } from './settings.js'
import { shellTool } from './shell.js'

export const name = 'pi-codemode'
export const inject = ['tools', 'systemPrompt']
const maxCalls = 128
const storeRecord = 'plugin:dsh-pi-mode/codemode-store'
const resultRecord = 'plugin:dsh-pi-mode/codemode-result'
const workers = new SlotPool(4)
const defaults = codemodeSettings()
const now = start => Math.max(0, Math.round(performance.now() - start))
const safeError = error => errorText(error).slice(0, 2200)

function readStore(stores, session) {
  let state = stores.get(session)
  if (!state) {
    state = { cursor: 0, values: Object.create(null) }
    stores.set(session, state)
  }
  for (; state.cursor < session.seq; state.cursor++) {
    const event = session.eventAt(state.cursor)
    if (event.type !== storeRecord || event.ignorable !== true) continue
    const writes = event.data
    if (!writes?.set || typeof writes.set !== 'object' || Array.isArray(writes.set) ||
      !Array.isArray(writes.delete) || writes.delete.some(key => typeof key !== 'string')) continue
    for (const key of writes.delete) delete state.values[key]
    Object.assign(state.values, writes.set)
  }
  return state.values
}

function dispatchChild({ ctx, exec, pipeline, queue, createUserMessage, scopeTarget }, input, record, trace, value) {
  const started = performance.now()
  return queue.submit(() => pipeline.executionMode(input).kind, async () => {
    input.signal.throwIfAborted()
    exec.agent.session.append('tool/ptc-dispatch-start', record)
    const prepared = await pipeline.prepare(input)
    return { prepared, body: prepared.kind === 'dispatch' ? pipeline.dispatch(prepared.exec) : prepared }
  }, async (prepared, outcome) => {
    const result = await pipeline.complete(prepared.exec, outcome)
    trace.status = result.isError
      ? (input.signal.aborted || /^(?:ABORTED|ABORTED_BEFORE_DISPATCH)$/.test(result.error?.info?.code ?? '') ? 'cancelled' : 'error')
      : 'ok'
    if ((input.name === 'bash' || input.name === 'pwsh') && Number.isInteger(result.value?.exitCode)) trace.exitCode = result.value.exitCode
    if (input.name === modelTool && !result.isError) {
      const response = result.value
      trace.status = response.stopReason === 'stop' ? 'ok' : response.stopReason === 'aborted' ? 'cancelled' : 'error'
      const cost = response.usage?.cost
      if (Number.isFinite(cost?.totalFromProvider ?? cost?.total)) trace.costUsd = cost.totalFromProvider ?? cost.total
      if (Number.isInteger(response.usage?.totalTokens)) trace.tokens = response.usage.totalTokens
    }
    const dispatch = { exec, agent: exec.agent, subCallId: input.callId, name: input.name,
      isError: result.isError, content: result.content }
    let logged
    try {
      logged = await ctx.waterfall(scopeTarget(ctx.tools, exec.agent), 'tools/ptc-dispatch-log',
        dispatch, () => Promise.resolve(result.content))
    } catch {
      logged = [{ type: 'text', text: '(dispatch log content unavailable)' }]
    }
    exec.agent.session.append('tool/ptc-dispatch', { ...record, content: logged, isError: result.isError,
      ...(result.meta && { meta: result.meta }), ...(result.error?.info && { error: result.error.info }) })
    for (const context of result.additionalContexts ?? []) exec.deferContext(context)
    if (result.concludesTurn) exec.concludeTurn()
    if (result.isError) throw new Error(input.name + ': ' + result.error.message)
    if (result.content.some(block => block.type === 'image')) {
      exec.deferContext(createUserMessage({ content: result.content, source: { kind: 'ptc-mode' } }))
    }
    return value(result)
  }, input.signal).catch(error => {
    if (trace.status === 'running' || trace.status === 'ok') trace.status = input.signal.aborted ? 'cancelled' : 'error'
    throw error
  }).finally(() => { trace.durationMs = now(started) })
}

async function forwardScriptImages(ctx, exec, images, createUserMessage) {
  const selection = exec.agent.session.requestHeader()?.config
  const provider = selection?.provider ?? exec.agent.options.provider
  const model = selection?.model ?? exec.agent.options.model
  const route = await ctx.get('llm')?.resolveModelInfo(provider, model, exec.signal)
  if (!route?.inputModalities?.includes('image')) throw new Error('image() requires an image-capable model.')
  const attachments = ctx.get('attachments')
  if (!attachments) throw new Error('image() requires a DSH attachment store.')
  exec.signal.throwIfAborted()
  const refs = await attachments.saveImages(images.map(image => ({
    data: Buffer.from(image.data, 'base64'), mediaType: image.mimeType,
  })))
  exec.signal.throwIfAborted()
  const content = refs.map(attachment => ({ type: 'image', attachment }))
  exec.deferContext(createUserMessage({ content, source: { kind: 'ptc-mode' } }))
}

// Tools exist only as tools.<name>; host globals return promises. Keep both visible in every call example.
export const codemodeDescription = (shell, storeHint = '') =>
  'Run a JavaScript async function body in QuickJS (no Node, filesystem, network or timers). '
  + 'Before first use, return await api("read", "web_fetch") for compact signatures. Also accepts MCP namespaces, "server.tool" or {query,namespace?}. '
  + 'ALL_TOOLS is [{name,description}]. For details use await describeTool(name), await describeNamespace(name) or await searchTools(query,{limit,namespace}). '
  + 'Call await tools.<name>({...args}). Calls return JSON or text and reject on failure. '
  + 'tools.' + shell + ' needs description. Check exitCode and stdout.text/stderr.text. Prefer direct file edits when available. '
  + 'Await all work. Completed effects persist on failure. Filter with JS, emit via return, text(value) or image(block).'
  + storeHint
  + '\nOptional first line: // @options: {"timeout_ms":120000,"max_output_tokens":2000}'

export function codemodeRules(config = defaults, definitions = []) {
  if (config?.mode === 'off') return ''
  const mode = config?.mode === 'only' ? 'only' : 'on'
  const deferred = Array.isArray(config?.deferredMcp) && config.deferredMcp.length > 0
  const rules = '- 多个独立的 read、web_search、web_fetch 优先用 codemode + Promise.allSettled，只回传命中、出处和失败项；有依赖就按顺序处理。'
    + (mode === 'only'
      ? '除独立声明的工具外，用脚本的工具目录查找和调用。'
      : '单次操作和手写代码／正文修改直接调用原生工具，不在脚本里拼大段内容改文件。'
        + (deferred ? '已收纳的 MCP 工具在脚本目录中查找和调用。' : ''))
  const models = definitions.some(d => d.name === modelTool)
    ? '- 用 await models.getAvailableOfType(type) 查可用模型（type 为 "classifier" 或 "image"）。await models.classify(model, context) 和 await models.generateImages(model, context) 会发送数据给供应商并可能计费。' : ''
  return [rules, scriptIndex(definitions, config), models].filter(Boolean).join('\n') + '\n'
}

// A bare catalog name is the usual slip from other Code Mode conventions; QuickJS gives no hint.
export function bareToolHint(error, catalog) {
  const name = /ReferenceError: ([\w$]+) is not defined/.exec(error ?? '')?.[1]
  return name && catalog?.has(name) ? `\nTools are not globals. Call await tools.${name}({...}).` : ''
}

// 沙箱对脚本目录之外的名字只说“不存在”。工具其实在、只是没加载或只能直调时，补上下一步。
// 脚本常用 allSettled 收集失败，所以报错和输出都要看。
export function missingToolHints(text, missing) {
  const names = [...String(text ?? '').matchAll(/\btools\.([\w$.-]+) does not exist\./g)].map(match => match[1])
  return [...new Set(names.map(missing).filter(Boolean))].join('\n')
}

const reportSchema = { type: 'object', additionalProperties: false, properties: {
  output: { type: 'string', required: true }, status: { type: 'string', required: true },
  durationMs: { type: 'integer', required: true }, calls: { type: 'array', required: true, items: {
    type: 'object', additionalProperties: false, properties: {
      index: { type: 'integer', required: true }, name: { type: 'string', required: true },
      status: { type: 'string', required: true }, durationMs: { type: 'integer', required: true },
      exitCode: { type: 'integer' }, model: { type: 'string' }, costUsd: { type: 'number' }, tokens: { type: 'integer' },
    },
  } },
  outputTruncated: { type: 'boolean' }, fullOutputPath: { type: 'string' },
} }

// 0.2.3-alpha.4 起插件记录的读写移到 dsh-session-store；旧宿主仍在 dsh-session。
async function sessionRecords() {
  for (const name of ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session']) {
    try {
      const module = await import(name)
      if (typeof module.appendPluginRecord === 'function') return module
    } catch { /* 宿主没有这个包，试下一个。 */ }
  }
  return {}
}

export async function apply(ctx, config) {
  const [{ defineTool, projectToolSchema }, pipelineModule, { createUserMessage }, { scopeOf, scopeTarget }, sessionModule] = await Promise.all([
    import('@deepseek-ai/dsh-tools'), import('@deepseek-ai/dsh-tools/pipeline'),
    import('@deepseek-ai/dsh-llm'), import('@deepseek-ai/dsh-scope'), sessionRecords(),
  ])
  const fallback = config ? codemodeSettings(config) : defaults
  const channelInfo = () => findPresetChannel(scopeOf, ctx)
  const settings = () => {
    const info = channelInfo()
    const current = currentSettings()
    const personal = current?.[info?.personalKey ?? 'deny'] ?? []
    const own = info?.deny ?? []
    const deny = own.length ? [...new Set([...own, ...personal])] : personal
    const policy = current?.toolPolicy
    return { ...(current?.codemode ?? fallback), deny, policy, channel: info?.channel }
  }
  const exposure = installExposure(ctx, { projectToolSchema, ...pipelineModule, scopeOf, defineTool, channelInfo, toolSearch: config?.toolSearch }, settings)
  const pipeline = new pipelineModule.ToolExecutionPipeline(ctx, { get: exposure.lookup })
  const access = routes => modelAccess(routes, { installAnchor: ctx.get('profileContext')?.installAnchor })
  let lastSnapshot = JSON.stringify(settings())
  ctx.on?.('pi-mode/settings-change', () => {
    const nextSnapshot = JSON.stringify(settings())
    if (nextSnapshot === lastSnapshot) return
    lastSnapshot = nextSnapshot
    ctx.emit?.('tools/change')
  })
  ctx.systemPrompt.variable('codemode_rules', ({ scope, toolStep, toolSet }) => {
    const current = settings()
    if (current.mode === 'off') return ''
    if (toolStep) {
      const pinned = toolStep.agent === scope && exposure.pin(toolStep)
      return pinned ? codemodeRules(current, pinned.defs) : ''
    }
    const definitions = toolSet ? exposure.bindings({ agent: scope, toolSet }) : []
    return codemodeRules(current, definitions)
  })
  ctx.tools.register(defineTool({
    name: modelTool,
    description: 'Opt-in Code Mode classification or image generation via a configured provider. Sends input to that provider and may incur a charge.',
    parameters: {
      method: { type: 'string', required: true, enum: ['classify', 'generateImages'] },
      model: { type: 'object', required: true, additionalProperties: false, properties: {
        provider: { type: 'string', required: true }, id: { type: 'string', required: true },
      } },
      context: { type: 'json', required: true }, options: { type: 'json' },
    },
    // Keep base64 and classifier inputs out of the rendered result; scripts receive the typed value.
    output: { schema: { type: 'json' }, render: ({ model }, result) => [{ type: 'text',
      text: model.provider + '/' + model.id + ': ' + result.stopReason + (result.errorMessage ? ' — ' + result.errorMessage : '') }] },
    isConcurrencySafe: () => true,
    execute(args, exec) { return access(settings().models).run(args, exec.signal) },
  }))
  const appendRecord = sessionModule.appendPluginRecord
  const stores = typeof appendRecord === 'function' ? new WeakMap() : undefined
  const storeHint = stores ? ' Keep small JSON across calls with store(key,value) and load(key).' : ''
  const shell = shellTool()
  ctx.tools.register(defineTool({
    name: 'codemode',
    description: codemodeDescription(shell, storeHint),
    parameters: { code: { type: 'string', required: true, description: 'JavaScript function body (top-level await and return work).' } },
    output: { schema: reportSchema, render: (_args, report) => [{ type: 'text', text: reportText(report) }],
      presentationMeta: (_args, { output: _text, ...meta }) => meta },
    isConcurrencySafe: () => false,
    async execute({ code }, exec) {
      const step = exec.toolStep
      if (!exec.agent || (!step && !exec.toolSet)) throw new Error('codemode requires a current agent step and its admitted tools.')
      const started = performance.now(), session = exec.agent.session
      const queue = new DispatchQueue(8)
      const bridge = { ctx, exec, pipeline, queue, createUserMessage, scopeTarget }
      const stopped = new AbortController()
      const signal = AbortSignal.any([exec.signal, stopped.signal])
      const calls = []
      function traceCall(callName, fields) {
        if (calls.length >= maxCalls) {
          stopped.abort(new Error('codemode exceeded 128 tool/model calls; split the task into smaller batches.'))
          throw stopped.signal.reason
        }
        const trace = { index: calls.length + 1, name: callName, status: 'running', ...fields }
        calls.push(trace)
        return trace
      }
      const current = settings()
      if (current.mode === 'off') throw new Error('Code Mode is disabled in DSH-Pi settings.')
      let parsed, vm, result, release, errorKind, error, catalog
      let missing = () => ''
      try {
        const { CodemodeSandbox, parseCodemodeSource } = await import('@earendil-works/pi-codemode')
        parsed = parseCodemodeSource(code)
        const budgetMs = Math.min(parsed.options.timeoutMs ?? 120_000, 300_000)
        const admitted = exposure.bindings(exec)
        catalog = makeCatalog(admitted, projectToolSchema, current)
        const executionStep = step ? { toolStep: step } : { toolSet: exec.toolSet }
        missing = name => exposure.missingHint?.(step, name) ?? ''
        function invoke(name, schema, value, args, child) {
          const trace = name === modelTool
            ? traceCall('models.' + args.method, { model: args.model.provider + '/' + args.model.id })
            : traceCall(name)
          if (!args || typeof args !== 'object' || Array.isArray(args)) {
            trace.status = 'error'; trace.durationMs = 0
            throw new Error(name + ' expects an arguments object.')
          }
          const callId = exec.callId + ':codemode:' + trace.index
          const input = { callId, rootCallId: exec.rootCallId, parent: exec.token, agent: exec.agent, ...executionStep,
            name, schema, arguments: args, signal: AbortSignal.any([signal, child.signal]) }
          const record = { rootCallId: exec.rootCallId, parentCallId: exec.callId, subCallId: callId, name, arguments: args }
          return dispatchChild(bridge, input, record, trace, value)
        }
        const tools = [...catalog].map(([alias, entry]) => ({ name: alias, description: entry.info.description,
          execute: (args, child) => invoke(entry.definition.name, entry.schema, entry.value, args, child),
        }))
        const modelDefinition = admitted.find(def => def.name === modelTool)
        const modelSchema = modelDefinition && projectToolSchema(modelDefinition, true)
        const modelGlobals = access(current.models).globals(modelSchema &&
          ((args, child) => invoke(modelTool, modelSchema, r => r.value, args, child)))
        const remaining = () => budgetMs - now(started)
        if (remaining() <= 0) throw new Error('Script timed out before worker admission.')
        release = await workers.acquire(signal, Math.min(60_000, remaining()), 'Timed out waiting for a free Code Mode worker.')
        signal.throwIfAborted()
        if (remaining() <= 0) throw new Error('Script timed out while waiting for a free Code Mode worker.')
        vm = new CodemodeSandbox({ tools, globals: [...discovery(catalog, missing), ...modelGlobals],
          acquireWorker: () => release, memoryLimitBytes: 128 * 1024 ** 2, timeoutMs: remaining(),
        })
        const store = stores ? readStore(stores, session) : undefined
        ctx.get('piModeUsage')?.record(channelInfo()?.mode ?? 'pi', true)
        result = await vm.execute(parsed.code, { signal, store })
        if (!result.ok) {
          errorKind = result.error.kind
          error = safeError(result.error.stack ?? result.error.message)
          error += bareToolHint(error, catalog)
        }
        if (stopped.signal.aborted && !exec.signal.aborted) {
          errorKind = 'limit'; error = safeError(stopped.signal.reason)
        }
      } catch (cause) {
        error = safeError(cause)
        errorKind = exec.signal.aborted ? 'aborted' : /timed out/.test(error) ? 'timeout' : parsed ? 'host' : 'source'
      } finally {
        stopped.abort()
        try { await vm?.close() }
        finally {
          release?.() // Slot releases are idempotent, including before worker handoff.
          await queue.drain()
        }
      }
      const images = result?.output.filter(item => item.type === 'image') ?? []
      if (images.length && !exec.signal.aborted) {
        try { await forwardScriptImages(ctx, exec, images, createUserMessage) }
        catch (cause) { errorKind = 'image'; error = [error, safeError(cause)].filter(Boolean).join('\n') }
      }
      if (exec.signal.aborted) { errorKind = 'aborted'; error ??= safeError(exec.signal.reason) }
      const output = scriptText(result?.output ?? [], result?.ok ? result.value : undefined)
      const bounded = await boundOutput(ctx, exec, output, parsed?.options.maxOutputTokens)
      const hints = missingToolHints([error, output].filter(Boolean).join('\n'), missing)
      if (hints && error) error += '\n' + hints
      else if (hints) bounded.output += '\n\n' + hints
      const status = errorKind === 'aborted' ? 'cancelled' : errorKind === 'timeout' ? 'timeout' : errorKind ? 'error' : 'ok'
      const report = { status, durationMs: now(started), calls, ...bounded,
        ...(errorKind && { errorKind, error }) }
      if (status !== 'ok') {
        if (stores) {
          const { output: _text, ...trace } = report
          try { appendRecord(session, resultRecord, { callId: exec.callId, ...trace }) } catch { /* Preserve the primary error. */ }
        }
        throw new Error(reportText(report))
      }
      if (stores && result?.ok) {
        const writes = result.storeWrites
        if (Object.keys(writes.set).length || writes.delete.length) {
          exec.signal.throwIfAborted()
          appendRecord(session, storeRecord, writes)
        }
      }
      return report
    },
  }))
}
