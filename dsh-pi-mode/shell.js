/**
 * 按运行 DSH 的系统提供 {{shell_tool}}、{{shell_rules}}（搜索与退出码）及 {{dsh_rules}}（实现定位与 dsh-doc 入口）。
 *
 * 提示词是整份替换的，官方工具自己注入的英文段落不会出现，所以对应说法写在这里。
 * Windows 挂了官方 glob / grep（自带 ripgrep，不要求本机安装 rg），命令行是 PowerShell；
 * macOS / Linux 不挂这两个工具，继续用 bash 的 ls、rg、find。
 * 命令按 process.platform 选择，文档从当前宿主的 CLI 包定位。
 */
import fs from 'node:fs'
import { dirname, isAbsolute, join, sep } from 'node:path'

export const name = 'pi-mode-shell'
export const inject = ['systemPrompt', 'tools']

const RULES = {
  win32: [
    '- 用 glob 工具——而不是 shell find——按路径模式查找文件。',
    '- 用 grep 工具——而不是 shell grep 或 rg——搜索文件内容。需要上下文时，对命中的文件用 read。',
    '- 检查 pwsh 的 [exit code: N] 标记并结合命令语义判断；非预期失败或输出异常先查明再继续，不把无匹配等正常状态当失败。被中断后单独一个 [exit code: 1] 且没有信号标记，是终止，不是命令本身失败。',
  ].join('\n'),
  posix: [
    "- 列目录、找文件、搜内容都用 bash（ls、rg、find）。围绕同一子目录连续操作时优先传 workdir{{wd}}；内联多行脚本用 <<'EOF' 避免引号转义出错。",
    '- 检查 bash 的 [exit code: N] 标记并结合命令语义判断；非预期失败或输出异常先查明再继续，不把无匹配等正常状态当失败。',
  ].join('\n'),
}

// DSH 0.2.3 移除了 working_directory 工具：只在它还注册着时提一句。
export const shellRules = (platform = process.platform, workingDirectoryTool = false) =>
  (platform === 'win32' ? RULES.win32 : RULES.posix).replace('{{wd}}', workingDirectoryTool ? ' 或切 working_directory' : '')
export const shellTool = (platform = process.platform) => platform === 'win32' ? 'pwsh' : 'bash'

export function dshRules() {
  return '- 涉及 DSH 本身先加载 dsh-doc，按需查当前版本文档，信息不足再联网，不默认遍历、解包或通读源码。检出目录用于检查或扩展 DSH，安装版文档用运行时提供的入口，勿从检出目录拼接。技能参考文件从其 Base directory 读取。入口缺失、定位组件或搜索 app.asar 时，按 references/locate-docs.md 操作，勿猜路径。'
}

// 桌面宿主给出的实现根是整个运行时目录。只信当前 CLI 的安装锚点，不从工作区或 profile 依赖猜路径。
function installedDocs(anchor) {
  if (typeof anchor !== 'string' || !isAbsolute(anchor)) return
  const cli = dirname(anchor)
  if (cli.endsWith(sep + join('apps', 'cli'))) return // 源码检出保留宿主定位
  try {
    if (JSON.parse(fs.readFileSync(anchor, 'utf8')).name !== '@deepseek-ai/dsh') return
    const entry = join(cli, 'docs', 'user', 'index.md')
    if (fs.statSync(entry).isFile()) return entry
  } catch {
    // 旧版或精简安装可能不带文档，保留原上下文和 dsh-doc 的定位流程。
  }
}

export function apply(ctx) {
  ctx.systemPrompt.variable('shell_tool', () => shellTool())
  ctx.systemPrompt.variable('shell_rules', () => shellRules(process.platform, ctx.tools.get('working_directory') !== undefined))
  ctx.systemPrompt.variable('dsh_rules', () => dshRules())

  const entry = installedDocs(ctx.get?.('profileContext')?.installAnchor)
  if (!entry) return
  ctx.on('system-prompt/assemble', (assembly, _context, next) => {
    // 保留宿主的实现目录和刷新机制。宿主隐藏本机路径时也不附加文档路径。
    const { contexts } = assembly
    const i = contexts.findIndex(c => c.name === 'harness:source' && c.text.trim())
    if (i >= 0 && !contexts.some(c => c.name === 'pi-mode:docs')) {
      contexts.splice(i + 1, 0, {
        name: 'pi-mode:docs', interpolate: false,
        text: `DSH 安装版文档入口：${JSON.stringify(entry)}。`,
      })
    }
    return next()
  })
}
