const gap = '\n… [output truncated] …\n'
export const errorText = error => error instanceof Error ? error.message : String(error)

function head(value, n) {
  const s = value.slice(0, n)
  return /[\uD800-\uDBFF]$/.test(s) ? s.slice(0, -1) : s
}

function tail(value, n) {
  if (!n) return ''
  const s = value.slice(-n)
  return /^[\uDC00-\uDFFF]/.test(s) ? s.slice(1) : s
}

export function scriptText(items, value) {
  const main = [], consoleLines = []
  for (const item of items) {
    if (item.type === 'text') (item.console ? consoleLines : main).push(item.text)
  }
  if (value !== undefined) main.push(typeof value === 'string' ? value : JSON.stringify(value))
  const output = main.length > 1 ? main.map((line, i) => `==> text ${i + 1}/${main.length} <==\n${line}`) : main
  if (consoleLines.length) output.push('<console_output>\n' + consoleLines.join('\n') + '\n</console_output>')
  return output.join('\n')
}

export async function boundOutput(ctx, exec, text, maxTokens) {
  const chars = Math.min(maxTokens ?? 10_000, 32_000) * 4
  if (text.length <= chars) return { output: text }
  // A silent script asked not to emit text. Do not persist it as a side effect.
  if (chars === 0) return { output: '[文本输出预算为 0]', outputTruncated: true }
  const half = Math.floor(chars / 2)
  const output = head(text, half) + gap + tail(text, chars - half)
  const spill = ctx.get('spillStore')
  const sessionId = exec.agent.session.header.id
  if (spill && sessionId && !exec.signal.aborted) {
    try {
      const ref = await spill.saveText({
        owner: { sessionId },
        source: { kind: 'tool', toolName: 'codemode', callId: exec.callId, label: 'result' },
        suggestedName: 'codemode.txt',
        content: text,
      })
      if (typeof ref?.locator === 'string' && ref.locator) return { output, outputTruncated: true, fullOutputPath: ref.locator }
    } catch { /* A failed spill is not a failed script. */ }
  }
  return { output, outputTruncated: true }
}

export function reportText(report) {
  const label = report.status === 'ok' ? 'Script completed'
    : report.status === 'cancelled' ? 'Script cancelled' : 'Script failed'
  const calls = report.calls
  const ok = calls.filter(c => c.status === 'ok').length
  const errors = calls.filter(c => c.status === 'error').length
  const cancelled = calls.filter(c => c.status === 'cancelled').length
  const nonzero = calls.filter(c => c.exitCode != null && c.exitCode !== 0)
  const notable = calls.filter(c => c.status !== 'ok' || nonzero.includes(c))
  const sections = [`${label} · ${report.durationMs} ms · ${calls.length} calls (${ok} ok, ${errors} errors, ${cancelled} cancelled${nonzero.length ? ', ' + nonzero.length + ' nonzero exits' : ''})`]
  if (report.error) sections.push('Script error:\n' + report.error)
  if (notable.length) {
    sections.push('Child outcomes: ' + notable.slice(0, 16).map(c =>
      `#${c.index} ${c.name}: ${c.status}${c.exitCode == null || c.exitCode === 0 ? '' : ' (exit ' + c.exitCode + ')'}`).join('; ') +
      (notable.length > 16 ? `; +${notable.length - 16} more in the call trace` : '') +
      (report.status === 'ok' ? '' : '. Completed tool effects were not rolled back.'))
  } else if (calls.length && report.status !== 'ok') sections.push('Completed tool effects were not rolled back.')
  if (report.output) sections.push(report.output)
  if (report.fullOutputPath) sections.push(`[Full output: ${report.fullOutputPath} — read with offset/limit]`)
  else if (report.outputTruncated && !report.output.includes('预算为 0')) sections.push('[Full output could not be saved. Narrow the batch or filter in the script.]')
  return sections.join('\n\n')
}
