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
    set +u
    # shellcheck disable=SC1091
    source "${HOME}/.nvm/nvm.sh" >/dev/null 2>&1 || true
    set -u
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

# Locate wrangler v4 binary (prefer local ./node_modules/.bin/wrangler, then global/cached v4, fallback to npx wrangler@^4)
WRANGLER_CMD=()
is_wrangler_v4() {
  local ver
  ver="$("$1" --version 2>/dev/null || true)"
  [[ "${ver}" =~ (^|[^0-9])4\.[0-9]+ ]]
}
if [[ -x ./node_modules/.bin/wrangler ]] && is_wrangler_v4 ./node_modules/.bin/wrangler; then
  WRANGLER_CMD=(./node_modules/.bin/wrangler)
elif command -v wrangler >/dev/null 2>&1 && is_wrangler_v4 "$(command -v wrangler)"; then
  WRANGLER_CMD=("$(command -v wrangler)")
else
  for cand in "${HOME}"/.npm/_npx/*/node_modules/.bin/wrangler; do
    if [[ -x "${cand}" ]] && is_wrangler_v4 "${cand}"; then
      WRANGLER_CMD=("${cand}")
      break
    fi
  done
fi
if [[ ${#WRANGLER_CMD[@]} -eq 0 ]]; then
  WRANGLER_CMD=(npx --yes wrangler@^4)
fi

# Compile-check Pages Functions (functions/ at repo root is bundled by `pages deploy`; no writes, no network).
FN_OUT="$(mktemp -t rig0-functions.XXXXXX)"
trap 'rm -f "${FN_OUT}"' EXIT
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy \
  CI=true WRANGLER_SEND_METRICS=false \
  "${WRANGLER_CMD[@]}" pages functions build functions --outfile "${FN_OUT}" >/dev/null

echo "[deploy-cf] Deploying dist/ -> Cloudflare Pages (${PROJECT_NAME}, branch=${BRANCH_NAME})"
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy \
  CI=true WRANGLER_SEND_METRICS=false \
  "${WRANGLER_CMD[@]}" pages deploy dist \
  --project-name="${PROJECT_NAME}" \
  --branch="${BRANCH_NAME}" \
  --commit-dirty=true

# Post-deploy probe: the ghost endpoint must be live and KV-bound (source != unbound).
# Proxies are stripped explicitly and curl is told not to use one.
if [[ -n "${CF_PROBE_URL:-}" ]]; then
  PROBE_BASE="${CF_PROBE_URL}"
elif [[ "${BRANCH_NAME}" == "main" ]]; then
  PROBE_BASE="https://${PROJECT_NAME}.pages.dev"
else
  PROBE_BASE="https://${BRANCH_NAME//\//-}.${PROJECT_NAME}.pages.dev"
fi
PROBE_URL="${PROBE_BASE}/api/ghosts?round=2"
probe_source=""
for attempt in 1 2 3 4 5; do
  body="$(env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy \
    curl -sS --noproxy '*' --max-time 10 -H 'accept: application/json' "${PROBE_URL}" 2>/dev/null || true)"
  probe_source="$(printf '%s' "${body}" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{process.stdout.write(String(JSON.parse(d).source||""))}catch{}})')"
  if [[ -n "${probe_source}" ]]; then break; fi
  sleep 3
done
echo "[deploy-cf] Probe ${PROBE_URL} -> source=${probe_source:-<none>}"
if [[ -z "${probe_source}" || "${probe_source}" == "unbound" ]]; then
  echo "[deploy-cf] ERROR: /api/ghosts is not live or RIG0_GHOSTS is not bound (source=${probe_source:-none})" >&2
  exit 1
fi
