# Qoder

[简体中文](README.md) · English

Use your Qoder subscription in DeepSeek Harness (DSH). The plugin supports Global and China regions, model selection, conversations with images, and subscription quota lookup. Install ID: `dsh-subscription-qoder`; display name: **Qoder**.

## Install and use

Requires DSH **0.2.3-alpha.3** or later and a Qoder subscription for the selected region. This release targets macOS Desktop for hands-on verification. Linux and Windows have not been tested end to end.

Open **Plugins → Add plugin** and enter `dsh-subscription-qoder` to install from npm, or run:

```sh
dsh plugin --profile desktop add dsh-subscription-qoder
```

For Web, replace `desktop` with `web`. Under **Settings → Models → Qoder Account**, select the region and sign in through the browser (recommended) or use a personal access token (PAT). Pick a Qoder model in the conversation model selector; choose one that supports image input when attaching pictures. **Settings → Qoder** shows quota and lets you configure enabled models and search behavior.

### Migrate from the upstream package

**Disable** `dsh-provider-qoder` before installing this fork. Do not enable both packages. The model-route ID, credential identifier, and configuration row are unchanged so you do not need to clear old sessions, credentials, or settings. If the account does not appear, check the region and sign in again if needed. To roll back, disable this fork before re-enabling the upstream package.

### Check for updates

Refresh the Plugins page or recheck from the plugin details. When an update is offered, verify the version and source and then confirm. No uninstall is needed. These checks are not pushed globally and do not install updates automatically. Pinned Git, archive, and `link:` installs do not use npm update checks. Let active Qoder runs finish first, then refresh or restart if DSH asks. DSH credentials, settings, conversation attachments, and Qoder sign-in state are stored outside the package (local Qoder sign-in state defaults to `~/.dsh/qoder`).

### Pinned Git version (alternative)

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-subscription-qoder@0.6.6&path:/dsh-subscription-qoder
```

Git installs may require a build and approval of build scripts. Prefer the prebuilt npm package.

## Configuration and upstream

- [Advanced settings](docs/wiki/configuration.md): transport, timeouts, web search, and historical reasoning content.
- [Upstream and maintenance](UPSTREAM.md): forked from [mo-n/dsh-provider-qoder](https://github.com/mo-n/dsh-provider-qoder) v0.6.5, distributed independently under the original [MIT license](LICENSE).

This community plugin is not affiliated with Qoder or DeepSeek. Messages and images needed for a response are processed by the selected Qoder service; images may be uploaded to Qoder first. Follow Qoder’s service terms, regional restrictions, and subscription limits. Never share PATs, tokens, or private conversations and settings in issue reports.
