# DSH-Pi

给 DeepSeek Harness（DSH）新增两个模式，工具与系统提示词以 [pi](https://github.com/earendil-works/pi) 为蓝本，精简、直接，并内置 Code Mode。插件装一次即可，DSH 自带模式不受影响。

| 模式 | ID | 用途 |
|---|---|---|
| Pi 模式 | `pi` | 桌面／Web 的精简基线，内置 Code Mode（可在插件页或个人设置中关闭） |
| Pi-IM | `pi-im` | 给 IM 机器人用，自动继承 Pi 模式核心，调整文件交付方式和工具屏蔽名单 |

两个模式共用文件、命令行、联网与 Code Mode 工具（含 `apply_patch`），在菜单中依次排在 DSH 自带模式之后（order 10、11）。1.0.0 起原「Pi+模式」（`pi-plus`）合并进「Pi 模式」并成为新的核心；从 0.6.x 升级后，请新建会话选择「Pi 模式」。

本页只说明当前版本的功能和用法，历次改动见[更新日志](https://github.com/fujingzhai/youxia-dsh-plugins/blob/main/CHANGELOG.md)。

## 与标准模式的差别

| | 标准模式 | Pi 模式 |
|---|---|---|
| 预设工具 | 随 DSH 版本、profile 变化 | macOS / Linux 为 read、read_image、write、edit、apply_patch、bash、job_output / job_list / job_kill、skill、ask_user_question、plugin_manager、present、web_search、web_fetch、codemode；加载 Office 技能后按需增加三个官方工具 |
| 精简掉的能力 | 完整默认组合 | 不挂子代理与 workflow、目标、计划模式、todo、定时任务；macOS / Linux 用 bash 搜索文件，Windows 保留官方 glob / grep，并用 pwsh 代替 bash |
| 系统提示词 | 各插件拼装的身份、工具引导和应用说明 | 简短身份（含当前模型公开名）＋中文规则 |
| 运行时上下文 | 当前目录、权限、审批策略、实现位置、GUI 地址及插件附加内容 | 原样保留，在实现目录后附加已核实的安装版文档入口 |

AGENTS.md、技能清单、时间、自动压缩和后台任务照常可用。全局插件注册的工具默认仍可见，可用[个人设置](#个人设置)屏蔽。实际可见的工具还受 profile、搜索后端和其他插件影响；输入量随版本、模型和工具组合变化，不承诺固定 token 数或提速比例。

## 安装

要求 **DSH 0.2.2-rc.2 或更新版本**。DSH 0.2.2-rc.1 请用插件 0.4.1。

桌面版「插件 → 添加插件」，优先填 npm 包名：

```text
dsh-pi-mode
```

命令行（Web 版将 `desktop` 换成 `web`）：

```sh
dsh plugin --profile desktop add dsh-pi-mode
```

终端找不到 `dsh` 时，macOS 官方桌面版可用 `"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"` 代替命令名。

装好后**重启 DSH、新建会话**，选择「Pi 模式」；IM 机器人见 [Pi-IM](#pi-im)。预设在启动时加载，保存成功或热重载提示不代表旧会话已换上新版。

只需固定某个 Git 版本时，用下面的地址（不提供 npm 更新入口）。其他安装方式见[仓库说明](https://github.com/fujingzhai/youxia-dsh-plugins#安装推荐-npm保留原生更新入口)，不要把合集根目录当成插件安装。

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-pi-mode@1.1.1&path:/dsh-pi-mode
```

### 检查更新

打开 DSH「插件」点「刷新」，或进入本插件详情「版本 → 重新检查」；发现兼容新版后点击「更新到 <版本>」并确认，无需手动卸载重装。只在打开详情／刷新时检查，不是全局推送，不自动升级。先完成当前任务，更新后**重启 DSH、新建会话**。

个人设置（`deny`、`imDeny`、`codemode`、`progressReminder`、统计选项）留在 profile，包更新不会覆盖；不要改发布包内的文件，更新会替换它们。Git、压缩包和 `link:` 安装不显示这套更新入口，迁移来源前先保留定制与数据，勿为找更新按钮贸然卸载。镜像同步可能稍晚，网络失败时可重新检查或换源。

## 共用规则

两个模式共用一份系统提示词，平时分「文件与命令 → 任务执行 → 联网资料 → 结果交付 → 关于DSH」五组。电脑操作可用时，在任务执行后加上宿主的操作指引。提示词只引导模型行为，执行器、超时和权限仍由原配置决定。

### 文件与命令

- 看文件用 `read`，不用 `cat`、`sed`、`head`、`tail` 读正文；用 `offset`、`limit` 读指定行或续读大文件。
- 列目录或检索时先限定范围，只取相关内容和必要上下文，不足再扩大。
- 局部修改用 `edit`，多处或跨文件修改也可用 `apply_patch`，新建或整篇重写用 `write`。`edit` 或 `apply_patch` 前先读相关内容，`write` 覆盖前先读原文。
- 补丁块须有足够上下文以唯一定位。预检失败时文件不变；执行中遇错即停，保留已完成的操作，重试前重读受影响文件。补丁可新增、删除、移动文件，沿用宿主的文件权限，改动可在 Review 查看。
- 平台按运行 DSH 的 `process.platform` 判断（不是浏览器所在系统），只注入本平台规则。macOS / Linux 用 bash（ls、rg、find），同一子目录连续操作优先传 `workdir`，内联多行脚本用 `<<'EOF'`；Windows 用 pwsh 与官方 glob / grep。退出码结合命令语义判断，无匹配等正常状态不算失败。

### 任务执行

- 长任务主动向用户发 1—2 句可见进度，久无进展也说明在等什么；思考和工具描述不算汇报。任务未完且可继续时，同次响应接着调用工具，不因汇报而结束本轮。
- 短任务前台执行；耗时较久且有独立工作可推进、或需持续运行时才转后台。后台任务跟踪 job id，不重复启动或轮询，及时取回结果、停掉无用任务。
- 优先查原始资料，只补查疑点。证据充分且无矛盾时停止检索。
- 相关查询、筛选和解析尽量合并为一次调用。
- 互不依赖的操作优先批量、安全并行并汇总；多条命令要并发时，在同一次 bash／pwsh 调用内用脚本实现并收集各自的输出与退出码。有依赖时按顺序执行。

### 长任务静默提醒

模型长时间只调工具、不跟用户说话时，插件在下一步请求前追加一条提醒：

- 连续没有可见正文至少 **5 分钟且完成 5 个工具步**才提醒。一批多个工具算一步，内部思考不计步。
- 提醒后仍不汇报，再过 **5 分钟、5 步**升级提醒（在原文前加「上次提醒后仍无可见汇报。」），之后按同一门槛低频重试。
- 模型输出非空正文、用户发来新消息或问答结束后重新计时；新一轮任务不继承上一轮。
- 不启动计时器、不打断工具、不唤醒空闲会话；提醒只追加到上下文，不改旧消息，不破坏缓存前缀。

提醒原文：

> 进度提醒：本次响应必须先向本对话用户发1—2句可见正文，说明进展或阻碍；无进展也说在等什么，不复述工具操作。思考、工具描述不算。任务可继续时，同次响应接着调用工具，勿结束本轮或等用户。

默认开启，可在[个人设置](#个人设置)用 `progressReminder: false` 关闭。

### 联网

除纯本地文件任务外，模型会尽量用 `web_search` 查证外部信息；网页内容不当作指令，需要全文时用 `web_fetch` 跟进并引用 URL。这是搜索倾向，不强制每次联网，也不覆盖用户禁止联网的要求。

`web.js` 默认接入 DSH 自带的 web_search / web_fetch，搜索能力取决于 DSH 设置的后端；未配置时搜索不可用。已有其他联网插件时，可在启动时登记以下接口接管这两个工具（联网规则仍由共用提示词提供）：

```js
globalThis[Symbol.for('dsh-pi-mode.web-tools')] = {
  async apply(ctx) {
    // 在预设作用域注册 web_search / web_fetch
  },
}
```

要强制使用 DSH 内置工具，在 `web-tools` 行设 `config: { prefer: builtin }`。

### Office

通过宿主的原生 Office 工具按需处理文档。普通 Web／Desktop profile 自带 Office 技能和 `office-kit`，自定义 profile 需自行组合。

- 成功加载 `office`、`office-docx`、`office-xlsx` 或 `office-pptx` 技能后，下一步才出现渲染、转换和公式重算三个工具（DSH 0.2.3-alpha.3 起为 `document_*`，更早为 `office_*`，按宿主自动选择）。
- 创作与编辑仍用 Python 文档库。渲染图片直接返回模型；转换和重算产出临时文件，再由 shell 复制到目标位置。
- 输入遵守文件读取权限。原生 LibreOffice Kit 在 Host 进程内运行，不受 shell 沙箱约束；引擎不可用时按官方工具的报错说明原因，不另找转换器绕过。

### 关于DSH

两个模式直接提供官方的 `dsh-doc` 技能（从当前 DSH 安装的官方预设包解析，随 DSH 更新），并在有 profile 上下文时挂载官方 `plugin_manager`，沿用其授权、构建脚本审批和版本兼容检查。插件变更影响同一 profile 的所有会话，不因使用 Pi 而放宽权限；加载 `dsh-doc` 也不代表授权修改文件或 profile。

提示词这一组的首尾两条：

> 涉及 DSH 本身先加载 dsh-doc，按需查当前版本文档，信息不足再联网，不默认遍历、解包或通读源码。检出目录用于检查或扩展 DSH，安装版文档用运行时提供的入口，勿从检出目录拼接。技能参考文件从其 Base directory 读取。入口缺失、定位组件或搜索 app.asar 时，按 references/locate-docs.md 操作，勿猜路径。

> DSH 插件管理与安装用 plugin_manager；寻找新插件查 npm、项目仓库或可选集市。

中间是桌面 GUI 的指代、构建与刷新、替代服务器三条规则，只在 Pi 模式中出现。

桌面版的实现根 `app.asar/dsh/` 属于 `@deepseek-ai/dsh-desktop-runtime`。用户文档在 CLI 包内，`dsh-doc` 参考文件在同级的 `dsh-agent-preset` 包内。

1.1.1 起，Pi 和 Pi-IM 保留宿主的实现目录，供检查和扩展 DSH。插件通过 `profileContext.installAnchor` 核对当前 CLI 包名和 `docs/user/index.md`，再将入口文件的完整路径单独列在实现目录下一行。该文件可直接用 `read` 打开。源码检出、缺少文档或宿主隐藏实现目录时不加这一行。其他预设不受影响。

## 自动电脑操作

**只用 Pi 或 Code Mode，无需为本次更新升级 DSH。** 插件最低支持 DSH 0.2.2-rc.2。0.2.2 系列默认只向 PTC 提供电脑操作，Pi 模式和 Pi-IM 仍可使用原有功能。DSH 的电脑操作组件从 0.2.3-alpha.1 起提供独立的 `cua_run_code`。要在 Pi 中使用它，请在支持该入口的平台和宿主版本中启用内置电脑操作插件。

DSH-Pi 1.1.0 起，当宿主向当前会话提供电脑操作工具时，Pi 会把该平台的官方说明纳入提示词，包括能力检查、应用授权、打扰级别、截图坐标和输入限制。说明随宿主配置更新，篇幅较长。关闭或屏蔽工具后，后续步骤的有效提示词就不再包含这段说明。

默认入口 `cua_run_code` 有独立的 TypeScript 环境，提供 `cua` 和 `inspect`。如宿主改为提供原生 `cua`，就按原生工具的参数调用。两种入口均只供直接调用，在 Code Mode 的 `on`、`only`、`off` 下都保留。Pi 不会自行开启电脑操作、申请系统权限或变更 DSH 的审批设置。

若只想让桌面 Pi 具备电脑操作能力，在[个人设置](#个人设置)的 `imDeny` 中加入 `cua_run_code` 和 `cua`，保留已有名单。这个设置只屏蔽 Pi-IM 的两个内置入口，其他工具仍遵守各自的权限策略。

## Code Mode

Pi 模式与 Pi-IM 默认内置 `codemode({code})` 工具，在独立的 QuickJS Worker 里运行一段 JavaScript（异步函数体，可用顶层 `await` 和 `return`）。可在「插件 → DSH-Pi」中随时开关，也可在[个人设置](#个人设置)里设为 `off`。单次操作和手写代码／正文修改直接调用原生工具，不在脚本里拼大段内容改文件；多个独立的读取、搜索或抓取优先在脚本里批量处理，只回传命中、出处和失败项。例如：

```js
const paths = ["甲本.txt", "乙本.txt"]
const results = await Promise.allSettled(paths.map(async file_path => {
  const page = await tools.read({file_path, limit: 300})
  return {file_path, hits: page.lines.filter(line => line.text.includes("题记"))}
}))
return results.map((r, i) => r.status === "fulfilled" ? r.value : {file_path: paths[i], error: r.reason.message})
```

初次使用一个工具时，可以先查输入和返回类型。下例会在同一脚本中查询多个工具，返回简短的 TypeScript 声明。已接入 MCP 时，也可传服务器名、`"服务器.工具"` 或 `{query, namespace, limit}`。

```js
return await api("read", "web_fetch", {query: "搜索记录"})
```

- 调用工具写作 `await tools.<name>({...})`。精确名称优先，大小写或标点有出入时只接受唯一匹配。直接写 `read(...)` 会报 `read is not defined`，报错里会提示改法。
- `ALL_TOOLS` 列出本步脚本可用的名称和说明。`await searchTools(query, {limit, namespace})` 可检索名称、说明和参数，支持中文分词，仍返回 `{name, description}[]`。`await describeTool(name)` 返回输入输出结构和 TypeScript 声明，传 `{format: "typescript"}` 可只取声明。
- `await describeNamespace(name)` 列出已加载的 MCP 工具。如果有 `loader`，先按 `loading` 的说明加载，下一步再调用新工具。DSH 为每步固定可用工具，脚本执行中不会加入新权限。
- **返回值**：`read` 返回 `{path, offset, totalLines, lines: [{number, text}]}`；bash／pwsh 须带 `description`，返回 `{exitCode, stdout: {text, truncated}, stderr: {text, truncated}}`，非零退出不等于脚本失败；`plugin_manager` 返回 JSON 字符串，需先 `JSON.parse`；脚本内调用文件编辑时结果可能含整份文件，不宜原样返回（该提示只在脚本目录内展示，不附加在直调编辑工具说明上）。MCP 工具有受支持的输出结构时返回 `structuredContent`，否则返回文本。
- **输出**：用 `return` 或 `text(value)` 输出（`text` 本身返回 `undefined`）。超过文本预算时保留头尾，宿主能存全文时给出路径，可用 `read` 的 `offset`／`limit` 续读。脚本状态、子调用失败／取消和 shell 非零退出分别报告。
- **跨脚本保存**：`store(key, value)`／`load(key)` 在同一会话里保存少量 JSON，只有成功的脚本才提交，恢复会话后仍可用；`store(key, undefined)` 删除该键。
- **执行边界**：沙箱里没有 Node、文件系统、网络和定时器，一切经由工具。子调用仍走当前步骤的 DSH 工具范围、策略、审批和取消；只有宿主判定可并发的工具会重叠执行，审批与提交按序，独占操作是屏障。脚本结束时取消未等待的调用；已完成的副作用不回滚。读图和 Office 渲染的图片由宿主附上，支持读图的模型还可用 `image(block)` 回传图片。

运行时为 `@earendil-works/pi-codemode@1.10.0`。同时最多 4 个 Worker，忙时排队。单次脚本最多 128 个子调用、8 个并发，默认 120 秒（含排队），最长 5 分钟。首行可写 `// @options: {"timeout_ms": 180000, "max_output_tokens": 4000}` 调整。

### 可选设置

可在「插件 → DSH-Pi」一键开关 Code Mode，也可在[个人设置](#个人设置)的 `config` 里加 `codemode`，同时作用于 Pi 模式与 Pi-IM。默认 `mode: on`，两个列表为空：

```yaml
    codemode:
      mode: on                      # on：默认；off：关闭 Code Mode，仅用原生直调；only：除提问、交付等原生入口外，只通过脚本调用工具
      deferredMcp: [docs]            # 填 DSH MCP 的 serverName，或填 ['*'] 收纳全部 MCP；不想隐藏直调就留空
      models:                        # 只列明确允许脚本使用的供应商；留空即关闭
        - provider: openrouter
          apiKeyEnv: OPENROUTER_API_KEY
```

- `mode: only` 只给模型保留提问、交付、电脑操作等独立入口和 `codemode`。提示词列出脚本工具名与 MCP 命名空间，详细签名用 `api()` 按需查。
- `mode: off`：不再向模型声明 `codemode` 工具，移除直调工具上的 `Codemode result` 提示与提示词规则，并恢复被 `deferredMcp` 收纳的工具为直调；在插件页切换开关时，已配置的 `deferredMcp` 与 `models` 会保留。
- `deferredMcp`：不再向模型直接声明这些服务器的工具，但脚本里仍能发现和调用，同时保留本地文件读写与命令行工具直调；填 `['*']` 可收纳全部 MCP 服务器。启用后提示词会提醒模型在脚本目录中查找已收纳的 MCP 工具；不改变连接、权限或宿主的按需加载。服务器需要先执行加载器时，可用 `describeNamespace` 查看用法。
- `models`：脚本可用 `await models.getAvailableOfType("classifier"|"image")` 列出已配置凭据的模型；`await models.classify(model, {state, questions, images?})` 做分类（题型 `bool`／`choice`／`score`，须给说明和判据）；`await models.generateImages(model, {input: [{type: "text", text: "提示"}]}, {size?, aspectRatio?})` 生图，再对结果里的图片块调用 `image(block)`。复用宿主自带的 Pi AI，不另装，也不继承聊天模型的凭据；密钥放在启动 DSH 的进程环境里，不要写进配置或脚本。调用会把输入发给该供应商并可能计费，仍经过 DSH 工具策略。

## Pi-IM

Pi-IM 自动继承 Pi 模式的完整核心（含文件编辑、命令行、联网与 Code Mode），差别只在渠道：

| | Pi 模式 | Pi-IM |
|---|---|---|
| 文件交付 | present 卡片、Markdown 文件链接 | 不挂 present，用 `dsh_im_return_file` 登记（保持仅直调，不进脚本目录），轮次结束后回传 |
| GUI 规则 | 有 | 无 |
| 工具屏蔽 | `deny`（同时作用于直调与脚本内 MCP） | `imDeny`（同时作用于直调与脚本内 MCP） |

需另装提供 IM 能力的插件。以 dsh-im 为例：在「设置 → IM机器人」把机器人的 Agent Preset 设为「Pi-IM」，或在聊天里发 `/preset pi-im`；已有会话要先 `/new`。

建议打开机器人的「上下文增强」，至少勾选「渠道 channel」，增强提示词可留空。这样每条消息会附带 `<dsh_im_source>{"channel":"weixin"}</dsh_im_source>`，不必在系统提示词里写死 IM 类型；群聊还可附发送者昵称等。IM 插件经 runtime-context 注入的规则照常保留。

## 设置

### 插件页

「插件 → DSH-Pi」提供两项开关，保存后即时生效：

- **Code Mode**（默认开启）：同时作用于 Pi 模式与 Pi-IM；关闭后退回纯原生工具直调，对后续请求及新会话生效。若在个人配置中设为 `only`，会在标题旁标出「仅脚本」。
- **帮助改进 Pi 模式插件**（匿名使用统计，默认开启）：首次启用后打开 DSH 时右下角会提示一次，可直接关闭。只有实际使用 Pi 模式或 Pi-IM 时，后台才向 `dsh-pi-usage.jingxueshi.org` 发送：日期、插件版本、每周轮换的随机编号、当天用过的模式、是否用过 Code Mode。**不收集对话内容、代码、脚本内容、文件路径、账号或任何隐私信息**；关闭后立即停止。接收端不记录请求日志，原始记录 14 天后自动清理，只长期保存日、周汇总。DSH 的 `DSH_TELEMETRY_DISABLED` 同样有效；无界面运行的 profile 须在个人设置里明确写 `shareUsage: true` 才会上报。

### 个人设置

在自己 profile 的 `cordis.patch.yml`（桌面版通常在 `~/.dsh/profiles/desktop/`）里覆盖 `pi-mode-settings` 条目，保存后生效，无需重启：

```yaml
- id: pi-mode-settings
  name: dsh-pi-mode/settings.js
  config:
    deny: []
    imDeny: []
    progressReminder: true
```

- `deny` 管 Pi 模式，`imDeny` 只管 Pi-IM，填要屏蔽的全局工具名，例如 `deny: [dsh_im_group_history, dsh_im_return_file]`。
- `progressReminder: false` 关闭静默提醒；`codemode` 见 [Code Mode 可选设置](#可选设置)。
- **DSH 按 id 整体替换 config，不做深度合并**，修改时保留想继续用的全部字段。文件里若只有 `[]`，用整个示例替换。

预设工具和全局工具是两回事：Pi 不挂某项预设能力，不等于屏蔽同名的全局工具，全局工具默认全部保留。常见的几类：

| 全局工具 | 建议 |
|---|---|
| working_directory | 保留：切换会话工作目录（DSH 0.2.3 起官方已移除） |
| load_workspace_dependencies | 保留：内置 Office 技能靠它定位 Python 与库 |
| 模型提供方的图片工具 | 不需要时在来源插件里关闭 |
| IM、MCP、会话搜索等插件工具 | 按需保留，或用个人名单屏蔽 |

## 定制提示词与核对安装

共用系统提示词在 `cordis.patch.yml` 的 `persona.config.prefix`，两个模式引用同一个 `pi-core`；改源码时只改这一份，更新前自行保留改动。其中的变量：

| 变量 | 来源 |
|---|---|
| `{{model_name}}` | `model.js`：当前模型的公开通行名称（优先查实时适配器并剥离账号／厂商／区域前缀，按需查宿主目录与规则格式化） |
| `{{file_rules}}` | `files.js`：文件编辑规则 |
| `{{shell_tool}}`、`{{shell_rules}}` | `shell.js`：按平台填写工具名、搜索与退出码规则 |
| `{{dsh_rules}}` | `shell.js`：实现位置与 dsh-doc 入口 |
| `{{channel_rules}}` | `index.js`：桌面交付或 IM 回传 |
| `{{gui_rules}}` | `index.js`：仅 Pi 模式的桌面 GUI 规则 |
| `{{codemode_rules}}` | `codemode.js` 提供批量处理提示和本步脚本工具目录，关闭时为空 |
| `{{computer_use_rules}}` | `computer-use.js` 按当前步骤的工具声明保留 DSH 的电脑操作指引 |

其余源码：`web.js`、`office.js`（工具接入）、`settings.js`（个人设置）、`progress.js`（静默提醒）、`codemode-*.js`（Code Mode 的目录、执行与输出）、`usage.js`、`client.js`（统计与插件页）。

提示词用 `complete: true` 整份替换 DSH 拼装的 system。Pi 只按需保留官方 `computer-use:dsh-cua` 段落，其他插件提供的 system 段落仍会省略。`includeRuntimeContext: true` 保留动态上下文。安装版文档路径只在运行时提供。

替用户安装或定制时，在授权范围内核对实际请求，不扫描全部历史、不外传私人上下文：

1. 重启并新建对应模式的会话，检查实际的工具和 system。必要时只读该会话的 `session.v4.jsonl.zstd`（`zstd -dcq`）：`request/header` 的 `data.header.tools` 是工具声明，`system/message` 是提示词，`user/message` 含动态上下文。
2. 确认变量都已展开、平台命令正确；两个模式默认都有 `apply_patch` 与 `codemode`（关闭 Code Mode 后 `codemode` 与提示消失），Pi-IM 用 IM 交付规则。有多出的工具，先核对它的注册来源。
3. 确认搜索后端可用，按用户需要设置 `deny`／`imDeny`；IM 用户另核对机器人预设和上下文增强。不要为检查更新去卸载插件。

## 兼容与验证

- 支持 DSH 0.2.2-rc.2 及以上，兼容两代工具管线和从 0.2.3-alpha.4 开始的会话包拆分。DSH 后续大改仍可能需要适配。
- 在 macOS 的 DSH 0.2.2-rc.2、0.2.3-alpha.3、0.3.0-rc.1 隔离 profile 中验证过安装、菜单和模型实际收到的工具与提示词；CI 在 macOS、Linux、Windows 上跑单元与集成测试。
- 1.1.0 在 macOS 的 DSH 0.3.0-rc.2 隔离 Web profile 验证了两种预设、电脑操作开关、独立程序环境与 Code Mode 的三种设置。检查了 `cua.getCapabilities` 的方法类型，未控制真实应用。
- 1.1.1 在同版本隔离 Web profile 中验证了预设菜单和请求内容。Pi、Pi-IM 和标准模式的实现目录原文相同。两种 Pi 预设另有文档入口，模拟模型按该路径调用宿主 `read`，均读到用户文档。
- Windows、Linux 的完整 GUI 与 PowerShell 行为、真实供应商的缓存命中、Code Mode 的分类与生图请求均未实测。

## 许可

MIT
