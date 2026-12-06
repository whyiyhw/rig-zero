#!/usr/bin/env bash
set -euo pipefail

# Deploy dist/ to Cloudflare Pages project "rig-zero" (https://rig-zero.pages.dev)
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

PROJECT_NAME="${CF_PAGES_PROJECT:-rig-zero}"
if [[ -n "${CF_PAGES_BRANCH:-}" ]]; then
  BRANCH_NAME="${CF_PAGES_BRANCH}"
else
  BRANCH_NAME="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"
  if [[ -z "${BRANCH_NAME}" || "${BRANCH_NAME}" == "HEAD" ]]; then
    BRANCH_NAME="main"
  fi
fi

# Ensure node/npm is in PATH (matches scripts/run-gate.sh nvm + Homebrew discovery)
export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"
if ! command -v node >/dev/null 2>&1; then
  if [[ -s "${HOME}/.nvm/nvm.sh" ]]; then
    # shellcheck disable=SC1091
    source "${HOME}/.nvm/nvm.sh" >/dev/null 2>&1 || true
  fi
fi
if ! command -v node >/dev/null 2>&1 && [[ -d "${HOME}/.nvm/versions/node" ]]; then
  latest_node_bin="$(ls -d "${HOME}/.nvm/versions/node"/v*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "${latest_node_bin}" ]]; then
    export PATH="${latest_node_bin}:${PATH}"
  fi
fi

# Always pass the build + budget + compliance gate before deploying
bash "${ROOT_DIR}/scripts/run-gate.sh" build-budget

# Locate wrangler binary (prefer global PATH, then cached npx wrangler, fallback to npx)
WRANGLER_CMD=()
if command -v wrangler >/dev/null 2>&1; then
  WRANGLER_CMD=("$(command -v wrangler)")
else
  cached_wrangler="$(ls -t "${HOME}"/.npm/_npx/*/node_modules/.bin/wrangler 2>/dev/null | head -n 1 || true)"
  if [[ -n "${cached_wrangler}" && -x "${cached_wrangler}" ]]; then
    WRANGLER_CMD=("${cached_wrangler}")
  else
    WRANGLER_CMD=(npx --yes wrangler)
  fi
fi

echo "[deploy-cf] Deploying dist/ -> Cloudflare Pages (${PROJECT_NAME}, branch=${BRANCH_NAME})"
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy \
  CI=true WRANGLER_SEND_METRICS=false \
  "${WRANGLER_CMD[@]}" pages deploy dist \
  --project-name="${PROJECT_NAME}" \
  --branch="${BRANCH_NAME}" \
  --commit-dirty=true
