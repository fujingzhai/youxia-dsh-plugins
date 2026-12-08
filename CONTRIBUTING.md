# 维护约定

## 结构

- 根目录是合集索引与检查入口，不是可安装的 DSH 插件。
- 根目录 `index.json` 是 DSH 插件页「发现 → 索引源」读取的合集目录（DSH 插件市场索引格式 1），由 `node scripts/build-index.mjs` 依 npm 官方源生成，**不要手改**。每个插件只列 npm 发布标签指向的版本，来源一律 `{ "type": "npm" }`、不写 registry，用户按自己配置的源（含国内镜像）安装。对外推荐的索引地址是 jsDelivr 的 `https://cdn.jsdelivr.net/gh/fujingzhai/youxia-dsh-plugins@main/index.json`（国内可访问、下拉框显示合集名）；它缓存最多 12 小时，CI「合集索引」任务在 `main` 每次推送后自动请求刷新。
- 文档分层：About 只写仓库定位；首页列插件与通用安装方式；细节放插件目录；变更记录只写版本变化。表述简洁，不加发布套话。
- 每个 `dsh-*` 子目录是独立包，必须包含 `package.json`、README、MIT 许可、组合补丁及测试。
- 插件不能依赖作者的路径、密钥、私有插件或未公开服务。可选适配必须有可用的公共默认值。
- 本机定制和公共默认值分开；不要把其他工作目录里的未提交修改顺手同步进来。
- `dsh-settings-customizer` 的公开规则必须为空、自动排序默认关闭；实际排序、名称和图标只写仓库外的 DSH profile，不得写进源码、示例、测试或发布截图。

## 修改与验证

1. 只修改本次涉及的插件；首次检查先分别在 `dsh-settings-customizer`、`dsh-session-history` 目录运行 `npm install --ignore-scripts --package-lock=false`，在 `dsh-subscription-qoder` 运行 `pnpm install --frozen-lockfile --ignore-scripts`，再在根目录运行 `npm run check`（含 Qoder 构建与离线测试）。清单来自 Git 已跟踪的 `dsh-*/package.json`，避免把未提交原型或兼容软链接当作已发布插件；新插件需先明确加入 Git，再完整检查。
2. 影响输入、菜单或预设加载时，额外用对应版本的 DSH 在隔离 profile 做安装／GUI 验证。不得覆盖正在使用的 profile。
3. 新增依赖、提高最低 DSH 版本或改变提示词时，在插件 README 和 CHANGELOG 写明影响。
4. 安装文档首先推荐 npm 包名与 `dsh plugin --profile desktop add <包名>`，使 DSH 原生版本检查可用；固定 Git 子目录地址（`&path:/<插件名>`）只作备选，禁止作者本机路径。每款必须包含「检查更新」：插件页刷新／详情重新检查 → 更新到目标版本 → 用户确认，无需手动卸载；说明不是全局推送、不自动升级、Git／压缩包／`link:` 不适用，以及数据位置与重启／活进程风险。不再重复实现宿主更新器。
5. `dsh-pi-mode` 已按系统填写找文件与命令行的规矩；CI 语法／单元测试通过不等于 GUI 或 PowerShell 行为已经在 Windows 上验证。
6. `dsh-session-fee` 的价格表只收当前主流在线模型。改价或增删模型也要按插件发新版本（固定版本的安装不会自动拿到新价格），同步 `prices.json`、`PRICES.md` 与 CHANGELOG。目录、Git 标签和 npm 包名都用这个名字。

## 发布

1. 按插件分别更新版本；只改合集说明不必升级所有插件。
2. 同步根 README 的版本表、安装地址、插件 README、CHANGELOG。
3. 运行 `npm run check`，审查 `git diff`，确认无个人配置、会话、密钥或生成文件。
4. 提交并推送 `main`，确认 GitHub Actions 通过。
5. 为变化的插件创建 `<插件名>@<版本>` 标签及 Release。标签是固定版本，不移动已发布标签；修复时发新版本。
6. 按 Release 中的地址，在隔离 DSH profile 完整安装；确认包名、版本、`dsh.profile.bundles` 和导出的入口。
7. DSH 上游升级后重新验证；没有测试过的平台明确写「未实测」，不把最低版本范围当成兼容保证。
8. 标签推送即触发「发布」工作流：按标签找到子目录、核对版本、跑全套检查，经 npm Trusted Publishing 发布（不用令牌，附来源证明），再通知 npmmirror 同步、重新生成 `index.json` 提交回 `main` 并刷新 jsDelivr；该版本已在 npm 上则只更新索引。本地随后 `git pull --ff-only`。改了插件的 locale 标题／说明、图标、关键词而不发版时，手动运行 `node scripts/build-index.mjs` 并提交；CI 的「合集索引」任务在推送和每天定时比对 npm 现状，`index.json` 落后即失败。只发布子目录，不发布合集根。npm 上已有版本不能覆盖；包名被占用时改包名并升一版，不抢别人的名字。新插件首次发布：npm 上还没有这个包，先由维护者用 `scripts/publish-npm.sh <插件名>` 在本机发首版，再在 npmjs.com 该包的 Trusted Publisher 绑定仓库 `fujingzhai/youxia-dsh-plugins`、工作流 `publish.yml`；新绑定 2 天内须经工作流发布一次，否则失效。
9. 发布后核验官方 npm 的 `latest`、版本号、`dsh.bundle.patch`、`engines.dsh` 与 Git 标签一致；兼容范围要真实，让宿主能拒绝不兼容更新。新插件／更新相关变更在隔离 profile 用旧版 npm 包验证发现新版、确认更新与配置保留，不能只检查 Git 安装；Windows／Linux 未实测须说明。只改说明且现有 npm 包已符合原生更新条件时，不为“添加更新按钮”虚增所有版本；下一次实际发布会携带新版 README。

不强制安装整个合集，不为维护任务加常驻服务。
