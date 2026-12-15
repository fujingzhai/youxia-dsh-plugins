# DSH-Pi

DSH-Pi 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 增加两种精简预设。桌面和网页选 **Pi 模式**，IM 机器人选 **Pi-IM**。两者都借鉴了 [pi](https://github.com/earendil-works/pi) 的工具设计，保留文件编辑、终端、技能和联网能力，内置 Tool Search 与 Code Mode。DSH 自带的模式保持原样。

写代码时，模型可以直接读写文件。问它“我明天有哪些提醒？”，它能按需加载定时工具。让它“审查代码”时，模型自己检查。说“再请一个子代理独立复查”，它才可以把任务交给子代理。

[安装](#安装) · [工具管理](#工具管理) · [按需加载原理](#按需加载原理) · [Code Mode](#code-mode) · [Pi-IM](#pi-im) · [个人设置](#个人设置) · [更新日志](https://github.com/fujingzhai/youxia-dsh-plugins/blob/main/CHANGELOG.md)

## 安装

2.0 适用于 **DSH 0.3.0-rc.2 或更新版本**，使用该版的工具注册表、逐步声明与预设组合。使用较早版本 DSH 时可继续使用 DSH-Pi 1.1.1。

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

打开「插件」点「刷新」，或进入详情页的「版本 → 重新检查」。看到兼容版本后点击「更新到 <版本>」并确认，无需手动卸载重装。检查由本机发起，不是全局推送，插件不自动升级。Git、压缩包和 `link:` 安装没有 npm 更新入口。

先完成运行中的任务，更新后重启 DSH 并新建会话。旧进程可能仍在使用上一版预设。个人设置保存在 profile 中，更新会替换插件目录。自行编辑过插件文件时请先备份。

**从 1.x 升级**会保留 `deny`、`imDeny`、Code Mode 和统计偏好。新接入的全局工具通常进入自主加载目录。希望首次请求就能看到某个工具的完整定义时，把它设为「常驻」。

## 工具管理

打开 **插件 → DSH-Pi → 工具管理**，从顶部标签页选择「官方」「实验性」或某个插件、MCP 服务器。每页只列当前来源的扩展工具。文件读写、终端、技能、联网等核心工具由 Pi 预设统一提供，Code Mode 有单独的开关。

每行中间的按钮选择加载方式，右侧的 **Pi** 和 **IM** 开关分别控制桌面／网页和机器人能否使用。设置自动保存，后续步骤生效。

| 方式 | 使用时机 |
| --- | --- |
| **自主加载** | 模型根据任务需要自行加载。例如查询提醒时，可以主动读取定时任务。 |
| **仅用户要求时** | 你用日常语言明确提出要求后，模型才能在本轮加载这项能力。例如“让另一个智能体也检查一下”。 |
| **常驻** | 宿主提供后直接可用。适合每次对话都要使用的扩展。 |

**定时任务、子代理、团队任务等各占一行。** 直接操作这一行即可设置整组。点组名左侧的箭头展开，可以分别调整每个工具。例如，只想让机器人列出定时任务，可以先关掉「定时任务」这一行的 IM 开关，再展开并打开「列出定时任务」的 IM 开关。桌面 Pi 的设置保持不变。

- 「部分」表示这个渠道只启用了组内的一些工具。点击会关闭整组，再点一次打开整组。
- 「已分别设置」表示组内工具的加载方式不同。选择组上的加载方式可统一修改已启用的成员，保留各自的 Pi 和 IM 开关。
- 分组只用于管理。自主加载时，模型仍可单独加载需要的工具。部分操作需要其他操作提供的信息，例如更新团队任务需要任务 ID 和版本号。

大多数扩展初始设为「自主加载」。子代理、协作工具和 Workflow 初始设为「仅用户要求时」。你无需记住工具名称或输入特殊指令。

**怎样判断用户提出了要求？** 模型负责理解本轮用户的意思。讨论子代理的用法、要求不要委派，或仅仅提出审查任务，都不算要求派子代理。加载时，模型须在 `tool_search` 的 `request` 参数里引用用户原句。插件核对引文是否来自当前会话、本轮的用户消息，拒绝无引文或引文不符的调用。引文核对只验证来源，语义判断仍由模型完成。本轮结束后，加载权限收回。需要完全禁止某个工具时，关闭该行的 Pi 和 IM 开关。

**工具开关跟随来源。** 新接入且已启用的扩展通常按「自主加载」处理。工具页显示中文名称和英文原名，可按两者搜索。组名用中英文显示，展开后可见每个工具的原始标识。没有现成中文名称的扩展优先用插件给出的中文简述或常用词翻译，无法识别时保留原名。

- **来源已关闭**。先在提供工具的插件里开启。Pi 会自动刷新，不改写来源配置。订阅插件的 X 搜索和视频生成跟随 Grok。图片生成在 Codex 和 Grok 中有一个启用即可。订阅插件按会话创建时间应用授权，重新开启后，已有会话若仍不可用，请新建会话。
- **已禁用**。Pi 和 IM 都关闭时，隐藏加载方式并保留原选择。重新打开任一渠道即可恢复。
- **来源未注册或当前会话不可用**。插件尚未提供对应入口，或实际会话受限。例如团队任务需要在 DSH 开启团队模式。管理页按宿主注册、当前会话范围和可识别的来源配置更新。使用私有开关且没有公开状态的第三方插件，以其实际注册及会话限制为准。

工具仍受 DSH 的访问模式、应用授权与执行审批约束。禁用某个工具不会改变其他工具已有的系统权限。

## 按需加载原理

可以把 Tool Search 理解成工具的“技能化”。技能目录让模型先知道有哪些技能，用到时再读 `SKILL.md`。Pi 把同样的思路用在工具上，**让模型先知道能调用什么，用到时再了解如何调用**。

| 技能的使用过程 | Pi 的自主加载工具 |
| --- | --- |
| 浏览技能目录 | 浏览本步可加载的工具名 |
| 读取技能说明 | 取得完整工具说明与适用的官方操作指引 |
| 按脚本接口传入参数 | 按工具声明中的参数名、类型和必填项发起原生调用 |

这个类比描述的是信息进入上下文的时机。工具依然是 DSH 注册的可执行接口。工具说明描述用途，参数结构定义调用方式，执行权限由宿主管理。Pi 不生成额外的技能文件，也不接管插件进程的启动与停止。

以定时任务为例，模型最初只看到 `schedule_create`、`schedule_edit`、`schedule_list`、`schedule_view` 这些名字。需要查看列表和详情时，它可以一次请求两项。

```json
{"query":"select:schedule_list,schedule_view"}
```

`tool_search` 接受精确名称，`select:` 前缀可省略。加载从下一次模型请求生效。自主加载工具在当前 Agent 中可复用，重建会话、调整策略或替换工具后可能需要重新加载。首次使用会多一次工具调用，模型路由对动态声明的缓存处理也有差异。

### 电脑操作

在 DSH 启用「自动电脑操作」后，Pi 默认只列 `cua_run_code`。模型加载它时，平台对应的调用说明、能力检查、截图坐标和输入限制一起加入。关闭或禁用工具后，后续步骤省去相应指引。

在 macOS 的 DSH 0.3.0-rc.2 隔离测试中，电脑操作已开启。加载前，Pi 和 Pi-IM 的电脑操作提示词都是 **0 字符**，加载后各为 **16,758 字符**。具体长度取决于平台、宿主版本和设置。

`cua_run_code` 使用独立的 TypeScript 环境，提供 `cua` 和 `inspect`。自定义宿主也可提供原生 `cua`。两个入口始终直接调用。Pi 不自行打开电脑操作，也不申请系统权限。若只允许桌面和网页 Pi 使用，关闭电脑操作这一行的 IM 开关。

### Office、MCP 与其他插件

- **Office** 沿用 DSH 的技能触发机制。加载 `office`、`office-docx`、`office-xlsx` 或 `office-pptx` 后，宿主才提供 `document_render`、`document_convert`、`document_recalculate`。默认随技能直接可用。渲染返回图片，转换与重算产生临时文件。引擎和依赖由宿主提供。
- **MCP** 已注册工具与其他扩展一样按名称加载。使用 DSH 的 `toolLoading: on-demand` 时，先加载并使用 `mcp__服务器名__load_tools`，服务器注册成员后，Pi 再按各自策略提供它们。
- **其他插件** 注册的工具默认由模型自主加载。插件若自行注入运行时上下文，仍遵循宿主的上下文规则。Pi 使用完整的自定义系统提示词，按需保留定时、协作、工作流、MCP 加载器和电脑操作的配套说明。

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

在 IM 插件里把机器人的预设设为 **Pi-IM**。使用 dsh-im 时也可以发送 `/preset pi-im`，已有会话用 `/new` 新开。建议在「上下文增强」中启用渠道信息，保留不同平台和群聊的来源信息。

| | Pi 模式（`pi`） | Pi-IM（`pi-im`） |
| --- | --- | --- |
| 交付 | `present` 卡片与文件链接 | 由 IM 插件提供 `dsh_im_return_file`，登记后在本轮结束时回传 |
| 界面 | 包含桌面和 Web 操作说明 | 省去 GUI 说明 |
| 禁用名单 | `deny` | `imDeny` |

文件交付工具只走原生调用。IM 模式需要另外安装相应的机器人插件。例如，若只需要机器人回传文件，可关闭回传工具的 Pi 开关，保留 IM 开关。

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

- **工具**用 DSH 原名作键，取值为 `auto`（自主加载）、`manual`（仅用户要求时）或 `always`（常驻）。两种模式共用 `toolPolicy`。`deny` 只禁用桌面和网页 Pi 的工具，`imDeny` 只禁用 Pi-IM 的工具。
- **Code Mode** 的开关同时作用于两个模式。`on` 保留直调和脚本，`off` 仅直调，`only` 把可组合的工具收进脚本。提问、交付、电脑操作和 `tool_search` 保持独立。关闭再开启会从 `only` 回到 `on`。
- **MCP 脚本调用**可用 `deferredMcp: [docs]` 指定服务器，或用 `['*']` 选择所有服务器。获准加载的成员只在脚本中提供，关闭 Code Mode 后恢复原生入口。脚本也遵守用户要求和禁用策略。
- **可选模型**默认关闭。可在 `models` 添加 `{ provider: openrouter, apiKeyEnv: OPENROUTER_API_KEY }`。密钥由启动 DSH 的进程环境提供。脚本通过 `models.getAvailableOfType`、`models.classify`、`models.generateImages` 查询模型、分类或生成图片。调用会发送数据给相应供应商，可能产生费用。
- **进度提醒**默认开启。长任务连续 5 分钟、至少 5 个工具步骤没有可见正文时，下一步会提醒模型汇报进展。之后仍按同一间隔提醒。设为 `progressReminder: false` 可关闭。
- **帮助改进 Pi 模式插件**默认开启，首次显示提示时或在插件页可随时关闭，也可设 `shareUsage: false`。实际使用时发送日期、插件版本、每周轮换的随机编号、当天用过的模式和是否使用 Code Mode。工具清单、策略、对话、代码、路径与账号不进入统计。接收端为 `dsh-pi-usage.jingxueshi.org`，原始记录保留 14 天。遵守 `DSH_TELEMETRY_DISABLED`。无界面的 profile 需明确开启统计才会上报。

## 预设与兼容性

两种模式共用 `cordis.patch.yml` 的 `pi-core`。系统提示词由简短身份、文件与命令、任务执行、联网资料、结果交付和 DSH 使用指引组成。保留 AGENTS.md、技能目录、模型名称、时间、工作目录、权限、审批、自动压缩和运行时上下文。查阅 DSH 文档时优先使用宿主的 `dsh-doc` 技能，安装版文档入口与实现目录分列。

macOS 和 Linux 使用 `bash`，Windows 使用 `pwsh` 和官方 `glob`、`grep`。编辑用 `edit` 或 `apply_patch`，创建文件用 `write`。联网能力取决于宿主的搜索后端。长任务支持后台作业和进度汇报。计划模式与目标管理没有随 Pi 预设额外挂载。

开发者可从 `tool-policy.js` 查看分类与设置，从 `tool-sources.js` 查看来源识别，从 `tool-search.js` 查看按步加载与本轮用户原话核对，从 `codemode-exposure.js` 查看原生和脚本工具如何共享限制。需要替换联网实现时，可在预设启动前通过 `globalThis[Symbol.for('dsh-pi-mode.web-tools')]` 提供 `apply(ctx)`，或在 `web-tools` 配置 `prefer: builtin` 使用官方实现。

2.0 在 macOS、DSH 0.3.0-rc.2 的隔离 Web profile 验证。Windows 与 Linux 未实测。

## 许可

MIT
