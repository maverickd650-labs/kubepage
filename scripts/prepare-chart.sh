#!/usr/bin/env bash
# Fetches the common chart, and makes the schema that Helm checks kubepage's values with from the common
# chart's own. Helm can't refer to a schema in another chart. Run it before any other helm command.
set -euo pipefail
cd "$(dirname "$0")/../chart"

[[ "${1:-}" == --offline ]] || helm dependency build .
tar -xzOf charts/common-*.tgz common/values.schema.json | jq '
  del(."$id")
  | .properties.common = { type: "object" }
  | .properties.secretNamespaces = {
      type: "array", uniqueItems: true, items: { type: "string", minLength: 1 }
    }
  | .additionalProperties = false
' > values.schema.json
