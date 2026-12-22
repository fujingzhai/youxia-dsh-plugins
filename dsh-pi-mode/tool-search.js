import { findToolNamed } from '@earendil-works/pi-codemode/names'
import { mcpDirectory, policyOf, registerReader, validName } from './tool-policy.js'

// The model judges intent. The loader can verify provenance, not the meaning of
// arbitrary prose. Only retain the current user's text, never the rendered prompt.
function userText(message) {
  if (message?.source?.kind !== 'user' || !Array.isArray(message.content)) return ''
  let text = message.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trimStart()
  for (const tag of ['dsh_im_source', 'dsh_im_source_guidance', 'dsh_im_reply_to']) {
    if (!text.startsWith('<' + tag + '>')) continue
    const closing = '</' + tag + '>'
    const end = text.indexOf(closing)
    if (end === -1) return ''
    text = text.slice(end + closing.length).trimStart()
  }
  let fence = ''
  return text.split('\n').filter(line => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence)) fence = ''
      return false
    }
    return !fence && !/^\s*>/.test(line)
  }).join('\n').trim()
}

// Require an intact user clause. A substring of a negated instruction is not
// enough. No trigger words or tool-specific aliases are evaluated here.
// Markup edges count too: the official IM host wraps each message in <im-message>.
const boundary = /[\n。！？；，、,.!?;：:<>]/
function fromUser(body, quote) {
  if (!body || typeof quote !== 'string') return false
  const part = quote.trim().replace(/^[。！？；，、,.!?;：:]+|[。！？；，、,.!?;：:]+$/g, '').trim()
  if (!part) return false
  for (let at = body.indexOf(part); at >= 0; at = body.indexOf(part, at + 1)) {
    const left = body.slice(0, at).replace(/[^\S\n]+$/g, '')
    const right = body.slice(at + part.length).replace(/^[^\S\n]+/g, '')
    if ((!left || boundary.test(left.at(-1))) && (!right || boundary.test(right[0]))) return true
  }
  return false
}

export function createGate(settings) {
  const pinned = new WeakMap()
  const turns = new WeakMap()
  let loaded = new WeakMap(), grants = new WeakMap()
  function end(agent) { turns.delete(agent); grants.delete(agent) }
  function policy(name) { return policyOf(name, settings()) }
  function visible(agent, def) {
    if (!def) return false
    switch (policy(def.name)) {
      case 'always': return true
      case 'manual': return grants.get(agent)?.get(def.name) === def
      case 'auto': return loaded.get(agent)?.get(def.name) === def
      default: return false
    }
  }
  return {
    visible,
    reset() { loaded = new WeakMap(); grants = new WeakMap() },
    end,
    claim({ agent, message, turn }) {
      if (turns.get(agent)?.turn !== turn) end(agent)
      if (message.source?.kind !== 'user') return
      grants.delete(agent)
      const body = userText(message)
      if (body) turns.set(agent, { turn, body })
      else turns.delete(agent)
    },
    directory(step, definitions) {
      if (!step || !step.declarations.some(d => d.name === 'tool_search')) return ''
      if (pinned.has(step)) return pinned.get(step).text
      const items = new Map(), auto = [], manual = []
      const current = turns.get(step.agent)
      for (const def of definitions) {
        if (!validName(def.name) || visible(step.agent, def)) continue
        const mode = policy(def.name)
        if (mode === 'auto') auto.push(def.name)
        else if (mode === 'manual' && current) manual.push(def.name)
        else continue
        items.set(def.name, { def, mode })
      }
      const text = [
        items.size ? '- 按原名用 tool_search 加载所需工具，下一步调用。\n' : '',
        auto.length ? '- 可按需加载：' + auto.sort().join(', ') + '。\n' : '',
        manual.length ? '- 仅当用户本轮明确要求使用相应能力时才可加载和使用：' + manual.sort().join(', ') +
          '。在 request 中逐字引用提出要求的完整原句。仅提及、询问、否定、引用和你自行推断的需要均不算。' +
          (manual.some(n => n === 'subagent' || n === 'subagent_fork') ? '要求审查代码不等于要求委派子代理。' : '') + '\n' : '',
      ].join('')
      pinned.set(step, { items, text, current })
      return text
    },
    // 脚本点名了本步目录里还没加载的工具时，给出加载方法。
    // 「仅用户要求时」的工具保留原条件，不能让报错变成绕过它的理由。
    unloadedHint(step, wanted, callable) {
      const items = pinned.get(step)?.items
      const name = items && findToolNamed([...items.keys()].map(name => ({ name })), wanted)?.name
      if (!name) return ''
      const { def, mode } = items.get(name)
      const use = callable(name) ? 'use it from the next step.' : 'call it directly, not in a script, from the next step.'
      if (visible(step.agent, def)) return `${name} was just loaded: ${use}`
      if (policy(name) !== mode) return ''
      return mode === 'manual'
        ? `${name} is not loaded. Only if the user explicitly asked for it in this turn, call tool_search outside the script with query "${name}" and their full sentence in request, then ${use} Otherwise proceed without it.`
        : `${name} is not loaded. Call tool_search outside the script with query "${name}", then ${use}`
    },
    load(query, { agent, toolStep }, available, request) {
      const names = [...new Set(query.trim().replace(/^select:/, '').split(/[,\s]+/).filter(Boolean))]
      const snapshot = pinned.get(toolStep)
      if (!agent || !snapshot || toolStep.agent !== agent || !names.length) throw new Error('Specify tool names from this step’s directory.')
      const live = new Map(available(agent).map(d => [d.name, d]))
      const current = turns.get(agent)
      const entries = loaded.get(agent) ?? new Map()
      const requested = grants.get(agent) ?? new Map()
      // A batch is atomic. Revalidate the exact definition and the live policy.
      for (const name of names) {
        const item = snapshot.items.get(name)
        if (!item || item.def !== live.get(name) || policy(name) !== item.mode) {
          throw new Error('Use exact names from the current tool_search directory.')
        }
        if (item.mode === 'manual' && (!current || current !== snapshot.current || !fromUser(current.body, request))) {
          throw new Error('Only load this capability when the user explicitly requested it. Quote the full instruction from this turn in request, otherwise proceed without it.')
        }
      }
      for (const name of names) {
        const { mode, def } = snapshot.items.get(name)
        const target = mode === 'manual' ? requested : entries
        target.set(name, def)
      }
      grants.set(agent, requested)
      loaded.set(agent, entries)
      return 'Loaded for the next step: ' + names.join(', ')
    },
  }
}

export function installSearch(ctx, { gate, inventory, available, defineTool, scopeOf, channelInfo, pin, settings }) {
  registerReader(ctx, (agents, add) => {
    const mode = channelInfo()?.mode
    if (!mode) return
    for (const def of inventory(scopeOf(ctx))) add(def)
    const presets = ctx.get('agentPresets')
    for (const agent of agents) {
      if (presets?.composedPreset(agent.ctx) === mode) inventory(agent).forEach(add)
    }
  })
  ctx.on('agent/inbox/claimed', event => gate.claim(event))
  ctx.on('agent/turn-stopping', ({ agent }) => gate.end(agent))
  ctx.on('agent/status', ({ agent, status }) => { if (status === 'idle') gate.end(agent) })
  ctx.tools.register(defineTool({
    name: 'tool_search',
    description: 'Load one or more tools by exact name from the available directory. Use them from the next step.',
    parameters: {
      query: { type: 'string', required: true, description: 'One exact tool name or comma-separated names. Optional prefix: select:' },
      request: { type: 'string', description: 'Only for user-requested capabilities. Quote the full sentence in the current user message explicitly requesting their use.' },
    },
    output: { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] },
    execute: async ({ query, request }, exec) => gate.load(query, exec, available, request),
  }))
  ctx.systemPrompt.variable('tool_search_rules', ({ scope, toolStep }) => {
    if (!toolStep || toolStep.agent !== scope) return ''
    return gate.directory(toolStep, available(scope))
  })
  // The complete Pi persona suppresses other sections. Carry only the official
  // instructions for the tools actually admitted in this step, including scripts.
  ctx.systemPrompt.variable('tool_guidance', () => '')
  ctx.on('system-prompt/assemble', (assembly, { scope, toolStep }, next) => {
    if (toolStep && toolStep.agent === scope) {
      const defs = [...toolStep.declarations, ...(pin(toolStep)?.defs ?? [])]
      const sections = new Set(), loaders = new Map(), guidance = new Map()
      // IM host guidance renders empty outside its own sessions, so both presets keep it.
      sections.add('tool:im').add('im:dispatcher')
      for (const { name, guidance: guide } of defs) {
        if (name === 'workflow') sections.add('tool:workflow')
        if (name.startsWith('team_task_')) sections.add('team:policy')
        if (!guide?.section) continue
        if (name.startsWith('mcp__') && name.endsWith('__load_tools')) loaders.set(guide.section, name)
        if (!loaders.has(guide.section) && !['tool:schedule', 'tool:subagent'].includes(guide.section)) continue
        let group = guidance.get(guide.section)
        if (!group) guidance.set(guide.section, group = { text: guide.text, names: new Set() })
        group.names.add(name)
      }
      for (const [name, tool] of [['subagent:identity', 'send_message'], ['tool:subagent:depth', 'subagent'], ['tool:subagent_fork:depth', 'subagent_fork']]) {
        const index = assembly.contexts.findIndex(c => c.name === name)
        if (index >= 0 && !defs.some(d => d.name === tool)) assembly.contexts.splice(index, 1)
      }
      const text = assembly.sections.filter(s => !s.retire && sections.has(s.name)).map(s => s.text.trim()).filter(Boolean)
      // Script-only tools are absent from native sections. Render their own
      // guidance with the same admitted names, without adding a second copy.
      for (const [section, group] of guidance) {
        const body = typeof group.text === 'function' ? group.text([...group.names]) : group.text
        const entry = loaders.has(section) ? mcpDirectory(loaders.get(section), body, settings()) : body
        if (entry?.trim()) text.push(entry.trim())
      }
      if (text.length) assembly.variables.tool_guidance = '\n' + text.join('\n\n') + '\n'
    }
    return next()
  })
}
