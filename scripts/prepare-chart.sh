#!/usr/bin/env bash
# Fetches the common chart, and makes the schema that Helm checks kubepage's values with from the common
# chart's own. Helm can't refer to a schema in another chart. Run it before any other helm command.
set -euo pipefail
cd "$(dirname "$0")/../chart"

[[ "${1:-}" == --offline ]] || helm dependency build .
# Checked here because helm trusts whatever the registry has under the version in Chart.yaml. After changing
# that version, put the sha256 of the new charts/common-*.tgz here.
echo "f997b3af4b25bf3139f4c62f1ff26fe6577e6bf9517091a44d0e321934248b9a  $(echo charts/common-*.tgz)" |
  shasum -a 256 --check --quiet
tar -xzOf charts/common-*.tgz common/values.schema.json | jq '
  del(."$id")
  | .properties.common = { type: "object" }
  | .properties.secretNamespaces = {
      type: "array", uniqueItems: true, items: { type: "string", minLength: 1 }
    }
  | .additionalProperties = false
' > values.schema.json
