import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { DispatchQueue } from '../codemode-queue.js'
import { SlotPool } from '../codemode-slots.js'
import { boundOutput } from '../codemode-output.js'
import { modelAccess } from '../codemode-models.js'

test('正文释放并发槽，仍按顺序结算且不穿过独占屏障', async () => {
  const queue = new DispatchQueue(2), pause = Promise.withResolvers(), trace = []
  const signal = new AbortController().signal
  const tasks = ['a','b','c','exclusive','d'].map(name => queue.submit(
    () => name === 'exclusive' ? 'exclusive' : 'parallel',
    async () => ({ prepared: name, body: (async () => {
      trace.push('start ' + name)
      if (name === 'a') await pause.promise
      trace.push('body ' + name)
    })() }),
    name => trace.push('end ' + name), signal,
  ))
  await setImmediate()
  assert.deepEqual(trace, ['start a', 'start b', 'body b', 'start c', 'body c'])
  pause.resolve()
  await Promise.all(tasks)
  assert.deepEqual(trace.filter(x=>x.startsWith('end')), ['end a','end b','end c','end exclusive','end d'])
  assert(trace.indexOf('end c') < trace.indexOf('start exclusive'))
  assert(trace.indexOf('end exclusive') < trace.indexOf('start d'))
})

test('Worker 槽先到先得，排队超时与取消不耗掉容量', async () => {
  const pool = new SlotPool(1), signal = new AbortController().signal
  const first = await pool.acquire(signal, 1000)
  const stopped = new AbortController(), trace = []
  const cancelled = assert.rejects(pool.acquire(stopped.signal, 5000), /cancelled/)
  const timeout = assert.rejects(pool.acquire(signal, 5, 'timed out'), /timed out/)
  const third = pool.acquire(signal, 1000).then(done => { trace.push(3); done() })
  const fourth = pool.acquire(signal, 1000).then(done => { trace.push(4); done() })
  stopped.abort(new Error('cancelled'))
  await Promise.all([cancelled, timeout])
  assert.deepEqual(trace, [])
  first(); first()
  await Promise.all([third, fourth])
  assert.deepEqual(trace, [3, 4])
  assert.equal(pool.running, 0)
  assert.equal(pool.waiters.size, 0)
})

test('超预算用宿主会话存储，静默预算不落盘，存储失败保留摘要', async () => {
  const text = '𠮷'.repeat(19)
  const saved = []
  const ctx = { get: key => key === 'spillStore' ? { saveText: arg => {
    saved.push(arg); return { locator: '/scope/codemode.txt' }
  } } : undefined }
  const exec = { agent: { session: { header: { id: 'session-test' } } }, callId: 'script-1', signal: new AbortController().signal }
  const silent = await boundOutput(ctx, exec, text, 0)
  assert.equal(silent.output, '[文本输出预算为 0]')
  assert.deepEqual(saved, [])
  const bounded = await boundOutput(ctx, exec, text, 2)
  assert.equal(bounded.fullOutputPath, '/scope/codemode.txt')
  assert.deepEqual(saved[0].owner, { sessionId: 'session-test' })
  assert.equal(saved[0].content, text)
  assert.match(bounded.output, /truncated/)
  assert.equal((await boundOutput({get:()=>undefined}, exec, text, 2)).fullOutputPath, undefined)
})

test('models 默认关闭；启用后只使用白名单的正规类型、端点和凭据', async () => {
  const ctrl = new AbortController()
  assert.deepEqual(modelAccess([]).globals(() => {}), [])
  const models = [
    { type: 'classifier', provider: 'mock', id: 'tagger', input: ['text'] },
    { type: 'classifier', provider: 'unconfigured', id: 'external' },
    { type: 'image', provider: 'mock', id: 'painter', input: ['text'] },
  ]
  const calls = []
  const layer = modelAccess([{ provider: 'mock', apiKeyEnv: 'TEST_MODELS_KEY' }], {
      env: { TEST_MODELS_KEY: 'fake-api-key' },
      load: async () => ({
        getModelsOfType: type => models.filter(x => x.type === type),
        getModelOfType: (t,p,id) => models.find(x => x.type===t && x.provider===p && x.id===id),
        classify(model, context, options) {
          calls.push({ model, context, options })
          return { stopReason: 'error', errorMessage: 'provider included fake-api-key' }
        },
        generateImages(model, context, options) {
          calls.push({ model, context, options })
          return { stopReason: 'stop', output: [] }
        },
      }),
    })
  const g = Object.fromEntries(layer.globals((args, child) => layer.run(args, child.signal))
    .map(x => [x.name.replace('models.', ''), args => x.execute(args, { signal: ctrl.signal })]))
  assert.equal((await g.getAvailableOfType(['classifier'])).length, 1)
  assert.equal(await g.getModelOfType(['classifier','unconfigured','external']), undefined)
  const req = { state: { title: '例' }, questions: { tag: { type: 'bool', instructions: 'Task?', criteria: { true: 'yes', false: 'no' } } } }
  assert.match((await g.classify([{ provider: 'mock', id: 'tagger', baseUrl: 'ignored', apiKey: 'ignored' }, req])).errorMessage, /\[redacted\]/)
  assert.equal(calls[0].options.apiKey, 'fake-api-key')
  assert.equal(calls[0].model.baseUrl, undefined)
  const model = { provider: 'mock', id: 'painter' }, input = { input: [{ type: 'text', text: 'test' }] }
  await assert.rejects(g.generateImages([model, input, { apiKey: 'ignored' }]), /only string/)
  assert.equal((await g.generateImages([model, input, { size: '1K' }])).stopReason, 'stop')
  assert.equal(calls[1].options.size, '1K')
})
