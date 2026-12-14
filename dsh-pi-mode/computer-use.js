// DSH 默认给非 PTC 预设独立的程序工具。自定义 agentPreset 时也可能给出原生入口。
export const computerUseTools = Object.freeze(['cua_run_code', 'cua'])

export function installComputerUse(ctx, allowed) {
  ctx.systemPrompt.variable('computer_use_rules', () => '')
  // complete 会在 assemble 之后恢复原模板。只把本作用域的官方段落放进变量，
  // 让平台、权限、输入策略和操作说明随宿主变化，不复制 SDK 或缓存上一轮的授权。
  ctx.on('system-prompt/assemble', (assembly, { scope, toolStep, toolSet }, next) => {
    const section = assembly.sections.find(s => s.name === 'computer-use:dsh-cua' && !s.retire)
    if (section?.text.trim() && scope) {
      const entry = computerUseTools.find(name => allowed(name) && (toolStep
        ? toolStep.agent === scope && toolStep.declarations.some(d => d.name === name)
        : ctx.tools.get(name, scope, toolSet) !== undefined))
      if (entry) {
        const rule = entry === 'cua_run_code'
          ? '直接调用 cua_run_code，在其独立的 TypeScript 环境里使用 cua 和 inspect。其他工具在程序外调用。'
          : '直接调用 cua，按原生工具声明的 method 和 params 执行以下操作。'
        assembly.variables.computer_use_rules = `\n## 电脑操作\n\n${rule}\n\n${section.text}\n`
      }
    }
    return next()
  })
}
