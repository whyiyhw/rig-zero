#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

ensure_node() {
  export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"
  if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
    return 0
  fi
  if [ -s "${HOME}/.nvm/nvm.sh" ]; then
    set +u
    # shellcheck disable=SC1090
    source "${HOME}/.nvm/nvm.sh" >/dev/null 2>&1 || true
    set -u
  fi
  if (! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1) && [ -d "${HOME}/.nvm/versions/node" ]; then
    local latest_ver
    latest_ver="$(ls "${HOME}/.nvm/versions/node" | sort -V | tail -n 1 || true)"
    if [ -n "${latest_ver}" ] && [ -d "${HOME}/.nvm/versions/node/${latest_ver}/bin" ]; then
      export PATH="${HOME}/.nvm/versions/node/${latest_ver}/bin:${PATH}"
    fi
  fi
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "ERROR: node/npm not found in PATH or \$HOME/.nvm" >&2
    exit 1
  fi
}

ensure_deps() {
  if [ ! -f "${ROOT}/package-lock.json" ]; then
    echo "ERROR: package-lock.json missing" >&2
    exit 1
  fi
  local lock_hash current_hash=""
  if command -v shasum >/dev/null 2>&1; then
    lock_hash="$(shasum -a 256 "${ROOT}/package-lock.json" | awk '{print $1}')"
  else
    lock_hash="$(sha256sum "${ROOT}/package-lock.json" | awk '{print $1}')"
  fi
  if [ -f "${ROOT}/node_modules/.lock-hash" ]; then
    current_hash="$(cat "${ROOT}/node_modules/.lock-hash" || true)"
  fi
  if [ ! -d "${ROOT}/node_modules" ] || [ "${lock_hash}" != "${current_hash}" ]; then
    echo "[run-gate] syncing node_modules via npm ci --prefer-offline..." >&2
    npm ci --prefer-offline --no-audit --no-fund
    printf '%s' "${lock_hash}" > "${ROOT}/node_modules/.lock-hash"
  fi
}

gate="${1:-}"
if [ -z "${gate}" ]; then
  echo "Usage: bash scripts/run-gate.sh <typecheck|test|balance|build-budget>" >&2
  exit 2
fi

ensure_node
ensure_deps

case "${gate}" in
  typecheck)
    npm run typecheck
    ;;
  test)
    npm run test
    ;;
  balance)
    if [ ! -f "${ROOT}/packages/core/src/__tests__/balance.balance.test.ts" ]; then
      echo "[run-gate] SKIP: balance suite activates in Batch 1 (packages/core/src/__tests__/balance.balance.test.ts not yet created)." >&2
      exit 0
    fi
    npm run test:balance
    ;;
  build-budget)
    npm run build
    node "${ROOT}/scripts/check-budget.mjs"
    ;;
  *)
    echo "Unknown gate: ${gate}" >&2
    exit 2
    ;;
esac
