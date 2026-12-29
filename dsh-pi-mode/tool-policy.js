import { createHash } from 'node:crypto'
import { delegation, setTool, sourceCatalog } from './tool-sources.js'

// The Pi preset owns its baseline. Skill-gated Office tools keep their native lifecycle.
const core = new Set([
  'read', 'read_image', 'write', 'edit', 'apply_patch', 'bash', 'pwsh', 'glob', 'grep',
  'job_list', 'job_output', 'job_kill', 'skill', 'ask_user_question', 'present',
  'web_search', 'web_fetch', 'plugin_manager',
])
const office = new Set(['document_render', 'document_convert', 'document_recalculate'])
// IM channels: community dsh-im (dsh_im_*) and the official IM host (im_*).
// Their reply and delivery tools are core in Pi-IM, like present in Pi; the
// others load on demand there. Pi mode is not an IM session and offers none of them.
const delivery = new Set(['dsh_im_return_file', 'im_send', 'im_reply', 'im_send_file'])
const officialIm = new Set(['im_read', 'im_history', 'im_members', 'im_read_image', 'im_read_file', 'im_send', 'im_reply', 'im_send_file'])
export function imOnlyTool(name) {
  return name.startsWith('dsh_im_') || officialIm.has(name)
}
const policies = new Set(['always', 'auto', 'manual'])
const internal = new Set(['codemode', 'tool_search', 'run_code', 'pi_plus_model'])
export function fixedTool(name) {
  return core.has(name) || office.has(name) || delivery.has(name) || internal.has(name)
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
  if (settings.deny?.includes(name) || (settings.channel === 'desktop' && imOnlyTool(name))) return 'deny'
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

// One loading preference, two independent masks. A mask edit names only the
// channels it changes, so enabling one channel cannot alter the other by accident.
// source: true also turns the tool on in its own plugin. source: false turns it off
// there when Pi closes its last channel; both masks are cleared, so the plugin's
// switch alone decides again (see usage.js).
export function validChange(change) {
  if (!change || typeof change !== 'object') return false
  const names = Object.hasOwn(change, 'name') ? [change.name] : change.names
  if (!Array.isArray(names) || !names.length || names.length > 16 || !names.every(name => validName(name) && !fixedTool(name))) return false
  const keys = Object.keys(change).filter(key => key !== 'name' && key !== 'names')
  if (keys.length !== Object.keys(change).length - 1) return false
  if (keys.length === 1 && keys[0] === 'policy') return policies.has(change.policy)
  const masks = keys.filter(key => key === 'deny' || key === 'imDeny')
  return masks.length > 0 && masks.every(key => typeof change[key] === 'boolean') &&
    keys.every(key => masks.includes(key) || (key === 'source' && typeof change.source === 'boolean')) &&
    (change.source !== true || masks.some(key => change[key] === false)) &&
    (change.source !== false || (masks.length === 2 && masks.every(key => change[key] === false)))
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
  const next = { ...current }
  for (const key of ['deny', 'imDeny']) {
    if (!Object.hasOwn(change, key)) continue
    const list = new Set(Array.isArray(current[key]) ? current[key] : [])
    for (const name of names) {
      if (change[key]) list.add(name)
      else list.delete(name)
    }
    next[key] = [...list]
  }
  return next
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

// The panel lists registered extensions and tools a plugin has switched off
// but Pi can switch back on. Stale names in the personal lists stay saved, unlisted.
export function inventory(ctx, settings) {
  const shared = ctx.get('tools')?.getAll() ?? []
  const agents = ctx.get('agents')?.list() ?? []
  const sources = sourceCatalog(ctx)
  const { toolPolicy = {}, deny = [], imDeny = [] } = settings
  const rows = new Map()
  const add = def => {
    const { name, description } = def
    if (!validName(name) || fixedTool(name) || rows.has(name)) return
    const { group, blocked, fix } = sources.inspect(def)
    rows.set(name, { name, group, blocked, ...(imOnlyTool(name) && { imOnly: true }),
      ...(fix && { fix: fix.kind === 'subscriptions' ? { kind: fix.kind, tool: fix.tool, providers: fix.providers } : { kind: fix.kind } }),
      description: description?.split('\n')[0].slice(0, 220),
      policy: policyOf(name, { policy: toolPolicy }), deny: deny.includes(name), imDeny: imDeny.includes(name) })
  }
  for (const def of shared) add(def)
  // Agent-level registrations (MCP members, computer use) only exist inside sessions.
  for (const reader of readers) reader(agents, add)
  for (const name of sources.disabledNames()) add({ name })
  // The CUA provider can be enabled before the first session exists.
  if (ctx.get('computerUse')?.providerName === 'dsh-cua') {
    const platform = process.platform === 'win32' ? 'cua-windows' : 'cua-macos'
    const entry = ctx.get('configEditor')?.entries?.().find(row => row.options.id === platform)
    const selected = entry?.options.config?.agentPreset ?? 'ptc'
    // With preset-scoped CUA the provider only honors false. Both Pi modes request the program tool.
    if (ctx.get('cuaTools')) add({ name: selected === false ? 'cua' : 'cua_run_code' })
    else for (const mode of ['pi', 'pi-im']) add({ name: selected === false || selected === mode ? 'cua' : 'cua_run_code' })
  }
  return [...rows.values()].sort((a, b) =>
    (priority.get(a.name) ?? order.length) - (priority.get(b.name) ?? order.length) || a.name.localeCompare(b.name))
}

// Switch the tools where their plugins store the switch. Subscriptions keeps its
// own store behind an RPC, so the client switches those before saving the masks.
export async function setSources(ctx, names, on) {
  const editor = ctx.get?.('configEditor')
  const sources = sourceCatalog(ctx)
  const registered = new Map((ctx.get?.('tools')?.getAll() ?? []).map(def => [def.name, def]))
  const edits = new Map()
  for (const name of names) {
    const { blocked, fix } = sources.inspect(registered.get(name) ?? { name })
    if (fix?.kind !== 'config' || !fix.row || (on ? !blocked : blocked)) continue
    if (!edits.has(fix.row)) edits.set(fix.row, [])
    edits.get(fix.row).push([name, fix.fallback])
  }
  for (const [row, list] of edits) {
    await editor.edit(row, current => list.reduce((config, [name, fallback]) => setTool(config, name, on, fallback), current))
  }
}
