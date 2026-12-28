#!/usr/bin/env bash
# Installs the pinned Node and the npm packages in Claude Code cloud sessions, so that
# `mise run lint` and `mise run test` work from the first prompt.
set -euo pipefail

[[ "${CLAUDE_CODE_REMOTE:-}" == true ]] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}"

# From npm, because cloud sessions often can't reach mise.run.
command -v mise >/dev/null || npm install --global --no-audit --no-fund @jdxcode/mise@2026.12.20

# These sessions have no Docker, so the cluster tools are of no use there, and mise would otherwise
# download them before every task.
export MISE_DISABLE_TOOLS=helm,kind,kubectl,cosign
if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
  echo "export MISE_DISABLE_TOOLS=$MISE_DISABLE_TOOLS" >> "$CLAUDE_ENV_FILE"
  echo 'export PATH="$HOME/.local/share/mise/shims:$PATH"' >> "$CLAUDE_ENV_FILE"
fi

# Cloud sessions have a Chromium, and can't reach the address that the browser tests would download theirs from.
if [[ -n "${CLAUDE_ENV_FILE:-}" && -x /opt/pw-browsers/chromium ]]; then
  echo 'export BROWSER_PATH=/opt/pw-browsers/chromium' >> "$CLAUDE_ENV_FILE"
fi

mise trust --yes .mise/config.toml
mise install --locked
mise run deps
