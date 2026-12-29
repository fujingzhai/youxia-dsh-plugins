# Qoder

简体中文 · [English](README.en.md)

在 DeepSeek Harness（DSH）中使用你已有的 Qoder 订阅，支持国际版与中国区、模型选择、带图对话及订阅用量查询。包名 `dsh-subscription-qoder`，插件页显示 **Qoder**。

## 安装和使用

适用 DSH **0.2.3-alpha.3 至 0.4.1 系列**（`>=0.2.3-alpha.3 <0.4.2-0`）。需要与所选地区匹配的 Qoder 订阅；在 macOS 的 DSH 0.4.0-rc.2 和 0.4.1-alpha.1 隔离 Web 环境验证加载和设置页面。Linux / Windows 未做端到端验证。

打开 **插件 → 添加插件**，从 npm 安装：

```text
dsh-subscription-qoder
```

```sh
dsh plugin --profile desktop add dsh-subscription-qoder
```

Web 版将 `desktop` 改为 `web`。安装后在 **设置 → Qoder** 选择地区并网页登录（推荐），也可用个人访问令牌（PAT）。同一页可查看额度、调整启用模型及搜索策略。聊天时在输入框的模型选择器选 Qoder；要发图片，请选支持图片输入的模型。

### 从上游包迁移

先在插件页**禁用** `dsh-provider-qoder`，再安装本插件，不要同时启用两个版本。保留原来的模型路由 ID、凭据标识与配置行 ID，因此不需要主动清除旧会话、Qoder 登录或配置。若账号未显示，先核对服务地区，再从设置里授权；如需回退，先禁用本插件，再启用旧包。

### 检查更新

在插件页刷新，或在详情点**重新检查**；出现**更新到 <版本>**时核对来源并确认，无需手动卸载重装。检查不是全局推送，也不自动升级；固定 Git、压缩包和 `link:` 安装不使用这套 npm 更新机制。等正在运行的 Qoder 对话结束再更新，按 DSH 提示刷新或重启。会话附件、DSH 凭据、profile 设置及 Qoder 登录状态都在包外（本地登录状态默认在 `~/.dsh/qoder`）。

### 固定 Git 版本（备选）

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-subscription-qoder@0.6.12&path:/dsh-subscription-qoder
```

Git 来源可能需要构建及 DSH 批准构建脚本，日常请用 npm 预构建包。

## 配置与上游

- [高级设置](docs/wiki/configuration_CN.md)：传输方式、超时、联网搜索、历史推理内容等。
- [上游来源与维护边界](UPSTREAM.md)：从 [mo-n/dsh-provider-qoder](https://github.com/mo-n/dsh-provider-qoder) v0.6.5 fork，沿用 [MIT](LICENSE)，由本合集独立发布。

这是社区插件，与 Qoder 和 DeepSeek 官方无关。所选模型会接收用于生成回复的消息与图片；图片可能先交给 Qoder 的图片上传服务。请遵守 Qoder 服务条款、订阅及地区限制；不要在问题反馈中提交 PAT、令牌、私人对话或配置。
