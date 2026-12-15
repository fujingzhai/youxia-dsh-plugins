import { getCallSites } from 'node:util'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const delegation = new Set(['list_agents', 'wait_agent', 'subagent', 'subagent_fork', 'send_message', 'interrupt_agent', 'list_subagent_models', 'workflow',
  'team_task_create', 'team_task_get', 'team_task_update', 'team_task_list'])
// DSH publishes tool definitions without a package field. Prefer the package
// visible at registration. For tools registered before Pi, use known names and
// installed package namespaces. A source can narrow access but cannot grant it.
const official = new Set([
  ...delegation, 'schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit',
  'todo_write', 'cua', 'cua_run_code', 'load_workspace_dependencies', 'session_send_message',
  'get_goal', 'create_goal', 'update_goal', 'exit_plan_mode',
  'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource',
])
const experimental = new Set([
  'enter_worktree', 'exit_worktree', 'plugin_market', 'ralph',
  'session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read',
  'terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_list', 'terminal_close',
  'user_terminal_list', 'user_terminal_read',
])
const packageHints = new Map([
  ['default_reasoning_level', 'dsh-default-reasoning'],
  ['image_generate', 'dsh-plugin-subscriptions'], ['x_search', 'dsh-plugin-subscriptions'],
  ['video_generate', 'dsh-plugin-subscriptions'], ['ImageGen', 'dsh-subscription-qoder'],
  ['ImageSearch', 'dsh-subscription-qoder'],
])
const owners = new WeakMap()
// When a canonical name is occupied, subscriptions only owns the prefixed alias.
const shadowed = new WeakSet()
function noteAliases(defs) {
  const names = new Set([...defs].map(d => d.name))
  for (const def of defs) {
    const key = def.origin ?? def
    if (names.has('dsh_subscriptions_' + def.name)) shadowed.add(key)
    else shadowed.delete(key)
  }
}
const packagePattern = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*(?=\/|$)/i

function pluginPackages(entries) {
  const packages = new Map()
  for (const entry of entries) {
    const name = entry.options?.name?.match(packagePattern)?.[0]
    if (!name || name.startsWith('@deepseek-ai/') || name === 'dsh-pi-mode') continue
    const key = name.split('/').at(-1).replaceAll('-', '_').toLowerCase()
    packages.set(key, name)
  }
  return packages
}

export function watchSources(ctx) {
  const tools = ctx.get('tools')
  if (!tools?.getAll) return
  let previous = new Set()
  try { previous = new Set(tools.getAll()) } catch { /* the root can mount later */ }
  noteAliases(previous)
  ctx.on('tools/change', () => {
    // A change can also mean the host is unloading its tool registry.
    let current
    try { current = new Set(tools.getAll()) } catch { return }
    noteAliases(current)
    const added = [...current].filter(def => !previous.has(def))
    previous = current
    if (!added.length) return
    for (const site of getCallSites(48)) {
      if (!site.scriptName) continue
      const file = site.scriptName.replaceAll('\\', '/')
      const i = file.lastIndexOf('/node_modules/')
      if (i < 0) continue
      const owner = file.slice(i + '/node_modules/'.length).match(packagePattern)?.[0]
      if (!owner || owner === 'dsh-pi-mode' || owner === 'dsh-context' ||
          owner.startsWith('@deepseek-ai/cordis') || owner === '@deepseek-ai/dsh-tools' || owner === '@deepseek-ai/dsh-scope') continue
      for (const def of added) owners.set(def, owner)
      break
    }
  })
}

function groupFor(def, packages) {
  const { name } = def
  if (name.startsWith('mcp__')) return 'MCP · ' + name.slice(5).split('__')[0]
  const source = owners.get(def.origin ?? def) ?? owners.get(def)
  if (source && !source.startsWith('@deepseek-ai/')) return source
  if (experimental.has(name) || source?.startsWith('@deepseek-ai/dsh-experimental-')) return 'experimental'
  if (official.has(name) || name.startsWith('team_task_') || name.startsWith('timeline_') || source) return 'official'
  if (name.startsWith('dsh_im_')) return packages.get('dsh_im') ?? 'dsh-im'
  const hint = packageHints.get(name.replace(/^dsh_subscriptions_/, ''))
  if (hint && !shadowed.has(def.origin ?? def) && packages.get(hint.replaceAll('-', '_')) === hint) return hint
  const tokens = name.toLowerCase().split('_')
  while (tokens.length) {
    const match = packages.get(tokens.join('_'))
    if (match) return match
    tokens.pop()
  }
  return 'other'
}

// dsh-plugin-subscriptions registers all tools and only applies its stored
// preferences in agent/created. Read the tool flags, never the account store.
const subscriptions = 'dsh-plugin-subscriptions'
const subscriptionTools = ['x_search', 'video_generate', 'image_generate']
let cached
function subscriptionFlags(home) {
  const file = join(home, 'plugins', 'subscriptions', 'provider-settings.json')
  try {
    const stat = statSync(file)
    const stamp = [file, stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size].join(':')
    if (cached?.stamp === stamp) return cached.flags
    const doc = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    const flags = {}
    for (const provider of ['codex', 'grok']) {
      const state = doc.providers?.[provider]?.tools ?? {}
      flags[provider] = Object.fromEntries(subscriptionTools.map(tool => [tool, state[tool] !== false]))
    }
    cached = { stamp, flags }
    return flags
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    return null
  }
}

function toolFlag(config, name) {
  // Restrict recognition to tool-specific booleans and explicit lists in
  // the owning plugin. Missing keys do not mean that a tool is disabled.
  for (const table of [config.tools, config.toolSettings]) {
    if (!table || !Object.hasOwn(table, name)) continue
    const value = table[name]
    if (typeof value === 'boolean') return value
    if (typeof value?.enabled === 'boolean') return value.enabled
    if (typeof value?.disabled === 'boolean') return !value.disabled
  }
  if (Array.isArray(config.disabledTools) && config.disabledTools.includes(name)) return false
  if (Array.isArray(config.enabledTools) && config.enabledTools.every(item => typeof item === 'string')) {
    return config.enabledTools.includes(name)
  }
  const camel = name.replace(/[-_]([a-z])/g, (_, c) => c.toUpperCase())
  const lower = camel.charAt(0).toLowerCase() + camel.slice(1)
  for (const key of [name + 'Enabled', lower + 'Enabled', 'enable' + camel.charAt(0).toUpperCase() + camel.slice(1)]) {
    if (typeof config[key] === 'boolean') return config[key]
  }
}

export function sourceCatalog(ctx, readFlags = subscriptionFlags) {
  const entries = ctx.get?.('configEditor')?.entries?.() ?? []
  const packages = pluginPackages(entries)
  const options = new Map()
  const explicit = new Map()
  for (const { options: entry } of entries) {
    const pkg = entry?.name?.match(packagePattern)?.[0]
    if (!pkg || pkg.startsWith('@deepseek-ai/') || pkg === 'dsh-pi-mode') continue
    if (!options.has(pkg) || entry.name === pkg) options.set(pkg, entry)
    const remember = name => {
      if (typeof name === 'string' && toolFlag(entry.config, name) !== undefined) {
        explicit.set(name, explicit.has(name) && explicit.get(name) !== pkg ? null : pkg)
      }
    }
    for (const table of [entry.config?.tools, entry.config?.toolSettings]) {
      if (table && typeof table === 'object' && !Array.isArray(table)) Object.keys(table).forEach(remember)
    }
    for (const list of [entry.config?.enabledTools, entry.config?.disabledTools]) {
      if (Array.isArray(list)) list.forEach(remember)
    }
  }
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  let flags
  const memo = new WeakMap()
  function inspect(def) {
    if (memo.has(def)) return memo.get(def)
    const { name } = def
    let group = groupFor(def, packages)
    if (group === 'other' && explicit.get(name)) group = explicit.get(name)
    const entry = options.get(group)
    const config = entry?.config ?? {}
    let enabled = toolFlag(config, name)
    const tool = name.replace(/^dsh_subscriptions_/, '')
    let blocked
    if (group === subscriptions && subscriptionTools.includes(tool)) {
      if (flags === undefined) flags = readFlags(home)
      const providers = tool === 'image_generate' ? ['codex', 'grok'] : ['grok']
      if (flags === null) blocked = 'unreadable'
      else enabled = enabled !== false && providers.some(provider =>
        (!Array.isArray(config.providers) || config.providers.includes(provider)) && flags[provider]?.[tool] !== false)
    }
    if (entry?.disabled === true || config.enabled === false || enabled === false) blocked = 'source'
    const result = { group, blocked, configured: enabled !== undefined || !!blocked }
    memo.set(def, result)
    return result
  }
  return {
    inspect,
    hasPreference: def => inspect(def).configured,
    *disabledNames() {
      for (const [name, pkg] of explicit) {
        if (pkg && inspect({ name }).blocked) yield name
      }
      for (const name of ['ImageGen', 'ImageSearch']) {
        if (inspect({ name }).blocked) yield name
      }
    },
  }
}

// A registry walk can resolve the same name several times. Share only a
// synchronous pass, and reread the source before subsequent steps/dispatches.
export function sourceFilter(ctx) {
  let sources
  return def => {
    if (!sources) {
      sources = sourceCatalog(ctx)
      queueMicrotask(() => { sources = undefined })
    }
    return !sources.inspect(def).blocked
  }
}
