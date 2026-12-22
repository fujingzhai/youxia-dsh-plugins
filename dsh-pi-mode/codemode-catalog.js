import { mcpDirectory } from './tool-policy.js'
import { describeToolOutput, renderToolSample, toCodemodeIdentifier } from '@earendil-works/pi-codemode/declarations'
import { discover, searchCatalog } from '@earendil-works/pi-codemode/discovery'
import { findToolNamed } from '@earendil-works/pi-codemode/names'
import { modelTool } from './codemode-models.js'
import { computerUseTools } from './computer-use.js'

// Delivery publishes to the user once per tool call; keep it out of scripts.
const directOnly = new Set(['codemode', 'tool_search', 'run_code', ...computerUseTools, 'ask_user_question', 'present',
  'dsh_im_return_file', 'im_send', 'im_reply', 'im_send_file'])
export const isCallable = name => !directOnly.has(name)
const namespaceID = name => toCodemodeIdentifier(name.replace(/^mcp__/i, '')).toLowerCase()

export function mcpNamespace(name, servers = []) {
  if (!name.startsWith('mcp__')) return undefined
  const configured = servers.filter(server => server !== '*').sort((a, b) => b.length - a.length)
    .find(server => name.startsWith('mcp__' + server + '__'))
  const server = configured ?? /^mcp__(.+?)__.+$/.exec(name)?.[1]
  return server && 'mcp__' + server
}

export function isScriptOnly(name, settings) {
  if (!isCallable(name) || settings?.mode === 'off') return false
  if (name === modelTool || settings.mode === 'only') return true
  if (name.endsWith('__load_tools')) return false
  const deferred = settings.deferredMcp ?? []
  const namespace = mcpNamespace(name, deferred)
  return namespace !== undefined && (deferred.includes('*') || deferred.includes(namespace.slice('mcp__'.length)))
}

// Compact hints beside common direct-tool declarations. File-edit hints stay inside the script catalog
// so direct edit tools are not nudged into scripts with nested string escaping.
const directValueHints = {
  read: '{path, offset, totalLines, lines: [{number, text}]}',
  bash: 'foreground {exitCode, stdout: {text, truncated}, stderr: {text, truncated}}; exitCode can be nonzero',
  pwsh: 'foreground {exitCode, stdout: {text, truncated}, stderr: {text, truncated}}; exitCode can be nonzero',
  plugin_manager: 'a JSON string, not an object; JSON.parse(result) for list actions',
}

const scriptEditValueHints = {
  write: 'an object including full file text (avoid returning raw result)',
  edit: 'an object including full before/after file text (avoid returning raw result)',
  apply_patch: 'an object including full before/after file text (avoid returning raw result)',
}

export function hintedDescription(definition, { includeFileEdits = false } = {}) {
  let hint = (Object.hasOwn(directValueHints, definition.name) && directValueHints[definition.name])
    || (includeFileEdits && Object.hasOwn(scriptEditValueHints, definition.name) && scriptEditValueHints[definition.name])
  // 批量查询常用工具按实际返回结构提示字段。脚本内 api 已有完整类型，直调只附短摘要。
  const name = definition.name
  if (!includeFileEdits && definition.output && (name === 'web_search' || name === 'web_fetch' || name.startsWith('mcp__'))) {
    const { schema } = resultContract(definition, mcpNamespace(name))
    const shape = describeToolOutput(name, schema)
    if (shape?.length <= 160 && shape !== '`unknown`') hint = shape
  }
  return hint ? definition.description + '\nCodemode result: ' + hint + '.' : definition.description
}

// DSH's MCP bridge publishes a canonical envelope. Adapt that contract, not arbitrary JSON.
function resultContract(definition, namespace) {
  const output = definition.output.schema
  if (namespace && output?.additionalProperties === false &&
      output.properties?.content?.type === 'array' && Object.hasOwn(output.properties, 'structuredContent') &&
      Object.keys(output.properties).length === 2 && output.required?.includes('content')) {
    if (output.required.includes('structuredContent')) return {
      schema: output.properties.structuredContent, value: result => result.value.structuredContent,
    }
    return { schema: { type: 'string' },
      value: result => result.content.filter(block => block.type === 'text').map(block => block.text).join('\n') }
  }
  return { schema: output, value: result => result.value }
}

// 同一批工具的提示词、目录、调用共用别名。原名合法的工具先占位，避免覆盖。
function scriptNames(definitions, settings) {
  const names = new Map()
  const ordered = definitions.filter(t => isCallable(t.name) && t.name !== modelTool).sort((a, b) =>
    Number(toCodemodeIdentifier(b.name) === b.name) - Number(toCodemodeIdentifier(a.name) === a.name))
  for (const definition of ordered) {
    const originalName = definition.name, base = toCodemodeIdentifier(originalName)
    const namespace = mcpNamespace(originalName, settings.deferredMcp)
    let name = base
    for (let i = 2; names.has(name); i++) name = base + '_' + i
    names.set(name, { definition, namespace })
  }
  return names
}

// 只列直调声明看不到的名字。不要每步渲染所有 schema，或把 MCP 的说明塞进 system。
export function scriptIndex(definitions, settings) {
  if (settings.mode !== 'only' && !definitions.some(d => d.name.startsWith('mcp__'))) return ''
  const names = [], namespaces = new Set()
  let hasLoader = false
  for (const [name, { definition, namespace }] of scriptNames(definitions, settings)) {
    const loader = namespace && definition.name.endsWith('__load_tools')
    if (!loader && !isScriptOnly(definition.name, settings)) continue
    if (loader) hasLoader = true
    if (namespace) namespaces.add(namespace)
    else names.push(name)
  }
  return [
    names.length ? '- 脚本工具：' + names.sort().join(', ') + '。' : '',
    namespaces.size ? '- MCP 命名空间：' + [...namespaces].sort().join(', ') + '。用 await api("命名空间") 查工具。' : '',
    hasLoader ? '- 按需加载的工具先用 await describeNamespace(name) 查看 loading，调用对应加载器后下一步再用。' : '',
  ].filter(Boolean).join('\n')
}

export function makeCatalog(definitions, project, settings) {
  const catalog = new Map()
  for (const [name, { definition, namespace }] of scriptNames(definitions, settings)) {
    const originalName = definition.name
    const schema = project(definition, true)
    const description = hintedDescription(definition, { includeFileEdits: true })
    const contract = resultContract(definition, namespace)
    const declaration = () => renderToolSample({ name, description, inputSchema: schema.parameters, outputSchema: contract.schema })
    catalog.set(name, { definition, schema, settings, value: contract.value, declaration, info: { name, originalName, description,
      parameters: schema.parameters, output: contract.schema, ...(namespace && { namespace }) } })
  }
  return catalog
}

// missing(名字) 返回换个入口才能用的工具该怎么用，没有就返回空串。
export function discovery(catalog, missing = () => '') {
  const tools = [...catalog.values()]
  const namespaces = [...new Set(tools.map(x => x.info.namespace).filter(Boolean))]
  const index = {
    tools: tools.map(({ info }) => ({ name: info.name, description: info.description, namespace: info.namespace,
      inputSchema: info.parameters, outputSchema: info.output })),
    namespaces: namespaces.map(name => ({ name })),
  }
  // 同名规整后可能带 _2 等后缀。按 DSH 原名查询时，让 api 展示实际可以调用的别名。
  const aliases = new Map(tools.filter(t => t.info.originalName !== t.info.name)
    .map(t => [t.info.originalName, t.info.name]))
  function members(namespace) {
    const fullName = namespace.startsWith('mcp__') ? namespace : 'mcp__' + namespace
    const candidates = namespaces.includes(fullName) ? [fullName] : namespaces.filter(name => namespaceID(name) === namespaceID(namespace))
    return candidates.length === 1 ? tools.filter(entry => entry.info.namespace === candidates[0]) : []
  }
  return [
    { name: 'api', spread: true, execute: args => {
      const hints = [], rest = []
      for (const arg of args.flat()) {
        const asked = typeof arg === 'string' ? arg : arg?.query
        // 沙箱报“tools.X 不存在”时让模型来查 api("X")。这里不能只回名字相近的别的工具。
        const hint = typeof asked === 'string' && !aliases.has(asked) && !findToolNamed(index.tools, asked) && missing(asked)
        if (hint) hints.push('// ' + hint)
        else rest.push(aliases.get(arg) ?? arg)
      }
      return [...new Set(hints), ...(rest.length || !hints.length ? [discover(index, 'api', rest)] : [])].join('\n\n')
    } },
    { name: 'describeTool', spread: true, execute: ([name, options]) => {
      if (typeof name !== 'string') throw new Error('describeTool() expects a name string.')
      const entry = catalog.get(aliases.get(name) ?? name)
        ?? catalog.get(findToolNamed(index.tools, name)?.name)
      if (entry) return options?.format === 'typescript' ? entry.declaration() : { ...entry.info, declaration: entry.declaration() }
    } },
    { name: 'describeNamespace', execute: name => {
      if (typeof name !== 'string') throw new Error('describeNamespace() expects a name string.')
      const entries = members(name)
      if (!entries.length) return undefined
      const loader = entries.find(x => x.info.originalName.endsWith('__load_tools'))
      const guide = loader?.definition.guidance?.text
      const raw = typeof guide === 'function' ? guide([loader.info.originalName]) : guide
      const loading = loader && mcpDirectory(loader.info.originalName, raw, loader.settings)
      return { name: entries[0].info.namespace, tools: entries.map(x => x.info.name),
        ...(loader && { loader: loader.info.name }), ...(loading && { loading }) }
    } },
    { name: 'searchTools', spread: true, execute: ([query, options]) => {
      const limit = options?.limit ?? 8, namespace = options?.namespace
      if (typeof query !== 'string' || !Number.isSafeInteger(limit) || limit < 1 ||
          (namespace != null && typeof namespace !== 'string')) {
        throw new Error('searchTools() expects a query and optional {limit: positive integer, namespace: string}.')
      }
      const pool = namespace ? members(namespace) : tools
      if (!pool.length) return []
      if (!query.trim()) return pool.slice(0, limit).map(({ info: { name, description } }) => ({ name, description }))
      const within = namespace ? [{ name: pool[0].info.namespace }] : undefined
      return searchCatalog(index, query, limit, within).map(({ name, description }) => ({ name, description }))
    } },
  ]
}
