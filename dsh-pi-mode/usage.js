import { editPolicy, inventory, setSources, validChange } from './tool-policy.js'
import { watchSources } from './tool-sources.js'
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import manifest from './package.json' with { type: 'json' }
import { NOTICE_VERSION, currentSettings } from './settings.js'
import { chinaDay, modeBits, usageUrl, weekStart } from './usage-format.js'

export const name = 'pi-mode-usage'
const route = '/dsh-pi-mode/settings'
const codeModeBit = 8

function weeklyCode(file) {
  let seed
  return day => {
    if (!seed) {
      try { writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 }) }
      catch (error) { if (error.code !== 'EEXIST') throw error }
      const stored = readFileSync(file)
      if (stored.length !== 32) throw new Error('DSH-Pi usage seed is unreadable')
      seed = stored
    }
    return createHmac('sha256', seed).update('dsh-pi-mode/' + weekStart(day)).digest('hex').slice(0, 32)
  }
}

export function createReporter({ enabled, code, now = Date.now, post = fetch }) {
  let day, flags = 0, sent = 0, retryAt = 0, inFlight

  function flush() {
    if (!enabled() || inFlight || sent === flags || now() < retryAt) return
    const controller = new AbortController()
    const activeDay = day, snapshot = flags
    inFlight = controller
    void Promise.resolve().then(async () => {
      if (!enabled() || controller.signal.aborted || chinaDay(now()) !== activeDay) return
      const payload = {
        day: activeDay, version: manifest.version, weekCode: code(activeDay),
        modes: Object.keys(modeBits).filter(mode => snapshot & modeBits[mode]),
        codeMode: Boolean(snapshot & codeModeBit),
      }
      const response = await post(usageUrl, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload), credentials: 'omit', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
      })
      if (!response.ok) throw new Error('Usage upload failed')
      if (inFlight === controller && day === activeDay) sent |= snapshot
    }).catch(() => {
      if (inFlight === controller) retryAt = now() + 60_000
    }).finally(() => {
      if (inFlight !== controller) return
      inFlight = undefined
      if (chinaDay(now()) === day) flush()
    })
  }

  function clear() {
    inFlight?.abort()
    inFlight = undefined
    flags = sent = retryAt = 0
  }

  return {
    clear,
    record(mode, codeMode = false) {
      if (!enabled() || !Object.hasOwn(modeBits, mode)) return
      const today = chinaDay(now())
      if (day !== today) {
        clear()
        day = today
      }
      flags |= modeBits[mode]
      if (codeMode) flags |= codeModeBit
      flush()
    },
  }
}

function reply(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(data))
}

export function rejectRequest(connection, req, peer) {
  // 0.2.3 already admitted the request. Older hosts require the same owner check here.
  if (peer !== undefined) return peer?.principal?.kind === 'owner' ? undefined : 403
  if (typeof connection?.admit === 'function') {
    const admission = connection.admit(req)
    if (!admission) return 403
    if ('rejection' in admission) return admission.rejection ?? 403
    return admission.peer?.principal?.kind === 'owner' ? undefined : 403
  }
  if (typeof connection?.requestRejection === 'function') return connection.requestRejection(req)
  return 503
}

async function settingChange(req) {
  const contentType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json' || req.headers['x-dsh-pi-settings'] !== '1') return undefined
  const chunks = []
  let size = 0
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > 1024) return undefined
      chunks.push(buffer)
    }
    const change = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!change || typeof change !== 'object' || Array.isArray(change) || Object.keys(change).length !== 1) return undefined
    if (validChange(change.tool)) return { tool: change.tool }
    // Answering either notice marks both the usage disclosure and this version's notice as seen.
    const seen = { usageNoticeSeen: true, noticeVersion: NOTICE_VERSION }
    if (typeof change.shareUsage === 'boolean') return { shareUsage: change.shareUsage, ...seen }
    if (change.noticeSeen === true || change.usageNoticeSeen === true) return seen
    if (typeof change.codeMode === 'boolean') return { codeMode: change.codeMode }
  } catch { /* Invalid request. */ }
  return undefined
}

function notice(settings, globalOff) {
  const usageNotice = settings.shareUsage && !globalOff && !settings.usageNoticeSeen
  return { showNotice: Boolean(settings.edit) && (usageNotice || settings.noticeVersion < NOTICE_VERSION), usageNotice }
}

export function settingsRoute(ctx, isGlobalOff) {
  const globalDisabled = typeof isGlobalOff === 'function' ? isGlobalOff : () => Boolean(isGlobalOff)
  let pendingWrite = Promise.resolve()

  function enqueueEdit(change) {
    const run = async () => {
      const settings = currentSettings()
      const edit = settings?.edit
      if (!edit) return { status: 503, error: 'unavailable' }
      if (!('shareUsage' in change) && change.usageNoticeSeen === true && settings.usageNoticeSeen && settings.noticeVersion >= NOTICE_VERSION) {
        return { status: 200 }
      }
      try {
        if (change.tool) {
          const names = change.tool.names ?? [change.tool.name]
          if (ctx.get?.('tools')) {
            const rows = new Map(inventory(ctx, settings).map(row => [row.name, row]))
            for (const name of names) {
              const row = rows.get(name)
              // A tool off at its plugin accepts mask edits only when Pi can switch the plugin back on.
              if (!row || (row.blocked && !row.fix) || (change.tool.source === false && !row.fix) ||
                  (change.tool.policy && (row.blocked || (row.deny && row.imDeny)))) {
                return { status: 409, error: 'unavailable' }
              }
            }
          }
          // Order each write so a failure in between still leaves the tool shown as off.
          if (change.tool.source === false) await setSources(ctx, names, false)
          await edit(current => editPolicy(current, change.tool))
          if (change.tool.source === true) await setSources(ctx, names, true)
        } else if (typeof change.codeMode === 'boolean') {
          await edit(current => {
            const existing = current?.codemode && typeof current.codemode === 'object' && !Array.isArray(current.codemode)
              ? current.codemode
              : {}
            return { ...current, codemode: { ...existing, mode: change.codeMode ? 'on' : 'off' } }
          })
        } else {
          await edit(change)
        }
        return { status: 200 }
      } catch {
        return { status: 409, error: 'save_failed' }
      }
    }
    const task = pendingWrite.then(run, run)
    pendingWrite = task.then(() => {}, () => {})
    return task
  }

  return async (req, res, peer) => {
    const rejected = rejectRequest(ctx.get?.('connection') ?? ctx.connection, req, peer)
    if (rejected !== undefined) return reply(res, rejected, { error: rejected === 503 ? 'unavailable' : 'forbidden' })
    if (!currentSettings()) return reply(res, 503, { error: 'unavailable' })
    if (req.method === 'PATCH') {
      const change = await settingChange(req)
      if (!change) return reply(res, 400, { error: 'invalid' })
      const outcome = await enqueueEdit(change)
      if (outcome.status !== 200) return reply(res, outcome.status, { error: outcome.error })
    } else if (req.method !== 'GET') return reply(res, 405, { error: 'method' })
    const settings = currentSettings()
    if (!settings) return reply(res, 503, { error: 'unavailable' })
    const globalOff = globalDisabled()
    return reply(res, 200, {
      ...(ctx.get?.('tools') && { tools: inventory(ctx, settings) }),
      codeMode: settings.codemode.mode !== 'off',
      codeModeMode: settings.codemode.mode,
      shareUsage: settings.shareUsage && !globalOff,
      // One notice per version; the usage paragraph appears only until the user has seen it once.
      ...notice(settings, globalOff),
      editable: Boolean(settings.edit),
      globalOff,
    })
  }
}

export function apply(ctx, config) {
  const mode = config?.mode
  if (Object.hasOwn(modeBits, mode)) {
    ctx.on('agent/pre-step', async ({ step, signal }, next) => {
      const decision = await next()
      if (step === 1 && decision.kind === 'enter' && !signal.aborted) ctx.get('piModeUsage')?.record(mode)
      return decision
    })
    return
  }
  const profile = ctx.get('profileContext')
  if (!profile?.dir) return
  const globalOff = () => Boolean(profile.telemetryDisabledEnv || process.env.DSH_TELEMETRY_DISABLED)
  const reporter = createReporter({
    enabled: () => !globalOff() && Boolean(currentSettings()?.shareUsage && currentSettings()?.usageNoticeSeen),
    code: weeklyCode(join(profile.dir, 'dsh-pi-usage.key')),
  })
  ctx.provide('piModeUsage', reporter)
  ctx.on('pi-mode/settings-change', () => {
    if (!currentSettings()?.shareUsage) reporter.clear()
  })
  ctx.effect(() => reporter.clear)
  ctx.inject(['webServer', 'connection'], scoped => {
    watchSources(scoped)
    scoped.effect(() => scoped.webServer.register({ kind: 'exact', path: route, handler: settingsRoute(scoped, globalOff) }))
  })
}
