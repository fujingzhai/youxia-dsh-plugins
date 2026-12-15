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

// Restrict recognition to tool-specific booleans and explicit lists in the
// owning plugin. Missing keys do not mean that a tool is disabled. Each site can
// also switch its own flag, so Pi edits the same key the plugin reads.
// fallback: a known key of a plugin that defaults to on and omits the key.
function flagSite(config, name, fallback) {
  for (const key of ['tools', 'toolSettings']) {
    const table = config[key]
    if (!table || typeof table !== 'object' || Array.isArray(table) || !Object.hasOwn(table, name)) continue
    const value = table[name]
    const put = next => ({ ...config, [key]: { ...table, [name]: next } })
    if (typeof value === 'boolean') return { value, set: on => put(on) }
    if (typeof value?.enabled === 'boolean') return { value: value.enabled, set: on => put({ ...value, enabled: on }) }
    if (typeof value?.disabled === 'boolean') return { value: !value.disabled, set: on => put({ ...value, disabled: !on }) }
  }
  const denied = Array.isArray(config.disabledTools) ? config.disabledTools : undefined
  if (denied?.includes(name)) {
    return { value: false, set: on => on ? { ...config, disabledTools: denied.filter(item => item !== name) } : config }
  }
  if (Array.isArray(config.enabledTools) && config.enabledTools.every(item => typeof item === 'string')) {
    const list = config.enabledTools, value = list.includes(name)
    return { value, set: on => on === value ? config : { ...config, enabledTools: on ? [...list, name] : list.filter(item => item !== name) } }
  }
  const camel = name.replace(/[-_]([a-z])/g, (_, c) => c.toUpperCase())
  const lower = camel.charAt(0).toLowerCase() + camel.slice(1)
  for (const key of [name + 'Enabled', lower + 'Enabled', 'enable' + camel.charAt(0).toUpperCase() + camel.slice(1)]) {
    if (typeof config[key] === 'boolean') return { value: config[key], set: on => ({ ...config, [key]: on }) }
  }
  // A deny list without this tool: the tool is on, and the list can turn it off.
  if (denied) return { value: true, set: on => on ? config : { ...config, disabledTools: [...denied, name] } }
  if (fallback) return { value: true, set: on => ({ ...config, [fallback]: on }) }
}

function toolFlag(config, name) {
  return flagSite(config, name)?.value
}

// Switch every site that still disagrees. A removed denial can expose an allow-list.
export function setTool(config, name, on, fallback) {
  let next = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  for (let i = 0; i < 4; i++) {
    const site = flagSite(next, name, fallback)
    if (!site || site.value === on) return next
    next = site.set(on)
  }
  return next
}
export const enableTool = (config, name, fallback) => setTool(config, name, true, fallback)

// Qoder writes these keys only after its own settings page changes them.
const defaultKeys = new Map([['ImageGen', 'imageGenEnabled'], ['ImageSearch', 'imageSearchEnabled']])

export function sourceCatalog(ctx, readFlags = subscriptionFlags) {
  const entries = ctx.get?.('configEditor')?.entries?.() ?? []
  const packages = pluginPackages(entries)
  const options = new Map()
  const explicit = new Map()
  for (const row of entries) {
    const entry = row.options
    const pkg = entry?.name?.match(packagePattern)?.[0]
    if (!pkg || pkg.startsWith('@deepseek-ai/') || pkg === 'dsh-pi-mode') continue
    // Keep the editor row: writing back must target the same entry that was read.
    if (!options.has(pkg) || entry.name === pkg) options.set(pkg, row)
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
    const row = options.get(group)
    const entry = row?.options
    const config = entry?.config ?? {}
    const fallback = group === 'dsh-subscription-qoder' ? defaultKeys.get(name) : undefined
    const site = flagSite(config, name, fallback)
    let enabled = site?.value
    // fix: how Pi can switch the tool in its own plugin. A disabled plugin is left to the plugin page.
    let blocked, fix = site ? { kind: 'config', row, fallback } : undefined
    const tool = name.replace(/^dsh_subscriptions_/, '')
    if (group === subscriptions && subscriptionTools.includes(tool)) {
      if (flags === undefined) flags = readFlags(home)
      const providers = (tool === 'image_generate' ? ['codex', 'grok'] : ['grok'])
        .filter(provider => !Array.isArray(config.providers) || config.providers.includes(provider))
      if (flags === null) blocked = 'unreadable'
      else {
        if (enabled !== false && !providers.some(provider => flags[provider]?.[tool] !== false)) enabled = false
        fix = providers.length ? { kind: 'subscriptions', tool, providers } : undefined
      }
    }
    if (entry?.disabled === true || config.enabled === false) {
      blocked = 'source'
      fix = undefined
    } else if (enabled === false) blocked = 'source'
    const result = { group, blocked, fix }
    memo.set(def, result)
    return result
  }
  return {
    inspect,
    *disabledNames() {
      const off = name => { const { blocked, fix } = inspect({ name }); return blocked === 'source' && fix }
      for (const [name, pkg] of explicit) {
        if (pkg && off(name)) yield name
      }
      for (const name of defaultKeys.keys()) {
        if (off(name)) yield name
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
