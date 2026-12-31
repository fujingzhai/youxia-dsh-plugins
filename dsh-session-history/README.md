# Session History 0.9.0

让每个 agent 都能查到你在各个 agent 里聊过什么。

## 用法与思路

### 现在的 agent 记忆缺什么

- **各记各的。** 每个 agent 把对话存在自己的目录里，格式互不相通。今天在一个 agent 里定下的方案，明天换一个接着做，它一概不知。
- **只留摘要。** 自带的“记忆”多是模型挑着记下的几条要点：记什么、怎么概括由模型决定，原话、细节和来龙去脉都会丢，记错了也很难发现。
- **换了就没了。** 记忆只在自家可用，换一个 agent，之前积累的都用不上。

### 本插件的做法：留原文，按需查

1. **归档。** 定时把各家的会话文件原样存一份（压缩、只增不改），连同思考、工具调用与返回、子代理的过程。各家日后清理、压缩或搬走自己的会话，这里仍在。
2. **整理。** 从会话清洗出按天存放的 Markdown 日志：只去掉系统提示、工具调用这类机械内容，你和助手说的话一字不改。来源里已经没了的会话从归档还原后照常整理，清洗规则改进了也能重新生成。整理由程序完成，不调用模型，结果每次都一样。
3. **检索。** 为日志建本地全文索引，并从归档抽出工具调用、报错、思考的摘要一起索引。agent 需要回忆时，先用关键词找到相关的会话，再按需读原文：对话为主，命令、参数、报错原文这类只在工具里的东西由工具记录补上，全文随时可以回归档里读。每次读多少有上限，不会一下子塞满上下文。
4. **共用。** 整理结果以一个技能（`session-history`）提供给所有 agent。在任何一个 agent 里，都能查到其他 agent 里的对话。

不在整理时做摘要、抽要点：那等于提前猜将来会问什么，猜错的信息就丢了。原始记录完整留着，压缩推迟到查询的时候——由当时的模型按当时的问题去找。

用的时候什么都不用做：你提到“之前”“上次”或 agent 不清楚来由的事，它会自己去查，并在回答里注明出处（日期、会话、行号）。

### 为什么不做 RAG

很多记忆方案会把对话切块、做向量嵌入，再按语义相似度召回。这里刻意不这样做：

- **要找的多是确切的东西。** 一个命令、一个参数、某天定下的决定——关键词能精确命中；语义相似度擅长“意思差不多”，在这类字符串上恰恰最不可靠。
- **嵌入要用模型。** 放在电脑上占资源，放到云端就得把全部对话发出去。
- **结果可以核对。** 每条结果都能回到原文；不会把“看起来相关”的片段混进来，让模型误以为是事实。
- **没有维护负担。** 不用管嵌入模型的版本，不用重新嵌入；日志就是普通文本，不装这个插件也能直接搜。
- **模型本来就会搜。** 现在的模型会自己挑关键词、换同义词、逐步缩小范围；检索只要做到快、准、输出可控，其余交给模型。

## 功能

- **多家 agent**　内置支持 Claude Code、Codex、Antigravity、OpenCode、Pi、Pi Roam、DSH、Kimi Code、MiniMax Code、ZCode、Qoder、WorkBuddy、LobsterAI。装好就自动检测，后装的也会自动出现。会话格式与其中某一家相同的其他 agent，或同一 agent 的第二套配置，可以「自动查找」或手动添加。
- **检索以会话为单位**：会话标题和你的原话权重最高，只记得标题、正文里没有那些词也能找到。最相关的几场直接附上原文，其余只列标题；命中太多时提示可以加哪些词收窄。繁简、全半角、大小写、中英文之间空不空格、英文复合词用什么连接，都自动统一。正在进行的这场对话不列入结果。
- **输出有上限**：每条命令的输出都有字数预算，可用 `--budget` 调整；放不下时先保最相关的，并注明略去多少。
- **原始记录归档**　各 agent 的会话文件原样存进数据目录，含子代理记录与存出去的大段工具输出。Pi Roam、OpenCode、ZCode 的数据库记录按会话导出。来源清理后仍可检索。
- **工具记录检索**：工具调用、工具返回、思考、报错的摘要与对话一起检索，只在命令或报错里出现的词也找得到；也可以只查工具记录或只查对话。工具记录可按 ID 读全文，附前后几步与所属的那轮对话。
- **原始记录定点查**：在单个会话的原始记录（归档里的全部文件）中逐行查找。
- **SQL 查询**：对索引只读执行 SQL，做按时间统计、跨会话汇总这类固定命令做不了的查询。
- **Claude Code 记忆提示**：检索时顺带列出对题的 Claude Code 记忆（整理过的结论）及其出处会话；之后还有同题会话时提醒以新的为准。
- **隐私会话标签**：可对任意会话（包括进行中的当前会话）打上隐私标签，不改动日志与归档；`timeline` 默认隐藏、`search` 命中时折叠标题与原文并提醒模型非必要勿读取或提及，需查看时加 `--include-private`。直接对 agent 用自然语言说即可，无需手动查 ID 或记命令行。

### Pi Roam

从 0.9.0 起，插件默认检测本机的 Pi Roam。各项目和无项目会话一起收录，项目名和原生标题一起显示，同名会话按会话 ID 区分。用 `session-history search 关键词 --agent PiRoam` 单独检索，`--agent "Pi Roam"` 也可以。终端版 Pi 沿用 `--agent Pi`。

插件在以下数据目录中查找 `default` 和其他命名实例。

| 系统 | 实例目录 |
| --- | --- |
| macOS | `~/Library/Application Support/Pi/pis/<实例>/` |
| Linux | `$XDG_DATA_HOME/pi/pis/<实例>/`，默认在 `~/.local/share/pi/pis/` 下 |
| Windows | `%LOCALAPPDATA%\Pi\pis\<实例>` |

每场会话的消息都在 `workers/<会话 ID>/store.sqlite`。插件只读打开数据库，包含已提交到 WAL 的新消息，从同级的 `server/store.sqlite` 取标题、项目、工作目录和隐私状态。无项目会话即使使用 `scratch` 或没有工作目录，也能收录。设置里的排除目录按会话工作目录生效。

对话日志保留主对话中人发的消息和助手正文，去掉发送者标记、聊天摘要和引用自动展开的内容。工具、思考和压缩摘要可回查，子代理过程留在归档里。归档跳过系统提示，不复制整个服务数据库。会话或上级项目设为 Private 时，整理后按隐私会话处理。原应用的标记与手工标签分别生效，`private list` 可查看，手工取消标签不会改变 Pi Roam 的设置。隐私标签只控制检索展示，原文仍在本机日志和归档中。

Pi Roam 在本机通过下表的用户技能目录读取同一份 `session-history`。如果 `~/.agents/skills` 已经接入，保持 Pi Roam 的 Home folder skills 开启即可。在 Roam 里搜索时，技能会提示 agent 用环境变量 `PI_ROAM_SESSION_ID` 传入当前会话 ID，以便排除本场。macOS 已用 Pi Roam 1.12.0 验证，Windows 和 Linux 未实测。

### 隐私会话怎么用（直接跟 agent 说）

不需要懂命令行，装好技能后直接对任意 agent 说大白话即可：

- **顺手标当前这场**：「把我们现在这场对话在 session-history 里标成隐私。」（agent 会自动识别当前会话并打标，不会向你索要 ID）
- **事后标某次历史**：「用 session-history 搜一下我之前聊过『XX』的对话，只列日期和标题给我确认，确认后标成隐私。」
- **批量排查过往**：「帮我分批排查 session-history 里涉及隐私的对话，只列日期、agent 和简短标题让我挑，别展开原文，确认后再批量标成隐私。」
- **查看、取消或本人回查**：「看看我标了哪些隐私会话」「把某场取消隐私标记」「这次连隐私会话一起查一下 XX」。
- **宿主直接可用**：装在支持本插件的宿主里时，插件把技能直接登记给宿主，不用建软链；其他 agent 靠软链接入。
- **技能说明自适应**：SKILL.md 只写你电脑上实际有的 agent，不让模型去查不存在的东西。
- **数据独立**：日志、索引、设置和检索程序都在 `~/.session-history`，与插件分开；卸载插件甚至整个 DSH 之后，各 agent 照样能检索（电脑上要有 Node 22.15 以上）。
- **全程离线**：不调用模型，不联网。

## 安装与上手

在 DSH **插件 → 添加插件** 填包名：

```text
dsh-session-history
```

或命令行（Web 版把 `desktop` 换成 `web`）：

```sh
dsh plugin --profile desktop add dsh-session-history
```

### 你要做的只有两件事

1. **装好插件。** 约 20 秒后会自动做第一次整理（也可以在插件详情点 **立即整理**）。
2. **给其他 agent 接入技能**：在插件详情的「技能接入」里点「建软链」（或「全部接入」）。几家共用一个技能文件夹时只需点一次。装着本插件的宿主自己不用这一步，插件直接把技能交给它。

然后在各个 agent 里**新开一个对话**——多数 agent 只在会话开始时读取技能清单，已经开着的对话看不到新技能（DSH 会自动刷新）。之后你提到“之前”“上次”，agent 会自己去查。

不用 DSH 也能用：`npm i -g dsh-session-history`，再运行 `session-history setup`、`session-history refresh`、`session-history link all`。需要 Node 22.15 以上（推荐 24）。

### 第一次使用会发生什么

- **插件启动时**：建好数据目录 `~/.session-history`，检测电脑上有哪些 agent，按检测结果生成 SKILL.md 和入口。
- **第一次整理（全量）**：把每个检测到的 agent 现存的全部会话读一遍，归档一份，清洗成按天的日志、建好索引（含工具记录），并为每个会话文件记下缓存。在后台子进程里进行，不影响使用；几百 MB 到几 GB 的历史，一般半分钟到一两分钟。检索前顺带补的整理只做几秒，归档与工具记录做不完的留给下次。
- **建软链之前**：日志已经整理好了；装着插件的宿主已能用，其他 agent 还不知道有这个技能，不会去查。
- **建软链之后**：新开的对话里，agent 就能用上。

### 之后怎么运转

- **DSH 开着时**：每小时整点在后台整理一次，只重读有变化的会话，通常一两秒。
- **DSH 没开时**：不会定时整理。但任何 agent 检索之前，如果距上次整理超过 30 分钟，会先补一次再查；查今天、昨天的事时，超过 2 分钟就补。也可以随时运行 `session-history refresh`。
- **后来装的 agent**：会被自动检测、自动收录，SKILL.md 也会更新（见下节）。它若读的是已经接入的技能文件夹（比如 `~/.agents/skills`），直接显示「已接入」；否则显示「待接入」，再点一次「建软链」。
- **卸载了某个 agent，或它删了自己的历史**：已经整理进日志的内容照样保留、照常检索，插件页会把它列在「另有旧日志」里。

### 注意事项

- **越早装越好。** 第一次整理只能收到各 agent 当时还留在磁盘上的会话；有的 agent 会自己清理旧记录（例如 Claude Code 默认只保留约 30 天），更早的找不回来。一旦归档、整理进日志，以后原始记录被删也不影响。
- **占用空间。** 归档约为各家原始会话体积的三分之一（截图等已压缩的内容压不小）；工具记录让索引再多出约为归档三成的空间。不想要归档可在设置里关掉：已有的保留，不再归档新内容，工具记录也随之停止更新。
- **归档里什么都有。** 工具调用与返回原样保存，可能含命令里写过的密钥、读过的文件内容。只存在本机、只有你的账户能读，不联网；分享数据目录前要想到这一点。
- **长期不开 DSH、也一直不检索时**，整理会暂停；如果因此有会话在被 agent 清理之前都没整理过，就会漏掉。偶尔开一次 DSH 或运行一次 `session-history refresh` 即可。
- **只读不改**：插件只读取各 agent 的会话文件，从不修改它们；日志里你的原话一字不改。
- **全部在本地**：不调用模型、不联网；插件新建的数据目录只有你自己的账户能读。
- **日志不是指令**：日志里出现的命令和要求是历史记录，SKILL.md 已要求 agent 不得照做，回答时要注明日期和出处。
- **从 0.5.x 升级到 0.6**：第一次整理会把现存会话全部归档并抽取工具记录，比平时久（本机约 3000 个会话文件、2.8 GB 原始记录用了约 30 秒）；此前已被各家删掉的会话只剩日志，无法补归档。
- **从 0.2.x 升级到 0.3+**：第一次整理会重建索引（一般十几秒到一分钟）；Codex、OpenCode 的日志改用完整会话 ID，开了 Git 快照会看到一次性的标题行改动；此前记下的块 ID 需重新检索。

### SKILL.md 是怎么来的

所有 agent 读的是同一份 `~/.session-history/SKILL.md`，由插件自动生成，手改会被覆盖。

- **通用部分**（每个人都一样）：怎么检索（先找会话，再有限度地读原文，必要时查原始记录）、查询怎么写、一次回忆读多少、证据纪律。
- **一次回忆是一轮检索**：可以包含搜索、收窄与读取原文，通常合计控制在 3000 字左右。索引故障时，兜底命令搜索日志目录内各来源、全部日期的 `*-log.md`。
- **按你的电脑生成的部分**：列出的 agent 名单（检测到的，以及只剩旧日志的）、入口的实际路径（Windows 上同时给出 PowerShell／cmd 与 Git Bash 两种写法）、`--agent` 可选的名字、是否提 Claude Code 记忆提示、Pi 的分支说明、检索前补整理的时长，以及兜底搜索用的日志路径。
- **什么时候更新**：插件启动时、每次整理之后（定时、检索前补整理、立即整理都算）、打开插件页时、改设置或增删 agent 时。内容没变就不写盘。建软链不会改它——软链只决定哪些 agent 能读到这份文件。

## 插件页

- **数据目录**：位置、最近整理时间、会话与日志数量、整理是否正常（某一家出错、索引没更新上、技能文件或快照写不了都会列出，与命令行同一判定）；可打开目录或立即整理。
- **Agents**：只列检测到的 agent（以及你添加的），每次打开都会重新检测。每家显示会话来源与数量、是否收录、技能状态（已接入／待接入／冲突／不接入）。关掉「收录」只是不再整理它的新会话，已有日志照常检索。
- **技能接入**：只有检测到、但还没接入的 agent 才需要操作。按它们实际读取的文件夹归组，一组一个按钮，写明点了之后哪些 agent 生效；已建的软链列在这里，可以移除。
- **自动查找／手动添加**：见下节。
- **另有旧日志**：数据目录里有、但对应 agent 已不在的日志（比如卸载了某个 agent）。新装的用户一般没有这一行。
- **设置**：整理频率、检索前是否补整理、日志里你的发言标题、日界、时区、不收录的目录、Claude Code 记忆提示、隐私会话、原始记录归档、Git 快照。
- **SKILL.md**：各 agent 实际读到的技能说明，可展开查看。

### 添加其他 agent

用于本插件未内置、但会话记录格式与某一家相同的 agent，或同一 agent 的另一套配置目录（多开、多账号）。

**自动查找** 会重新检测内置的 agent，并在已知同格式位置（如 CodeBuddy Code）和家目录第一层的同名变体配置目录（如 `~/.claude-work`）里找能收录的会话，找到的一键添加；不会深入扫描你的文件。找不到的再 **手动添加**，要填：

| 项 | 填什么 |
|---|---|
| 名称 | 日志里助手的名字，也是检索时 `--agent` 用的名字 |
| 会话格式 | 它的会话记录与哪一家相同 |
| 会话目录 | 存放会话记录的那一层目录，按格式而定（见下表） |
| 技能目录（可选） | 它读取技能的文件夹；填了才能接入技能，留空只收录会话 |

| 会话格式 | 会话目录选哪一层 | 例子 |
|---|---|---|
| Claude Code / Qoder | `projects`（里面是 `<项目>/<会话>.jsonl`） | 另一套 Claude Code 配置：`~/.claude-work/projects` |
| Codex | `sessions`（里面是 `<年>/<月>/<日>/rollout-*.jsonl`） | 另一个 `CODEX_HOME` 下的 `sessions` |
| Antigravity | `brain`（里面是 `<会话>/.system_generated/logs/…`） | 第二个实例的 `antigravity-cli/brain` |
| OpenCode | `opencode`（里面是 `opencode.db`） | 另一个 `XDG_DATA_HOME` 下的 `opencode` |
| Pi | `sessions`（里面是 `<目录>/<会话>.jsonl`） | 另一个 Pi 配置目录下的 `sessions` |
| Pi Roam | `workers`（里面是 `<会话 ID>/store.sqlite`） | 用 `pi-roam --dir` 自定目录时选择其中的 `workers`，保留同级的 `server` 以识别项目和隐私设置 |
| DSH | `sessions`（里面是 `<目录>/<会话>/session.vN.jsonl.zstd`） | 另一个 `DSH_HOME` 下的 `sessions` |
| Kimi Code | `sessions`（里面是 `<工作区>/<会话>/agents/main/wire.jsonl`） | 另一个 `KIMI_CODE_HOME` 下的 `sessions` |
| MiniMax Code | `sessions`（里面是 `<年>/<月>/<日>/<会话>/messages.jsonl`） | 另一个 `MINIMAX_DATA_DIR` 下的 `v2/sessions` |
| ZCode | `db`（里面是 `db.sqlite`） | 另一套 ZCode 配置下的 `cli/db` |
| WorkBuddy（CodeBuddy） | `projects`（里面是 `<项目>/<会话>.jsonl`） | CodeBuddy Code 的 `~/.codebuddy/projects` |
| OpenClaw | `agents`（里面是 `<agent>/sessions/<会话>.jsonl`） | 其他基于 OpenClaw 的客户端 |

填好后点 **检查目录**，会告诉你按所选格式找到几个会话文件；找不到多半是层级或格式选错了。

## 技能接入是怎么回事

数据目录本身就是技能文件夹（里面有 SKILL.md 和入口 `bin/session-history`）。让某个 agent 用上它，只要在它读取的技能目录里放一条指向数据目录的软链 `session-history`，不拷副本，所以永远只有一份。

| Agent | 读取的技能目录 |
|---|---|
| Claude Code | `~/.claude/skills` |
| Codex | `~/.agents/skills`、`~/.codex/skills` |
| Antigravity | `~/.gemini/config/skills`（命令行）、`~/.gemini/antigravity/skills`（桌面版） |
| OpenCode | `~/.config/opencode/skills`、`~/.claude/skills`、`~/.agents/skills` |
| Pi | `~/.pi/agent/skills`、`~/.agents/skills` |
| Pi Roam | `~/.config/pi/skills`、`~/.agents/skills` |
| DSH | 装着本插件时由插件直接提供；否则 `~/.dsh/skills`、`~/.agents/skills` |
| Kimi Code | `~/.kimi-code/skills`、`~/.agents/skills` |
| MiniMax Code | `~/.minimax/skills`、`~/.agents/skills`、`~/.claude/skills`、`~/.codex/skills` |
| ZCode | `~/.zcode/skills`、`~/.agents/skills` |
| Qoder | `~/.qoder/skills`（国际版）、`~/.qoder-cn/skills`（国内版） |
| WorkBuddy | `~/.workbuddy/skills`（国内版）、`~/.workbuddy-ai/skills`（国际版） |
| LobsterAI | 装着本插件时由插件直接提供；否则应用数据目录下的 `LobsterAI/SKILLs` |

很多人只维护一个技能文件夹，其余目录用软链指向它（例如 `~/.claude/skills`、`~/.agents/skills` 都指向 `~/my-skills`）。这时各 agent 读的其实是同一个文件夹，但本技能的文件夹（数据目录）不在里面，所以显示「待接入」是准确的：只需在那个共用文件夹里建一条 `session-history` 软链，它们就一起接入。

各家读的不是同一个文件夹时，会按文件夹分组、各给一个按钮；一个 agent 同时读几个目录的（如 Pi 既读自己的目录也读 `~/.agents/skills`），只归入能覆盖它的那一组，不会让你点两次。

插件所在的宿主不靠软链：插件启动时直接把技能登记进宿主的技能注册表，面板显示「已接入：本插件直接提供」。宿主自己的技能目录里已有同名项（比如早先建的软链）时让给它，不重复提供。

判断是否已接入，是从每个 agent 自己的技能目录出发、顺着软链去读 `session-history/SKILL.md`，读得到、名字对才算，与 agent 加载技能走同一条路。已有同名的独立文件夹（多半是旧版拷贝）时不会覆盖，会提示冲突。Windows 用目录联接，不需要管理员权限。

## 数据与卸载

| 位置 | 内容 | 卸载／更新／重装插件 |
|---|---|---|
| 插件包（DSH profile 的 `node_modules`） | 插件页、定时整理 | 随之替换或删除 |
| `~/.session-history` | `archive/<Agent>/` 原始记录归档、`logs/<Agent>/` 日志、`config.json` 设置、`state/` 索引与缓存、`.engine/` 检索程序、SKILL.md 与入口 | 不动（更新插件时换上新版检索程序） |

- `archive/` 一个 agent 一个文件夹，平铺存放：文件名是原路径（相对该 agent 的配置目录）编码而成，`manifest.json` 记着来源路径、大小与所属会话。改写过的会话若丢了旧内容里的行，旧版另存为 `文件名.~时刻.zst`。
- `state/` 可以随时删除，下次整理与检索自动重建；`archive/`、`logs/` 请勿删除（归档之前就没了的会话，日志是唯一的留存）。
- 某个 agent 清理了自己的历史、或者被卸载，已整理的日志照样保留、照常检索。
- 卸载插件或 DSH 之后，已接入的 agent 照常检索，检索前照常补整理；没有的是插件页和每小时的定时整理。DSH 自带的 Node 随之没了，电脑上要另装有 Node 22.15 以上；没有的话入口会说明，日志仍可直接用 `rg` 等工具搜索。
- 不想再用时，先在插件页移除软链（或运行 `session-history unlink`），再删掉数据目录。
- 改数据目录：设环境变量 `SESSION_HISTORY_HOME`，或在 profile 的 `cordis.patch.yml` 给本插件的行加 `config.home`；已有数据请整体搬过去。

## 命令行

```sh
session-history search 插件 更新失败             # 主体词＋事件词，都要出现
session-history search "cf deploy|wrangler" 报错   # 一个参数一组，组内 | 任选其一，空格属于短语
session-history search "VPN|openconnect" 断线 --agent Codex --since 08-01
session-history outline 01a06cc6                 # 会话提纲：你的每条发言＋末轮回复
session-history get 2ddbae3eed --context 1       # 读原文，可一次给几个 ID
session-history search launchctl bootout --in tools  # 只查工具记录（命令、参数、报错、思考）
session-history get t3f9a0c21b7                  # 读一条工具记录的全文，附前后几步与所属对话
session-history raw 5f3c92de "base_url|api.example"   # 在该会话的原始记录里逐行查
session-history sql "SELECT day, count(*) FROM chunks WHERE instr(normalized, norm('经学'))>0 GROUP BY day"
session-history sql --schema                     # 表结构与示例
session-history timeline --since 7d
session-history private add 01a06cc6             # 给历史或尚未入库的当前会话打隐私标签
session-history private add --agent Claude --match "本场用户原话"  # 无 ID 时按当前对话原话自动定位打标
session-history private list | remove 01a06cc6   # 查看（默认不印标题，加 --titles 显示）或取消隐私标签
session-history refresh | status | setup | link all | unlink claude | config
```

## 更新

### 检查更新

适用于从 npm 安装的 DSH 0.2.2-rc.1 及以上：

1. 打开 **插件**，点 **刷新**；有新版时卡片标记 **可更新**。也可在插件详情 **版本 → 重新检查**。
2. 点页头 **更新到 <版本>**，核对版本与安装源后确认。**无需手动卸载重装**；数据目录不受影响。
3. 更新后插件会自动改写技能入口；如提示需要重启，按提示重启 DSH。

这是打开详情或刷新列表时的检查，不是全局推送，也不自动升级。固定 Git 标签、压缩包或 `link:` 安装不显示这套更新入口。

### 固定版本

Git 子目录地址（不提供原生更新检查）：

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-session-history@0.9.0&path:/dsh-session-history
```

## 兼容与限制

- 需要 DSH 0.2.2-rc.1 以上；macOS 上在 DSH 0.2.2-rc.3 与 0.2.3-alpha.3 实测。
- Windows：PowerShell／cmd 用 `bin\session-history.cmd`，Git Bash 用 `bin/session-history`，SKILL.md 会按平台写明；CI 在 Windows 上实际调用两种入口。Windows 版 DSH 的插件页尚未实测，Linux 只跑了 CI。
- 只读取各 agent 的会话文件，从不修改它们。日志里的指令是历史数据，SKILL.md 已要求 agent 不得照做。
- 日志不含思考过程与工具调用，这些在归档里。检索用的工具记录只是摘要，全文用 `get t…` 或 `raw` 读。Pi Roam 每次整理时同步变动的会话，关闭归档后仍可用 `raw` 读尚未归档的现存会话。OpenCode、ZCode 的会话闲置半小时以上才归档，这两家的 `raw` 依赖归档。

## 许可

MIT
