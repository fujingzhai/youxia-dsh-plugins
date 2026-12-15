# DSH-Pi

DSH-Pi 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 增加两种精简预设。桌面和网页选 **Pi 模式**，IM 机器人选 **Pi-IM**。两者都借鉴了 [pi](https://github.com/earendil-works/pi) 的工具设计，保留文件编辑、终端、技能和联网能力，内置 Tool Search 与 Code Mode。DSH 自带的模式保持原样。

写代码时，模型可以直接读写文件。问它“我明天有哪些提醒？”，它能按需加载定时工具。让它“审查代码”时，模型自己检查。说“再请一个子代理独立复查”，它才可以把任务交给子代理。

[安装](#安装) · [工具管理](#工具管理) · [按需加载原理](#按需加载原理) · [Code Mode](#code-mode) · [Pi-IM](#pi-im) · [个人设置](#个人设置) · [更新日志](https://github.com/fujingzhai/youxia-dsh-plugins/blob/main/CHANGELOG.md)

## 安装

2.0 需要 **DSH 0.3.0-rc.2 或更新版本**；较早的 DSH 请继续用 DSH-Pi 1.1.1。

在「插件 → 添加插件」中填写 npm 包名。

```text
dsh-pi-mode
```

也可以在终端安装。Web 版把 `desktop` 换成 `web`。

```sh
dsh plugin --profile desktop add dsh-pi-mode
```

macOS 官方桌面版若找不到 `dsh`，可用 `"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"` 代替命令名。

安装后重启 DSH，新建会话，选择「Pi 模式」。初次使用可以直接试下面两条消息。

```text
列出已有的定时任务，不做修改。
```

```text
请派一个子代理独立审查今天的改动，然后汇总意见。
```

<details>
<summary>固定 Git 版本</summary>

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-pi-mode@2.0.0&path:/dsh-pi-mode
```

这是合集内的插件子目录。安装整个合集根目录无法加载本插件。详见[合集说明](https://github.com/fujingzhai/youxia-dsh-plugins#安装推荐-npm保留原生更新入口)。

</details>

### 检查更新

打开「插件」点「刷新」，或进入详情页的「版本 → 重新检查」，看到新版后点「更新到 <版本>」即可，无需卸载重装；插件不会自动升级。Git、压缩包和 `link:` 安装没有这个入口。

更新前先等运行中的任务结束，更新后重启 DSH 并新建会话。个人设置保存在 profile 里，不受更新影响；更新会整体替换插件目录，改过插件文件请先备份。

**从 1.x 升级**会保留 `deny`、`imDeny`、Code Mode 和统计偏好。1.x 里其他插件的工具直接可见，2.0 默认改为自主加载；需要每轮直接可用的，在工具管理里设为「常驻」。

## 工具管理

Pi 模式与 Pi-IM 只常驻核心工具（文件读写、终端、技能、联网、结果交付等），其余扩展工具默认延迟加载：模型先只看到工具名，需要时再加载。**插件 → DSH-Pi → 工具管理** 用来调整这些扩展工具的加载方式，或在 Pi、IM 中分别禁用。这些设置只作用于 Pi 模式与 Pi-IM，不影响 DSH 其他模式；唯一的例外见下文「开关与来源插件同步」。

顶部标签页按来源切换：官方、实验性、各插件和 MCP 服务器。每行中间的按钮选择加载方式，右侧的 **Pi** 和 **IM** 开关分别控制桌面／网页和机器人能否使用。设置自动保存，从下一步起生效。Code Mode 另有开关。

| 方式 | 使用时机 |
| --- | --- |
| **自主加载** | 延迟加载，由模型根据任务自行加载。例如查询提醒时，可以主动读取定时任务。 |
| **仅用户要求时** | 延迟加载，你用日常语言明确提出要求后，模型才能在本轮加载。例如“让另一个智能体也检查一下”。 |
| **常驻** | 不延迟，每轮直接可用。适合每次对话都要用的扩展。 |

**定时任务、子代理、团队任务等各占一行。** 直接操作这一行即可设置整组。点组名左侧的箭头展开，可以分别调整每个工具。例如，只想让机器人列出定时任务，可以先关掉「定时任务」这一行的 IM 开关，再展开并打开「列出定时任务」的 IM 开关。桌面 Pi 的设置保持不变。

- 「部分」表示这个渠道只启用了组内的一些工具。点击会关闭整组，再点一次打开整组。
- 「已分别设置」表示组内工具的加载方式不同。选择组上的加载方式可统一修改已启用的成员，保留各自的 Pi 和 IM 开关。
- 分组只用于管理。自主加载时，模型仍可单独加载需要的工具。部分操作需要其他操作提供的信息，例如更新团队任务需要任务 ID 和版本号。

大多数扩展初始设为「自主加载」，子代理、协作工具和 Workflow 初始设为「仅用户要求时」。新接入的扩展也按「自主加载」处理。工具显示中文名和英文原名，两者都能搜索。

**怎样判断用户提出了要求？** 由模型理解本轮用户的意思：讨论子代理的用法、要求不要委派，或只是提出审查任务，都不算要求派子代理。加载时，模型须在 `tool_search` 的 `request` 参数里引用用户原句，插件只核对引文确实出自本轮用户消息，拒绝无引文或引文不符的调用。本轮结束后权限收回。要彻底禁止某个工具，关掉它的 Pi 和 IM 开关。

**开关与来源插件同步。** Pi 和 IM 开关显示工具的实际状态：提供工具的插件里关掉了，这里也显示为关。在这里打开时，会一并打开那个插件里的开关，另一个渠道保持原样关闭；插件里的开关一旦打开，DSH 的其他模式也能用这个工具。在这里关闭只影响 Pi 和 Pi-IM，不改插件设置。

- 订阅插件的 X 搜索、视频生成跟随 Grok，图片生成在 Codex 或 Grok 任一开启即可，从这里打开会同时开启两者。订阅插件按会话创建时间生效，打开后请新建会话。
- 团队任务要在会话的模型菜单里开启「使用智能体团队」后才出现，这里的设置照常保存。
- 两个渠道都关闭时，加载方式按钮变灰并保留原选择，重新打开任一渠道即恢复。
- IM 插件的工具只在 Pi-IM 提供，Pi 开关固定为关，见 [Pi-IM](#pi-im)。
- 整个插件被停用时，它的工具不在这里列出，请先在插件页启用。

工具仍受 DSH 的访问模式、应用授权与执行审批约束。

## 按需加载原理

可以把 Tool Search 理解成工具的“技能化”。技能目录让模型先知道有哪些技能，用到时再读 `SKILL.md`。Pi 把同样的思路用在工具上，**让模型先知道能调用什么，用到时再了解如何调用**。

| 技能的使用过程 | Pi 的自主加载工具 |
| --- | --- |
| 浏览技能目录 | 浏览本步可加载的工具名 |
| 读取技能说明 | 取得完整工具说明与适用的官方操作指引 |
| 按脚本接口传入参数 | 按工具声明中的参数名、类型和必填项发起原生调用 |

类比只关乎信息何时进入上下文：工具仍由 DSH 注册、校验参数和执行，Pi 不生成技能文件。

以定时任务为例，模型最初只看到 `schedule_create`、`schedule_edit`、`schedule_list`、`schedule_view` 这些名字。需要查看列表和详情时，它可以一次请求两项。

```json
{"query":"select:schedule_list,schedule_view"}
```

`tool_search` 只接受精确名称，`select:` 前缀可省略，加载从下一次模型请求生效。当前会话加载过的工具可继续使用，DSH 重启、调整设置或插件更新工具后需重新加载。代价是首次使用多一次 `tool_search` 调用；工具声明随之变化，部分模型线路会少命中一次缓存。

### 电脑操作

在 DSH 启用「自动电脑操作」后，Pi 默认只在目录里列出 `cua_run_code`。模型加载它时，平台对应的调用说明、截图坐标和输入限制等官方指引随之加入（macOS 上约 1.7 万字符）；不加载就不占提示词。

`cua_run_code` 在独立的 TypeScript 环境中提供 `cua` 和 `inspect`，部分宿主也提供原生 `cua`。两者都只能直接调用，不进 Code Mode 脚本。Pi 不会自行开启电脑操作，也不申请系统权限。只想让桌面和网页 Pi 使用时，关掉这一行的 IM 开关。

### Office、MCP 与其他插件

- **Office** 沿用 DSH 的技能触发：模型读取 `office`、`office-docx`、`office-xlsx` 或 `office-pptx` 技能后，宿主才提供 `document_render`、`document_convert`、`document_recalculate`，不经工具管理。
- **MCP** 工具按服务器分页，与其他扩展一样按名称加载。服务器设为 DSH 的 `toolLoading: on-demand` 时，先加载 `mcp__服务器名__load_tools`，服务器注册成员后再按各自的设置提供。
- **其他插件** 注册的工具默认自主加载。Pi 使用完整的自定义系统提示词，只在相应工具可用时附上定时、协作、工作流、MCP 加载器和电脑操作的官方说明。

## Code Mode

**Tool Search 决定哪些工具可用，Code Mode 负责把已可用的工具组合起来。** 两个模式默认都开启 Code Mode。需要单次操作或修改正文时，模型可以直接调用原生工具。需要比对多份材料时，可以在 QuickJS 中并行读取并筛选，只把命中内容送回对话。

例如，模型可用以下脚本查找两份文档中的“题记”。

```js
const paths = ["甲本.txt", "乙本.txt"]
const results = await Promise.allSettled(paths.map(async file_path => {
  const page = await tools.read({file_path, limit: 300})
  return {file_path, hits: page.lines.filter(line => line.text.includes("题记"))}
}))
return results.map((r, i) => r.status === "fulfilled" ? r.value : {file_path: paths[i], error: r.reason.message})
```

<details>
<summary>脚本接口、返回值与执行限制</summary>

- 脚本是异步函数体，支持顶层 `await` 和 `return`。使用 `await tools.read({...})` 调用工具，使用 `return`、`text(value)` 或 `image(block)` 返回筛选结果。
- `ALL_TOOLS` 列出本步可用的脚本工具。用 `await api("read", "web_fetch")` 查询签名，也能传 MCP 命名空间、`"服务器.工具"` 或查询对象。另有 `describeTool`、`describeNamespace`、`searchTools`。这些查询只查本步脚本目录，不能改变加载策略。
- `read` 返回 `{path, offset, totalLines, lines}`。命令行工具需带 `description`，检查 `exitCode`、`stdout.text` 和 `stderr.text`。`plugin_manager` 的返回值用 `JSON.parse` 解析。编辑类工具的结果可能含全文。MCP 优先返回受支持的结构化数据，否则返回文本。
- 脚本可用 `store(key, value)` 和 `load(key)` 保存少量会话 JSON，成功执行后提交，`store(key, undefined)` 清除该键。超长输出保留首尾，宿主可存储时提供全文路径。
- QuickJS 环境没有 Node、文件系统、网络和定时器。子调用经过宿主的权限、审批与并发调度。完成的操作不会因后续脚本失败而回滚。
- 使用 `@earendil-works/pi-codemode@1.10.0`。最多同时运行 4 个 Worker。单个脚本最多 128 次子调用、8 个并发。默认 120 秒，含排队，最长 5 分钟。可在首行写 `// @options: {"timeout_ms":180000,"max_output_tokens":4000}`。

</details>

## Pi-IM

Pi-IM 是给 IM 机器人用的 Pi 模式：核心与 Pi 模式相同，去掉桌面界面说明和 `present` 卡片，改用 IM 插件自己的工具回复和交付文件。目前适配两种 IM 插件：

| IM 插件 | 平台 | 在 Pi-IM 中 |
| --- | --- | --- |
| [dsh-im](https://www.npmjs.com/package/@xmanrui/dsh-im)（社区，推荐） | 微信、飞书、企微、钉钉、QQ、Telegram、Slack、Discord 等 | 回复正文自动发回聊天；`dsh_im_return_file` 常驻，用来回传文件；群聊记录、群文件按需加载 |
| DSH 官方 IM（`@deepseek-ai/dsh-im`） | 飞书、QQ | `im_reply`、`im_send`、`im_send_file` 常驻，并保留官方的 IM 指引；读消息、查成员、取图片等按需加载 |

- **dsh-im**：在它的设置里把机器人的预设选为 Pi-IM，或在聊天里发送 `/preset pi-im`，已有会话用 `/new` 新开。建议在「上下文增强」里勾选渠道信息，让模型知道消息来自哪个平台或群聊。
- **官方 IM**：在侧栏的机器人页面编辑机器人，把回复用的 Agent 预设选为 Pi-IM。

这些 IM 工具只在 Pi-IM 提供，Pi 模式一律不提供。其他 IM 插件未做适配；只靠 `present` 交付文件的插件在 Pi-IM 里发不了文件，可改用 Pi 模式。官方的飞书、企业微信、钉钉**连接器**是另一回事：它们让模型经命令行和技能操作你的账号，不接收聊天消息，在两种模式中都照常可用。

## 个人设置

日常调整在「插件 → DSH-Pi」完成。手动配置时，编辑对应 profile 的 `cordis.patch.yml`。桌面版默认目录为 `~/.dsh/profiles/desktop/`，Web 版为 `~/.dsh/profiles/web/`。在已有的 `pi-mode-settings` 条目内修改，保留其他字段。DSH 按 id 整体替换配置。

```yaml
- id: pi-mode-settings
  name: dsh-pi-mode/settings.js
  config:
    toolPolicy:
      schedule_list: always
      subagent: manual
    deny: []
    imDeny: [cua_run_code, cua]
    progressReminder: true
    codemode:
      mode: on
      deferredMcp: []
      models: []
```

- **工具**用 DSH 原名作键，取值为 `auto`（自主加载）、`manual`（仅用户要求时）或 `always`（常驻）。两种模式共用 `toolPolicy`。`deny` 只禁用 Pi 模式的工具，`imDeny` 只禁用 Pi-IM 的工具。
- **Code Mode** 的开关同时作用于两个模式。`on` 保留直调和脚本，`off` 仅直调，`only` 把可组合的工具收进脚本。提问、交付、电脑操作和 `tool_search` 保持独立。关闭再开启会从 `only` 回到 `on`。
- **MCP 脚本调用**可用 `deferredMcp: [docs]` 指定服务器，或用 `['*']` 选择所有服务器。获准加载的成员只在脚本中提供，关闭 Code Mode 后恢复原生入口。脚本也遵守用户要求和禁用策略。
- **可选模型**默认关闭。可在 `models` 添加 `{ provider: openrouter, apiKeyEnv: OPENROUTER_API_KEY }`。密钥由启动 DSH 的进程环境提供。脚本通过 `models.getAvailableOfType`、`models.classify`、`models.generateImages` 查询模型、分类或生成图片。调用会发送数据给相应供应商，可能产生费用。
- **进度提醒**默认开启。长任务连续 5 分钟、至少 5 个工具步骤没有可见正文时，下一步会提醒模型汇报进展。之后仍按同一间隔提醒。设为 `progressReminder: false` 可关闭。
- **帮助改进 Pi 模式插件**默认开启，首次显示提示时或在插件页可随时关闭，也可设 `shareUsage: false`。实际使用时发送日期、插件版本、每周轮换的随机编号、当天用过的模式和是否使用 Code Mode。工具清单、策略、对话、代码、路径与账号不进入统计。接收端为 `dsh-pi-usage.jingxueshi.org`，原始记录保留 14 天。遵守 `DSH_TELEMETRY_DISABLED`。无界面的 profile 需明确开启统计才会上报。

## 预设与兼容性

两种模式共用 `cordis.patch.yml` 的 `pi-core`。系统提示词由简短身份、文件与命令、任务执行、联网资料、结果交付和 DSH 使用指引组成。保留 AGENTS.md、技能目录、模型名称、时间、工作目录、权限、审批、自动压缩和运行时上下文。查阅 DSH 文档时优先使用宿主的 `dsh-doc` 技能。

macOS 和 Linux 使用 `bash`，Windows 使用 `pwsh` 和官方 `glob`、`grep`。编辑用 `edit` 或 `apply_patch`，创建文件用 `write`。联网能力取决于宿主的搜索后端。长任务支持后台作业和进度汇报。计划模式与目标管理没有随 Pi 预设额外挂载。

开发者可从 `tool-policy.js` 查看分类与设置，从 `tool-sources.js` 查看来源识别，从 `tool-search.js` 查看按步加载与本轮用户原话核对，从 `codemode-exposure.js` 查看原生和脚本工具如何共享限制。需要替换联网实现时，可在预设启动前通过 `globalThis[Symbol.for('dsh-pi-mode.web-tools')]` 提供 `apply(ctx)`，或在 `web-tools` 配置 `prefer: builtin` 使用官方实现。

目前只在 macOS 上实测，Windows 与 Linux 未实测。

## 许可

MIT
