import { hintedDescription, isCallable, isScriptOnly } from './codemode-catalog.js'
import { modelTool } from './codemode-models.js'

// Separate model-facing entries from script bindings at the host's own registry/executor.
// Both sources are scoped by the host before exposure is considered. Never use the unscoped registry for bindings.
export function installExposure(ctx, api, settings) {
  const { projectToolSchema, ToolExecutionPipeline, executeToolBatch, NativeToolRegistry } = api
  const tools = ctx.tools
  const off = () => settings().mode === 'off'
  const hidden = name => !off() && isScriptOnly(name, settings())
  const allowed = name => name === 'codemode' ? !off()
    : name === modelTool ? !off() && settings().models.length > 0
      : !name.startsWith('mcp__') || !settings().deny?.includes(name)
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

  const projections = new WeakMap()
  const decorate = definition => {
    if (definition === undefined || off()) return definition
    const description = hintedDescription(definition)
    if (description === definition.description) return definition
    let view = projections.get(definition)
    if (!view) {
      view = Object.freeze({ ...definition, description })
      projections.set(definition, view)
    }
    return view
  }
  const stepBindings = new WeakMap()
  class PiRoot extends NativeToolRegistry {
    get(name, scope) {
      return allowed(name) && !hidden(name) ? decorate(super.get(name, scope)) : undefined
    }
    getAll(scope) {
      return super.getAll(scope).filter(d => allowed(d.name) && !hidden(d.name)).map(decorate)
    }
    binding(name, scope) {
      return !off() && allowed(name) && isCallable(name) ? super.get(name, scope) : undefined
    }
    scriptTools(scope, step) {
      return off() ? [] : super.getAll(scope).filter(d => allowed(d.name) && isCallable(d.name) &&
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
  const lookup = (name, agent, step) => {
    if (off()) return undefined
    const saved = step?.agent === agent && stepBindings.get(step)
    if (!saved || !allowed(name) || saved.selected !== tools.selectRoot(agent)) return undefined
    const live = saved.selected === registry ? registry.binding(name, agent) : tools.get(name, agent)
    return live && saved.map.get(name) === live ? live : undefined
  }
  return {
    pin,
    bindings({ toolStep, agent }) {
      if (off() || toolStep?.agent !== agent) return []
      return pin(toolStep)?.defs.filter(d => lookup(d.name, agent, toolStep) === d) ?? []
    },
    lookup,
  }
}
