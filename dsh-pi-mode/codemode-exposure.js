import { sourceFilter } from './tool-sources.js'
import { fixedTool } from './tool-policy.js'
import { createGate, installSearch } from './tool-search.js'
import { hintedDescription, isCallable, isScriptOnly } from './codemode-catalog.js'
import { findToolNamed } from '@earendil-works/pi-codemode/names'
import { modelTool } from './codemode-models.js'
import { computerUseTools, installComputerUse } from './computer-use.js'

// Separate model-facing entries from script bindings at the host's own registry/executor.
// Both sources are scoped by the host before exposure is considered. Never use the unscoped registry for bindings.
export function installExposure(ctx, api, settings) {
  const { projectToolSchema, ToolExecutionPipeline, executeToolBatch, NativeToolRegistry } = api
  const tools = ctx.tools
  const off = () => settings().mode === 'off'
  const hidden = name => !off() && isScriptOnly(name, settings())
  const allowed = name => {
    if (name === 'codemode') return !off()
    if (name === modelTool) return !off() && settings().models.length > 0
    // MCP 按需工具和电脑操作可能在 Agent 本层注册，不受预设对继承工具的限制。
    if (name.startsWith('mcp__') || computerUseTools.includes(name)) return !settings().deny?.includes(name)
    return true
  }
  installComputerUse(ctx, allowed)
  const presented = definition => {
    const schema = projectToolSchema(definition, false)
    return off() ? schema : { ...schema, description: hintedDescription(definition) }
  }
  if (typeof tools.definitions === 'function') {
    const get = (name, agent, toolSet) => allowed(name) ? tools.executable(name, agent, toolSet) : undefined
    const pipeline = new ToolExecutionPipeline(ctx, { get: (name, agent, toolSet) =>
      hidden(name) ? undefined : get(name, agent, toolSet) })
    tools.setExecutor({
      describe: definitions => ({ schemas: definitions.filter(d => allowed(d.name) && !hidden(d.name)).map(presented) }),
      execute: input => executeToolBatch(input, pipeline, () => 10),
    })
    return {
      bindings: exec => off() ? [] : tools.definitions(exec.agent, exec.toolSet).filter(d => allowed(d.name) && isCallable(d.name)),
      lookup: (name, agent, toolSet) => off() ? undefined : get(name, agent, toolSet),
    }
  }

  const gate = api.toolSearch ? createGate(settings) : undefined
  const sourceAllows = sourceFilter(ctx)
  const enabled = def => fixedTool(def.name) || sourceAllows(def)
  const admitted = (scope, d) => d !== undefined && allowed(d.name) && (!gate || (enabled(d) && gate.visible(scope, d)))
  const projections = new WeakMap()
  const decorate = definition => {
    if (definition === undefined || off()) return definition
    const cached = projections.get(definition)
    if (cached) return cached
    const description = hintedDescription(definition)
    const view = description === definition.description ? definition : Object.freeze({ ...definition, description })
    projections.set(definition, view)
    return view
  }
  const stepBindings = new WeakMap()
  class PiRoot extends NativeToolRegistry {
    get(name, scope) {
      const d = super.get(name, scope)
      return admitted(scope, d) && !hidden(name) ? decorate(d) : undefined
    }
    inventory(scope) {
      return super.getAll(scope).filter(d => d.name !== modelTool)
    }
    available(scope) {
      return this.inventory(scope).filter(d => allowed(d.name) && enabled(d))
    }
    getAll(scope) {
      return super.getAll(scope).filter(d => admitted(scope, d) && !hidden(d.name)).map(decorate)
    }
    binding(name, scope) {
      const d = super.get(name, scope)
      return !off() && admitted(scope, d) && isCallable(name) ? d : undefined
    }
    scriptTools(scope, step) {
      return off() ? [] : super.getAll(scope).filter(d => admitted(scope, d) && isCallable(d.name) &&
        (hidden(d.name) || step.declares(decorate(d))))
    }
  }
  const registry = new PiRoot('DSH-Pi Code Mode registry')
  tools.setRoot(registry)
  // Pin bindings during prompt assembly, and re-check the live scope on dispatch.
  // Do not grant script-only bindings under a nearer, separately selected root.
  function pin(step) {
    if (!step || off() || !step.declarations.some(d => d.name === 'codemode')) return undefined
    let saved = stepBindings.get(step)
    if (!saved) {
      const selected = tools.selectRoot(step.agent)
      const defs = selected === registry ? registry.scriptTools(step.agent, step)
        : step.declarations.filter(d => allowed(d.name) && isCallable(d.name) && d.name !== modelTool)
      saved = { selected, defs, map: new Map(defs.map(d => [d.name, d])) }
      stepBindings.set(step, saved)
    }
    return saved
  }
  if (gate) {
    installSearch(ctx, { ...api, gate, settings, inventory: scope => registry.inventory(scope), available: scope => registry.available(scope), pin })
    let previous = ''
    ctx.on('pi-mode/settings-change', () => {
      const { policy, deny } = settings()
      const snapshot = JSON.stringify([policy, deny])
      if (snapshot !== previous) gate.reset()
      previous = snapshot
    })
  }
  const lookup = (name, agent, step) => {
    if (off()) return undefined
    const saved = step?.agent === agent && stepBindings.get(step)
    if (!saved || !allowed(name) || saved.selected !== tools.selectRoot(agent)) return undefined
    const live = saved.selected === registry ? registry.binding(name, agent) : tools.get(name, agent)
    return live && saved.map.get(name) === live ? live : undefined
  }
  // 脚本目录里没有、但换个入口就能用的工具：只能直调的，或本步还没加载的。
  function missingHint(step, wanted) {
    if (!step) return ''
    const direct = findToolNamed(step.declarations, wanted)?.name
    if (direct && !isCallable(direct)) return `${direct} is not available in scripts. Call it directly.`
    return gate?.unloadedHint(step, wanted, isCallable) ?? ''
  }
  return {
    pin,
    missingHint,
    bindings({ toolStep, agent }) {
      if (off() || toolStep?.agent !== agent) return []
      return pin(toolStep)?.defs.filter(d => lookup(d.name, agent, toolStep) === d) ?? []
    },
    lookup,
  }
}
