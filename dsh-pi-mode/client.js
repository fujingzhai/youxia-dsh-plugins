window.__ModuleLoader__.load({
  id: 'dsh-pi-mode',
  factory(require) {
    const React = require('react')
    const { Switch, Button } = require('@deepseek-ai/dsh-client-ui-primitives/client')
    const h = React.createElement
    const namespace = 'youxiaPiMode'
    const text = {
      zh: {
        toolHeading: '工具管理', sources: '工具来源', tools: '工具', loadMode: '加载方式',
        explain: 'Pi 模式与 Pi-IM 只常驻核心工具，其余扩展工具默认延迟加载，可在此改为常驻，或在 Pi（桌面和网页）、IM（机器人）中分别禁用。设置只作用于这两个模式，不影响 DSH 其他模式。',
        syncNote: '有自身开关的插件工具与插件设置双向同步：在此打开会打开插件里的开关，Pi 与 IM 都关闭时也会关掉它，DSH 其他模式随之变化。',
        autoNote: '由模型按需决定', manualNote: '你明确提出后才用', alwaysNote: '每轮直接可用',
        findTool: '在当前来源中查找', auto: '自主加载', manual: '仅用户要求时', always: '常驻',
        pluginOff: '插件已停用', unreadable: '无法读取插件设置', offHint: 'Pi 和 IM 都关闭，不会加载',
        sourceOffHint: '插件里已关闭，打开会同时开启插件里的开关', sourceCloseHint: '另一侧已关，关闭后插件里的开关也会关闭', teamNote: '需在会话的模型菜单开启「使用智能体团队」', imOnly: '仅在 Pi-IM 中提供',
        autoHelp: '模型按需加载', manualHelp: '只有用户在本轮明确要求时才加载', alwaysHelp: '随会话直接提供',
        official: '官方', experimental: '实验性', other: '其他插件', empty: '此来源暂无可用工具。', noResults: '没有匹配的工具。',
        schedule: '定时任务', agents: '子代理', team: '团队任务', computer: '电脑操作', goal: '目标管理',
        resources: 'MCP 资源', worktree: '工作树', sessions: '会话检索', terminal: '终端', userTerminal: '用户终端',
        some: '部分', mixed: '已分别设置', enable: '启用', disable: '禁用',
        someHelp: '部分启用，点击全部关闭', items: '项', toggle: '展开或收起', saving: '保存中…',
        heading: '设置',
        codeMode: 'Code Mode',
        codeModeDesc: '默认开启，同时作用于 Pi 模式与 Pi-IM。允许模型用 JavaScript 批量、链式调用工具并筛选结果；关闭后仅使用原生工具直调，对后续请求生效。',
        codeModeOnlyTag: '仅脚本',
        codeModeOnlyHint: '当前在个人配置中设为仅脚本模式（only）；关闭后再开启将恢复默认模式（on）。',
        share: '帮助改进 Pi 模式插件',
        noticeTitle: '欢迎使用 DSH-Pi 2.0',
        noticeBody: 'Pi 模式与 Pi-IM 只常驻核心工具，其余扩展工具改为延迟加载：模型需要时才会取用，子代理等则在你明确提出时才会使用。',
        noticeTip: '如需调整，可在「插件 → DSH-Pi → 工具管理」中把常用工具设为常驻，或为桌面与 IM 分别关闭。',
        defaultOn: '默认开启，可随时在「插件 → DSH-Pi」关闭。',
        details: '仅在使用 Pi 模式或 Pi-IM 时发送匿名统计：日期、插件版本、每周轮换的随机编号、当天用过的模式，以及是否用过 Code Mode。不收集对话、代码、脚本内容、文件路径或账号等任何隐私信息；原始记录保留 14 天后自动清理。',
        off: '关闭统计',
        done: '知道了',
        error: '设置未保存，请重试。',
        sourceError: '未能打开插件里的开关，请到该插件的设置中开启。',
        unavailable: '暂时无法读取设置。',
        globalOff: '已随 DSH 遥测设置停用。',
      },
      en: {
        toolHeading: 'Tools', sources: 'Tool sources', tools: 'Tool', loadMode: 'Loading',
        explain: 'Pi Mode and Pi-IM keep only core tools resident. Other extension tools load on demand by default; here you can make them resident or disable them separately for Pi (desktop and web) and IM (bots). These settings apply only to these two modes, never to other DSH modes.',
        syncNote: 'Plugin tools with their own switch stay in sync with the plugin: turning one on here turns on the plugin’s switch, and closing both Pi and IM turns it off, which also applies to other DSH modes.',
        autoNote: 'the agent decides', manualNote: 'only when you ask', alwaysNote: 'ready every turn',
        findTool: 'Search this source', auto: 'As needed', manual: 'On request', always: 'Always',
        pluginOff: 'Plugin disabled', unreadable: 'Plugin settings unavailable', offHint: 'Off for both Pi and IM; not loaded',
        sourceOffHint: 'Off in its plugin; turning it on here also turns it on there', sourceCloseHint: 'The other channel is off; closing this also turns off the plugin’s switch', teamNote: 'Turn on “Use agent team” in the session’s model menu', imOnly: 'Pi-IM only',
        autoHelp: 'Load as needed', manualHelp: 'Load only if the user explicitly asks this turn', alwaysHelp: 'Available from the start',
        official: 'Official', experimental: 'Experimental', other: 'Other plugins', empty: 'No tools available from this source.', noResults: 'No matching tools.',
        schedule: 'Schedules', agents: 'Subagents', team: 'Team tasks', computer: 'Computer use', goal: 'Goals',
        resources: 'MCP resources', worktree: 'Worktrees', sessions: 'Session search', terminal: 'Terminal', userTerminal: 'User terminal',
        some: 'Some', mixed: 'Mixed', enable: 'Enable', disable: 'Disable',
        someHelp: 'Partially enabled. Click to disable all.', items: 'tools', toggle: 'Expand or collapse', saving: 'Saving…',
        heading: 'Settings',
        codeMode: 'Code Mode',
        codeModeDesc: 'On by default for both Pi Mode and Pi-IM. Lets the model batch, chain, and filter tool calls in JavaScript; turn off to use direct native tools only on subsequent requests.',
        codeModeOnlyTag: 'Script-only',
        codeModeOnlyHint: 'Currently set to script-only mode (only) in your profile config; turning off and back on restores default mode (on).',
        share: 'Help improve the Pi Mode plugin',
        noticeTitle: 'Welcome to DSH-Pi 2.0',
        noticeBody: 'Pi Mode and Pi-IM now keep only core tools resident. Other tools load on demand when the model needs them, and subagents are used only when you ask.',
        noticeTip: 'To adjust this, open Plugins → DSH-Pi → Tools to make a tool resident or turn it off separately for desktop and IM.',
        defaultOn: 'On by default. You can turn this off anytime in Plugins → DSH-Pi.',
        details: 'Sends anonymous usage counts only when you use Pi Mode or Pi-IM: the date, plugin version, a weekly rotating random ID, which modes were used that day, and whether Code Mode was used. No conversations, code, scripts, file paths, accounts, or other personal data are collected; raw records are automatically deleted after 14 days.',
        off: 'Turn off',
        done: 'Got it',
        error: 'Could not save setting. Please try again.',
        sourceError: 'Could not turn it on in its plugin. Enable it in that plugin’s settings.',
        unavailable: 'Settings are temporarily unavailable.',
        globalOff: 'Disabled by DSH telemetry setting.',
      },
    }

    // The panel can explain a name without adding labels to the model's directory.
    const toolLabels = {
      schedule_create: '创建定时任务', schedule_edit: '修改定时任务', schedule_list: '列出定时任务', schedule_view: '查看任务详情',
      subagent: '新建子代理', subagent_fork: '带上下文分派', list_subagent_models: '列出可选模型',
      send_message: '发送协作消息', list_agents: '列出协作者', wait_agent: '等待协作者', workflow: '多代理工作流',
      team_task_create: '新建团队任务', team_task_get: '查看团队任务', team_task_list: '列出团队任务', team_task_update: '更新团队任务',
      cua_run_code: '电脑操作', cua: '原生电脑操作', todo_write: '待办事项',
      load_workspace_dependencies: '加载工作区依赖', dsh_im_return_file: '回传文件', dsh_im_group_file: '群文件',
      dsh_im_group_history: '群聊记录', enter_worktree: '进入工作树', exit_worktree: '退出工作树',
      session_search: '搜索会话', session_event_search: '搜索会话事件', session_trace: '会话追踪',
      session_event_read: '读取会话事件', session_event_trace: '会话事件追踪', session_send_message: '跨会话发消息',
      terminal_open: '打开终端', terminal_list: '列出终端', terminal_read: '读取终端', terminal_close: '关闭终端',
      terminal_signal: '发送信号', terminal_send: '发送输入', user_terminal_list: '列出用户终端', user_terminal_read: '读取用户终端',
      list_mcp_resources: '资源列表', list_mcp_resource_templates: '资源模板', read_mcp_resource: '读取资源',
      create_goal: '创建目标', get_goal: '查看目标', update_goal: '更新目标', ralph: '循环任务', plugin_market: '插件市场',
      exit_plan_mode: '退出计划模式', timeline_tree: '时间线结构', timeline_tasks: '时间线任务',
      timeline_pull: '拉取时间线', timeline_read: '读取时间线', timeline_reply: '回复时间线消息',
      ImageGen: '生成图片', ImageSearch: '搜索图片', image_generate: '生成图片', video_generate: '生成视频', x_search: '搜索 X', default_reasoning_level: '推理强度',
    }

    // Translate names locally. Prefer a known translation or a Chinese title
    // supplied by the plugin. Preserve its exact identifier alongside it.
    const words = {
      repository: '仓库', repositories: '仓库', branch: '分支', commit: '提交', pr: '拉取请求', pull: '拉取',
      request: '请求', review: '审查', comment: '评论', notification: '通知', issue: '议题', label: '标签',
      stats: '统计', usage: '用量', quota: '额度', summary: '摘要', summarize: '总结',
      memory: '记忆', knowledge: '知识', base: '库', path: '路径',
      table: '表格', row: '行', column: '列', sheet: '工作表', block: '块', reference: '引用', citation: '引文',
      browser: '浏览器', tab: '标签页', screenshot: '截图', id: '编号', url: '网址',
      weather: '天气', city: '城市', time: '时间', date: '日期', location: '位置', map: '地图', route: '路线',
      list: '列出', get: '获取', find: '查找', search: '搜索', query: '查询', read: '读取', lookup: '查询',
      open: '打开', close: '关闭', fetch: '获取', create: '创建', add: '添加', remove: '移除', delete: '删除',
      insert: '插入', edit: '编辑', update: '更新', set: '设置', write: '写入', save: '保存', send: '发送',
      generate: '生成', execute: '执行', run: '运行', show: '显示', download: '下载', upload: '上传',
      translate: '翻译', convert: '转换', load: '加载', tools: '工具', workspace: '工作区', project: '项目',
      file: '文件', folder: '文件夹', image: '图片', video: '视频', audio: '音频', web: '网页', page: '页面',
      document: '文档', doc: '文档', book: '图书', paper: '论文', note: '笔记', catalog: '目录', text: '文本',
      author: '作者', title: '标题', data: '数据', record: '记录', archive: '档案', database: '数据库',
      event: '事件', calendar: '日历', account: '账号', user: '用户', profile: '资料', email: '邮件',
      mail: '邮件', message: '消息', chat: '聊天', repo: '仓库', ticket: '工单',
      task: '任务', model: '模型', code: '代码', detail: '详情', history: '历史', status: '状态',
      info: '信息', version: '版本', resource: '资源', content: '内容', tag: '标签', by: '按',
    }
    function translatedName({ name, description }) {
      const canonical = name.replace(/^dsh_subscriptions_/, '')
      if (Object.hasOwn(toolLabels, canonical)) return toolLabels[canonical]
      const first = description?.trim().split(/[。；\n]/)[0]
      if (first && first.length <= 28 && /[\u3400-\u9fff]/.test(first)) return first
      const raw = name.replace(/^mcp__.+?__/, '')
      const tokens = raw.replace(/([a-z])([A-Z])/g, '$1_$2').split(/[_.-]+/).filter(Boolean)
      const chinese = tokens.map(token => {
        const key = token.toLowerCase()
        return Object.hasOwn(words, key) ? words[key] : Object.hasOwn(words, key.replace(/s$/, '')) ? words[key.replace(/s$/, '')] : token
      }).join('')
      return /[\u3400-\u9fff]/.test(chinese) ? chinese : '扩展工具'
    }

    // A channel is on when its plugin provides the tool and Pi does not mask it.
    // A tool its plugin switched off stays editable when Pi knows how to switch it back on.
    const editable = row => !row.blocked || (row.blocked === 'source' && Boolean(row.fix))
    // IM channel tools never apply to Pi mode, so their Pi switch stays off.
    const channelOn = (row, key) => !row.blocked && !row[key] && !(key === 'deny' && row.imOnly)
    function controlState(members) {
      const available = members.filter(editable)
      const active = available.filter(r => channelOn(r, 'deny') || channelOn(r, 'imDeny'))
      const reason = available.length ? null : members[0].blocked === 'unreadable' ? 'unreadable' : 'pluginOff'
      return { available, active, reason, policy: available.length ? commonValue(active.length ? active : available, 'policy') : null }
    }

    // The panel mirrors each plugin's own switch. Opening a channel of a tool its
    // plugin switched off turns that switch on and keeps the other channel off.
    // Closing the last open channel turns the plugin's switch off again.
    const target = list => list.length === 1 ? { name: list[0].name } : { names: list.map(r => r.name) }
    const otherKey = key => key === 'deny' ? 'imDeny' : 'deny'
    function enableChanges(rows, key) {
      const live = rows.filter(r => !r.blocked), restored = rows.filter(r => r.blocked)
      return [
        live.length && { change: { ...target(live), [key]: false } },
        restored.length && { change: { ...target(restored), [key]: false, [otherKey(key)]: true, source: true },
          subscriptions: restored.filter(r => r.fix?.kind === 'subscriptions').map(r => r.fix) },
      ].filter(Boolean)
    }
    function disableChanges(rows, key) {
      const last = rows.filter(r => r.fix && !r.blocked && !channelOn(r, otherKey(key)))
      const rest = rows.filter(r => !last.includes(r))
      return [
        rest.length && { change: { ...target(rest), [key]: true } },
        last.length && { change: { ...target(last), deny: false, imDeny: false, source: false },
          subscriptions: last.filter(r => r.fix.kind === 'subscriptions').map(r => r.fix) },
      ].filter(Boolean)
    }

    // dsh-plugin-subscriptions keeps tool switches in its own store. Use its RPC
    // (read, then write the full preferences back) instead of editing the file.
    // Switch every configured provider. Turning off fails if any of them stays on.
    async function setSubscriptionTool(rpc, { tool, providers }, on) {
      if (!rpc?.call) throw new Error('RPC unavailable')
      let reached = 0
      for (const provider of providers) {
        let read
        try { read = await rpc.call('/api', 'subscriptions-auth.providerSettings', { provider }) } catch { continue }
        if (!read?.ok) continue
        const settings = read.value?.settings ?? {}
        if ((settings.tools?.[tool] !== false) !== on) {
          const saved = await rpc.call('/api', 'subscriptions-auth.setProviderSettings',
            { provider, settings: { ...settings, tools: { ...settings.tools, [tool]: on } } }).catch(() => undefined)
          if (!saved?.ok) {
            if (on) continue
            throw new Error('Subscription tool still on')
          }
        }
        reached++
      }
      if (!reached) throw new Error('Subscription tool not switched')
    }

    const loadingModes = ['auto', 'manual', 'always']
    const families = {
      schedule: ['schedule_list', 'schedule_view', 'schedule_create', 'schedule_edit'],
      agents: ['subagent', 'subagent_fork', 'list_subagent_models', 'list_agents', 'wait_agent', 'send_message', 'interrupt_agent'],
      team: ['team_task_list', 'team_task_get', 'team_task_create', 'team_task_update'],
      computer: ['cua', 'cua_run_code'],
      goal: ['get_goal', 'create_goal', 'update_goal'],
      resources: ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'],
      worktree: ['enter_worktree', 'exit_worktree'],
      sessions: ['session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read'],
      terminal: ['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_list', 'terminal_close'],
      userTerminal: ['user_terminal_list', 'user_terminal_read'],
    }
    const familyOf = new Map(Object.entries(families).flatMap(([key, names]) => names.map(name => [name, key])))

    function sourcesFor(rows) {
      // Official is always present; other tabs appear only when they have tools.
      const sources = new Map([['official', []]])
      for (const row of rows) {
        if (!sources.has(row.group)) sources.set(row.group, [])
        sources.get(row.group).push(row)
      }
      const rank = key => key === 'official' ? 0 : key === 'experimental' ? 1 : key === 'other' ? 3 : 2
      return [...sources].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    }

    function toolGroups(source, rows) {
      const groups = new Map()
      for (const row of rows) {
        const family = ['official', 'experimental'].includes(source) && familyOf.get(row.name)
        const key = family ? '/' + family : row.name
        if (!groups.has(key)) groups.set(key, { key, family, members: [] })
        groups.get(key).members.push(row)
      }
      return [...groups.values()]
    }

    function commonValue(rows, key) {
      const first = rows[0][key]
      return rows.every(row => row[key] === first) ? first : 'mixed'
    }

    function pendingRows(rows, pending) {
      if (!pending.length) return rows
      return rows.map(row => {
        let view = row
        for (const { change: { names, name, source, ...patch } } of pending) {
          if (name === row.name || names?.includes(row.name)) {
            view = { ...view, ...patch, ...(source === true && { blocked: undefined }), ...(source === false && { blocked: 'source' }) }
          }
        }
        return view
      })
    }

    const css = `
.yxpi-tools{margin-top:10px;min-width:0;container-type:inline-size;--pi-line:var(--dsw-alias-border-l2,#8883);--pi-tint:var(--dsw-alias-bg-layer-4,#8881)}
.yxpi-heading-line{display:flex;align-items:center;gap:10px}
.yxpi-tools input[type=search]{margin-inline-start:auto;border:1px solid var(--pi-line);border-radius:8px;color:inherit;background:transparent;font:inherit;font-size:12px;height:30px;padding:0 10px;min-width:0;width:min(205px,52%);box-sizing:border-box}
.yxpi-sources button,.yxpi-disclosure{box-sizing:border-box;font:inherit;cursor:pointer;color:inherit;background:none;border:0;padding:0}
.yxpi-sources button:focus-visible,.yxpi-disclosure:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5288ff);outline-offset:2px}
.yxpi-tools button:disabled{opacity:.55;cursor:default}
.yxpi-sources{display:flex;gap:20px;min-width:0;overflow-x:auto;scrollbar-width:thin;border-bottom:1px solid var(--pi-line)}
.yxpi-sources button{padding:8px 3px 10px;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;flex:none;border-bottom:3px solid transparent;opacity:.76}
.yxpi-sources button:focus-visible{outline-offset:-3px}
.yxpi-sources button[aria-selected=true]{border-color:var(--dsw-alias-state-business-primary,#5288ff);opacity:1;font-weight:650}
.yxpi-sources button:hover{opacity:1}
.yxpi-grid{display:grid;grid-template-columns:minmax(0,1fr) 284px 54px 54px;gap:10px;align-items:center;padding:10px 14px;min-height:34px;font-size:13px;line-height:19px}
.yxpi-grid>:not(:first-child){justify-self:center}
.yxpi-list>*+*,.yxpi-child{border-top:1px solid var(--pi-line)}
.yxpi-columns{background:var(--pi-tint);color:var(--dsw-alias-label-secondary,#808080);font-size:12px;font-weight:500;padding-block:2px}
.yxpi-empty{padding:24px 12px;text-align:center}
.yxpi-name,.yxpi-disclosure{min-width:0;display:flex;align-items:center;flex-wrap:wrap;gap:3px 8px;overflow-wrap:anywhere;text-align:start;font-weight:500}
.yxpi-name code{min-width:0;font-size:12px;font-weight:400;user-select:text}
.yxpi-tools .yxpi-disclosure{padding:6px 0;font-weight:550}
.yxpi-disclosure:hover{color:var(--dsw-alias-brand-primary,#6282ff)}
.yxpi-chevron{width:6px;height:6px;flex:none;transform:rotate(-45deg);border:solid currentColor;border-width:0 1.5px 1.5px 0;margin:0 4px 0 1px}
.yxpi-disclosure[aria-expanded=true] .yxpi-chevron{transform:rotate(45deg) translateY(-2px)}
.yxpi-child{background:color-mix(in srgb,currentColor 3%,transparent);padding-block:7px}
.yxpi-child .yxpi-name{padding-inline-start:18px;font-weight:400}
.yxpi-modes{display:grid;grid-template-columns:1.15fr 1.65fr 1fr;gap:2px;border:1px solid var(--pi-line);border-radius:11px;background:var(--pi-tint);padding:3px;width:100%;box-sizing:border-box}
.yxpi-modes button{padding-inline:3px;min-width:0;font-size:12px}
.yxpi-channel{display:flex;align-items:center;justify-content:center;gap:2px;flex-direction:column}
.yxpi-tools .yxpi-help{display:flex;flex-wrap:wrap;gap:2px 18px}
.yxpi-help strong{color:var(--dsw-alias-label-primary,inherit);font-weight:550;margin-inline-end:5px}
.yxpi-note{display:grid;gap:3px}
.yxpi-note-line{flex-basis:100%;font-weight:400}
.yxpi-setting{margin-block-start:2px}
@container (max-width:640px){.yxpi-grid{grid-template-columns:minmax(0,1fr) 55px 55px;gap:7px;padding:9px 10px}.yxpi-modes,.yxpi-reason{grid-column:1/-1;grid-row:2}.yxpi-columns{padding-block:0}.yxpi-columns span:nth-child(2){display:none}.yxpi-child .yxpi-name{padding-inline-start:8px}.yxpi-sources{gap:13px}}
.yxpi-section{display:flex;flex-direction:column;gap:10px}
.yxpi-heading{margin:0;font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.yxpi-card{display:flex;flex-direction:column;border:.5px solid var(--dsw-alias-border-l2,#8883);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-2,transparent);overflow:hidden}
.yxpi-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:13px 16px}
.yxpi-row+.yxpi-row{border-top:.5px solid var(--dsw-alias-border-l2,#8883)}
.yxpi-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.yxpi-label-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.yxpi-label{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.yxpi-tag{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:4px;font-size:11px;line-height:1;font-weight:500;color:var(--dsw-alias-label-secondary,#666);background:var(--dsw-alias-bg-layer-4,#8881);border:.5px solid var(--dsw-alias-border-l2,#8883)}
.yxpi-desc{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#666)}
.yxpi-error{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-error,#e44848)}
.yxpi-notice{position:fixed;inset-inline-end:20px;bottom:24px;z-index:1050;width:min(368px,calc(100vw - 40px));box-sizing:border-box;padding:14px 16px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary,#222);background:var(--dsw-specific-menu,Canvas);backdrop-filter:var(--dsw-menu-backdrop-filter,none);border:.5px solid var(--dsw-alias-border-l1,var(--dsw-alias-border-l4,#8886));border-radius:var(--dsw-radius-lg,12px);box-shadow:var(--dsw-elevation-prominent,0 6px 24px #0002);display:flex;flex-direction:column;gap:6px}
.yxpi-notice-title{margin:0;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.yxpi-notice-subtitle{margin:6px 0 0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.yxpi-notice .yxpi-desc{margin:0}
.yxpi-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:6px}
`

    function createController({ fetchImpl = fetch, signal, rpc } = {}) {
      let state = {
        data: null,
        pendingTools: [],
        toolError: false,
        optimisticCodeMode: null,
        optimisticShareUsage: null,
        noticeOpen: false,
        noticeUsage: false,
        noticeBusy: false,
        settingsError: null,
        noticeError: false,
      }
      const listeners = new Set()
      let loading = null
      let flushing = null
      let mutationEpoch = 0
      let desiredCodeMode = null
      let desiredShareUsage = null
      let noticeTriggered = false
      let noticeAcked = false
      let pendingNoticeAck = false

      const isAborted = () => Boolean(signal?.aborted)
      const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
      const getSnapshot = () => state
      function update(change) {
        if (isAborted()) return
        const next = { ...state, ...change }
        if (Object.keys(change).every(key => state[key] === next[key])) return
        state = next
        listeners.forEach(listener => listener())
      }

      async function callApi(change) {
        const options = change
          ? {
              method: 'PATCH',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'content-type': 'application/json', 'x-dsh-pi-settings': '1' },
              body: JSON.stringify(change),
            }
          : { credentials: 'same-origin', cache: 'no-store' }
        const response = await fetchImpl('/dsh-pi-mode/settings', { ...options, ...(signal ? { signal } : {}) })
        if (!response.ok) throw new Error('Settings request failed')
        return response.json()
      }

      function load() {
        if (isAborted()) return Promise.resolve()
        if (flushing) return flushing
        if (loading) return loading
        const epoch = mutationEpoch
        loading = (async () => {
          try {
            const data = await callApi()
            if (isAborted() || epoch !== mutationEpoch) return
            if (data.showNotice === false) noticeAcked = true
            if (JSON.stringify(state.data) !== JSON.stringify(data) || state.settingsError === 'load') {
              update({ data, settingsError: null })
            }
          } catch {
            if (!isAborted() && !state.data) update({ settingsError: 'load' })
          } finally {
            loading = null
          }
        })()
        return loading
      }

      function flush() {
        if (flushing) return flushing
        flushing = (async () => {
          try {
            while (!isAborted()) {
              if (state.pendingTools.length) {
                const { change, subscriptions = [] } = state.pendingTools[0]
                let step = 'source'
                try {
                  for (const fix of subscriptions) await setSubscriptionTool(rpc, fix, change.source !== false)
                  step = 'save'
                  const data = await callApi({ tool: change })
                  update({ data, pendingTools: state.pendingTools.slice(1) })
                } catch {
                  update({ pendingTools: state.pendingTools.slice(1), toolError: step === 'source' ? 'source' : true })
                }
                continue
              }
              if (desiredCodeMode !== null) {
                const target = desiredCodeMode
                desiredCodeMode = null
                try {
                  const data = await callApi({ codeMode: target })
                  if (isAborted()) return
                  if (desiredCodeMode === data.codeMode) desiredCodeMode = null
                  const settled = desiredCodeMode === null
                  update({
                    data,
                    ...(settled ? { optimisticCodeMode: null } : {}),
                    settingsError: null,
                  })
                } catch {
                  if (isAborted()) return
                  if (desiredCodeMode === null) {
                    update({ optimisticCodeMode: null, settingsError: 'save' })
                  }
                }
                continue
              }
              if (desiredShareUsage !== null) {
                const target = desiredShareUsage
                desiredShareUsage = null
                pendingNoticeAck = false
                try {
                  const data = await callApi({ shareUsage: target })
                  if (isAborted()) return
                  noticeAcked = true
                  if (desiredShareUsage === data.shareUsage) desiredShareUsage = null
                  const settled = desiredShareUsage === null
                  update({
                    data,
                    ...(settled ? { optimisticShareUsage: null } : {}),
                    settingsError: null,
                    noticeError: false,
                  })
                } catch {
                  if (isAborted()) return
                  if (desiredShareUsage === null) {
                    update({ optimisticShareUsage: null, settingsError: 'save', noticeError: state.noticeOpen })
                  }
                }
                continue
              }
              if (pendingNoticeAck) {
                pendingNoticeAck = false
                if (noticeAcked) continue
                try {
                  const data = await callApi({ noticeSeen: true })
                  if (isAborted()) return
                  noticeAcked = true
                  update({ data, noticeError: false })
                } catch { /* Retry when the user dismisses or on next visit if still unseen. */ }
                continue
              }
              break
            }
          } finally {
            flushing = null
            if (!isAborted() && (state.pendingTools.length || desiredCodeMode !== null || desiredShareUsage !== null || (pendingNoticeAck && !noticeAcked))) void flush()
          }
        })()
        return flushing
      }

      function openNoticeOnce() {
        if (noticeTriggered || !state.data?.showNotice) return false
        noticeTriggered = true
        // Fix the content when the card opens: acknowledging in the background refreshes the data.
        update({ noticeOpen: true, noticeUsage: Boolean(state.data.usageNotice), noticeError: false })
        return true
      }

      function ackNoticeInBackground() {
        if (noticeAcked || pendingNoticeAck || desiredShareUsage !== null) return
        mutationEpoch++
        pendingNoticeAck = true
        void flush()
      }

      async function dismissNotice() {
        if (noticeAcked) {
          update({ noticeOpen: false, noticeError: false })
          return true
        }
        mutationEpoch++
        pendingNoticeAck = true
        update({ noticeBusy: true, noticeError: false })
        await flush()
        if (isAborted()) return false
        if (noticeAcked) {
          update({ noticeOpen: false, noticeBusy: false, noticeError: false })
          return true
        }
        update({ noticeBusy: false, noticeError: true })
        return false
      }

      async function turnOffFromNotice() {
        mutationEpoch++
        desiredShareUsage = false
        pendingNoticeAck = false
        update({ optimisticShareUsage: false, noticeBusy: true, settingsError: null, noticeError: false })
        await flush()
        if (isAborted()) return false
        const savedOff = state.data?.shareUsage === false
        if (!state.noticeOpen) {
          update({ noticeBusy: false, noticeError: false })
          return savedOff
        }
        update({
          noticeBusy: false,
          ...(savedOff ? { noticeOpen: false, noticeError: false } : { noticeError: true }),
        })
        return savedOff
      }

      function autoHideNotice() {
        if (!state.noticeOpen) return
        update({ noticeOpen: false })
        if (!noticeAcked) ackNoticeInBackground()
      }

      function toggleCodeMode(next) {
        if (!state.data?.editable) return
        mutationEpoch++
        desiredCodeMode = Boolean(next)
        update({
          optimisticCodeMode: Boolean(next),
          settingsError: null,
        })
        void flush()
      }

      function toggleShareUsage(next) {
        if (!state.data?.editable || state.data?.globalOff) return
        mutationEpoch++
        desiredShareUsage = Boolean(next)
        pendingNoticeAck = false
        update({
          optimisticShareUsage: Boolean(next),
          noticeOpen: false,
          settingsError: null,
          noticeError: false,
        })
        void flush()
      }

      return {
        subscribe,
        getSnapshot,
        load,
        openNoticeOnce,
        ackNoticeInBackground,
        dismissNotice,
        turnOffFromNotice,
        autoHideNotice,
        setPolicy(...items) {
          if (!state.data?.editable || !items.length) return
          mutationEpoch++
          update({ pendingTools: [...state.pendingTools, ...items], toolError: false })
          return flush()
        },
        toggleCodeMode,
        toggleShareUsage,
      }
    }

    return {
      // Exposed pure helpers permit regression tests without a browser DOM.
      createController,
      sourcesFor, toolGroups, commonValue, pendingRows, translatedName, controlState, enableChanges, disableChanges,
      text,
      inject: ['slots', 'locale', 'connection'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(namespace, text))
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshPiMode = ''
          style.textContent = css
          document.head.appendChild(style)
          return () => style.remove()
        })

        const lifecycle = new AbortController()
        const controller = createController({ signal: lifecycle.signal, rpc: ctx.get('connection')?.rpc })
        function useSettings() {
          const value = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
          React.useEffect(() => { void controller.load() }, [])
          return value
        }

        function ToolSettings({ t, data, pending, error }) {
          const [source, setSource] = React.useState('official')
          const [query, setQuery] = React.useState('')
          const [expanded, setExpanded] = React.useState({})
          const id = React.useId()
          React.useEffect(() => {
            const refresh = () => { if (document.visibilityState === 'visible') void controller.load() }
            const timer = setInterval(refresh, 3500)
            document.addEventListener('visibilitychange', refresh)
            return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
          }, [])
          const sources = sourcesFor(pendingRows(data.tools ?? [], pending))
          const [current, rows] = sources.find(([key]) => key === source) ?? sources[0]
          React.useEffect(() => {
            if (source !== current) { setSource(current); setQuery('') }
          }, [source, current])
          if (!Array.isArray(data.tools)) return null
          const term = query.trim().toLowerCase()
          const sourceTitle = key => ['official', 'experimental', 'other'].includes(key) ? t(key) : key
          const tabIndex = sources.findIndex(([key]) => key === current)
          function selectSource(key) {
            setSource(key)
            setQuery('')
          }
          function moveTab(e) {
            const keys = { ArrowRight: tabIndex + 1, ArrowLeft: tabIndex - 1, Home: 0, End: sources.length - 1 }
            if (!Object.hasOwn(keys, e.key)) return
            e.preventDefault()
            const target = (keys[e.key] + sources.length) % sources.length
            selectSource(sources[target][0])
            e.currentTarget.children[target].focus()
          }
          function controls(members, title) {
            const { available, active, reason, policy } = controlState(members)
            function channel(key, name) {
              const pool = key === 'deny' ? available.filter(r => !r.imOnly) : available
              const states = pool.map(r => channelOn(r, key))
              const mixed = states.some(Boolean) && !states.every(Boolean)
              const checked = states.some(Boolean)
              const restoring = !checked && pool.some(r => r.blocked)
              const closing = checked && pool.some(r => r.fix && !r.blocked && !channelOn(r, otherKey(key)))
              const hint = reason ? t(reason) : !pool.length ? t('imOnly') : mixed ? t('someHelp') : restoring ? t('sourceOffHint')
                : closing ? t('sourceCloseHint') : t(checked ? 'disable' : 'enable')
              return h('div', { key, className: 'yxpi-channel' },
                h(Switch, {
                  label: title + ' · ' + name + (mixed ? ' · ' + t('some') : ''),
                  checked, disabled: !data.editable || !pool.length,
                  title: name + ' · ' + hint,
                  onChange: enabled => controller.setPolicy(...(enabled ? enableChanges : disableChanges)(pool, key)),
                }),
                mixed && h('span', { className: 'yxpi-desc' }, t('some')))
            }
            const idle = !active.length
            return [
              reason ? h('span', { key: 'mode', className: 'yxpi-reason yxpi-desc' }, t(reason)) :
                h('div', { key: 'mode', role: 'group', className: 'yxpi-modes', 'aria-label': title + ' · ' + t('loadMode'),
                  title: idle ? t('offHint') : undefined },
                  loadingModes.map(mode => h(Button, {
                    key: mode, size: 'sm', variant: policy === mode ? 'primary' : 'ghost', disabled: !data.editable || idle,
                    'aria-pressed': policy === mode, title: idle ? t('offHint') : t(mode + 'Help'),
                    onClick: () => { if (mode !== policy) controller.setPolicy({ change: { ...target(active), policy: mode } }) },
                  }, t(mode)))),
              channel('deny', 'Pi'), channel('imDeny', 'IM'),
            ]
          }
          function single(row, child) {
            const name = translatedName(row)
            return h('div', { key: row.name, className: 'yxpi-grid yxpi-single' + (child ? ' yxpi-child' : ''), 'data-tool': row.name },
              h('div', { className: 'yxpi-name', title: row.description },
                h('span', null, name), h('code', { className: 'yxpi-desc' }, row.name)),
              ...controls([row], name + ' ' + row.name))
          }
          function feature({ key, family, members }) {
            const title = family && text.zh[family]
            const english = family && text.en[family]
            const matched = !term || title && (title.includes(term) || english.toLowerCase().includes(term))
            const hits = matched ? members : members.filter(row =>
              row.name.toLowerCase().includes(term) || translatedName(row).toLowerCase().includes(term))
            if (!hits.length) return null
            if (members.length === 1) return single(members[0], false)
            // A search for a member shows only the matched commands. A group action
            // must never silently change commands outside the search results.
            if (!matched) return hits.map(row => single(row, false))
            const open = Boolean(expanded[key])
            const mixed = controlState(members).policy === 'mixed'
            return h('div', { key, className: 'yxpi-family', 'data-family': family },
              h('div', { className: 'yxpi-grid' },
                h('button', { type: 'button', className: 'yxpi-disclosure', 'aria-expanded': open,
                  'aria-label': t('toggle') + ' ' + title + ' ' + english, title: members.map(r => r.name).join(', '),
                  onClick: () => setExpanded(prev => ({ ...prev, [key]: !prev[key] })) },
                  h('span', { className: 'yxpi-chevron', 'aria-hidden': true }),
                  h('span', null, title), h('span', { className: 'yxpi-desc' }, english),
                  h('span', { className: 'yxpi-desc' }, members.length + ' ' + t('items')),
                  mixed && h('span', { className: 'yxpi-tag' }, t('mixed')),
                  family === 'team' && h('span', { className: 'yxpi-desc yxpi-note-line' }, t('teamNote'))),
                ...controls(members, title)),
              open && members.map(row => single(row, true)))
          }
          const content = toolGroups(current, rows).map(feature).filter(Boolean)
          return h('section', { className: 'yxpi-section yxpi-tools' },
            h('div', { className: 'yxpi-heading-line' },
              h('h4', { className: 'yxpi-heading' }, t('toolHeading')),
              pending.length > 0 && h('span', { className: 'yxpi-desc', role: 'status' }, t('saving')),
              h('input', { type: 'search', value: query, placeholder: t('findTool'), 'aria-label': t('findTool'),
                onChange: event => setQuery(event.target.value) })),
            h('div', { className: 'yxpi-note yxpi-desc' },
              h('span', null, t('explain')),
              h('span', null, t('syncNote')),
              h('div', { className: 'yxpi-help' }, loadingModes.map(mode =>
                h('span', { key: mode }, h('strong', null, t(mode)), t(mode + 'Note'))))),
            h('div', { className: 'yxpi-sources', role: 'tablist', 'aria-label': t('sources'), onKeyDown: moveTab },
              sources.map(([key], i) => h('button', { key, id: id + '-' + i, type: 'button', role: 'tab',
                'aria-controls': id, 'aria-selected': key === current, tabIndex: key === current ? 0 : -1,
                onClick: () => selectSource(key) }, sourceTitle(key)))),
            error && h('p', { role: 'alert', className: 'yxpi-error' }, t(error === 'source' ? 'sourceError' : 'error')),
            h('div', { className: 'yxpi-card yxpi-list', role: 'tabpanel', id, 'aria-labelledby': id + '-' + tabIndex },
              content.length ? h('div', { className: 'yxpi-grid yxpi-columns', 'aria-hidden': true },
                h('span', null, t('tools')), h('span', null, t('loadMode')), h('span', null, 'Pi'), h('span', null, 'IM')) : null,
              content.length ? content : h('p', { className: 'yxpi-empty yxpi-desc' }, t(term ? 'noResults' : 'empty'))))
        }

        function Settings({ t }) {
          const { data, optimisticCodeMode, optimisticShareUsage, settingsError, pendingTools, toolError } = useSettings()
          const codeLabelId = React.useId()
          const codeDescId = React.useId()
          const shareLabelId = React.useId()
          const shareDescId = React.useId()
          if (!data) {
            return settingsError === 'load'
              ? h('div', { className: 'yxpi-section' },
                  h('h4', { className: 'yxpi-heading' }, t('heading')),
                  h('p', { role: 'alert', className: 'yxpi-error' }, t('unavailable')))
              : null
          }
          const codeModeDisabled = !data.editable
          const codeModeChecked = codeModeDisabled ? Boolean(data.codeMode) : (optimisticCodeMode ?? Boolean(data.codeMode))
          const showOnlyTag = data.codeModeMode === 'only' && optimisticCodeMode === null
          const codeModeDetails = t('codeModeDesc') + (showOnlyTag ? ' ' + t('codeModeOnlyHint') : '')

          const shareDisabled = !data.editable || data.globalOff
          const shareChecked = shareDisabled ? Boolean(data.shareUsage) : (optimisticShareUsage ?? Boolean(data.shareUsage))
          const shareDetails = t('details') + (data.globalOff ? ' ' + t('globalOff') : '')

          return h('div', { className: 'yxpi-section' },
            h('h4', { className: 'yxpi-heading' }, t('heading')),
            h('div', { className: 'yxpi-card' },
              h('div', { className: 'yxpi-row' },
                h('div', { className: 'yxpi-copy' },
                  h('div', { className: 'yxpi-label-row' },
                    h('span', { id: codeLabelId, className: 'yxpi-label' }, t('codeMode')),
                    showOnlyTag && h('span', { className: 'yxpi-tag' }, t('codeModeOnlyTag'))),
                  h('p', { id: codeDescId, className: 'yxpi-desc' }, codeModeDetails)),
                h(Switch, {
                  className: 'yxpi-setting', label: t('codeMode'), describedBy: codeDescId,
                  checked: codeModeChecked, disabled: codeModeDisabled,
                  onChange: controller.toggleCodeMode,
                })),
              h('div', { className: 'yxpi-row' },
                h('div', { className: 'yxpi-copy' },
                  h('span', { id: shareLabelId, className: 'yxpi-label' }, t('share')),
                  h('p', { id: shareDescId, className: 'yxpi-desc' }, shareDetails)),
                h(Switch, {
                  className: 'yxpi-setting', label: t('share'), describedBy: shareDescId,
                  checked: shareChecked, disabled: shareDisabled,
                  onChange: controller.toggleShareUsage,
                }))),
            h(ToolSettings, { t, data, pending: pendingTools, error: toolError }),
            settingsError === 'save' && h('p', { role: 'alert', className: 'yxpi-error' }, t('error')))
        }

        function Notice({ t }) {
          const { data, noticeOpen, noticeUsage, noticeBusy, noticeError } = useSettings()
          const showNotice = Boolean(data?.showNotice)

          React.useEffect(() => {
            if (!showNotice) return
            function tryOpen() {
              if (document.visibilityState === 'visible') controller.openNoticeOnce()
            }
            tryOpen()
            document.addEventListener('visibilitychange', tryOpen)
            return () => document.removeEventListener('visibilitychange', tryOpen)
          }, [showNotice])

          React.useEffect(() => {
            if (!noticeOpen) return
            let ackTimer
            let hideTimer
            let remaining = 60_000
            let startedAt = 0
            let ackScheduled = false

            function clearTimers() {
              clearTimeout(ackTimer)
              clearTimeout(hideTimer)
              ackTimer = hideTimer = undefined
              if (startedAt) {
                remaining = Math.max(0, remaining - (Date.now() - startedAt))
                startedAt = 0
              }
            }

            function syncVisibility() {
              if (document.visibilityState !== 'visible') {
                clearTimers()
                return
              }
              if (startedAt) return
              startedAt = Date.now()
              if (!ackScheduled) {
                ackTimer = setTimeout(() => {
                  ackScheduled = true
                  controller.ackNoticeInBackground()
                }, 800)
              }
              hideTimer = setTimeout(() => controller.autoHideNotice(), remaining)
            }

            syncVisibility()
            document.addEventListener('visibilitychange', syncVisibility)
            return () => {
              clearTimers()
              document.removeEventListener('visibilitychange', syncVisibility)
            }
          }, [noticeOpen])

          if (!noticeOpen) return null
          // The usage paragraph is a disclosure shown until the user has seen it once.
          const usage = noticeUsage
          return h('aside', { 'aria-label': t('noticeTitle'), className: 'yxpi-notice' },
            h('p', { className: 'yxpi-notice-title' }, t('noticeTitle')),
            h('p', { className: 'yxpi-desc' }, t('noticeBody')),
            h('p', { className: 'yxpi-desc' }, t('noticeTip')),
            usage && h('p', { className: 'yxpi-notice-subtitle' }, t('share')),
            usage && h('p', { className: 'yxpi-desc' }, t('defaultOn')),
            usage && h('p', { className: 'yxpi-desc' }, t('details')),
            noticeError && h('p', { role: 'alert', className: 'yxpi-error' }, t('error')),
            h('div', { className: 'yxpi-actions' },
              usage && h(Button, { size: 'sm', variant: 'outline', disabled: noticeBusy, onClick: () => void controller.turnOffFromNotice() }, t('off')),
              h(Button, { size: 'sm', variant: 'primary', disabled: noticeBusy, onClick: () => void controller.dismissNotice() }, t('done'))))
        }

        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({ name: 'plugins.bundle.config', key: 'dsh-pi-mode', locale: namespace }, Settings))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-pi-mode.usage-notice', locale: namespace }, Notice))
        ctx.effect(() => () => lifecycle.abort())
      },
    }
  },
})
