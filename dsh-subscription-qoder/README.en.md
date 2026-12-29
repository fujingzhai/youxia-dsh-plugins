# Qoder

[简体中文](README.md) · English

Use your Qoder subscription in DeepSeek Harness (DSH). The plugin supports Global and China regions, model selection, conversations with images, and subscription quota lookup. Install ID: `dsh-subscription-qoder`; display name: **Qoder**.

## Install and use

Supports DSH **0.2.3-alpha.3 through the 0.4.1 series** (`>=0.2.3-alpha.3 <0.4.2-0`) and requires a Qoder subscription for the selected region. Loading and settings were checked on macOS in isolated Web profiles with DSH 0.4.0-rc.2 and 0.4.1-alpha.1. Linux and Windows have not been tested end to end.

Open **Plugins → Add plugin** and enter `dsh-subscription-qoder` to install from npm, or run:

```sh
dsh plugin --profile desktop add dsh-subscription-qoder
```

For Web, replace `desktop` with `web`. Under **Settings → Qoder**, select the region and sign in through the browser (recommended) or use a personal access token (PAT). The same page shows quota and lets you configure enabled models and search behavior. Pick a Qoder model in the conversation model selector and choose one that supports image input when attaching pictures.

### Migrate from the upstream package

**Disable** `dsh-provider-qoder` before installing this fork. Do not enable both packages. The model-route ID, credential identifier, and configuration row are unchanged so you do not need to clear old sessions, credentials, or settings. If the account does not appear, check the region and sign in again if needed. To roll back, disable this fork before re-enabling the upstream package.

### Check for updates

Refresh the Plugins page or recheck from the plugin details. When an update is offered, verify the version and source and then confirm. No uninstall is needed. These checks are not pushed globally and do not install updates automatically. Pinned Git, archive, and `link:` installs do not use npm update checks. Let active Qoder runs finish first, then refresh or restart if DSH asks. DSH credentials, settings, conversation attachments, and Qoder sign-in state are stored outside the package (local Qoder sign-in state defaults to `~/.dsh/qoder`).

### Pinned Git version (alternative)

```text
git+https://github.com/fujingzhai/youxia-dsh-plugins.git#dsh-subscription-qoder@0.6.12&path:/dsh-subscription-qoder
```

Git installs may require a build and approval of build scripts. Prefer the prebuilt npm package.

## Configuration and upstream

- [Advanced settings](docs/wiki/configuration.md): transport, timeouts, web search, and historical reasoning content.
- [Upstream and maintenance](UPSTREAM.md): forked from [mo-n/dsh-provider-qoder](https://github.com/mo-n/dsh-provider-qoder) v0.6.5, distributed independently under the original [MIT license](LICENSE).

This community plugin is not affiliated with Qoder or DeepSeek. Messages and images needed for a response are processed by the selected Qoder service; images may be uploaded to Qoder first. Follow Qoder’s service terms, regional restrictions, and subscription limits. Never share PATs, tokens, or private conversations and settings in issue reports.
