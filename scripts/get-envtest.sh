#!/usr/bin/env bash
# Downloads the Kubernetes API server and etcd that the cluster tests use into .envtest.
set -euo pipefail
cd "$(dirname "$0")/.."

version=1.38.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    platform=linux-amd64
    sha512=ee813fab60c2e8bcfbabf09a725f7078738fcacecefb1fb2e2e5a50799631311ee17503830f502033fc345098023c7d492420332898d573667e68417073a17c9 ;;
  Darwin-arm64)
    platform=darwin-arm64
    sha512=5b44d798b84c05793e8bf805876dbbe959de8a2ce843b1ff42e6ae1f0dd756d3e41abd84838f94f83d28f1a95f353ac4ad4ac399116abd0ab7308e05a7cbb31b ;;
  *) echo "No checksum recorded for $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac

archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
curl --fail --silent --show-error --location --output "$archive" \
  "https://github.com/kubernetes-sigs/controller-tools/releases/download/envtest-v$version/envtest-v$version-$platform.tar.gz"
echo "$sha512  $archive" | shasum -a 512 --check --quiet
mkdir -p .envtest
tar -xzf "$archive" -C .envtest --strip-components=2
echo "Ready in .envtest"
