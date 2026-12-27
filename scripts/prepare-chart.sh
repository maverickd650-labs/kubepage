#!/usr/bin/env bash
# Fetches the common chart, and makes the schema that Helm checks kubepage's values with from the common
# chart's own. Helm can't refer to a schema in another chart. Run it before any other helm command.
set -euo pipefail
cd "$(dirname "$0")/../chart"

if [[ "${1:-}" != --offline ]]; then
  # By digest, because helm dependency build trusts whatever the registry has under the version.
  read -r version digest < <(sed -nE 's/^ +version: ([^ ]+) # (sha256:[0-9a-f]{64})$/\1 \2/p' Chart.yaml) ||
    { echo "Chart.yaml has no version with a digest for the common chart" >&2; exit 1; }
  mkdir -p charts
  rm -f charts/common*.tgz
  helm pull "oci://ghcr.io/bjw-s-labs/helm/common:$version@$digest" --destination charts
fi
tar -xzOf charts/common*.tgz common/values.schema.json | jq '
  del(."$id")
  | .properties.common = { type: "object" }
  | .properties.readableSecrets = {
      type: "object",
      additionalProperties: {
        type: "array", minItems: 1, uniqueItems: true, items: { type: "string", minLength: 1 }
      }
    }
  | .properties.infisical = {
      type: "object",
      properties: {
        url: { type: "string", pattern: "^https?://" },
        identityId: { type: "string", minLength: 1 },
        identityIdSecretRef: {
          type: "object",
          required: ["name", "key"],
          properties: {
            name: { type: "string", minLength: 1 },
            key: { type: "string", minLength: 1 }
          },
          additionalProperties: false
        }
      },
      additionalProperties: false
    }
  | .additionalProperties = false
' > values.schema.json
