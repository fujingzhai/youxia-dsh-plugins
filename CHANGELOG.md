# 变更记录

各插件独立版本，Git 标签采用 `<插件名>@<版本>`。未说明的插件不随其他插件升级。

## 2026-12-24

### dsh-pi-mode 2.0.2

- 兼容 DSH 0.4.0：该版移除了 Workflow，此前 Pi 与 Pi-IM 会因找不到对应组件而无法启动；现在宿主没有 Workflow 时自动停用这两行，0.3.0 系列照常提供。
- 使用 Qoder 的 `auto` 等档位时，不再误报为公开目录里同名的其他模型。
- 系统提示词的进展简报规则并入 DSH 0.4.0 标准模式的新要求：多步任务首次调用工具时先说明打算怎么做，关键节点说明刚查明或完成什么、接下来做什么。用 Qoder 的 DeepSeek-Flash 跑同一修复任务，关键节点主动简报由 8 次中 2 次增至 9 次中 6 次；开工前先说明只由 1 次增至 2 次，效果因模型而异。只问一句的短任务不受影响。
- 其余提示词、工具和默认设置不变，最低 DSH 版本仍为 0.3.0-rc.2。测试已在 macOS 的 DSH 0.3.0-rc.5 和 0.4.0-alpha.1 宿主组件上通过，两种模式在隔离 profile 中正常发起请求；Windows 和 Linux 未实测。

### dsh-default-reasoning 0.1.5

- 兼容 DSH 0.4.0：版本范围放宽为 `>=0.2.3-alpha.3 <0.4.1-0`，代码未改。0.4.0-alpha.1 隔离 Web profile 实测：档位 1／5 的请求分别使用最低／最高档，「设置 → 模型」控件正常；0.3.0-rc.5 回归正常。

### dsh-settings-customizer 1.0.3

- 兼容 DSH 0.4.0：版本范围放宽为 `>=0.2.3-alpha.3 <0.4.1-0`，代码未改。0.4.0-alpha.1 隔离 Web profile 中设置菜单的排序、名称与图标，以及左侧栏的排序与图标照常生效；0.3.0-rc.5 加载正常。

### dsh-subscription-qoder 0.6.11

- 兼容 DSH 0.4.0：版本范围放宽为 `>=0.2.3-alpha.3 <0.4.1-0`，代码未改。0.4.0-alpha.1 隔离 Web profile 实测中国区 DeepSeek-Flash 对话、工具调用与标题生成，设置页正常；0.3.0-rc.5 加载正常。
- 英文 README 的固定 Git 地址更新到当前版本。

## 2026-12-22

### dsh-session-fee 1.0.6

- 内置价格表尾随 Qoder 上游更新：Kimi-K3.2-Flash（Qoder 代号 `kmodel`）接替 Kimi-K2.8 Preview 条目，输入 ¥2、输出 ¥8（缓存读取 ¥0.04，5 分钟缓存写入 ¥2）均可计价，详见[计价依据](dsh-session-fee/PRICES.md)。不再自带 `kimi-k2.8-preview` 价格。

### dsh-pi-mode 2.0.1

- Code Mode 脚本点名了还没加载的工具时，报错会说明先用 `tool_search` 加载、下一步再用。此前只说工具不存在，并让模型去查 `api`，而 `api` 会推荐名字相近的其他工具。脚本用 `Promise.allSettled` 收集的失败和 `api` 查询同样给出说明。
- 只能直接调用的工具（提问、交付、电脑操作等）被写进脚本时，提示改为直接调用。「仅用户要求时」的工具仍须用户本轮明确提出，提示不放宽这个条件。
- 提示词、工具清单和默认设置不变，最低 DSH 版本仍为 0.3.0-rc.2。Code Mode、Tool Search 与系统提示词的测试已在 macOS 的 DSH 0.3.0-rc.2 和 0.3.0-rc.4 宿主组件上通过，Windows 和 Linux 未实测。

## 2026-12-21

### dsh-session-history 0.7.1

- **支持无 ID 直接标记当前活跃会话（`private add --match`）**：新增 `lib/privacy.js` 与 `session-history private add|remove --match "<本场用户原话>" [--agent A]`，优先扫描最近修改的源文件（首轮尚未回复、尚未 `refresh` 入库的会话也能直接命中），找不到时自动回退查索引；多条命中时自动跳过已标记会话，并在仅最新一条处于活跃窗口内时自动选中当前会话。
- **杜绝模型反问用户要 ID**：更新 `SKILL.md` 的单行隐私指引，明确要求标记当前会话时不得向用户索要会话 ID（上下文无 ID 直接用 `--match` 自动定位），批量排查时只列日期、agent 与标题供用户确认、不直接展开原文。
- **完善普通用户使用说明**：在 `dsh-session-history/README.md` 补充自然语言对话示例（标当前会话、定点标历史、批量排查、查清单与回查），不会命令行的用户可直接对自己的 agent 说。
- 在 `test/engine.test.js` 补全 `--match` 活跃首轮定位、重复提示句自动去重跳过已标会话、活跃窗口消歧、历史多条歧义拒绝误标、索引回退及 `SKILL.md` 指引回归测试；Windows／Linux 未实测。

### dsh-session-history 0.7.0

- **新增隐私会话标签（`privateSessions`）**：不对原日志和归档做删改，只给指定会话打上隐私标记。
  - `timeline` 默认静默隐藏隐私会话（且默认起日跳过仅含隐私会话的日期）；加 `--include-private` 时显示并标注 `[private]`。
  - `search` 仍照常检索，命中隐私会话时默认折叠标题、原文片段与工具记录片段，只输出脱敏占位与软提醒（非当前任务明确涉及勿读取或提及），同时跳过宽范围细分词统计与相关 Claude Code 记忆提示；加 `--include-private` 可完整展开。
  - `outline`、`get`、`raw`、`search --session` 定向读取隐私会话时放行内容并在首行附 `[private]` 提醒；多会话歧义列表默认隐藏隐私标题。
- **支持事后与当前会话实时打标**：新增命令行 `session-history private [list|add|remove] [ID…] [--agent A] [--titles]`（支持多 ID、块 ID、完整 UUID 与 8 位日志 ID 双向匹配，尚未整理入库的当前会话亦可预先打标并在整理后自动生效；`list` 默认不显示标题，加 `--titles` 查看）。插件设置页「检索」分组同步新增「隐私会话」配置项，`SKILL.md` 只新增一行极简说明。
- 新增 `privateSessions` 匹配、折叠检索、静默时间线、记忆过滤、CLI 事前／事后打标及插件设置回归测试；Windows／Linux 未实测。

### dsh-session-fee 1.0.5

- 内置价格表新增 Gemini Helium（`gemini-helium`，接替 Gemini 4 Hydrogen）：与 Hydrogen 同价，输入 $1.50、缓存读取 $0.075、输出 $7.50，缓存写入自 2027-01-12 起按 $1.875 计，详见[计价依据](dsh-session-fee/PRICES.md)。
- Google 组默认排序中，Gemini Helium 排在 Gemini 4 Hydrogen 前。

## 2026-12-16

### dsh-pi-mode 2.0.0

- Pi 和 Pi-IM 新增 Tool Search。定时任务、待办、电脑操作和一般扩展由模型自主加载，子代理、工作流和协作工具仅在用户本轮明确要求时加载。模型根据自然语言理解意图，插件校验加载请求中的用户原话，本轮结束时收回权限。
- 工具管理按来源设置横向标签页，依次列出官方、实验性、各插件和 MCP 服务器。定时任务、子代理和团队任务等可整组设置，也可展开单独调整。每行提供加载方式按钮和独立的 Pi、IM 开关，沿用 `deny`、`imDeny`。原生和 Code Mode 共用限制，关闭 Code Mode 仍可按需加载。
- 工具名中英文对照，开关使用 DSH 官方组件。有自身开关的插件工具与插件设置双向同步：插件里关掉的显示为关，在此打开会打开插件里的开关，Pi 与 IM 都关闭时一并关掉（订阅插件经它自己的设置接口写入）；只关一侧不动插件设置。两个渠道都关时加载方式置灰并保留选择。团队任务等需在会话里开启的工具照常可设。
- Pi-IM 适配社区 dsh-im 与 DSH 官方 IM：回复与交付工具（`dsh_im_return_file`；`im_reply`、`im_send`、`im_send_file`）与 Pi 模式的 `present` 一样常驻，保留官方 IM 指引，其余 IM 工具按需加载；交付规矩只在对应工具存在时出现。Pi 模式不提供 IM 工具。
- 工具管理说明写明设置只作用于 Pi 模式与 Pi-IM；空的来源标签不再显示。「仅用户要求时」的引文核对兼容官方 IM 的消息包装。
- 新装或升级到 2.0 后，首次打开 DSH 会看到一次提示，介绍延迟加载与工具管理；匿名统计说明只对尚未看过的用户附上。之后重启不再出现。
- 电脑操作、定时和协作等官方指引随工具按需加入。插件使用当前 DSH 的逐步工具声明、预设作用域和原生调度组件，最低宿主版本调整为 0.3.0-rc.2。macOS 隔离 Web profile 已验证工具加载、插件设置及 Pi 与 Pi-IM 隔离，Windows 和 Linux 未实测。

### dsh-pi-mode 1.1.1

- Pi 模式与 Pi-IM 共用提示词新增三条指引。先限定检索范围，优先查原始资料，证据充分且无矛盾时停止检索。相关查询、筛选和解析尽量合并为一次调用。原有并行规则、工具和执行方式不变。
- Pi 和 Pi-IM 保留官方实现目录，另列已核实的安装版文档入口，提示模型按用途选取路径。源码检出、缺少文档或宿主隐藏目录时保留原行为。macOS 的 DSH 0.3.0-rc.2 隔离 Web profile 已验证两种模式能用 `read` 读取文档，标准模式不受影响。
- 精简常驻的 DSH 文档指引。安装目录核对、组件定位和 ASAR 搜索步骤改为按需查阅官方 `dsh-doc` 技能的 `references/locate-docs.md`。

## 2026-12-14

### dsh-pi-mode 1.1.0

- Pi 模式与 Pi-IM 只在本步有电脑操作工具时加入 DSH 官方平台指引。独立入口 `cua_run_code` 和原生 `cua` 均保留直调，遵守 `deny`／`imDeny`，不嵌套进 Code Mode。关闭电脑操作后省去该段提示词。
- `@earendil-works/pi-codemode` 从 1.5.2 升至 1.10.0。新增 `await api(...)` 查询工具签名和 MCP 命名空间。搜索支持中文分词、参数检索和相关性排序，调用时容许唯一匹配的大小写和标点差异。旧版查询接口保留原返回格式。
- 精简 Code Mode 工具说明，给联网和 MCP 工具补充简短的结构化返回提示。只在需要时列出脚本专用工具、MCP 命名空间、加载方法及可选模型接口。DSH 仍按步骤确定可调用范围，加载器新增的工具从下一步起可用。
- 最低 DSH 版本保持 0.2.2-rc.2。0.2.2 默认只向 PTC 提供电脑操作，0.2.3-alpha.1 起的电脑操作组件提供独立程序入口。同步修正可选依赖 `dsh-session-store` 的最低版本为 0.2.3-alpha.4。
- macOS 的 DSH 0.3.0-rc.2 隔离 Web profile 已验证电脑操作与 Code Mode 的开关组合和 Pi-IM 单独屏蔽。未操作真实应用，Windows、Linux GUI 未实测。

## 2026-12-13

### dsh-pi-mode 1.0.5

- 兼容 DSH 0.3.0：`appendPluginRecord` 从 `dsh-session` 移到了 `dsh-session-store`，Code Mode 的 `store`／`load` 与脚本结果记录在 0.3.0 上不报错但静默失效；改为优先从 `dsh-session-store` 取，旧宿主仍用 `dsh-session`，并把它加为可选 peer。
- 模式菜单顺序改为 10、11：0.3.0 新增内置「聊天模式」，内置预设占 1–5，原来的 5 与创造模式同值。
- 运行时测试适配 0.3.0 的会话插件；0.3.0 自带 pi-ai 目录收录了 GPT-6.2 Sol，模型公开名按目录正式名注入。
- 0.3.0-rc.1 隔离 Web profile 实测 Pi 模式各工具、Code Mode 存取、进度提醒与模型名注入；系统提示词与 0.3.0 标准模式逐段对照，无需调整。

### dsh-default-reasoning 0.1.4

- 兼容 DSH 0.3.0：版本范围由 `>=0.2.3-alpha.3 <0.2.4-0` 放宽为 `>=0.2.3-alpha.3 <0.3.1-0`，代码未改。0.3.0-rc.1 隔离 Web profile 实测：档位 1／5 的请求分别使用最低／最高档，「设置 → 模型」控件正常。

### dsh-settings-customizer 1.0.2

- 兼容 DSH 0.3.0：原范围 `^0.2.3-alpha.3` 不含 0.3.0 预发布版，0.3.0 会拒绝加载；改为 `>=0.2.3-alpha.3 <0.3.1-0`，代码未改。0.3.0-rc.1 隔离 Web profile 中设置菜单排序、名称与图标照常生效。0.3.0 的设置窗口不再有「插件管理」项，这是宿主改动。

### dsh-subscription-qoder 0.6.10

- 兼容 DSH 0.3.0：原范围 `^0.2.3-alpha.3` 不含 0.3.0 预发布版，改为 `>=0.2.3-alpha.3 <0.3.1-0`，代码未改。0.3.0-rc.1 隔离 Web profile 实测中国区 DeepSeek-Flash 对话、设置页正常。

## 2026-12-12

### dsh-session-fee 1.0.4

- 内置价格表新增 GPT-6.3 Astra、Qwen4-35B-A3B、Kimi K3.1 Pro Highspeed 和 SubQ Savant 1.4，详见[计价依据](dsh-session-fee/PRICES.md)。
- GPT-6.3 Astra 在 OpenAI 组中默认排在 6.2 Astra 前。单次输入含缓存读写，超过 272,000 token 时整次调用按长上下文价格估算。

## 2026-12-11

### dsh-pi-mode 1.0.4

- **匿名使用统计改报 `dsh-pi-usage.jingxueshi.org`**：原域名 `you-xia.cc` 2027-01-13 到期不续。接收端已同时挂两个域名，旧版插件到期前照常上报；只改上报地址，统计内容与开关不变。

### dsh-session-history 0.6.3

- **修复 Pi 看不到技能、每次开会话都整读全部日志**：开启 Git 快照时生成的 `.gitignore`（`/*`，只放出 `logs/`）把 `SKILL.md` 也屏蔽了。Pi 扫描技能会套用 `.gitignore`，于是认不出这是技能目录，转而把 `logs/` 下每份日志当候选技能整份读一遍：启动与每次 /new、/resume、/fork、/reload 都要读完全部日志（实测 742 份、29 MB，约 0.3–0.5 秒，界面冻住），且 Pi 里一直没有 session-history 技能。忽略规则改写进 `.git/info/exclude`（只有 Git 和 rg 读它），旧版生成、未经改动的 `.gitignore` 在下次启动或整理时自动迁移；自己改过的 `.gitignore` 不动。快照内容与提交方式不变。Claude Code、Codex、Antigravity、DSH 扫描技能不看 `.gitignore`，此前不受影响。
- 在 `test/engine.test.js` 补迁移回归：CRLF 换行也能识别、迁移后 Git 仍忽略索引与生成文件而日志照常进快照、重复运行不重复追加、用户自写的 `.gitignore` 保留。Windows／Linux 未实测。

## 2026-12-10

### dsh-session-history 0.6.2

- **修复 `sql --schema` 静态示例误导查询的问题**：改为按当前配置的 `userLabel` 动态生成 `chunks.role` 示例与用户发言筛选表达式（默认仍为「用户」，自定义称呼时同时兼容旧日志「用户」），并明确标出 Codex／Pi 日志的 `role` 不带 emoji 前缀、应以 `instr(role, …)>0` 过滤，避免照抄默认值查空。
- **补充 `events.kind` 归类说明**：在表结构说明中标明多数 agent 的工具失败记在「工具返回」里、极少单列「报错」，查询报错需兼搜 `body`。
- 在 `test/archive.test.js` 补全默认称呼、自定义称呼（含单引号转义）及 `instr(role, …)>0` 跨格式查询的回归测试；数据格式与既有索引不变。

### dsh-pi-mode 1.0.3

- **系统提示词身份句补齐当前模型占位**：Pi 模式与 Pi-IM 共用提示词首句改为「你是由 DeepSeek Harness 驱动的 AI 助手（当前模型：{{model_name}}）。」，随会话当前选中的模型自动切换并在切模时同步更新。
- **跨模型商公开名称解析（`model.js`）**：优先实时调用当前提供商的 `llm.resolveModelInfo`，自动剥离订阅独立账号前缀（`~account:...` 与展示名里的「账号标签 · 」头）、OpenRouter 厂商头、Bedrock 区域后缀及 `(latest)`／`(New)`／`(Qoder)` 等路由噪点；当返回仍为无版本号别名（如 Qoder `dfmodel` 返回的 `DeepSeek-Flash`）或裸 ID 时，按需回查活体 DeepSeek 适配器、宿主自带 `dsh-llm-deepseek`／`pi-ai` 目录及品牌规则格式化，兼顾五花八门的模型商 ID 与后续新模型更新。
- 新增 `test/model.test.js` 单元测试与 `test/runtime.test.js` 真实 `AgentLoop` 集成验证（含 `dfmodel`、独立账号前缀、切模及宿主目录解析）；仅影响 `pi` 与 `pi-im` 预设，不改动 DSH 自带模式，最低 DSH 版本仍为 `0.2.2-rc.2`。Windows／Linux 未实测。

## 2026-12-08

### 合集：改由 GitHub Actions 发布

- 新增「发布」工作流：推 `<插件名>@<版本>` 标签即经 npm Trusted Publishing 发布（不用令牌，npm 页面附来源证明），随后通知 npmmirror 同步、重新生成并提交 `index.json`、刷新 jsDelivr。`scripts/publish-npm.sh` 只留作新插件的首个版本。
- 各插件绑定本仓库的 Trusted Publishing，并各发一版经工作流发布以启用绑定（新绑定须在 2 天内发布一次）；功能无改动的版本只写这一点。`dsh-settings-customizer` 1.0.1 此前已合入但未发布，这次一并由工作流发出。

### dsh-pi-mode 1.0.2

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-session-history 0.6.1

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-session-fee 1.0.3

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-default-reasoning 0.1.3

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-session-labels 0.1.6

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-speed-pair 0.1.1

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。
- 附带此前已合入的说明更新：安装优先填 npm 包名，补「检查更新」。

### dsh-zh-slash 0.1.2

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。
- 附带此前已合入的说明更新：安装优先填 npm 包名，补「检查更新」。

### dsh-quick-chat 0.1.7

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-agents-cli 0.1.9

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。

### dsh-subscription-qoder 0.6.9

- 改由 GitHub Actions 经 Trusted Publishing 发布，npm 页面附来源证明；功能无改动。
- 附带此前已合入的说明更新：`UPSTREAM.md` 删除已失效的 fork 链接。

## 2026-12-06

### dsh-settings-customizer 1.0.1

- 修复左侧栏已换图标后，「原图标」预览误显示自定义图标的问题；原插件注册的图标单独保留，连续更换、清除覆盖和卸载均正确还原。

### dsh-settings-customizer 1.0.0

- 正式更名为「界面定制」，npm 包名继续沿用 `dsh-settings-customizer`，旧版用户可通过原生更新入口原地升级，旧设置菜单规则保留。
- 新增左侧栏入口的排序、图标、显隐和持久固定；有原生开关的插件双向同步，其他插件仅隐藏界面入口。
- 新增会话标签的排序、改名、显隐和持久固定，保留真实视图 ID、系统固定项与窄窗口折叠行为。
- 三个板块统一为拖拽排序并保留键盘微调，移除上下按钮；侧栏图标选择器补齐原图标预览与 Agent 自定义入口，提示词准确写入新配置行。
- 界面文案、异步操作反馈与组件名称统一完善；要求 DSH `^0.2.3-alpha.3`，macOS 已实测，其他桌面平台未实测。

### dsh-settings-customizer 1.0.0-beta.3（本地体验）

- 所有侧栏入口与会话标签都支持「启用入口」和「固定」。无原生开关的插件走显示层遮蔽（`enabled: false`），保留后台运行；有原生开关的仍读写原插件配置。会话标签的固定状态也持久化，原生「更多」操作会写回 profile。

### dsh-settings-customizer 1.0.0-beta.2（本地体验）

- 编队、上下文和洞察入口交由 `dsh-context` 自己的动作管理，不再旁路写入；区分已开启的偏好与实际注册的入口。设置菜单也不再接管共享槽位的注册方法。
- 开关即时反馈，只锁定正在提交的开关；去掉成功提示引起的布局变化。子组件改用独立名称「侧栏与会话偏好」，不改两行配置及用户数据。

## 2026-12-05

### dsh-settings-customizer 1.0.0-beta.1（本地体验）

- 「设置菜单」改名为「界面定制」；左侧栏和会话标签配置使用 `interface-customizer`。保留 npm 包名与旧设置行，兼容 0.5.x 的更新入口和个人规则。
- 左侧栏入口自动发现，支持排序、更换图标和持久固定；上下文洞察入口与其原插件共用开关。会话标签可排序、改名，保留真实视图 ID 和切换行为。
- 最低 DSH 版本提高到 0.2.3-alpha.3，依赖该版原生「更多」和会话表头；无新增运行依赖。尚未发布到 npm 或 GitHub。

### dsh-pi-mode 1.0.1

- 改写系统提示词「关于 DSH」首条（两个模式共用）：原句只禁「遍历、解包、通读源码」和「从实现根拼路径」，没有覆盖凭包名猜某个文件存在，模型据此去读桌面版私有包 `dsh-desktop-host` 的 `README.md`（该包只发布 `lib/`，没有这个文件）而报 not found。
- 新增「桌面版路径在 app.asar 内」一段：可用 `read` 直接读，但不要凭包名假定某个文件存在；列目录或搜索用 `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE"`。其余信息点保留，语序调整，篇幅由 323 字增至 367 字。
- 仅改提示词，不涉及工具、预设结构与最低 DSH 版本（仍为 0.2.2-rc.2）；新会话生效。单元测试与合集检查通过；Windows／Linux 未实测。

### dsh-subscription-qoder 0.6.8

- 修复「设置 → Qoder」菜单入口偶发消失：客户端改为在 `apply` 里同步注册全部栏目，再在后台向宿主确认设置命名空间；宿主暂时不回答时，入口、导航图标、模型标签、队列状态和上下文容量按钮都保留，设置卡片提示模型设置不可用。
- 命名空间仍以宿主为准：只有宿主不提供补丁声明的 `provider-qoder` 时才向宿主询问并改绑，询问失败不影响已注册界面。
- 起因是客户端激活或宿主重载的瞬间宿主路由可能尚未注册，旧实现把 404／401／403 当作永久失败，三次尝试后整个客户端条目失败且不再重试，要等任何插件变更触发宿主图同步才恢复。
- 新增同步注册、宿主不可用时保留入口、改绑与卸载取消的单元测试，全套 798 项离线测试通过。macOS 上用 DSH 0.2.3-alpha.3 的隔离 Web profile 实测：正常加载不再发起命名空间请求；拦截宿主路由后重载，0.6.7 的入口消失，0.6.8 的入口保留并提示读取失败。Windows／Linux 未实测。

## 2026-12-04

### dsh-settings-customizer 0.5.0

- 编辑器内点击名称可改名或恢复原名，不改设置页标题。继续使用现有 profile 规则，不迁移已有配置。
- 保存只写编辑过的字段：不同字段的并发修改可合并；同字段冲突时并排显示当前值和草稿，用户选择后才保存。恢复默认顺序不会清除另一端后来新增的排序规则。
- 36 项单元测试及合集检查通过；在 macOS 上用 DSH 0.2.3-alpha.3 的隔离 Web profile 实测双窗口编辑及亮暗主题，Windows／Linux 界面未实测。

### dsh-settings-customizer 0.4.3

- 插件显示名为「设置菜单」（Settings Menu）。详情页支持拖拽、上下移动和恢复默认顺序，自动识别后来注册的菜单和原图标。
- 提供 54 个预设图标，随面板宽度调整列数。「＋ 自定义图标」会在对话输入框预填包含菜单 ID、图标格式及当前 profile 写入目标的请求。
- 沿用原有 YAML 规则。已在 macOS 的 DSH 0.2.3-alpha.3 实测，Windows 和 Linux 未实测。

### dsh-subscription-qoder 0.6.7

- 将地区选择、网页登录和 PAT 管理从「设置 → 模型」移到「设置 → Qoder」顶部，与订阅额度和插件设置放在同一页。沿用已有登录和地区配置。
- 合并账号与订阅卡片，集中显示地区选择、身份与凭据管理、套餐和额度。
- 「设置 → Qoder → 功能设置」新增「在输入框显示上下文容量」开关。开关即时生效，沿用当前上下文容量。

### dsh-session-history 0.6.0

- **原始记录归档**：整理时把各 agent 的会话文件原样存进 `~/.session-history/archive/<Agent>/`（zstd 压缩、只增不改，含子代理记录与存出去的大段工具输出；OpenCode、ZCode 按会话导出）。各家删掉、压缩或搬走会话后仍在；来源里没了的会话从归档还原后照常整理。可在设置里关闭。
- **工具记录检索**：从归档抽工具调用、工具返回、思考、报错的摘要进索引，search 默认与对话一起查（对话为主，工具记录补位，行首 ⚙），`--in tools|talk` 限定；`get t…` 从归档读全文并附前后几步与所属对话；raw 改读归档。
- **sql**：对索引只读执行 SQL（`sql --schema` 看表结构）。记忆提示附出处会话，之后另有同题会话时提醒以新的为准。SKILL.md 检索预算改为先少后多。
- 本机实测：3110 个会话文件归档 884 MB，首次整理约 30 秒，此后增量约 1 秒；索引因工具记录增加约 260 MB。新增 12 项测试。

### dsh-session-fee 1.0.2

- 收录 MiniMax-M4 原厂人民币刊例价，覆盖 Qoder 中国区 `mmodel_latest` 和 WorkBuddy 等提供商的 `minimax-m4`。每百万 token 输入 ¥5、输出 ¥20、缓存读取 ¥0.30；不另计缓存写入费，不使用订阅积分倍率。

## 2026-12-03

### dsh-pi-mode 1.0.0

- **架构精简：合并 Pi 与 Pi+，Code Mode 成为新的核心**：移除旧的纯 Pi 基线与独立的「Pi+模式」（`pi-plus`），将 Code Mode（工具、暴露控制与提示词规则）并入公共核心 `*pi-core`，直接取代成为新版「Pi 模式」（ID 仍为 `pi`，`order: 5`）。从 0.6.x 升级且此前使用 `pi-plus` 的用户，更新并重启后新建会话选择「Pi 模式」即可。
- **Pi-IM 自动继承新核心**：保留「Pi-IM」（`pi-im`，`order` 顺移为 `6`），通过复用 `*pi-core` 自动获得 Code Mode；与桌面版 Pi 的差异继续只留在渠道层（无 `present` 与 GUI 规则、交付走 `dsh_im_return_file` 且保持仅直调）。补齐按预设作用域区分渠道元数据，确保 `Pi-IM` 在 Code Mode 下严格遵循 `imDeny`（而非桌面 `deny`）并按 `pi-im` 上报使用统计，与桌面端互不串线。
- **插件页新增 Code Mode 开关与 `mode: off`**：在「插件 → DSH-Pi」设置卡片首位新增 **Code Mode** 开关（默认开启，同时作用于 Pi 模式与 Pi-IM，独立乐观更新且保留配置中已有的 `deferredMcp` 与 `models`；若在个人配置中设为 `only` 则显示「仅脚本」标记）。关闭后不再向模型声明 `codemode`、去掉直调工具上的 `Codemode result` 提示及规则，并恢复被 `deferredMcp` 收纳的工具为直调，对后续请求生效，无需重启。
- **统计接收端同步兼容**：匿名统计客户端与 Worker 放开对 `pi`、`pi-im` 上报 `codeMode: true` 的支持，同时保留对 0.6.x 及更早客户端 `pi-plus` 上报的兼容。最低 DSH 版本仍为 `>=0.2.2-rc.2`。
- 在 macOS 上通过全套离线单测、DSH 0.2.3-alpha.3 真实管线集成测试（含 Pi 与 Pi-IM 并发隔离、Code Mode 实时开关及 `imDeny` 验证）及隔离 profile 完整预设加载核验；未做 Windows／Linux 与实际界面渲染实测。

### dsh-session-history 0.5.1

- **修复插件页点击「收录」勾选时「建软链」等无关按钮跟着瞬间闪烁／抖动的问题**：原面板所有操作共用单个全局 `pending` 态并绑定 `disabled: !!pending`，点击「收录」会使全页按钮在请求往返的几十毫秒内同时置灰再恢复；同时 `<Settings>` 以全量 `JSON.stringify(data.config)` 作为 React `key`，切换 `agents` 收录状态会连带卸载重建整个设置区域并清掉未保存草稿。
- 改为按操作项独立维护 `busy` 态，并对「收录」开关做乐观更新与串行队列落盘（不禁用任何按钮、连续勾选多家不丢点击、失败自动回滚，定时轮询增加 `epoch` 防陈旧快照覆盖）；移除 `<Settings>` 的全量配置 `key`。新增客户端交互状态机回归测试（`test/plugin.test.js`），全套检查在 macOS 通过；未做 Windows／Linux 与 GUI 实测。

### dsh-session-history 0.5.0

- **新增 4 个默认内置 agent**：Kimi Code（`~/.kimi-code/sessions`，兼收 Kimi 桌面端 Work 与旧版 `~/.kimi/sessions`；技能目录 `~/.kimi-code/skills`、`~/.agents/skills`）、MiniMax Code（`~/.minimax/v2/sessions` 与 `runtime-state.sqlite`；技能目录 `~/.minimax/skills`、`~/.agents/skills`、`~/.claude/skills`、`~/.codex/skills`）、ZCode（`~/.zcode/cli/db/db.sqlite` 只读 SQLite，过滤系统合成提醒与子代理；技能目录 `~/.zcode/skills`、`~/.agents/skills`）、Qoder（同时覆盖国际版 `~/.qoder` 与国内版 `~/.qoder-cn` 及其各自 `skills` 目录）。`raw` 原始记录回查同步支持 Kimi Code、MiniMax Code、Qoder；`SKILL.md` 注明 OpenCode、ZCode 等数据库来源暂不支持 `raw`。
- **WorkBuddy 路径与格式核实并移除实验性标记**：确认并同时支持国内版 `~/.workbuddy`（`WORKBUDDY_CONFIG_DIR`／兼容 `WORKBUDDY_HOME`）与国际版 `~/.workbuddy-ai`（`WORKBUDDY_INTERNATIONAL_CONFIG_DIR`），修复用户块混写 `<system-reminder>` 与 `<user_query>` 时误滤用户原话的问题，补全 `@scene:` 过滤、`.meta.json` 的 `cwd` 回退及 `function_call_output` 原始记录提取。
- **重排默认 agent 顺序并同步 README 与面板文案**：统一为 Claude Code、Codex、Antigravity、OpenCode、Pi、DSH、Kimi Code、MiniMax Code、ZCode、Qoder、WorkBuddy、LobsterAI；移除界面与文档中的实验性标签，不再在文档中突出特定桌面客户端；自动查找移除已内置的 Qoder 预设并补充新增家族的多开变体扫描。
- 新增 `test/sources.test.js`（3 项），Qoder 另在本机真实 `~/.qoder-cn` 会话完成只读验证，全套测试与打包检查在 macOS 通过；未做 Windows／Linux 与 GUI 实测。

### dsh-default-reasoning 0.1.2

- 首次公开发布。在「设置 → 模型」底部用等宽的五档分段按钮选默认值，也可选「跟随模型」。卡片内固定纵向布局，控件下面对齐说明五档与三档映射，不新增设置侧栏。
- 按模型声明的真实档位映射，三档模型的第 4 档取中档。会话显式选择优先，无档位模型保持原样。不改写提供商配置，不额外调用模型。
- 支持 DSH `>=0.2.3-alpha.3 <0.2.4-0`，复用宿主的 `@deepseek-ai/schemastery` 配置 schema。macOS 上用该版 DSH 运行时离线验证了映射、实际请求与手动优先级；未做 Windows／Linux GUI 实测。

### dsh-pi-mode 0.6.3

- **防止拼错 DSH 文档路径**：「关于 DSH」首条规则末尾补一句：实现根不一定是 CLI 包根，查安装版文档先确认 `$DSH_INSTALL_DIR/package.json` 的包名为 `@deepseek-ai/dsh`，`docs/` 在该目录下；dsh-doc 的参考文件直接用技能报告的 Base directory，不从 `$DSH_INSTALL_DIR` 或实现根自行拼接。起因是 2026-12-01 与 12-02 两次会话分别把桌面版实现根 `app.asar/dsh/`（实为 `@deepseek-ai/dsh-desktop-runtime`）和 `$DSH_INSTALL_DIR/node_modules/@deepseek-ai/dsh-agent-preset` 当成文档路径而报 not found；两种拼法都不存在，`dsh-agent-preset` 与 CLI 包同级。三个模式共用这一条，最低 DSH 版本与行为不变。
- 本版只改提示词文字，单元测试在 macOS 通过；未做 GUI 与 Windows／Linux 实测。

## 2026-12-02

### dsh-pi-mode 0.6.2

- **划清原生文件编辑与 Code Mode 边界**：Pi+ 提示词与 `codemode` 说明明确单次操作及手写代码／正文修改直接调用原生工具，不在脚本里拼大段内容改文件，减少嵌套字符串转义负担；`write`、`edit`、`apply_patch` 的直调说明不再追加 `Codemode result` 后缀，防整文件返回提示保留在脚本目录（`describeTool`／`ALL_TOOLS`）内。
- **尊重不同模型的编辑习惯**：共用文件规则将「多处或跨文件修改优先用 `apply_patch`」放柔为「局部修改用 `edit`，多处或跨文件修改也可用 `apply_patch`」，并补全 `apply_patch` 修改前核对原文的提醒，不再逆着模型偏好强推单一格式。
- **`deferredMcp` 支持通配符 `['*']`**：Pi+ 可一键将全部 MCP 服务器工具收纳进 Code Mode 脚本目录，同时始终保留本地读写与命令工具直调及 MCP 按需加载器；启用 `deferredMcp` 时，提示词自动追加脚本目录查找提示。最低 DSH 版本与默认行为不变。
- 新增 3 项单元测试并扩展真实管线测试，在 macOS 的 DSH 0.2.3-alpha.3 运行时验证通过；本版未做 GUI 与 Windows／Linux 实测。

### dsh-session-history 0.4.0

- **装在哪个宿主里就直接给哪个宿主用**：插件启动时把技能登记进宿主的技能注册表（`ctx.skills`），DSH 与内嵌 DSH 引擎的新版 LobsterAI 装好即可用，不必建软链，面板显示「已接入：本插件直接提供」。此前装在新版 LobsterAI 里时，插件只会在 DSH 的技能目录建软链，而 LobsterAI 的引擎不读那里，模型看不到技能。宿主自己的技能目录里已有同名项时让给它，不重复提供。
- **新版 LobsterAI 的会话归入 LobsterAI**：新版把会话存成 DSH 格式（应用数据下的 `LobsterAI/dsh-profile/sessions`），现与旧版 OpenClaw 会话一起收进 LobsterAI 日志；LobsterAI 压缩或迁移旧会话时补进来的续接摘要不收。此前在 LobsterAI 里运行时，DSH 来源跟着它改过的 `DSH_HOME` 把这些会话记成了 DSH，从别的 agent 调用时又看不到；现在 DSH 来源认出 LobsterAI 的目录后照旧读 `~/.dsh`。升级后第一次整理会去掉 DSH 日志里误记的同一段，内容从原始会话重新整理进 LobsterAI 日志。
- 旧日志 8 位会话 ID 按前缀认作同一会话的规则只用于 Codex（OpenCode 的旧写法同理），免得 LobsterAI 迁移后同一 UUID 的新会话顶掉旧段。
- `raw` 对 LobsterAI 按文件格式读原始记录。新增 1 个测试文件（6 项）；插件直接提供技能在 macOS 隔离 profile 实测 DSH 0.2.3-alpha.3 与 LobsterAI 2026.11.30 自带的 DSH 0.2.2-rc.5，LobsterAI 界面未实测。

### dsh-session-fee 1.0.1

- 恢复插件详情页的 README 正文，移除代替说明的线条示意图。价格编辑器仍位于正文下方，计费与个人设置不变。

### dsh-session-fee 1.0.0

- 插件详情支持模型价格的查阅、编辑、新增、删除及厂商／模型排序。默认 Google 后紧接 xAI；个人排序不受影响。四项单价直接编辑，分时与长上下文价格按需展开。
- 个人设置保存在 profile，不随 npm 升级覆盖，不改变价格的匹配优先级。最低 DSH 版本提高至 0.2.3-alpha.3。

### dsh-session-fee 0.4.14

- 新增 GLM-5.4、GLM-5.3-FlashX、Step-5 正式版及 DeepSeek 两个版本号路由；修正 Step-5-Preview 及 Qoder `jmodel` 的缓存调价边界。
- Qoder 代号只做模型识别；自动兜底只取模型原厂 API 目录，不用订阅或第三方托管报价。

## 2026-11-29

### dsh-subscription-qoder 0.6.6

- 从 mo-n/dsh-provider-qoder v0.6.5 fork，作为独立 npm 包加入合集；插件页显示「Qoder」。保留上游许可、模型路由、配置行和登录凭据标识。
- 适配 DSH 0.2.3-alpha.3 的图片接口，修复带图会话从其他模型切换到 Qoder 后，即使只发送「继续」也会产生的 `ATTACHMENT` 错误；最低 DSH 版本相应调整。

### dsh-pi-mode 0.6.1

- 修复 0.6.0 的 Pi+ `codemode` 工具说明：恢复 `await tools.<name>()` 调用写法，`searchTools`、`describeTool` 等宿主函数标明需 `await`，并写明 `ALL_TOOLS` 是 `{name, description}` 列表。0.6.0 的说明把工具写成裸函数 `read()`，模型照写会报 `read is not defined`。
- 脚本裸用工具名报 `ReferenceError` 时，错误信息提示改用 `await tools.<name>()`。Pi、Pi-IM 不变。
- 重写插件 README：按「安装 → 共用规则 → Pi+ → Pi-IM → 设置 → 定制」组织，只说明当前功能；移除按版本罗列的验证记录，历次改动统一见本更新日志。

### dsh-pi-mode 0.6.0

- Pi+ 的提示词优先建议批量读取、搜索或抓取并筛选回传。工具目录增加命名空间搜索和 TypeScript 声明；MCP 按声明返回结构化结果或文本，其他 DSH 工具保留原返回类型。
- 分开记录脚本状态、子调用状态、耗时与 shell 非零退出；超长输出可由宿主保留全文。可并发工具一结束正文即释放并发槽，审批、独占屏障和结果提交仍按序；Worker 忙时等待可用槽位。
- Pi+ 可选 `codemode.mode: only`、MCP 命名空间延迟声明和 `models.*` 分类／生图。默认保持工具直调、不启用额外模型调用；后者复用支持对应 API 的宿主 Pi AI。最低 DSH 版本不变。

### dsh-pi-mode 0.5.8

- Pi、Pi+ 和 Pi-IM 共用 DSH 原生 `apply_patch`，最低宿主版本仍为 DSH 0.2.2-rc.2。Pi+ 在 Pi 模式基础上增加 `codemode`，用法随工具说明提供。
- 精简共用文件规则，明确 `edit`、`write`、`apply_patch` 的分工。修改前先核对原文，补丁预检与执行中失败按各自语义处理。

### dsh-pi-mode 0.5.7

- 适配 DSH 0.2.3-alpha.3 的工具注册表。Pi+ 的 Code Mode 从当前模型步骤读取获准调用的工具，子调用仍通过宿主管线检查权限和审批。旧版 DSH 继续使用原有的工具接口。
- 三个 Pi 预设会随宿主使用新版 `document_*` 或旧版 `office_*` 工具。加载 Office 技能后按需启用。支持 DSH 0.2.2-rc.2 及以上。

## 2026-11-25

### dsh-pi-mode 0.5.6

- **移除插件页「长任务静默提醒」开关**：静默提醒保持默认开启，减少冗余开关（仍可在 profile 的 `pi-mode-settings` 里用 `progressReminder: false` 关闭）。
- **重做插件页开关样式与交互**：改用对齐 DSH 原生风格的自绘滑块开关与乐观更新，修复此前共用 `busy` 态且用原生复选框导致切换时闪烁、牵连抖动及快速连点丢点击的问题。
- **明确匿名统计说明与首次悬浮提示归属**：标题改为「帮助改进 Pi 模式插件」，说明写明仅在使用 Pi / Pi+ / Pi-IM 时上报且不收集对话、代码、脚本内容、文件路径或账号等隐私信息，并标出「插件 → DSH-Pi」关闭入口。
- **确保首次悬浮提示只出现一次**：提示在页面可见展示后即在后台落盘已看标记（同时保留当前卡片供操作，30 秒后自动收起），修改统计开关也同步写入已看标记，避免未满 30 秒关闭、刷新或切换开关后重复弹出。
- **加固设置接口**：串行化配置写入并跳过重复已看确认，避免并发 PATCH 触发 409；兼容 DSH 0.2.2（`admit` / `requestRejection`）与 0.2.3（`peer`）认证，放宽 `Content-Type` 字符集参数检查。新增设置接口与客户端状态机回归测试。

### dsh-session-history 0.3.2

- 修复：配置里登记了自定义 agent 后，`session-history status` 报 `TypeError: Cannot read properties of undefined (reading 'id')` 退出。查找 agent 时漏传了配置，只找内置的；检索、整理不受影响。新增 1 项回归测试。

### dsh-pi-mode 0.5.5

- 插件详情新增「长任务静默提醒」开关，沿用 profile 原有设置，保存即生效。
- 新增「帮助改进插件」，默认开启，首次提示可关闭。按日汇总实际用过的模式及 Code Mode，配合插件版本和每周轮换的随机码统计活跃安装。

## 2026-11-24

### dsh-pi-mode 0.5.4

- Pi+ 的 Code Mode 可以跨脚本保存小份中间结果。成功的脚本把结果写入 DSH 会话日志，重新打开同一会话可继续用。用法随工具说明提供，无需设置。

### dsh-pi-mode 0.5.3

- **文件链接只用绝对路径**：跟进 DSH 0.2.3 官方模式。会话工作目录现在可以切换，相对路径的链接在切换后、或换个会话／在 IM 里看时会指错。Pi、Pi+ 的文件链接与图片写法改为绝对路径；Pi-IM 本无链接规矩，不变。
- **不列官方推荐技能**：DSH 0.2.3 起「个性化推荐」默认开启，会往所有预设的技能清单加 `official-plugins`（查官方插件目录）和 `personalized-pages`（在回答末尾提议生成页面插件，接受后派子代理编写，耗 token）。这两项是技能而非工具，个人工具屏蔽名单管不到；三个模式在自己的技能行用 `excludedSkills` 排除，做法同官方 cordis 模式，官方四个模式不受影响。旧版 DSH 不认这项配置，会忽略。
- 在 0.2.3-alpha.2 隔离 Web profile 抓真实请求核对：新规矩已发给模型，Pi 技能清单不含这两项，标准模式照旧含。新增 1 项测试。

## 2026-11-23

DSH 0.2.3-alpha 适配。以下各版在 DSH 0.2.2-rc.5 与 0.2.3-alpha.2 的隔离 Web profile 实测通过，旧版宿主行为不变。

### dsh-session-history 0.3.1、dsh-session-labels 0.1.5、dsh-quick-chat 0.1.6、dsh-agents-cli 0.1.8

- **宿主认证适配 DSH 0.2.3**：0.2.3 起宿主 WebServer 先按路由准入（默认 `required`），再把准入的 Peer 作为 handler 的第三个参数交来；`connection.requestRejection` 已移除，插件自己调 `connection.admit` 还须另外注入 `connection.authentication`，否则抛错。旧版各插件的 HTTP 路由因此在 0.2.3 全部报错（会话标签、会话检索、快捷对话、终端都用不了）。现在有 Peer 时只认 owner，没有 Peer 的旧宿主照旧自己检查。实测两版宿主下带登录 Cookie 回 200，不带回 401／403。
- dsh-quick-chat、dsh-agents-cli 各新增 1 项测试。

### dsh-pi-mode 0.5.2

- DSH 0.2.3 移除了全局 `working_directory` 工具（工作树改用 `enter_worktree`／`exit_worktree`）。bash 规矩只在该工具仍注册时提「或切 working_directory」，0.2.3 起不再提及不存在的工具；0.2.2 及更早的提示词不变。

## 2026-11-19

### dsh-agents-cli 0.1.7

- **HTTP 路由接入 DSH 宿主认证**：每个路由先过 `ctx.connection.requestRejection`（Host／Origin 校验加 DSH 登录 Cookie，与宿主 `/api` 同一套），不通过回 401／403，宿主缺少认证服务时回 503。此前只认自定义请求头 `x-dsh-agents-cli`，挡得住普通跨站表单，挡不住 DNS 重绑定：恶意域名解析到 127.0.0.1 后与本机同源，可以带上这个头读写终端、往里输入命令。请求头保留作额外校验。依赖的 Host 服务增加 `connection`；只提供 `admit` 的宿主按 `admit` 判定。
- 新增 5 项测试。隔离 DSH 0.2.2-rc.3 web profile 实测：无登录 Cookie 回 401，伪造 Host 或跨站 Origin 回 403，登录后同源请求正常；同条件下 0.1.6 全部放行。本版未做 GUI 实测。

### dsh-quick-chat 0.1.5

- **HTTP 路由接入 DSH 宿主认证**：同 dsh-agents-cli 0.1.7。此前只认 `x-dsh-quick-chat` 请求头，DNS 重绑定页面可以读写或删除保存的 chat.deepseek.com 登录快照。上游请求头保留作额外校验；NOTICE 补记此项改动。
- 新增 3 项测试。隔离 profile 实测结果同上；本版未做 GUI 实测。

### dsh-session-fee 0.4.13

- 新增 Gemini 4 Neon 的 Vertex AI Global 标准价。每百万 token 输入 $3、缓存读取 $0.15、输出（含推理）$15。缓存写入自北京时间 2027-01-12 起按 $3.75 计，测试覆盖费率切换。

## 2026-11-18

### dsh-session-fee 0.4.12

- 新增 GPT-6.2 Astra、GPT-6.2 Sol 和 Claude Fable 5.2 的标准 API 价格。两个 GPT 型号均支持输入超过 272K 时的长上下文阶梯。

### dsh-pi-mode 0.5.1

- Pi+ 的 `codemode` 工具说明补充：沙箱内没有 Node、文件系统、网络和定时器；bash（Windows 为 pwsh）须带 `description`，前台运行返回 `{exitCode, stdout:{text,truncated}, stderr:{text,truncated}}`；write、edit、apply_patch 的结果含整份文件，不宜原样返回。以免模型把 bash 结果当字符串处理或漏传 `description`，白白多一轮重试。说明增加约 270 字符；Pi、Pi-IM 与 Pi+ 的系统提示词不变。

### dsh-pi-mode 0.5.0

- 插件页显示名为 **DSH-Pi**。Pi+ 新增 `codemode`，支持批量读取、按结果继续调用工具和筛选证据。Pi 和 Pi-IM 沿用原有工具与提示词。
- 新增 Pi 官方 QuickJS 运行时依赖 `@earendil-works/pi-codemode@1.5.2`，脚本通过 DSH 管线调用已获准的工具，保留审批、取消、子调用记录和图片附件。

### dsh-session-history 0.3.0

- **会话归属**：日志里缩进超过 3 格的 `~~~` 或 ` ``` ` 行（典型是 Python 报错回溯里标出错位置的 `~~~~^^`）不再当作代码块开头。此前同一天后面的会话会被并进前一场，标题也补不上。回复停在代码块中间（被打断、截断）时，写日志会补一行收尾。写日志、分段与建索引共用同一条规则；收尾仍按旧版认（同种符号、不短于开头），以免嵌在 ` ```md ` 里的代码块让旧日志反而出错。索引结构版本升为 2，升级后第一次整理会按新规则重建。
- **Codex 会话 ID 存全**：此前只存前 8 位，而 Codex 的 ID 是 UUIDv7，前 8 位只是时间，约一分钟内开的两场会被并成一场。改为存完整 ID，界面显示前 13 位。旧日志里的 8 位 ID 认作同一会话，不会重复保留。
- **OpenCode 标题行改为「# ses_ID · 标题」**：此前写成「# 标题（ses_ 加 4 位）」，标题一改就成了另一场、旧段被重复保留，同题的会话也会并到一起。旧写法照常检索，整理时认作同一会话；「New session - 时间」占位标题不再当标题。
- **短 ID 指得回原会话**：微信等 IM 会话（`weixin-…-im-wechat-<UUID>`）此前都显示成 `weixin-o`，现在显示末尾的 UUID 并能按它找回。同一 agent 里短 ID 撞了（如旧版 OpenCode 只存了 4 位）就显示完整 ID。`search --session` 对上多场时与 `outline`、`raw` 一样列出来请对方挑，不再把几场的命中混在一个表头下。
- **只记得标题也能搜到**：题目里有、正文里没有的词也算候选，结果里标「仅题目命中」，并提示用 `outline` 看。限定发言人或会话时不看题目。
- **生僻字与 emoji**：`get` 拼接相邻块时按字数去掉重叠。此前按 JS 字符串长度去重，重叠区里每个扩展区汉字或 emoji 都会多出一截（160 个「𠮷」读回成 240 个）。截断摘要时也不再切开这类字。
- **整理状态同一判定**：某一家整理出错、检索索引没更新上、技能文件或快照写不了，命令行 `refresh`（含 `--json`）以 1 退出，`status` 和插件页列出同一份问题。此前索引失败时插件页仍显示「正常」，`--json` 总以 0 退出。
- **查询更快**：索引已是最新时不开写事务，连着 `search → outline → get` 不必次次抢写锁，别的进程正在整理时也能照常查。
- 新增 8 项回归测试。本机 27 项通过，另 1 项仅 Windows 测试跳过；仓库完整检查通过。另用本机全部日志的副本试跑新引擎：找回此前被并进别场的 11 场会话，没有丢失或重复的会话，全量重建索引约 13 秒。本版未做 GUI 实测。

### dsh-session-history 0.2.6

- 技能的索引故障兜底命令改为搜索日志根目录中的所有 `*-log.md`，覆盖各 agent、旧日志与全部日期，不再限定首个来源的 2026 年 8 月；兼容路径空格和引号。保留按本机 agent 与设置自动生成技能的机制。
- 原文读取示例显式使用 `--budget 2000`，提示按剩余预算调整；「不要一上来加预算参数」改为「不要一上来调大预算」，保留 CLI 默认值。
- 技能描述的「最多查一次」改为「一般只回忆一轮」，避免被误读为整轮检索只允许调用一条命令。
- 首页核对各插件版本与固定标签地址，补全 Pi 模式最低版本、会话历史首次自动整理、CLI 面板首次启动行为与维护检查依赖安装说明。
- 本机 19 项测试通过，另 1 项仅 Windows 测试跳过；仓库完整检查、技能格式校验、隔离 DSH profile 安装与打包后技能生成通过。本版未做 GUI 实测。

### dsh-session-fee 0.4.11

- 补充 Qoder 当前模型目录中的 Qwen4-Max 内部路由 `dsh-provider-qoder/qmodel_latest`，与公开模型 ID `qwen4-max` 共用 0.4.10 新增的正式版价格；新增该路由的计价回归断言。


### dsh-session-fee 0.4.10

- 随包价格表新增 **Qwen4-Max** 正式版：中国内地普通实时调用每 100 万 Token 输入 10 元、显式／隐式缓存读取 0.5 元、输出（思维链与回答）30 元；思考与非思考同价，不按输入长度分档。
- 维护说明补充 5 分钟／1 小时显式缓存创建价与 Batch 价格口径；`qwen4-max-preview` 不自动沿用正式版价格。新增价格回归测试，不改变插件配置、计价代码或最低 DSH 版本。
- 62 项单元测试与仓库完整检查通过；仅价格表、测试与文档变化，未实测本版 GUI，本机版本由用户手动更新。


### dsh-session-history 0.2.5

- Codex 另收归档目录 `~/.codex/archived_sessions`（此前只读 `sessions`，归档的会话会漏掉）；闲置后被压成 `.zst` 的会话原本就读。
- 插件页与 `status` 的天数改为日志里实际有的天数（含原始会话已不在、照常保留的旧日志）；此前显示的是现存原始会话覆盖的天数，容易误以为日志少了。悬停可看其中多少天的原始会话已不在。
- 合集：首页版本表补正 dsh-pi-mode 为 0.4.4；仓库检查新增「首页版本表须与包版本一致」。


### dsh-session-history 0.2.4

- 命令行 `status` 与插件页同一口径：技能状态显示「已接入／待接入／冲突／不接入」；「另有旧日志」只列对应 agent 已不在的日志（此前漏算了已支持但未安装的 agent）。

## 2026-11-17

### dsh-session-history 0.2.3

- 说明补全用法：你要做的两件事（装好、点「建软链」）与新开对话；第一次使用会发生什么（自动全量整理、建软链前后的区别）；之后怎么运转（DSH 开着时每小时整理，没开时检索前补整理，后装的 agent 自动收录，卸载或清理了历史的 agent 日志照样保留）；注意事项（越早装越好、长期不开 DSH 也不检索时整理会暂停）；SKILL.md 哪些是通用的、哪些按电脑生成、什么时候更新。
- 打开插件页时也同步一次 SKILL.md（内容没变不写盘），新装的 agent 立即反映进去。


### dsh-session-history 0.2.2

- 技能接入分组去重：一个 agent 同时读几个技能目录时（如 Pi 既读 `~/.pi/agent/skills` 也读 `~/.agents/skills`），只归入覆盖 agent 最多的那一组，不再同时出现在两组；被完全覆盖的组不列出。各家不共用文件夹时仍按文件夹分开显示。
- 新增「各家不共用技能文件夹」的分组测试；17 项单元测试（含 1 项仅 Windows）与仓库完整检查通过。


### dsh-session-history 0.2.1

- 新增 OpenCode：从它的 SQLite 库只读整理，标题沿用自带会话标题；技能目录按官方文档（`~/.config/opencode/skills`、`~/.claude/skills`、`~/.agents/skills`）。原始记录在库里，暂不支持 `raw`。
- 「自动查找」：重新检测内置 agent，并在几处已知位置（Qoder CLI、CodeBuddy Code）和家目录第一层的同名变体配置目录（如 `~/.claude-work`）里找能收录的会话，一键添加；不深入扫描。
- 技能状态改称「已接入／待接入」；判定更严：从每个 agent 自己的技能目录出发顺着软链读到 `session-history/SKILL.md` 才算已接入。归组说明写明这几家读取的路径实际都指向哪个文件夹、建一条软链几家同时生效，避免统一管理技能文件夹的用户误以为检测出错。
- 去掉「未检测到」一行；「另有旧日志」只列对应 agent 已不在的日志。
- 16 项单元测试（含 1 项仅 Windows）与仓库完整检查通过。


### dsh-session-history 0.2.0

- 说明重写：开头讲清思路——现有 agent 记忆各记各的、只留摘要、换了就没了；本插件保留原话、按需检索、以一个技能共用，以及为什么不做 RAG。插件简介不再写死 agent 名单。
- 新图标：三个叠放的对话气泡，表示各家 agent 的对话汇到一处。
- 新增 LobsterAI（沿用作者自用版本跑过几个月的清洗规则）与 WorkBuddy（实验性：格式按其内核 CodeBuddy Code 的公开代码推断，未用真实会话验证）；Antigravity 补上桌面版技能目录 `~/.gemini/antigravity/skills`。
- 可手动添加其他 agent：选一种已支持的会话格式，填会话目录（按格式写明选哪一层与例子）、可选技能目录；「检查目录」会抽样解析，格式不对会直说。移除后日志保留并照常检索。
- 插件页重做：铺满宽度与说明对齐；数据目录改为卡片（最近整理、会话与日志数、状态）；「Agents」只列检测到的与手动添加的，每家显示会话来源、收录开关与技能状态（已生效／未生效／冲突／不接入）。技能接入单独成块：只在有 agent 检测到但技能未生效时出现，按真实目录归组、一组一个按钮并写明受益的 agent；已建软链可移除并提示影响；同名旧副本只提示冲突、不覆盖。
- 设置分组（整理／日志／检索／备份）并重写说明。面板打开期间自动刷新状态（整理进行中每 3 秒）。
- 命令行 `status`、`link`、`unlink` 同步新逻辑。14 项单元测试（含 1 项仅 Windows）与仓库完整检查通过；在作者数据目录的副本上用新版整理，既有日志零改动。


### dsh-agents-cli 0.1.6

- 修复 Windows 上默认 shell 为 cmd 时所有入口都显示「未检测到 CLI」（[#1](https://github.com/fujingzhai/youxia-dsh-plugins/issues/1)，感谢 @bluesky8318 的定位）：`execFile` 未开 `windowsVerbatimArguments`，Node 把脚本里的引号转义成 cmd 不认的 `\"`，`where "codex"` 永远匹配不到。现在 cmd 脚本原样传给 cmd；裸命令名用不加引号的 `where`，带路径的入口改用 `if exist "路径"`，并整条加括号（否则 cmd 会把 else 之后用 `&` 连上的下一条检测算进 else 分支而跳过）。
- 原单测替换了执行函数、并断言了错误写法，Windows CI 因此未能发现；改正断言，并新增只在 Windows 运行的测试，真实调用 cmd 检测 PATH 上的命令、绝对路径与不存在的命令。PowerShell 与 macOS／Linux 的检测不变。


### dsh-session-history 0.1.0

- 新插件：把本机 Claude Code、Codex、Antigravity、Pi、DSH 的会话确定性清洗成每天一份的 Markdown 日志，SQLite FTS5 trigram 离线检索（search／outline／get／raw／timeline），不调用模型、不联网。由作者自用的 Python 版 amem 改写为纯 JS（Node ≥ 22.15 内置 SQLite 与 zstd，唯一依赖 opencc-js）；在作者本机 2400 多个会话文件上与原版逐日对照，只有 Pi 源行号一处不同（原版把消息里的 U+2028 当换行，新版按真实行号），检索回归 36 题前 6 名顺序全部一致。
- 数据目录 `~/.session-history` 即技能文件夹（SKILL.md、入口、日志、索引、设置），与插件包分开：卸载、更新、重装不动数据；来源里已没有的旧会话段原样保留。
- 技能不拷副本：在各 agent 的技能目录放指向数据目录的软链，按真实路径识别共用目录，几家共用一个目录只建一条；同名独立副本视为冲突不覆盖。SKILL.md 按本机检测到的 agent 自动生成。
- 插件页面板：最近整理与「立即整理」、各 agent 的会话检测／整理开关／技能状态与一键接入、设置、SKILL.md 预览。DSH 运行时在子进程定时整理（只重读变过的会话文件，作者本机增量约 1.3 秒）；DSH 没开时，检索前距上次超过 30 分钟自动补整理。
- Windows：PowerShell／cmd 用纯 ASCII 的 `.cmd` 入口（路径换成环境变量，避开中文代码页），Git Bash 用 sh 入口；软链用目录联接，无需管理员。CI 在 Windows 实际调用两种入口；GUI 未在 Windows 实测。macOS 上在 DSH 0.2.2-rc.3 隔离 profile 实测宿主加载、管理接口与子进程整理；插件页 GUI 待实测。

## 2026-11-15

### dsh-session-fee 0.4.9

- 费用条与明细金额统一只保留 2 位小数（原普通金额最多 4 位、不足 0.01 时最多 6 位）；不足一分的金额四舍五入显示为 `0.00`。只改显示格式化，计价、Token、分段与子代理归并逻辑不变。
- 更新金额断言并新增不足一分金额的四舍五入测试；61 项单元测试、1 项当前宿主集成测试（宿主 Node，`DSH_FEE_RUNTIME_TEST=1`）与仓库完整检查通过。未实测本版 GUI，本机 0.4.8 由用户手动更新。

## 2026-11-13

### dsh-session-fee 0.4.8

- 补全 0.4.7 的独立账号入口显示：费用条与明细仅在展示时合并连续的同底层模型段，不再因账号包装把同一模型拆成加法；真正换模型／provider／币种仍按顺序分段。
- 明细显示可读的 `provider/model`，不再输出 `~account:` 内部账号编码；主会话与子代理使用相同规则，异常账号 ID 也不暴露原始编码。
- 不修改计价、Token、历史日志或投影账号分段，保留未定价提示、价格规则及子代理归并；补充截图场景、账号切换、总额不变、子代理、异常 ID、币种边界和浏览器／Host 解析一致性测试。

### dsh-session-fee 0.4.7

- 修复订阅插件独立账号模型入口（`~account:<编码账号>:<编码模型>`）显示 `--`：查价时识别底层模型，复用随包／自定义价格表及 pi-ai 目录兜底；不依赖账号别名，不修改请求路由。
- 显式原始账号路由价格优先，普通模型与独立入口沿用相同 Token、峰闲时与长上下文规则；保留各账号原始路由、分段和缓存状态，历史调用随视图按新逻辑重算。
- 补充编码／异常 ID、跨账号切换、价格优先级和目录兜底回归测试；无新增依赖，不改变最低 DSH 版本或本机配置。
- 54 项单元测试、仓库完整检查通过；macOS／DSH 0.2.2-rc.2 的独立内存投影服务验证旧版检查点恢复计价、原始路由不变。未改当前 profile，未实测本版 GUI 或 Windows／Linux 完整运行。

### dsh-session-fee 0.4.6

- 随包价格表新增 **Gemini 4 Hydrogen** 与 **Gemini 4 Carbon**，保留 Argon；三者均含全球端点的输入、缓存读取、缓存写入和输出价格。Carbon／Argon 区分 2026-11-30 前促销净支出与 12-01 起标准价，Hydrogen 区分 2027-01-12 起缓存写入计费。
- 保留 Gemini 3.8 Flash 供历史会话和其他路由计价，补充 2027-01-01 起标准价。文档注明 Google 非全球端点价差及促销赠金口径；不改变插件配置与计价代码。

## 2026-11-12

### dsh-pi-mode 0.4.4

- 在现有「任务执行」首条补充长任务可见简报规则，三个模式共用，不新增大纲；区分本对话用户与第三方，思考／工具描述不算汇报，任务可继续时在同次响应继续工具调用，不因汇报提前结束。
- 动态提醒明确当次先发1—2句可见正文，无进展则说明等待事项；未响应时升级措辞。保留首次与再次 **5 分钟＋5 个工具步**门槛，移除两次后永久放弃的上限；不打断工具、不唤醒空闲会话、不改历史前缀或工具列表。
- 补充两级提醒、持续低频重试、思考／工具结果不冒充汇报、正文加工具后重置、恢复升级状态及提示词位置的回归测试。52 项单元测试、1 项当前宿主集成测试及仓库完整检查通过；最低 DSH 版本仍为 **0.2.2-rc.2**，更新后需重启 DSH、新建会话。
- 独立内存 AgentLoop 通过模拟模型和工具验证连续三次提醒与汇报后继续；提供显式启用的宿主集成测试。Grok 4.7 `xhigh` 小样本真实请求中，简短场景可汇报并继续，但连续工具历史仍有漏报，尚不视为稳定修复；不引入强制停工具或自动续跑。

### dsh-pi-mode 0.4.3

- 三个预设按当前安装解析官方技能目录，接入 `dsh-doc`，不复制技能、文档或模板，不添加 Cordis 检查工具。
- 原「DSH 环境」「DSH 插件」合为「关于DSH」：首条先加载 `dsh-doc`，按需查当前安装文档，不默认遍历、解包或通读源码，信息不足再联网；管理安装与寻找插件合为末条。移除失效的旧开发路径，桌面 GUI 三条规则保持不变，Pi-IM 仍不注入 GUI 规则。
- 保留 0.4.2 的按需 Office 工具，最低 DSH 版本仍为 **0.2.2-rc.2**。更新后需重启 DSH、新建会话。
- 49 项 Pi 测试和仓库完整检查通过；macOS／DSH rc.2 隔离 profile 验证三个预设实际提示词与指定原文一致、插件条目位于最后、GUI 规则按模式保留，从当前 ASAR 中发现并经 `skill` 成功加载官方 `dsh-doc`，加载文档不激活 Office、加载 Office 后仍按需出现三个工具。未请求模型或操作 GUI。

### dsh-pi-mode 0.4.2

- 三个预设共用核心接入官方 `tool-office`：加载任一 Office 技能后，下一步按需出现 `office_render`、`office_convert`、`office_recalculate`，不增加常驻 system 或复制技能／引擎。
- 沿用宿主 Office 服务、工具参数、权限与错误处理；Pi-IM 保持原 IM 交付。宿主原生 LibreOffice Kit 不受 shell 沙箱保护，输入仍受文件系统读取权限约束。
- 最低 DSH 版本提高至 **0.2.2-rc.2**，只把宿主 `dsh-tool-office` 声明为 peer；DSH rc.1 用户保留插件 0.4.1。此次不修改 DSH 文档与插件提示词，也不接入 `dsh-doc`。更新后需重启 DSH、新建会话。
- 48 项 Pi 测试及仓库完整检查通过；macOS／DSH 0.2.2-rc.2 隔离 profile 经正式启动器验证 3 个预设 × 4 个 Office 技能：初始隐藏、失败加载不激活、成功加载后下一步恰好新增三个工具，system 保持不变；缺失引擎时保留官方不可用错误。未请求模型、操作 GUI 或实测文档转换。

### dsh-pi-mode 0.4.1

- 三个预设共用读取规则对齐 DSH 0.2.2-rc.2：明确用 `read`，不用 `cat`、`sed`、`head` 或 `tail` 读取文件正文；用 `offset`／`limit` 读取指定行范围或续读大文件。
- 仅补全提示词与回归断言，不改变工具组合、执行器、权限或最低 DSH 版本；本版不接入 Office 工具或 `dsh-doc`。更新后需重启 DSH、新建会话。
- 47 项 Pi 测试和仓库完整检查通过；macOS／DSH 0.2.2-rc.2 的独立临时 profile 通过正式启动器加载三个预设，实际组装的提示词均包含且仅包含一次新规则，不请求模型。Windows／Linux GUI 未实测。

## 2026-11-11

### dsh-pi-mode 0.4.0

#### 新增

- 三个预设共用低频静默提醒：连续无用户可见文字至少 **5 分钟且完成 5 个工具步**才在下一步前提醒；再次提醒须再过 5 分钟、再完成 5 步，每段静默最多两次。一次模型回复里的多个工具只算一步，思考不计步；用户输入、模型文字更新及询问用户结束重置状态。
- 提醒只追加短上下文并保留历史，不改开头 system、工具列表或供应商请求；不启动计时器、不打断工具、不唤醒空闲会话。增加个人设置 `progressReminder: false` 总开关，恢复会话时保留本轮已发次数。
- 「联网资料」首条引导：除纯本地文件任务外，尽量主动使用 `web_search` 查证外部信息。仍保留外部资料安全和 URL 引用规则，不强制每个任务联网。
- 新增「DSH 插件」三点指引：管理与安装用 `plugin_manager`；寻找新插件查 npm、项目仓库或可选集市；开发先 read 指定路径的随包开发指引，按 Cordis API 扩展。不增加 Cordis 检查工具。

#### 调整

- DSH 自身问题优先 read 随包组件 README（中文优先），不足再联网；实现位置仅作定位，不默认遍历、解包或通读源码，不强制访问 GitHub。删除重复的工作目录确认，保留 runtime-context 和桌面 GUI 边界。
- 纳入此前仅本地提交、未独立发布的 0.3.6 shell 改进：同一子目录连续操作优先传 `workdir` 或切 `working_directory`，内联多行脚本用 `<<'EOF'`，减少重复 `cd` 与引号转义错误。
- README 按当前模式、功能、安装更新、个人设置与验证范围整理，移除按版本堆叠的说明；版本变化统一留在本日志。

#### 兼容性与验证

- 最低 DSH 版本仍为 **0.2.2-rc.1**，模式 ID、工具组合及原个人名单保持兼容；仅声明宿主自带 `dsh-llm` 为 peer，不新增第三方运行依赖或改变真实权限。更新后需重启 DSH、新建会话。
- 47 项 Pi 模式测试及仓库完整检查通过；macOS／DSH 0.2.2-rc.1 隔离加载三个预设，并用真实 AgentLoop、模拟模型和时钟验证提醒阈值、上限及历史前缀。Windows／Linux 完整 GUI、真实供应商缓存命中率未实测。

## 2026-11-09

### dsh-pi-mode 0.3.5

- 批量／并行规则补充：多条独立命令需要并发时，在同一次命令行工具调用内用脚本实现，汇总各项输出与退出码。工具名按平台展开为 bash 或 pwsh，三个预设继续共用核心；不改变原生工具调度、权限或超时。
- 修复工具屏蔽名单在刷新期间收到注册表或个人设置变更时漏更新的问题：当前刷新结束后继续按最新状态计算，无须等待下一次事件；替换时先挂新限制再释放旧限制，卸载仍清理限制。
- 沿用 0.3.4 的运行时上下文、文件编辑与交付规则，不增加工具、依赖或最低 DSH 版本要求。

### dsh-pi-mode 0.3.4

- 三种预设共用核心恢复 `includeRuntimeContext: true`，保留原生目录、权限、审批、实现位置、GUI 地址和插件附加的动态上下文；仍用 `complete: true` 精简 system，不恢复标准模式的长引导，也不改变真实权限。
- 补回 @路径输入约定；shell 退出码结合命令语义判断，不再一律将非零、空／null 或含 error 的输出判为失败；保留 Windows 中断后裸 exit 1 的说明。
- 按审阅意见简写身份，删除询问用户、英文搜索及文末列来源的独立规则；增加 offset／limit 续读，将全文跟进和 URL 引用合并到共用外部资料规则，不再引用可被联网 hook 替换的 `web_rules`。
- 文件规则改为针对性修改用 edit、write 新建／整篇重写、覆盖前 read；桌面结果展示与 present 合并，补齐文件链接、图片引用、当前 GUI 和构建／核验边界，Pi-IM 不带桌面规则。Windows 明确保留 glob／grep 工具及两项对应声明。
- system 按文件与命令、任务执行、联网资料、结果交付、DSH 环境分组；前后台选择与跟踪拆行，交付与 GUI 分别插入对应主题。
- 删除重复的 PowerShell 命令／路径／环境变量说明；DSH 目录核实也按平台注入，macOS／Linux 只出现 bash／pwd，Windows 只出现 glob／grep、pwsh／Get-Location 与中断说明，不夹带另一平台规则。不改变工具组合、真实权限或最低 DSH 版本。

### dsh-pi-mode 0.3.3

- 在共用 `pi-core` 加回官方 `plugin_manager`，Pi / Pi+ / Pi-IM 同时可用，不复制工具定义；与标准模式一致，仅在有 profile 上下文时启用。
- 直接沿用工具自带描述、参数授权要求、权限检查及返回的 `nextStep`，不另加系统提示词，不改变会话权限、个人屏蔽名单或最低 DSH 版本。
- 同步工具数量与安装核验说明，新增回归测试锁定共用核心只注册一次、Pi+ / Pi-IM 原样引用及提示词不重复。

### 合集：统一使用 DSH 原生更新

- 八款已发布插件的安装说明改为 npm 包名优先；固定 Git 标签保留为备选，明确它与本地链接、压缩包不显示宿主的 npm 更新入口。
- 统一说明「插件页刷新／详情重新检查 → 更新到目标版本 → 用户确认」，不要求手动卸载；说明检查时机、无全局即时推送、不自动升级、兼容性限制、数据与配置位置、Pi 重启及 Agents 活终端风险。
- 发布检查增加 npm 优先与更新说明要求；仅检查已纳入 Git 的插件，不混入未提交原型或兼容软链接。后续每次发布核验 npm 清单和原生更新资格，不重复内置更新器。
- 现有八款 npm 包已声明 bundle 与 DSH 兼容范围，无需为按钮修改运行代码或批量升版；本文档更新不改正在运行的 profile。
- macOS／DSH 0.2.2-rc.1 隔离 Web profile 实测：会话标签从 npm 0.1.3 发现并确认升级到 0.1.4，宿主报告新版已运行；依赖版本、启用状态正确，测试标签名称／颜色／ID 与会话关联保留。未逐款或跨平台实测升级。

### dsh-pi-mode 0.3.2

- 模式菜单里三个预设改用固定 order：5、6、7，依次是 Pi 模式、Pi+模式、Pi-IM（Pi-IM 最后）。原来是 0、1、2，其中 `pi-im` 与内置 `standard` 同为 1、`pi-plus` 与内置 `ptc` 同为 2，同值由 id 字典序决定，实机上排成「Pi 模式、Pi-IM、标准、Pi+、PTC、极简、创造」，看着像随机。任何人装本插件都是一样的错序，不只是本机配置问题。
- 内置预设占 1–4（standard / ptc / minimal / cordis），本包取 5–7 与之不重叠，三个模式稳定排在自带模式之后、彼此顺序固定；以后内置新增预设若仍从 1 起编，也不必跟着改。
- 只改 `cordis.patch.yml` 的 order 与 README 说明；不改变三个模式的工具、提示词、权限或最低 DSH 版本。新增回归测试锁定 5 / 6 / 7 与「大于 4」。已在菜单显示的顺序须重启 DSH 生效。

### dsh-pi-mode 0.3.1

- 明确前后台选择：短任务默认前台，不为几秒等待设置极短超时或转后台；只有耗时较久且有独立工作可推进，或需持续运行时才主动后台，下一步依赖结果则优先前台。保留 job id 跟踪、完成通知、禁止重复启动／轮询、必要结果收取与无用任务停止。
- 新增通用批量／并行原则：互不依赖且无资源冲突的操作优先批量、安全并行并汇总结果；有依赖或可能相互影响的操作顺序执行，不把同批调用当作已经并行。
- 两条规则统一放入共享核心，Pi / Pi-IM / Pi+ 与各平台共用；移除 shell.js 各平台分支原有的模糊“长命令转后台”句，避免重复或冲突。
- 仅调整提示词，不改变工具组合、执行器、超时默认值、权限或最低 DSH 版本；不解锁原本串行的工具，也不承诺模型每次提速。新增提示词组合回归测试。

## 2026-11-08

### dsh-pi-mode 0.3.0

- 同包新增「Pi+模式」（`pi-plus`）：启用官方 `apply_patch`，支持同一文件多处、跨文件修改；原 Pi 模式与 Pi-IM 不启用补丁，原有提示词内容保持不变。
- 三种模式共用 `pi-core`、联网、命令行和交付定义；新增 `files.js` 统一挂载文件工具并提供 `{{file_rules}}`，不复制整份预设。
- Pi+ 只替换文件工具分工并增加补丁匹配／失败恢复两条规矩；不额外限制补丁的新增、删除或移动能力。预检失败不写入，执行中失败保留已完成的改动，不会整批回滚。
- 最低 DSH 版本提高到 0.2.2-rc.1，补充文件工具 peer dependency；个人 `deny` 同时作用于 Pi 与 Pi+，`imDeny` 仍只作用于 Pi-IM，默认不屏蔽任何全局工具。

### dsh-session-fee 0.4.5

- 修明细面板金额被裁：网格右列改为按内容定宽，切换过模型、跨币种合计的行（如「主会话 $21.5981 + ¥0.4394」）不再被面板边缘切掉后半截，模型名过长时改为折行。
- 定价新增 Qwen3.8-27B，并把 `kimi-k3-1`、`hy4std` 纳入 Kimi-K3、Hy4 的匹配。

### dsh-agents-cli 0.1.5

- Agents 文字右侧增加 DSH 同款转圈及未读完成绿点，区分任务活动与 CLI 进程存活。后台连接继续接收状态；逐入口确认已读，其他入口完成不被一并清除。等待操作／错误使用橙点／红点，折叠窄栏不覆盖原图标。
- 支持 OSC 7501、进度与原生标题信号；裸默认命令为 Codex、Pi、Antigravity 加会话级适配，不改全局配置或权限，自定义指令保持原样。Windows cmd 的 Antigravity 使用插件私有会话配置文件传参，避免内嵌 JSON 的引号被二次解释。
- 固定 xterm.js 6.0.0 内增加输入兼容：回移上游修复，处理中文标点直接提交与重复发送；恢复非组合状态下被输入法遮蔽的 Ctrl 组合键／Esc。
- 隔离 DSH 0.2.2-rc.1 浏览器验证状态位置、切走后完成、逐入口已读及侧栏折叠；真实 xterm 合成事件验证中文标点、拼音提交、Ctrl+C／Esc。用户已确认工作状态生效；中文标点的真实输入法体验仍未确认修复，不能把合成事件通过视为所有输入法均已解决。

### dsh-agents-cli 0.1.4

- 终端底部显式留白由 20 px 收至 6 px，保留独立内容区和视口底色修复，不再额外留出大块空白。
- 默认名称改为 Claude Code，指令仍为 `claude`；旧默认名称自动迁移，保留用户自定义名称、颜色、指令和启用状态。
- 补充首屏渲染回归验证：只创建第一个可用终端，未打开和已退出入口为灰点，仅运行中为彩点；返回面板仍复用已运行会话。

### dsh-agents-cli 0.1.3

- 修复 xterm 视口默认黑底在末尾不足一行的余量区域露出黑边；视口底色跟随 DSH，保留底部呼吸空间。
- 未启动、连接中、退出和断线入口都显示灰点，只有实际运行的 CLI 恢复入口颜色，与按需启动及退出后重启逻辑一致。
- 编辑、上下移动、关闭统一为细线 SVG 图标，去掉依赖系统字体的符号。

### dsh-agents-cli 0.1.2

- 首次公开发布（0.1.0／0.1.1 为未发布的本地迭代）：在 DSH 主面板使用本机 Claude、Codex、Antigravity、Pi，默认橙／蓝／绿／红。
- 自动检测 PATH、shell 函数和别名，仅显示已安装且启用的入口。设置保留缺失／停用项、单项恢复和自定义排序，不提供安装按钮。
- 所有入口可编辑名称、指令、颜色。未进入左侧 Agents 不启动 CLI、不轮询；首次进入只启动第一个可用入口，其余点击后才启动。切走保持终端，主动退出后变灰，再点重启。
- 顶栏入口始终居中，仅保留设置按钮；终端跟随 DSH 主题／字体，不写全局偏好，底部增加留白保护 CLI 状态栏。
- 启动目录留空使用 DSH 官方默认目录，手填无效路径报错；不绑定作者目录，不覆盖命令内部的目录逻辑。
- 复用官方 PTY，内嵌 xterm 及完整许可；异步缓存检测、输入批量顺序发送、尺寸去重、SSE 缓冲上限。Windows cmd 使用 `call` 支持 npm `.cmd`，提供 cmd／PowerShell 实际执行测试；完整 Windows GUI 未实测。

## 2026-11-07

### dsh-pi-mode 0.2.5

- Windows 不再沿用 bash 规矩。按 `process.platform` 自动识别，不用改配置，也不影响 macOS / Linux：
  - Windows 挂上官方 `glob` / `grep`（自带 ripgrep，不要求本机安装 `rg`），提示词改为用这两个工具找文件、搜内容，命令行写 PowerShell，并明确不要去找 bash、rg、find。
  - macOS / Linux 仍不挂这两个工具，规矩仍是 bash 的 ls、rg、find。
- 只放开工具不够：Pi 模式整份替换系统提示词，官方「用 glob/grep、不要用 shell」那段不会出现，所以对应说法由新增的 `shell.js` 以 `{{shell_rules}}` 注入。

### dsh-pi-mode 0.2.4

- 系统提示词「规矩」改写两条，把两类容易漏掉的执行问题说死：
  - 失败判定不再只看 exit code：`exit 0` 但本应有输出却为空、`null`、带 `error`，同样算没拿到结果，先查再走（原先只写「exit code 不是 0 即失败」，接口报 `not found`、返回 `null` 这类语义失败漏检）。
  - 后台任务改为「记下 job id：完成会通知，不要空等（sleep、反复查询），也别重复发起同一件事」，收尾时只收仍要的结果、确实卡住才等，不要的关掉（原先只禁止「轮询或 sleep 等待」，容易窄化成只在等 job 时生效）。

### dsh-quick-chat 0.1.4

- 顶部窗口条改为**仅在收起侧栏时保留**：侧栏展开时网页从面板顶端铺满，不再多出一条空白；收起时仍让出 48 px，避免红绿灯与展开按钮被网页盖住。
- 收起状态由框架发布的 `--dsh-frame-leading-clearance` 判断（它只在收起时存在），不额外读 DOM 结构；回归测试覆盖展开、收起与来回切换三种情况，插件共 29 项。

### dsh-quick-chat 0.1.3

- 撤掉 0.1.1 的横向留白：收起侧栏时左侧空出的 160 px 很难看。核对官方页面后确认，原生控件都在顶部那一条 `--dsh-frame-top-clearance`（48 px）里，页面只留顶部、宽度照旧铺满，所以现在与官方一致，只保留顶部窗口条。
- 侧栏展开/收起仍由面板尺寸变化触发重排；回归测试改为验证「展开时贴住侧栏、收起时铺满宽度」两种几何。

### dsh-quick-chat 0.1.2

- 插件列表显示名改为 **DeepSeek Chat**（`locale/zh.json`、`locale/en.json` 的 `meta.title`），与包名、条目 id 分开；左侧栏入口仍叫「DeepSeek」。
- 新增插件图标 `icon.svg`：DeepSeek 官方鲸鱼，品牌蓝 `#4D6BFE`，64 px 白底圆角，供插件列表与插件市场使用。

### dsh-quick-chat 0.1.1

- 修复：收起左侧栏后，网页会盖住 macOS 红绿灯与左上角的侧栏展开按钮。现在按窗口预留的顶部 48 px 与收起侧栏时的前缘宽度（160 px，全屏 84 px）给网页留出空间，侧栏展开/收起时自动重排。
- 新增 2 项回归测试：收起与展开两种状态下的网页边界；插件共 28 项。

### dsh-quick-chat 0.1.0

- 新增：基于 JaMoLpE88/dsh-desktop-chat 0.1.2（Apache-2.0）的 fork，在 DSH 主面板里以原生浏览器打开 `chat.deepseek.com`，跨重启回填本机登录快照。
- 侧栏入口为聊天气泡（16 格、1.3 px、`currentColor`），与官方行图标同一种画法；入口顺序 15，位于官方「自动化任务」之后。
- 面板里只放网页本身：没有标题栏、缩放选择、刷新或状态行。网页固定 90%，用 Chromium 原生 `setZoomFactor`，只缩网页不缩 DSH 界面。
- 修复：卸载后到达的租约立即释放；销毁时不再补发保存；插件卸载时释放 guest 并移除样式。
- 包名、面板 id、路由、存储目录改为独立命名，不读写其他插件的凭据文件。
- 26 项回归测试通过。macOS 由使用者在 DSH 0.2.2-rc.1 上验收登录恢复；Windows / Linux 未实测。

### dsh-session-labels 0.1.4

- 会话行悬浮操作区新增标签按钮，位于原生「固定」后（`order: 300`），沿用本体悬浮显隐；图标与点击区域对齐原生按钮。
- 点击直接打开原生标签菜单，不切换当前会话；打标、取消、新建并打标、清除与原有右键入口共享。无新增依赖，不改变数据库与最低版本要求。
- 新增 4 项客户端回归测试，验证按钮注册与顺序、目标捕获和事件隔离、两入口状态共享、新建与卸载清理；插件共 18 项回归测试。
- 在 macOS DSH 0.2.2-rc.1 的隔离 Web profile 完成按钮显隐、位置／尺寸／颜色、打标主流程、右键互通、键盘／焦点、固定与归档行、单列表及刷新持久化实测；浏览器触屏模拟保留「…」入口。

## 2026-11-06

### dsh-session-labels 0.1.3

- 悬浮卡片是固定黑底，标签文字改为白色，不再沿用浅色主题的黑字。

### dsh-session-labels 0.1.2

- 悬浮卡片里的标签改为 12px，与卡片内的时间和状态文字对齐。

### dsh-session-labels 0.1.1

- 设置里的两个选项改为「字体色彩」和「标签符号」。0.1.0 误写成「标记」。

### dsh-settings-customizer 0.3.2

- 16 格自定义图标的线宽改为 1.3，与设置导航的 medium 图标一致；24 格仍为 1.7。个人规则仍不进仓库。

### dsh-session-labels 0.1.0

- 新增会话标签：自定义名称与颜色，同一会话可打多个。右键「标签」排在全部原生操作之后，可多选、新建并打标、清除本会话标签。
- 列表在「字体色彩」和「标记」中二选一。字体色彩只给标题上第一个标签的颜色，其余显示为标记，不覆盖本体的选中背景。
- 视图选项内按标签筛选，在分组与分页前生效。设置页可新建、改名、改色、删除、排序；关联数包含已归档和已删除会话，展开后可取消关联，未删除会话可跳转。
- SQLite 事务持久化、owner 鉴权、无新增 npm 依赖。最低 DSH 0.2.2-rc.1 / Node 24.9。已在 macOS 桌面版 0.2.2-rc.1 实测主流程；14 项回归测试通过。

### dsh-session-fee 0.4.4

- 目录、Git 标签、插件条目和 npm 包名统一为 `dsh-session-fee`。`dsh-session-cost` 是别人的 npm 包，不能再用。已安装旧名的，卸载后改用新地址或新包名。0.4.3 只改了 npm 包名，目录仍是旧的，请不要再装那一版。

### dsh-pi-mode 0.2.3

- 修复 0.2.2 新增 `exports` 时漏掉 `./web.js` 与 `./settings.js` 两个子路径：Pi 模式的联网行与个人设置行无法启动，新建会话报 `agent-preset/invalid: web-tools (dsh-pi-mode/web.js): never started`，已有 Pi 会话显示「会话不可用」、标题退回 session-ID。已发布的 0.2.2 包同样受影响，请升级。
- `node --check` 与 11 项回归测试通过。

### dsh-pi-mode 0.2.2

### dsh-settings-customizer 0.3.1

### dsh-zh-slash 0.1.1

## 2026-11-05

### dsh-session-cost 0.4.2

- 修复漏算：上下文压缩的摘要那次模型调用（`compaction/summary`）也按提供方上报的用量计入费用。此前只算 `assistant/message`，压缩多的会话会少算（一处实测 4 次摘要合计少 2.7%）。计价时间取压缩开始（`compaction/start`），路由取摘要事件自带的 `provider/model`；缺 `compaction/start` 时退回事件时间与当前路由。
- 投影状态版本升到 6，旧检查点自动重放日志；不含自定义价格表等个人配置。回归测试 43 项通过。

### dsh-settings-customizer 0.3.0

- 首个公开版（原本地插件名 `dsh-settings-order`）。以个人 DSH profile 配置覆盖设置导航的顺序、名称、图标，不修改其他插件源码；未配置时不改变界面。
- 公共代码默认空规则，实际配置留在仓库外的 Host profile；支持 DSH 原生 live 配置同步、内置图标与数据式 SVG、清除规则和卸载恢复。发布包不含作者实际规则。
- 新增依赖 `@deepseek-ai/schemastery ~3.19.0`，最低 DSH 版本为 0.2.2-rc.1。25 项回归测试通过，并在 macOS DSH 0.2.2-rc.1 的隔离 Web profile 实测空默认、名称／顺序／图标覆盖、配置热更新和清除恢复；其他系统未做 GUI 实测。

### dsh-speed-pair 0.1.0

- 收录。把底栏输出速度改成双口径 `207(122) tok/s`：括号外是首 token 之后的纯解码速度（DSH 原口径），括号内是请求发出→收完的整段速度（含首字延迟，即 pi 底栏口径）。两个数出自同一份 `sessionStats` 投影的同一批输出 token，只换分母；点击弹出轮/步、模型用时、工具调用用时、TTFT 平均、生成用时与两个速度。
- 顶替自带的「会话统计」项：用 `:has()` 条件隐藏，插件未载入时自带读数照旧显示；始终显示轮/步（DSH 未把「性能与用量」偏好开放给第三方插件），`SHOW_COUNTS` 可关。

### dsh-pi-mode 0.2.1

- Pi-IM 的系统提示词不再交代「用户通过即时通讯和你对话」，只留 `dsh_im_return_file` 的用法；渠道改由 dsh-im「上下文增强」逐条消息附带（README 补了建议设置）。

### dsh-session-cost 0.4.1

- 明细弹框精简：标题改为「Tokens 成本（按市价）」，去掉底部说明；主会话与每个子代理各列一次费用和所用模型（提供商/模型 ID（名称）），不再重复列合计与调用次数。

### dsh-pi-mode 0.2.0

- 新增 IM 版预设「Pi-IM」（`pi-im`），给 dsh-im 接入的 IM 机器人用：不挂 present，交付规矩改为 IM 回传，IM 工具照常可用。与 Pi 模式共用 `pi-core` 一组定义，改 Pi 模式时自动跟上。
- 系统提示词里随渠道变化的两条规矩改由各模式的 `channel` 行以 `{{channel_rules}}` 提供；个人设置新增 `imDeny`（Pi-IM 的屏蔽名单）。
- 修复 DSH 0.2.2-rc.1 中设置全局工具屏蔽名单后，对话在提示词组装阶段报 `reading 'filter'`；改用工具限制接口，名单与工具注册变动仍即时生效。
- 修复 DSH 0.2.2-rc.1 中未接替代联网插件时 Pi 模式建不了对话（自带联网工具新增必填项 `searchSummaryMaxChars`）；改为由自带工具的配置定义补默认值。
- 已在 macOS 桌面版 0.2.2-rc.1 实测两个模式的工具与系统提示词。

### dsh-pi-mode 0.1.2

- 新增个人设置入口 `pi-mode-settings`：工具屏蔽名单写在自己 profile 的 `cordis.patch.yml` 里，保存即生效、插件更新不覆盖；公共默认仍不屏蔽任何工具。

### dsh-session-cost 0.4.0

- 收录。在统计条显示当前会话按市面 token 价折算的等值费用：换模型分段相加，各币种分开；子代理（含多层）计入总数，括号里注明其中子代理的部分；点击弹出明细。
- 自带价格表只收当前中美主流在线模型（国产人民币价含 DeepSeek 峰闲时与节假日；美国模型美元价含长上下文阶梯）；表里没有的按 DSH 自带 pi-ai 目录兜底，再没有显示 `--`，新模型可自行加入。
- 价格表保存即生效；自定义价格表可放在插件目录之外，用 `priceBook` 指定。
- 纯 JavaScript、零 npm 依赖，不改 DSH 本体；已在 macOS 版 DSH 0.2.1-rc.5 实测，其他平台未实测。

### dsh-zh-slash 0.1.0

- 输入开头的「、」触发 DSH 原生斜杠菜单。
- 支持整段上屏与粘贴，IME 组合期间不改写；正文中的顿号保持原样。
- 纯客户端、零 npm 运行依赖，无账号或本机绝对路径要求。
- 已测 DSH 0.2.1-rc.5 的同款 Web GUI；其他平台真实输入法尚未逐一验证。

### dsh-pi-mode 0.1.1

- 修复合集中的安装示例：正确安装 `dsh-pi-mode` 子目录，不再误指整个仓库。
- 补充 GitHub 固定版本来源、仓库元信息、Node 版本要求及独立回归测试。
- 去掉妨碍公开索引发现的 `private` 标记；仍只从 GitHub 分发，不发布到 npm。
- 工具与提示词运行逻辑不变；公共版本不带作者本机的 IM 工具屏蔽名单。

### 合集维护

- 收录 dsh-session-cost；首页插件表与各安装清单统一按插件名排序；维护约定补充价格表的发版要求。
- 新增插件索引、GUI／命令行安装说明、更新卸载方式及维护约定。
- 新增无依赖的全仓检查和 Linux／macOS／Windows GitHub Actions。

## 既有版本

### dsh-pi-mode 0.1.0

新增 Pi 模式，精简预设工具与系统提示词，默认不屏蔽全局工具。
