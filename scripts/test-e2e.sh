#!/usr/bin/env bash
# Installs the image $IMG and the chart in a Kind cluster of its own, and checks that the page is served.
# Run it with `mise run test-e2e`, which builds the image first. Never touches the current kubectl context.
set -euo pipefail
cd "$(dirname "$0")/.."

cluster="${KIND_CLUSTER:?}"
image="${IMG:?}"
KUBECONFIG=$(mktemp)
export KUBECONFIG
created=false
forward=

finish() {
  status=$?
  if ((status != 0)); then
    kubectl get all,dashboards,tiles || true
    kubectl describe pods || true
    kubectl logs deployment/kubepage || true
  fi
  [[ -z "$forward" ]] || kill "$forward" 2>/dev/null || true
  # A cluster that was there before is kept, for faster runs.
  if $created; then kind delete cluster --name "$cluster"; fi
  rm -f "$KUBECONFIG"
  exit "$status"
}
trap finish EXIT

if kind get clusters 2>/dev/null | grep -qx "$cluster"; then
  kind export kubeconfig --name "$cluster"
else
  created=true
  kind create cluster --name "$cluster" --wait 90s
fi

kind load docker-image "$image" --name "$cluster"
kubectl create secret generic kubepage --from-literal INFISICAL_IDENTITY_ID=example \
  --dry-run=client --output yaml | kubectl apply -f -
helm upgrade --install kubepage chart \
  --set controllers.main.containers.main.image.repository="${image%:*}" \
  --set controllers.main.containers.main.image.tag="${image##*:}" \
  --set 'readableSecrets.default={kubepage}' \
  --set infisical.url=http://localhost:1 \
  --set infisical.identityIdSecretRef.name=kubepage \
  --set infisical.identityIdSecretRef.key=INFISICAL_IDENTITY_ID
kubectl apply --server-side -f config/examples
kubectl apply --server-side -f - <<'EOF'
apiVersion: kubepage.maverickd650.dev/v1alpha1
kind: Tile
metadata:
  name: infisical
spec:
  group: Test
  name: Infisical
  widget:
    infisical: {}
EOF
kubectl rollout status deployment/kubepage --timeout 90s
kubectl wait --for condition=Ready dashboard/home --timeout 30s

kubectl port-forward service/kubepage 3000 &
forward=$!
curl --fail --silent --retry 10 --retry-connrefused http://localhost:3000/ | grep '<div id="root">'
curl --fail --silent http://localhost:3000/api/page | jq --exit-status '.page.groups | length > 0'
# There is no Infisical to answer, but getting as far as asking it takes a service account token that can be read.
timeout 60 grep --max-count 1 "Can't connect" < <(curl --no-buffer --silent http://localhost:3000/api/events)
