import { policyMap } from './tool-policy.js'
/**
 * Pi 模式的个人设置入口。写在自己 profile 的 cordis.patch.yml 里覆盖，不用改插件文件：
 *
 *   - id: pi-mode-settings
 *     name: dsh-pi-mode/settings.js
 *     config:
 *       deny: [要在 Pi 模式里屏蔽的全局工具名, ...]
 *       imDeny: [要在 Pi-IM 里屏蔽的全局工具名, ...]
 *       toolPolicy: { schedule_list: always } # 两种模式共用，取 always / auto / manual
 *       codemode: { mode: on } # 同时作用于 Pi 与 Pi-IM；可选 on / only / off、deferredMcp、models；详见 README
 *       progressReminder: false # 可选：关闭内置的低频静默提醒，默认开启
 *       shareUsage: false       # 可选：关闭匿名使用统计，默认开启
 *       noticeVersion: 2        # 插件自己写入：已看过哪一版的一次性提示
 *
 * 预设里的全局工具屏蔽（index.js）与 Code Mode 暴露策略随这里的设置变化更新，改完无需重启。
 * DSH 的用户补丁按 id 整体替换配置、不做深度合并，所以个人设置放在这个顶层条目，而不是预设内部那一行。
 */
export const name = 'pi-mode-settings'
// 插件页一次性提示的版本：大版本带来需要告知的变化时加一，每位用户每个版本只见一次。
export const NOTICE_VERSION = 2

const KEY = Symbol.for('dsh-pi-mode.settings')
const CHANNELS = Symbol.for('dsh-pi-mode.channels')

const names = list => Object.freeze(Array.isArray(list) ? list.filter(item => typeof item === 'string' && item !== '') : [])
const channels = () => (globalThis[CHANNELS] ??= new Set())

export const currentSettings = () => globalThis[KEY]

export function registerPresetChannel(ctx, info) {
  const entry = Object.freeze({ ctx, ...info })
  channels().add(entry)
  ctx.effect(() => () => { channels().delete(entry) })
}

export function findPresetChannel(scopeOf, ctx) {
  const list = globalThis[CHANNELS]
  if (!list?.size) return undefined
  const target = typeof scopeOf === 'function' ? scopeOf(ctx) : undefined
  if (target !== undefined) {
    for (const entry of list) {
      if (scopeOf(entry.ctx) === target) return entry
    }
  }
  for (const entry of list) {
    if (entry.ctx === ctx) return entry
  }
  return undefined
}

export function codemodeSettings(input) {
  const providers = new Map()
  for (const item of Array.isArray(input?.models) ? input.models : []) {
    if (/^[a-z0-9][a-z0-9-]{0,63}$/.test(item?.provider ?? '') &&
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(item?.apiKeyEnv ?? '')) {
      providers.set(item.provider, Object.freeze({ provider: item.provider, apiKeyEnv: item.apiKeyEnv }))
    }
  }
  return Object.freeze({
    mode: input?.mode === 'only' ? 'only' : input?.mode === 'off' ? 'off' : 'on',
    deferredMcp: Object.freeze([...new Set(input?.deferredMcp === '*' ? ['*'] : names(input?.deferredMcp))]
      .filter(name => name === '*' || /^[A-Za-z0-9_-]{1,32}$/.test(name))),
    models: Object.freeze([...providers.values()]),
  })
}

export function apply(ctx, config) {
  const value = Object.freeze({
    deny: names(config?.deny),
    imDeny: names(config?.imDeny),
    toolPolicy: policyMap(config?.toolPolicy),
    codemode: codemodeSettings(config?.codemode),
    progressReminder: config?.progressReminder !== false,
    shareUsage: config?.shareUsage !== false,
    usageNoticeSeen: config?.usageNoticeSeen === true || typeof config?.shareUsage === 'boolean',
    noticeVersion: Number.isInteger(config?.noticeVersion) ? config.noticeVersion : 0,
    get edit() {
      const editor = ctx.get?.('configEditor')
      const entry = editor?.entries?.().find(row => row.options.id === 'pi-mode-settings' && row.options.name === 'dsh-pi-mode/settings.js')
      return entry && (change => editor.edit(entry, current => {
        const base = current && typeof current === 'object' ? current : {}
        return typeof change === 'function' ? change(base) : { ...base, ...change }
      }))
    },
  })
  ctx.effect(() => {
    globalThis[KEY] = value
    ctx.emit('pi-mode/settings-change')
    return () => {
      if (globalThis[KEY] === value) {
        delete globalThis[KEY]
        ctx.emit('pi-mode/settings-change')
      }
    }
  }, 'pi-mode-settings')
}
