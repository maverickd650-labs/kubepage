#!/usr/bin/env bash
# Installs mise, from a pinned release and with its checksum verified, then the tools it pins.
set -euo pipefail

version=v2026.12.20
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "No mise release for $(uname -m)" >&2; exit 1 ;;
esac

if ! command -v mise >/dev/null; then
  asset="mise-$version-linux-$arch"
  download=$(mktemp -d)
  trap 'rm -rf "$download"' EXIT
  for file in "$asset" SHASUMS256.txt; do
    curl -fsSL -o "$download/$file" "https://github.com/jdx/mise/releases/download/$version/$file"
  done
  (cd "$download" && grep -E " (\./)?$asset\$" SHASUMS256.txt | sha256sum --check --strict)
  install -D -m 755 "$download/$asset" "$HOME/.local/bin/mise"
  export PATH="$HOME/.local/bin:$PATH"
fi

# shellcheck disable=SC2016 # for .bashrc to expand
grep -q 'mise activate bash' ~/.bashrc 2>/dev/null ||
  echo 'export PATH="$HOME/.local/bin:$PATH"; eval "$(mise activate bash)"' >> ~/.bashrc

mise trust --yes
mise install --locked
mise run deps
