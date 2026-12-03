import { renderToolSample, toCodemodeIdentifier } from '@earendil-works/pi-codemode/declarations'
import { modelTool } from './codemode-models.js'

const directOnly = new Set(['codemode', 'run_code', 'ask_user_question', 'present', 'dsh_im_return_file'])
export const isCallable = name => !directOnly.has(name)
const namespaceID = name => toCodemodeIdentifier(name.replace(/^mcp__/, '')).toLowerCase()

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
  const hint = (Object.hasOwn(directValueHints, definition.name) && directValueHints[definition.name])
    || (includeFileEdits && Object.hasOwn(scriptEditValueHints, definition.name) && scriptEditValueHints[definition.name])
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

export function makeCatalog(definitions, project, settings) {
  const catalog = new Map()
  const ordered = definitions.filter(t => isCallable(t.name) && t.name !== modelTool).sort((a, b) =>
    Number(toCodemodeIdentifier(b.name) === b.name) - Number(toCodemodeIdentifier(a.name) === a.name))
  for (const definition of ordered) {
    const originalName = definition.name, base = toCodemodeIdentifier(originalName)
    const namespace = mcpNamespace(originalName, settings.deferredMcp)
    let name = base
    for (let i = 2; catalog.has(name); i++) name = base + '_' + i
    const schema = project(definition, true)
    const description = hintedDescription(definition, { includeFileEdits: true })
    const contract = resultContract(definition, namespace)
    const declaration = () => renderToolSample({ name, description, inputSchema: schema.parameters, outputSchema: contract.schema })
    catalog.set(name, { definition, schema, value: contract.value, declaration, info: { name, originalName, description,
      parameters: schema.parameters, output: contract.schema, ...(namespace && { namespace }) } })
  }
  return catalog
}

export function discovery(catalog) {
  const tools = [...catalog.values()]
  const namespaces = [...new Set(tools.map(x => x.info.namespace).filter(Boolean))]
  function members(namespace) {
    const fullName = namespace.startsWith('mcp__') ? namespace : 'mcp__' + namespace
    const candidates = namespaces.includes(fullName) ? [fullName] : namespaces.filter(name => namespaceID(name) === namespaceID(namespace))
    return candidates.length === 1 ? tools.filter(entry => entry.info.namespace === candidates[0]) : []
  }
  return [
    { name: 'describeTool', spread: true, execute: ([name, options]) => {
      if (typeof name !== 'string') throw new Error('describeTool() expects a name string.')
      const entry = catalog.get(name) ?? tools.find(x => x.info.originalName === name)
      if (entry) return options?.format === 'typescript' ? entry.declaration() : { ...entry.info, declaration: entry.declaration() }
    } },
    { name: 'describeNamespace', execute: name => {
      if (typeof name !== 'string') throw new Error('describeNamespace() expects a name string.')
      const entries = members(name)
      if (!entries.length) return undefined
      const loader = entries.find(x => x.info.originalName.endsWith('__load_tools'))
      const guide = loader?.definition.guidance?.text
      const loading = typeof guide === 'function' ? guide([loader.info.originalName]) : guide
      return { name: entries[0].info.namespace, tools: entries.map(x => x.info.name),
        ...(loader && { loader: loader.info.name }), ...(loading && { loading }) }
    } },
    { name: 'searchTools', spread: true, execute: ([query, options]) => {
      const limit = options?.limit ?? 8, namespace = options?.namespace
      if (typeof query !== 'string' || !Number.isSafeInteger(limit) || limit < 1 ||
          (namespace != null && typeof namespace !== 'string')) {
        throw new Error('searchTools() expects a query and optional {limit: positive integer, namespace: string}.')
      }
      const terms = [...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean))]
      return (namespace ? members(namespace) : tools).map(({ info: { name, originalName, description } }) => {
        const id = (name + ' ' + originalName).toLowerCase(), words = description.toLowerCase()
        const score = terms.reduce((sum, term) => sum + (name.toLowerCase() === term ? 12 : id.includes(term) ? 4 : words.includes(term) ? 1 : 0), 0)
        return { name, description, score }
      }).filter(item => !terms.length || item.score).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, limit).map(({ name, description }) => ({ name, description }))
    } },
  ]
}
