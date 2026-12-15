/**
 * 两种预设的 channel 行（Pi 模式用 desktop，Pi-IM 用 im）：
 *
 * 1. 提供 {{channel_rules}}＝config.rules（结果交付）与 {{gui_rules}}＝config.guiRules（仅桌面界面），按主题分别插入。
 * 2. 登记当前预设作用域对应的渠道信息（channel / mode / personalKey / deny），供共用核心里的 codemode.js 按预设读取
 *    各自的 deny / imDeny 与使用统计模式，避免桌面端与 IM 串线。
 * 3. 全局工具屏蔽：先在继承层处理全局名单。PiRoot 再对当前作用域的全部工具执行按需加载和禁用策略。
 *    名单＝config.deny ＋ 个人名单（pi-mode-settings 的 deny 对应 desktop、imDeny 对应 im）；IM 渠道工具在 Pi 模式由 PiRoot 按 tool-policy.js 的 imOnlyTool 拒绝。
 *    在预设作用域用 tools.restrict 屏蔽，模型声明与执行使用同一份限制；先用不带作用域的 tools.get 确认是全局注册，
 *    跳过预设工具和暂未注册的名字；注册表或个人设置变化时重算。DSH 0.2.2 起 assemble 监听器不再接收工具列表。
 */
import { registerPresetChannel } from './settings.js'
import { apply as applyUsage } from './usage.js'

export const name = 'pi-mode-channel'
export const inject = ['tools', 'systemPrompt']

// 个人名单由 settings.js（profile 补丁里的 pi-mode-settings 条目）登记，见该文件说明。
const SETTINGS = Symbol.for('dsh-pi-mode.settings')
const PERSONAL_KEY = { desktop: 'deny', im: 'imDeny' }

export function apply(ctx, config) {
  if (config?.profile === true) return applyUsage(ctx)
  const own = Object.freeze(Array.isArray(config?.deny) ? config.deny.filter(item => typeof item === 'string' && item !== '') : [])
  const channel = config?.channel === 'im' ? 'im' : 'desktop'
  const personalKey = PERSONAL_KEY[channel]
  const mode = channel === 'im' ? 'pi-im' : 'pi'
  const rules = typeof config?.rules === 'string' ? config.rules : ''
  const guiRules = channel === 'im' ? '' : typeof config?.guiRules === 'string' ? config.guiRules : ''
  let current = '[]'
  let disposeMask
  let refreshing = false
  let refreshPending = false
  let disposed = false

  registerPresetChannel(ctx, { channel, mode, personalKey, deny: own })
  // A rule naming a delivery tool this step does not declare (another IM host, or none) is left out.
  const delivery = ['present', 'dsh_im_return_file']
  ctx.systemPrompt.variable('channel_rules', ({ toolStep } = {}) => {
    if (!toolStep?.declarations) return rules
    const declared = new Set(toolStep.declarations.map(d => d.name))
    return rules.split('\n').filter(line => delivery.every(name => declared.has(name) || !line.includes(name))).join('\n')
  })
  ctx.systemPrompt.variable('gui_rules', () => guiRules)

  function refresh() {
    if (disposed) return
    if (refreshing) {
      refreshPending = true
      return
    }
    // restrict 和 dispose 也会发 tools/change；不递归，但须补算期间收到的变更。
    refreshing = true
    try {
      do {
        refreshPending = false
        const personal = globalThis[SETTINGS]?.[personalKey]
        const deny = [...new Set([...own, ...(Array.isArray(personal) ? personal : [])])]
          .filter(name => typeof name === 'string' && ctx.tools.get(name) !== undefined).sort()
        const key = JSON.stringify(deny)
        if (key === current) continue
        const next = deny.length ? ctx.tools.restrict({ deny }) : undefined
        const previous = disposeMask
        disposeMask = next
        current = key
        previous?.()
      } while (refreshPending && !disposed)
    } finally {
      refreshing = false
    }
  }

  ctx.effect(() => () => {
    disposed = true
    disposeMask?.()
  })
  ctx.on('tools/change', refresh)
  ctx.on('pi-mode/settings-change', refresh)
  ctx.on('ready', refresh)
  refresh()
}
