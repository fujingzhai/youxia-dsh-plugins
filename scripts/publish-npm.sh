#!/bin/bash
# 只用于新插件在 npm 上的首个版本（之后推 <插件>@<版本> 标签，由「发布」工作流经 Trusted Publishing 发布）。
# token 只从钥匙串读取，不写入文件，也不打印。npm 2027-01 起禁止令牌直接发布，届时首版改用 npm login 后交互发布。
#
#   ./scripts/publish-npm.sh                 # 发布当前版本尚未在官方源出现的插件
#   ./scripts/publish-npm.sh --dry-run
#   ./scripts/publish-npm.sh dsh-zh-slash
#   ./scripts/publish-npm.sh --status
#
# 真正发布了新版本后，脚本会通知 npmmirror 立即同步、重新生成根目录 index.json 并单独提交；
# 之后记得 git push origin main。
#
# 合集根是 private，不会发布。本机默认源若是镜像，本脚本仍只写 registry.npmjs.org。

set -euo pipefail

KEYCHAIN_SVC="npm-publish-token"
KEYCHAIN_ACCT="youxia2026"
REGISTRY="https://registry.npmjs.org/"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

get_token() {
  security find-generic-password -s "$KEYCHAIN_SVC" -a "$KEYCHAIN_ACCT" -w 2>/dev/null \
    || { echo "✗ 钥匙串里没有 $KEYCHAIN_SVC / $KEYCHAIN_ACCT" >&2; exit 1; }
}

if [[ "${1:-}" == "--status" ]]; then
  TOKEN="$(get_token)"
  code="$(curl -sS -o /tmp/youxia-npm-whoami -w "%{http_code}" --max-time 15 \
    -H "Authorization: Bearer $TOKEN" "${REGISTRY}-/whoami")"
  echo "whoami HTTP $code"
  python3 -c 'import json; d=json.load(open("/tmp/youxia-npm-whoami")); print("账号:", d.get("username") or d)'
  unset TOKEN
  rm -f /tmp/youxia-npm-whoami
  exit 0
fi

DRY=""
TARGETS=()
for arg in "$@"; do
  if [[ "$arg" == "--dry-run" ]]; then DRY="--dry-run"
  else TARGETS+=("$arg")
  fi
done

if [[ ${#TARGETS[@]} -eq 0 ]]; then
  while IFS= read -r dir; do TARGETS+=("$(basename "$dir")"); done \
    < <(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name 'dsh-*' | sort)
fi

TOKEN="$(get_token)"
published=0
skipped=0
PUBLISHED=()

for dir in "${TARGETS[@]}"; do
  pkg_dir="$ROOT/$dir"
  [[ -f "$pkg_dir/package.json" ]] || { echo "✗ 没有 $pkg_dir/package.json" >&2; exit 1; }
  name="$(python3 -c "import json; print(json.load(open('$pkg_dir/package.json'))['name'])")"
  ver="$(python3 -c "import json; print(json.load(open('$pkg_dir/package.json'))['version'])")"
  if [[ -z "$DRY" ]] && npm view "$name@$ver" version --registry "$REGISTRY" >/dev/null 2>&1; then
    echo "· $name@$ver 已在 npm，跳过"
    skipped=$((skipped + 1))
    continue
  fi
  echo "→ $name@$ver  ($dir)"
  (
    cd "$pkg_dir"
    npm publish --registry "$REGISTRY" --access public ${DRY:+$DRY} \
      --//registry.npmjs.org/:_authToken="$TOKEN"
  )
  published=$((published + 1))
  PUBLISHED+=("$name@$ver")
done

unset TOKEN
echo "完成：发布 ${published}，跳过 ${skipped}"

if [[ -z "$DRY" && $published -gt 0 ]]; then
  # 国内镜像常滞后；npmmirror 是 DSH 默认的备选源，发布后主动请它同步。
  for spec in "${PUBLISHED[@]}"; do
    curl -sS -o /dev/null --max-time 20 -X PUT "https://registry-direct.npmmirror.com/-/package/${spec%@*}/syncs" || true
  done
  echo "→ 已通知 npmmirror 同步：${PUBLISHED[*]}"
  # 合集索引必须跟着 npm 走；CI 的「合集索引」任务会拦下没更新的 index.json。
  node "$ROOT/scripts/build-index.mjs" --expect "$(IFS=,; echo "${PUBLISHED[*]}")"
  if ! git -C "$ROOT" diff --quiet -- index.json; then
    git -C "$ROOT" add index.json
    git -C "$ROOT" commit -q -m "chore(index): 收录 ${PUBLISHED[*]}" -- index.json
    echo "⚠ 已提交 index.json，记得 git push origin main"
  fi
fi
