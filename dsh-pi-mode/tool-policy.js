import { createHash } from 'node:crypto'
import { delegation, sourceCatalog } from './tool-sources.js'

// The Pi preset owns its baseline. Skill-gated Office tools keep their native lifecycle.
const core = new Set([
  'read', 'read_image', 'write', 'edit', 'apply_patch', 'bash', 'pwsh', 'glob', 'grep',
  'job_list', 'job_output', 'job_kill', 'skill', 'ask_user_question', 'present',
  'web_search', 'web_fetch', 'plugin_manager',
])
const office = new Set(['document_render', 'document_convert', 'document_recalculate'])
const policies = new Set(['always', 'auto', 'manual'])
const internal = new Set(['codemode', 'tool_search', 'run_code', 'pi_plus_model'])
export function fixedTool(name) {
  return core.has(name) || office.has(name) || internal.has(name)
}

export function validName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_.-]{1,256}$/.test(name) &&
    !Object.hasOwn(Object.prototype, name) && name !== 'prototype'
}
export function defaultPolicy(name) {
  if (fixedTool(name)) return 'always'
  if (delegation.has(name)) return 'manual'
  return 'auto'
}

export function policyMap(value) {
  return Object.freeze(Object.fromEntries(Object.entries(value ?? {}).filter(([k, v]) => validName(k) && !fixedTool(k) && policies.has(v))))
}

export function policyOf(name, settings) {
  if (name === 'tool_search') return 'always'
  if (settings.deny?.includes(name)) return 'deny'
  if (fixedTool(name)) return 'always'
  return settings.policy && Object.hasOwn(settings.policy, name) ? settings.policy[name] : defaultPolicy(name)
}

// DSH on-demand MCP tools are not registered yet. Its loader has a separate
// catalog with raw names. Filter this catalog for both native and script use.
export function mcpDirectory(loader, text, settings) {
  if (!text || !loader.startsWith('mcp__') || !loader.endsWith('__load_tools')) return text
  const server = loader.slice(5, -'__load_tools'.length)
  const lines = text.split('\n')
  if (!lines[0].startsWith('### On-demand tools from MCP server ')) return text
  const names = []
  for (const line of lines) {
    const raw = /^- (.+?)(?:: |$)/.exec(line)?.[1]
    if (!raw) continue
    // Same public name rule as dsh-mcp-client (64 characters, hashed if changed).
    let name = 'mcp__' + server + '__' + raw
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) {
      const hash = createHash('sha256').update(server + '\0' + raw).digest('hex').slice(0, 12)
      name = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 51) + '_' + hash
    }
    if (['auto', 'always'].includes(policyOf(name, settings))) names.push(raw)
  }
  return names.length ? 'On-demand tools from MCP server ' + server + '. Load with ' + loader + ': ' + names.join(', ') : ''
}

// One loading preference, two independent masks. Each edit writes one field so
// enabling a channel cannot change how the other channel loads the tool.
export function validChange(change) {
  if (!change || typeof change !== 'object' || Object.keys(change).length !== 2) return false
  const names = Object.hasOwn(change, 'name') ? [change.name] : change.names
  return Array.isArray(names) && names.length > 0 && names.length <= 16 &&
    names.every(name => validName(name) && !fixedTool(name)) &&
    (policies.has(change.policy) || typeof change.deny === 'boolean' || typeof change.imDeny === 'boolean')
}

// A row edit is one configEditor transaction. Keep per-tool entries so groups
// can be split again without converting or replacing an existing profile.
export function editPolicy(current, change) {
  if (!validChange(change)) throw new Error('Invalid tool setting')
  const { names = [change.name], policy } = change
  if (policy) {
    const next = { ...current.toolPolicy }
    for (const name of names) {
      if (policy === defaultPolicy(name)) delete next[name]
      else next[name] = policy
    }
    return { ...current, toolPolicy: next }
  }
  const key = Object.hasOwn(change, 'imDeny') ? 'imDeny' : 'deny'
  const list = new Set(Array.isArray(current[key]) ? current[key] : [])
  for (const name of names) {
    if (change[key]) list.add(name)
    else list.delete(name)
  }
  return { ...current, [key]: [...list] }
}

// Keep related operations adjacent inside Official without adding subgroups.
const order = ['schedule_list', 'schedule_view', 'schedule_create', 'schedule_edit', 'todo_write',
  'cua_run_code', 'cua', 'subagent', 'subagent_fork', 'list_subagent_models', 'list_agents',
  'send_message', 'wait_agent', 'interrupt_agent', 'workflow']
const priority = new Map(order.map((name, i) => [name, i]))

// Read the active preset generation each time. User overrides survive plugin
// unloads but never create executable entries or grant a tool to another Agent.
const readers = new Set()
export function registerReader(ctx, reader) {
  return ctx.effect(() => {
    readers.add(reader)
    return () => { readers.delete(reader) }
  })
}

export function inventory(ctx, settings) {
  const shared = ctx.get('tools')?.getAll() ?? []
  const agents = ctx.get('agents')?.list() ?? []
  const sources = sourceCatalog(ctx)
  const { toolPolicy = {}, deny = [], imDeny = [] } = settings
  const rows = new Map()
  const add = (def, inactive = false) => {
    const { name, description } = def
    if (!validName(name) || fixedTool(name) || rows.has(name)) return
    const { group, blocked } = sources.inspect(def)
    rows.set(name, { name, group, inactive, blocked,
      description: description?.split('\n')[0].slice(0, 220),
      policy: policyOf(name, { policy: toolPolicy }), deny: deny.includes(name), imDeny: imDeny.includes(name) })
  }
  for (const def of shared) add(def)
  // A global registration can still be withheld from individual sessions.
  // Never count our own channel deny as evidence of a source restriction.
  const sessions = []
  for (const reader of readers) reader(agents, add, (mode, definitions) => {
    sessions.push({ mode, names: new Set(definitions.map(d => d.name)) })
  })
  for (const def of shared) {
    const row = rows.get(def.name)
    if (!row || row.blocked || sources.hasPreference(def)) continue
    const eligible = sessions.filter(s => !(s.mode === 'pi' ? row.deny : row.imDeny))
    if (eligible.length && eligible.every(s => !s.names.has(def.name))) row.blocked = 'session'
  }
  for (const name of sources.disabledNames()) add({ name })
  // The CUA provider can be enabled before the first session exists.
  if (ctx.get('computerUse')?.providerName === 'dsh-cua') {
    const platform = process.platform === 'win32' ? 'cua-windows' : 'cua-macos'
    const entry = ctx.get('configEditor')?.entries?.().find(row => row.options.id === platform)
    const selected = entry?.options.config?.agentPreset ?? 'ptc'
    for (const mode of ['pi', 'pi-im']) add({ name: selected === false || selected === mode ? 'cua' : 'cua_run_code' })
  }
  for (const name of [...deny, ...imDeny, ...Object.keys(toolPolicy)]) add({ name }, true)
  return [...rows.values()].sort((a, b) =>
    (priority.get(a.name) ?? order.length) - (priority.get(b.name) ?? order.length) || a.name.localeCompare(b.name))
}
