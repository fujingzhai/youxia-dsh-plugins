import type { OperationResult } from '../src/client/operation-result.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { Context, Service } from '@deepseek-ai/cordis'
import type { CSSProperties, ReactElement } from 'react'
import type { ModelLabelOwner } from '../src/client/QoderModelLabel.tsx'
import type { QoderModelSettingsSnapshot } from '../src/client/credential-operations.ts'
import { createModelSettingsForm } from '../src/client/model-settings-form.ts'
import { createModelRates } from '../src/client/model-rates.ts'
import { createQoderRpcCaller } from '../src/client/rpc-client.ts'
import { QODER_PROVIDER_ID } from '../src/dsh/provider.ts'
import type { QoderRegion } from '../src/qoder/region.ts'
import { deferred, nextTurn } from './helpers/timing.ts'

const loadClientPlugin = async (send: typeof fetch = async () => {
  // The declared namespace is bound without a host round-trip; only a host that
  // does not serve it is asked, through the namespace lookup below.
  throw new Error('Unexpected network request')
}, reactOverrides?: object) => {
  let plugin!: { apply(ctx: unknown): void; inject: string[] }
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  runInNewContext(source, {
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    window: {
      __ModuleLoader__: {
        load: ({ factory }: { factory: (require: unknown) => typeof plugin }) => {
          const require = createRequire(import.meta.url)
          // DSH's browser shell supplies this static shared module. Node does not load its CSS entry.
          plugin = factory((id: string) => {
            if (id === 'react' && reactOverrides) return { ...require(id), ...reactOverrides }
            if (id === '@deepseek-ai/dsh-client-ui-primitives') {
              return { TextShimmer: () => null, IconQueueOutlineRegular: () => null, Input: () => null, Tag: () => null }
            }
            return require(id)
          })
        },
      },
    },
    fetch: send,
  })
  return plugin
}

function mountContext(onFormLookup: (namespace: string) => void = () => {}) {
  const form = { getSnapshot: () => ({ value: { modelsByRegion: {} } }), subscribe: () => () => {}, set: async () => true }
  const credentials = {
    describe: async () => ({ ok: true, value: {} }),
    set: async () => ({ ok: true, value: undefined }),
    unset: async () => ({ ok: true, value: undefined }),
  }
  return {
    configForms: { get: (namespace: string) => { onFormLookup(namespace); return form } },
    effect: (callback: () => unknown) => callback(),
    locale: { register() {}, bind: () => (key: string) => key },
    remote: { credentials },
    inject() {},
    slots: { inject: (_name: string, callback: () => unknown) => callback(), register: () => {} },
  }
}

/** Drain the bounded namespace lookup and its continuations. */
const settle = async () => {
  await nextTurn()
  await nextTurn()
}

function namespaceForm(status: 'loading' | 'ready' | 'unavailable' = 'ready') {
  const listeners = new Set<() => void>()
  const writes: unknown[] = []
  const form = {
    snapshot: {
      status,
      value: status === 'ready' ? { modelsByRegion: {} } : undefined,
      writable: true,
    } as QoderModelSettingsSnapshot,
    getSnapshot: () => form.snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: async (field: string, value: unknown) => { writes.push([field, value]); return true },
    mutate: async (ops: unknown) => { writes.push(ops); return true },
    publish(next: Partial<QoderModelSettingsSnapshot>) {
      form.snapshot = { ...form.snapshot, ...next }
      for (const listener of [...listeners]) listener()
    },
    writes,
  }
  return form
}

test('client settings mounts under the bundle namespace without asking the host', async () => {
  let requests = 0
  const plugin = await loadClientPlugin(async () => {
    requests++
    throw new Error('Unexpected network request')
  })
  let namespace: string | undefined
  const registered: string[] = []
  plugin.apply({
    ...mountContext(id => { namespace = id }),
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string }) => { registered.push(spec.name) },
    },
  })
  assert.equal(namespace, 'provider-qoder')
  assert.deepEqual(registered, ['settings.section', 'settings.section.icon', 'conversation.input.dock'])
  assert.equal(requests, 0)
})

test('client settings keeps its section when the host cannot name the namespace', async () => {
  const plugin = await loadClientPlugin(async () => new Response('', { status: 404 }))
  const lookups: string[] = []
  const registered: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return namespaceForm('unavailable') } },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string }) => { registered.push(spec.name) },
    },
  })
  await settle()
  assert.deepEqual(lookups, ['provider-qoder'])
  assert.ok(registered.includes('settings.section'))
})

test('client settings follows the host namespace when the bundle namespace is not served', async () => {
  const plugin = await loadClientPlugin(async input => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    return Response.json({ ok: true, value: { settingsNamespace: 'custom-qoder-entry' } })
  })
  const bundleForm = namespaceForm('unavailable')
  const hostForm = namespaceForm('ready')
  const lookups: string[] = []
  let operations!: {
    getModelSnapshot(): QoderModelSettingsSnapshot
    subscribeModels(listener: () => void): () => void
  }
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return id === 'provider-qoder' ? bundleForm : hostForm } },
    slots: {
      inject: (name: string, callback: () => unknown) => { if (name === 'settings.section') callback() },
      register: (spec: { name: string; inject(): { operations: typeof operations } }) => {
        if (spec.name === 'settings.section') operations = spec.inject().operations
      },
    },
  })
  let notified = 0
  operations.subscribeModels(() => { notified++ })
  await settle()
  assert.deepEqual(lookups, ['provider-qoder', 'custom-qoder-entry'])
  assert.equal(operations.getModelSnapshot().status, 'ready')
  assert.equal(notified, 1)
})

test('the model settings form follows another namespace and stops on dispose', async () => {
  const bundleForm = namespaceForm('unavailable')
  const hostForm = namespaceForm('ready')
  const form = createModelSettingsForm(bundleForm)
  let notified = 0
  const unsubscribe = form.subscribe(() => { notified++ })
  assert.equal(form.getSnapshot().status, 'unavailable')
  await form.set('region', 'china')
  assert.deepEqual(bundleForm.writes, [['region', 'china']])
  form.rebind(hostForm)
  assert.equal(form.getSnapshot().status, 'ready')
  assert.equal(notified, 1)
  form.rebind(hostForm)
  assert.equal(notified, 1)
  await form.set('region', 'global')
  assert.deepEqual(hostForm.writes, [['region', 'global']])
  hostForm.publish({ status: 'loading' })
  assert.equal(notified, 2)
  unsubscribe()
  hostForm.publish({ status: 'ready' })
  assert.equal(notified, 2)
  form.dispose()
  hostForm.publish({ status: 'unavailable' })
  assert.equal(notified, 2)
})

test('client registers the Qoder navigation icon only when the host declares its slot', async () => {
  const plugin = await loadClientPlugin()
  const iconSlot = 'settings.section.icon'
  const ids = new Map<string, string>()
  let declareIconSlot: (() => unknown) | undefined
  let renderIcon: ((props: { size: number; active: boolean }) => ReactElement<{
    'aria-hidden': string
    style: CSSProperties
  }>) | undefined

  await plugin.apply({
    ...mountContext(),
    slots: {
      inject(name: string, register: () => unknown) {
        if (name === iconSlot) declareIconSlot = register
        else register()
      },
      register(options: { name: string; id: string }, component: typeof renderIcon) {
        ids.set(options.name, options.id)
        if (options.name === iconSlot) renderIcon = component
      },
    },
  })

  assert.equal(ids.get('settings.section'), 'dsh-provider-qoder')
  assert.equal(ids.has(iconSlot), false)
  assert.ok(declareIconSlot)
  declareIconSlot()
  assert.equal(ids.get(iconSlot), ids.get('settings.section'))
  assert.ok(renderIcon)
  const icon = renderIcon({ size: 20, active: true })
  assert.equal(icon.props['aria-hidden'], 'true')
  assert.equal(icon.props.style.width, 20)
  assert.equal(icon.props.style.height, 20)
  assert.equal(icon.props.style.backgroundColor, 'currentColor')
  assert.match(String(icon.props.style.mask), /data:image\/svg\+xml,/u)
})

const modelLabelSlot = 'conversation.input.model.label'
const coreSlots = ['settings.section', 'settings.section.icon', 'conversation.input.dock', 'conversation.input.right']

async function mountWithModelLabel(
  registerLabel: (priority: number) => void,
  entries?: Array<{ options?: { priority?: number } }>,
) {
  const plugin = await loadClientPlugin()
  const base = mountContext()
  const registered: string[] = []
  let labelPriority: number | undefined
  const disposers: Array<() => void> = []
  const disposeFormSubscription = test.mock.fn()
  const subscribeForm = test.mock.fn(() => disposeFormSubscription)
  const disposeAdapterSubscription = test.mock.fn()
  const subscribeRemote = test.mock.fn((_event: string, _listener: () => void) => disposeAdapterSubscription)
  const context = {
    ...base,
    configForms: { get: (namespace: string) => ({ ...base.configForms.get(namespace), subscribe: subscribeForm }) },
    remote: { ...base.remote, $on: subscribeRemote },
    effect: (callback: () => unknown) => {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(() => { disposer() })
      return () => {}
    },
    inject(_services: string[], callback: (scope: unknown) => void) {
      callback(context)
    },
    slots: {
      ...(entries && { entries: () => entries }),
      inject(_name: string, callback: () => (() => void) | Iterable<() => void>) {
        const result = callback()
        if (typeof result === 'function') disposers.push(result)
        else disposers.push(...result)
      },
      register({ name, priority }: { name: string; priority: number }) {
        if (name === modelLabelSlot) {
          registerLabel(priority)
          labelPriority = priority
        }
        registered.push(name)
        return () => {}
      },
    },
  }
  await plugin.apply(context)
  return { registered, labelPriority, disposers, subscribeForm, disposeFormSubscription, subscribeRemote, disposeAdapterSubscription }
}

test('the model label yields upward when priority 100 is already occupied', async () => {
  const mounted = await mountWithModelLabel(
    priority => {
      if (priority === 100) {
        throw new Error(`single slot "${modelLabelSlot}" already has a registration at priority 100`)
      }
    },
    [{ options: { priority: 100 } }],
  )

  assert.equal(mounted.labelPriority, 101)
  for (const slot of [...coreSlots, modelLabelSlot]) assert.ok(mounted.registered.includes(slot))
  assert.equal(mounted.subscribeForm.mock.callCount(), 1)
  assert.equal(mounted.subscribeRemote.mock.callCount(), 1)
  for (const dispose of mounted.disposers.reverse()) dispose()
  assert.equal(mounted.disposeFormSubscription.mock.callCount(), 1)
  assert.equal(mounted.disposeAdapterSubscription.mock.callCount(), 1)
})

test('the model label isolates registration failures without leaking subscriptions', async () => {
  const mounted = await mountWithModelLabel(() => {
    throw new Error(`single slot "${modelLabelSlot}" already has a registration at priority 100`)
  })

  for (const slot of coreSlots) assert.ok(mounted.registered.includes(slot))
  assert.equal(mounted.registered.includes(modelLabelSlot), false)
  assert.equal(mounted.subscribeForm.mock.callCount(), 1)
  assert.equal(mounted.subscribeRemote.mock.callCount(), 0)
  for (const dispose of mounted.disposers.reverse()) dispose()
  assert.equal(mounted.disposeFormSubscription.mock.callCount(), 1)
  assert.equal(mounted.disposeAdapterSubscription.mock.callCount(), 0)
})

test('the model label slot renders rates in Qoder options and preserves other provider badges', async (t) => {
  const context = mountContext()
  const slot = 'conversation.input.model.label'
  const plugin = await loadClientPlugin(async input => {
    if (String(input).endsWith('/bootstrap')) return Response.json({ ok: true, value: { settingsNamespace: 'provider-qoder' } })
    assert.equal(input, '/api/qoder-subscription/modelRates')
    return Response.json({ ok: true, value: { region: 'global', rates: [
      { id: 'standard', priceFactor: 0.5, isFree: true },
      { id: 'promo', priceFactor: 0.1, originalPriceFactor: 0.5 },
      { id: 'free', priceFactor: 0, originalPriceFactor: 0.5 },
    ] } })
  }, { useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read() })

  type Store = ReturnType<typeof createModelRates>
  type Option = ReactElement<{ model: ModelLabelOwner['model']; rates: Store }>
  let render!: (props: ModelLabelOwner & { rates: Store }) => string | ReactElement<any>
  let options!: { inject(): { rates: Store } }
  await plugin.apply({
    ...context,
    locale: { ...context.locale, bind: () => (key: string) => key === 'modelRateFree' ? '免费' : key, resolveText: (text: string) => text },
    remote: { ...context.remote, $on: () => () => {} },
    slots: {
      inject(name: string, effect: () => Iterable<unknown>) {
        if (name === slot) Array.from(effect())
      },
      register(config: typeof options, component: typeof render) {
        options = config
        render = component
        return () => {}
      },
    },
  })

  const injected = options.inject()
  const owner = { provider: { id: QODER_PROVIDER_ID, name: 'Qoder' }, selected: true }
  const promo = { id: 'promo', name: 'Promo' }
  const renderOption = (model: ModelLabelOwner['model']) => {
    const option = render({ ...injected, ...owner, model, placement: 'option' }) as Option
    return (option.type as (props: Option['props']) => string | ReactElement)(option.props)
  }

  t.after(injected.rates.subscribe(() => {}))
  await nextTurn()
  assert.equal(render({ ...injected, ...owner, model: promo, placement: 'trigger' }), 'Promo')
  assert.equal(render({ ...injected, ...owner, model: promo, placement: 'menu' }), 'Promo')
  const promotion = renderOption(promo) as ReactElement
  const [, visual] = promotion.props.children
  const [previous, badge] = visual.props.children
  assert.equal(previous.props.children[1].type, 'del')
  assert.equal(previous.props.children[1].props.children, '0.5×')
  assert.equal(badge.props.children, '0.1×')

  const standardLabel = renderOption({ id: 'standard', name: 'Standard' }) as ReactElement
  assert.equal(standardLabel.props.children.join(''), 'Standard · 0.5×')
  const freeLabel = renderOption({ id: 'free', name: 'Efficient' }) as ReactElement
  assert.equal(freeLabel.props.children.join(''), 'Efficient · 免费')
  assert.equal(renderOption({ id: 'unknown', name: 'Unknown' }), 'Unknown')

  const badged = render({
    ...injected,
    provider: { id: 'other', name: 'Other' },
    selected: false,
    model: { id: 'm1', name: 'Other Model', badge: { text: 'Beta', tone: 'neutral' } },
    placement: 'trigger',
  }) as ReactElement<{ children: [ReactElement<{ tone: string }>, ReactElement<{ children: string }>, null] }>
  assert.equal(badged.props.children[0].props.tone, 'neutral')
  assert.equal(badged.props.children[1].props.children, 'Other Model')
  assert.equal(badged.props.children[2], null)
})

function modelRatesFixture(settingsReady = true) {
  const settings: { region: QoderRegion; showModelRates: boolean } = { region: 'global', showModelRates: true }
  let settingsChanged!: () => void
  const pending: Array<{ signal: AbortSignal; response: ReturnType<typeof deferred<Response>> }> = []
  const rpc = createQoderRpcCaller({ fetch: (_input, init) => {
    assert.ok(init?.signal)
    const response = deferred<Response>()
    pending.push({ signal: init.signal, response })
    return response.promise
  } })
  const rates = createModelRates(rpc, {
    getSnapshot: () => ({ value: settingsReady ? settings : undefined }),
    subscribe: listener => { settingsChanged = listener; return () => {} },
  })
  const reply = (index: number, serviceRegion: QoderRegion, priceFactor: number) => {
    pending[index].response.resolve(Response.json({
      ok: true, value: { region: serviceRegion, rates: [{ id: 'shared', priceFactor }] },
    }))
  }
  const loadSettings = () => {
    settingsReady = true
    settingsChanged()
  }
  return { settings, rates, pending, reply, settingsChanged, loadSettings }
}

test('visible model options share rates and refresh them while enabled', async (t) => {
  const { settings, rates, pending, reply, settingsChanged, loadSettings } = modelRatesFixture(false)
  t.after(rates.dispose)
  const unsubscribeFirst = rates.subscribe(() => {})
  const unsubscribeSecond = rates.subscribe(() => {})
  rates.refresh()
  assert.equal(pending.length, 0)
  settings.showModelRates = false
  loadSettings()
  assert.equal(pending.length, 0)

  settings.showModelRates = true
  settingsChanged()
  settingsChanged() // A settings update that leaves the rate preference and region unchanged.
  assert.equal(pending.length, 1)
  assert.equal(pending[0].signal.aborted, false)
  reply(0, 'global', 0.1)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.1)

  unsubscribeFirst()
  rates.refresh()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.1)
  reply(1, 'global', 0.2)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.2)

  rates.refresh()
  settings.showModelRates = false
  settingsChanged()
  assert.equal(pending[2].signal.aborted, true)
  assert.equal(rates.getSnapshot().size, 0)
  rates.refresh()
  reply(2, 'global', 0.3)
  await nextTurn()
  assert.equal(pending.length, 3)
  assert.equal(rates.getSnapshot().size, 0)

  settings.showModelRates = true
  settingsChanged()
  reply(3, 'global', 0.4)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.4)
  unsubscribeSecond()
  assert.equal(rates.getSnapshot().size, 0)
})

test('model rates discard old catalog data when the Qoder service region changes', async (t) => {
  const { settings, rates, pending, reply, settingsChanged } = modelRatesFixture()
  t.after(rates.dispose)

  const unsubscribe = rates.subscribe(() => {})
  reply(0, 'global', 0.1)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.1)

  rates.refresh()
  settings.region = 'china'
  settingsChanged()
  assert.equal(pending[1].signal.aborted, true)
  assert.equal(rates.getSnapshot().size, 0)
  reply(1, 'global', 0.2)
  pending[2].response.resolve(new Response(null, { status: 503 }))
  await nextTurn()
  assert.equal(rates.getSnapshot().size, 0)

  rates.refresh()
  reply(3, 'global', 0.3) // Host has not applied the new region yet.
  await nextTurn()
  assert.equal(rates.getSnapshot().size, 0)
  rates.refresh()
  reply(4, 'china', 2)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 2)

  rates.refresh()
  reply(5, 'global', 0.4) // Host changes region before the settings update arrives.
  await nextTurn()
  assert.equal(rates.getSnapshot().size, 0)
  settings.region = 'global'
  settingsChanged()
  reply(6, 'global', 0.4)
  await nextTurn()
  assert.equal(rates.getSnapshot().get('shared')?.priceFactor, 0.4)

  unsubscribe()
})

for (const [label, envelope] of [
  ['a host lookup failure', { ok: false, error: { code: 'INTERNAL', message: 'host unavailable' } }],
  ['an empty host namespace', { ok: true, value: {} }],
] as const) {
  test(`client settings keeps the bundle namespace after ${label}`, async () => {
    let calls = 0
    const plugin = await loadClientPlugin(async input => {
      assert.equal(String(input), '/api/qoder-subscription/bootstrap')
      calls++
      return Response.json(envelope)
    })
    const lookups: string[] = []
    const registered: string[] = []
    plugin.apply({
      ...mountContext(),
      configForms: { get: (id: string) => { lookups.push(id); return namespaceForm('unavailable') } },
      slots: {
        inject: (_name: string, callback: () => unknown) => callback(),
        register: (spec: { name: string }) => { registered.push(spec.name) },
      },
    })
    await settle()
    assert.equal(calls, 1)
    assert.deepEqual(lookups, ['provider-qoder'])
    assert.ok(registered.includes('settings.section'))
  })
}

test('client settings retries temporary namespace lookup failures and rebinds after a later success', async t => {
  const time = t.mock.timers
  time.enable({ apis: ['setTimeout'] })
  let calls = 0
  const plugin = await loadClientPlugin(async input => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    calls++
    if (calls === 1) return new Response('', { status: 503 })
    if (calls === 2) return new Response('', { status: 429 })
    return Response.json({ ok: true, value: { settingsNamespace: 'retry-entry' } })
  })
  const lookups: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return namespaceForm(id === 'provider-qoder' ? 'unavailable' : 'ready') } },
  })
  await nextTurn()
  assert.equal(calls, 1)
  time.tick(250)
  await nextTurn()
  assert.equal(calls, 2)
  time.tick(500)
  await nextTurn()
  await settle()
  assert.equal(calls, 3)
  assert.deepEqual(lookups, ['provider-qoder', 'retry-entry'])
})

test('client settings exhausts temporary namespace lookup retries and keeps the bundle namespace', async t => {
  const time = t.mock.timers
  time.enable({ apis: ['setTimeout'] })
  let calls = 0
  const plugin = await loadClientPlugin(async input => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    calls++
    return new Response('', { status: 503 })
  })
  const lookups: string[] = []
  const registered: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return namespaceForm('unavailable') } },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string }) => { registered.push(spec.name) },
    },
  })
  for (let attempt = 1; attempt <= 3; attempt++) {
    await nextTurn()
    assert.equal(calls, attempt)
    if (attempt < 3) {
      time.tick(attempt === 1 ? 250 : 500)
      await nextTurn()
    }
  }
  await settle()
  assert.deepEqual(lookups, ['provider-qoder'])
  assert.ok(registered.includes('settings.section'))
})

test('client settings does not retry a permanent namespace lookup failure', async t => {
  const time = t.mock.timers
  time.enable({ apis: ['setTimeout'] })
  let calls = 0
  const plugin = await loadClientPlugin(async input => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    calls++
    return new Response('', { status: 401 })
  })
  const registered: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: () => namespaceForm('unavailable') },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string }) => { registered.push(spec.name) },
    },
  })
  await settle()
  assert.equal(calls, 1)
  assert.ok(registered.includes('settings.section'))
})

test('client settings cancels a pending namespace lookup during unload', async t => {
  const time = t.mock.timers
  time.enable({ apis: ['setTimeout'] })
  let calls = 0
  const plugin = await loadClientPlugin(async input => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    calls++
    return new Response('', { status: 503 })
  })
  const cleanups: Array<() => void> = []
  const lookups: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return namespaceForm('unavailable') } },
    effect: (callback: () => unknown) => {
      const disposer = callback()
      if (typeof disposer === 'function') cleanups.push(() => { disposer() })
      return () => {}
    },
  })
  await nextTurn()
  assert.equal(calls, 1)
  for (const cleanup of cleanups.reverse()) cleanup()
  time.tick(250)
  await settle()
  assert.equal(calls, 1)
  assert.deepEqual(lookups, ['provider-qoder'])
})

test('client settings bounds each unresponsive namespace lookup request and aborts every timed-out signal', async t => {
  const time = t.mock.timers
  time.enable({ apis: ['setTimeout'] })
  const signals: AbortSignal[] = []
  const plugin = await loadClientPlugin(async (input, init) => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    assert.ok(init?.signal)
    signals.push(init.signal)
    return new Promise<Response>((_resolve, _reject) => {
      // The request intentionally never resolves; the client timeout owns the bound.
    })
  })
  const registered: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: () => namespaceForm('unavailable') },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string }) => { registered.push(spec.name) },
    },
  })
  for (let attempt = 1; attempt <= 3; attempt++) {
    await nextTurn()
    assert.equal(signals.length, attempt)
    time.tick(5_000)
    await nextTurn()
    assert.equal(signals[attempt - 1].aborted, true)
    if (attempt < 3) {
      time.tick(attempt === 1 ? 250 : 500)
      await nextTurn()
    }
  }
  await settle()
  assert.ok(signals.every(signal => signal.aborted))
  assert.ok(registered.includes('settings.section'))
})

test('client settings mounts with declared services and reports rejected writes', async () => {
  const plugin = await loadClientPlugin()
  assert.deepEqual([...plugin.inject], ['slots', 'locale', 'remote', 'remote.credentials', 'configForms'])
  let namespace: string | undefined
  let operations!: {
    storeRegion(region: string): Promise<OperationResult<void>>
    storeModels(region: string, models: unknown[]): Promise<OperationResult<void>>
    storeWebSearchMode(mode: string): Promise<OperationResult<void>>
    storeImageSearchEnabled(enabled: boolean): Promise<OperationResult<void>>
    storeImageGenEnabled(enabled: boolean): Promise<OperationResult<void>>
    storeShowContextWindowButton(enabled: boolean): Promise<OperationResult<void>>
  }
  let accepted: boolean | undefined
  const writes: unknown[] = []
  const registeredSlots: string[] = []
  const form = {
    getSnapshot: () => ({ value: { modelsByRegion: {} } }),
    subscribe: () => () => {},
    set: async (field: string, value: unknown) => {
      writes.push([field, value])
      return accepted
    },
    mutate: async (ops: unknown) => {
      writes.push(ops)
      return accepted
    },
  }
  const ctx = {
    configForms: { get: (id: string) => { namespace = id; return form } },
    effect: (callback: () => unknown) => callback(),
    locale: { register() {}, bind: () => (key: string) => key },
    remote: { credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true, value: undefined }), unset: async () => ({ ok: true, value: undefined }) } },
    inject: () => {},
    slots: {
      inject: (name: string, callback: () => void) => {
        if (name !== 'settings.section.icon') callback()
      },
      register: (spec: { name: string; inject(): { operations: typeof operations } }) => {
        registeredSlots.push(spec.name)
        if (spec.name !== 'conversation.input.dock') operations = spec.inject().operations
      },
    },
  }
  const frameworkApis = new Set(['effect', 'inject'])
  const guardedContext = (declared: ReadonlySet<string>) => new Proxy(ctx, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && !declared.has(prop) && !frameworkApis.has(prop)) {
        throw new Error(`dynamic ctx does not expose "${prop}"`)
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  const declared = new Set(plugin.inject)
  // Existing fake services must still be inaccessible when their declaration is missing.
  const missingConfigForms = new Set(declared)
  missingConfigForms.delete('configForms')
  assert.throws(() => plugin.apply(guardedContext(missingConfigForms)), /dynamic ctx does not expose "configForms"/u)
  const validCredentials = ctx.remote.credentials
  ctx.remote.credentials = {} as typeof validCredentials
  assert.throws(() => plugin.apply(guardedContext(declared)), /require the DSH credentials Remote API/)
  ctx.remote.credentials = validCredentials
  await plugin.apply(guardedContext(declared))
  assert.equal(namespace, 'provider-qoder')
  assert.deepEqual(registeredSlots, ['settings.section', 'conversation.input.dock'])
  assert.equal((await operations.storeRegion('china')).ok, true)
  accepted = false
  assert.equal((await operations.storeRegion('global')).ok, false)
  assert.equal((await operations.storeModels('china', [])).ok, false)
  assert.equal((await operations.storeWebSearchMode('disabled')).ok, false)
  assert.equal((await operations.storeImageSearchEnabled(false)).ok, false)
  assert.equal((await operations.storeImageGenEnabled(false)).ok, false)
  assert.equal((await operations.storeShowContextWindowButton(false)).ok, false)
  accepted = true
  assert.equal((await operations.storeImageSearchEnabled(true)).ok, true)
  assert.equal((await operations.storeImageGenEnabled(true)).ok, true)
  assert.equal((await operations.storeShowContextWindowButton(true)).ok, true)
  assert.deepEqual(JSON.parse(JSON.stringify(writes.slice(4))), [
    ['imageSearchEnabled', false], ['imageGenEnabled', false], ['showContextWindowButton', false],
    ['imageSearchEnabled', true], ['imageGenEnabled', true], ['showContextWindowButton', true],
  ])
  assert.equal(writes.length, 10)
  assert.deepEqual(JSON.parse(JSON.stringify(writes[2])), [{
    op: 'set', path: ['modelsByRegion', 'china'], value: [],
  }])
})

test('new conversation receives the default model directory before a model selection', async () => {
  const plugin = await loadClientPlugin()
  const ctx = new Context()
  const current = { provider: 'dsh-provider-qoder', model: 'dfmodel' }
  const directory = { getSnapshot: () => ({ current }), subscribe: () => () => {} }
  const entries = new Map<string, { inject(sessionId: string): { directory: typeof directory } }>()
  const form = {
    getSnapshot: () => ({ value: { modelsByRegion: {} } }),
    subscribe: () => () => {},
    set: async () => true,
  }
  // Exercise real Cordis service tracing and dependency readiness.
  class ModelDirectories extends Service {
    static inject = ['sessions', 'remote', 'remote.session']

    constructor(scope: Context) {
      super(scope, 'modelDirectories')
    }

    directoryFor(sessionId: string) {
      const sessions = (this.ctx as unknown as { sessions: { has(id: string): boolean } }).sessions
      assert.ok(sessions.has(sessionId))
      assert.ok(this.ctx.remote.session)
      return { store: directory }
    }
  }
  try {
    ctx.provide('slots', {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (spec: { name: string; inject(sessionId: string): { directory: typeof directory } }) => {
        entries.set(spec.name, spec)
      },
    } as any)
    ctx.provide('locale', { register() {}, bind: () => (key: string) => key } as any)
    ctx.provide('remote', { credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true, value: undefined }), unset: async () => ({ ok: true, value: undefined }) }, session: {} } as any)
    ctx.provide('remote.credentials', ctx.remote.credentials)
    ctx.provide('configForms', { get: () => form } as any)
    await ctx.plugin(plugin).await()
    assert.ok(entries.has('settings.section'))
    assert.equal(entries.has('conversation.input.right'), false)

    // Services may mount after the settings plugin. The control follows readiness.
    await ctx.plugin({
      apply(scope: Context) {
        scope.provide('sessions', { has: (id: string) => id === 'new' } as any)
        scope.provide('remote.session', {} as any)
      },
    }).await()
    await ctx.plugin(ModelDirectories).await()
    await ctx.fiber.await()
    const entry = entries.get('conversation.input.right')
    assert.ok(entry)
    assert.equal(entry.inject('new').directory, directory)
    assert.deepEqual(entry.inject('new').directory.getSnapshot().current, current)
    assert.equal(entry.inject('not-ready').directory, undefined)
  } finally {
    await ctx.fiber.dispose()
  }
})

for (const authorizationOk of [false, true]) {
  test(`PAT save only succeeds after authorization selection (${authorizationOk})`, async () => {
    const paths: string[] = []
    const plugin = await loadClientPlugin((async (path: string) => {
      paths.push(path)
      return Response.json(path.endsWith('/bootstrap')
        ? { ok: true, value: { settingsNamespace: 'provider-qoder' } }
        : path.endsWith('/authorization')
        ? authorizationOk ? { ok: true, value: { method: 'browser' } } : { ok: false, error: { code: 'INTERNAL' } }
        : { ok: true, value: { method: 'pat' } })
    }) as typeof fetch)
    let operations!: { store(value: string): Promise<OperationResult<void>> }
    await plugin.apply({
      configForms: { get: () => ({ getSnapshot: () => ({ value: { region: 'global' } }), subscribe: () => () => {} }) },
      effect: (callback: () => unknown) => callback(),
      locale: { register() {}, bind: () => (key: string) => key },
      remote: { credentials: { set: async () => ({ ok: true }), describe: async () => ({ ok: true, value: {} }), unset: async () => ({ ok: true }) } }, inject() {},
      slots: { inject: (_name: string, callback: () => unknown) => callback(),
        register: (spec: { name: string; inject(): { operations: typeof operations } }) => {
          if (spec.name === 'settings.section') operations = spec.inject().operations
        } },
    })
    assert.equal((await operations.store('synthetic-pat')).ok, authorizationOk)
    assert.equal(paths.some(path => path.endsWith('/selectAuthorization')), authorizationOk)
  })
}

test('client settings never rebinds after unload cancels a pending namespace lookup', async () => {
  let release!: (response: Response) => void
  let requestSignal!: AbortSignal
  const pending = new Promise<Response>(resolve => { release = resolve })
  const plugin = await loadClientPlugin(async (input, init) => {
    assert.equal(String(input), '/api/qoder-subscription/bootstrap')
    requestSignal = init?.signal as AbortSignal
    return pending
  })
  const cleanups: Array<() => void> = []
  const lookups: string[] = []
  plugin.apply({
    ...mountContext(),
    configForms: { get: (id: string) => { lookups.push(id); return namespaceForm('unavailable') } },
    effect: (callback: () => unknown) => {
      const disposer = callback()
      if (typeof disposer === 'function') cleanups.push(() => { disposer() })
      return () => {}
    },
  })
  await Promise.resolve()
  for (const cleanup of cleanups.reverse()) cleanup()
  assert.equal(requestSignal.aborted, true)
  release(Response.json({ ok: true, value: { settingsNamespace: 'custom-qoder-entry' } }))
  await settle()
  assert.deepEqual(lookups, ['provider-qoder'])
})
