# kubepage

A dashboard for Kubernetes that looks like [Homepage](https://gethomepage.dev) and is configured
with two custom resources. It keeps nothing on disk, so any replica can serve any request.

- A **Dashboard** describes the page: its look, header, groups and bookmarks.
- A **Tile** is one item on it, and can live in the same namespace as the app it links to.

```yaml
apiVersion: kubepage.maverickd650.dev/v1alpha1
kind: Tile
metadata:
  name: mealie
spec:
  group: Home
  name: Mealie
  description: Recipes
  icon: mdi-silverware-fork-knife
  routeRef:                             # link to this HTTPRoute's hostname
    name: mealie
  podLabels:                            # show whether these pods are ready
    app.kubernetes.io/name: mealie
```

Use `href` in place of `routeRef` for anything without an HTTPRoute, such as a router.

The API server rejects misspelled fields and invalid values, and `kubectl explain tile.spec` lists what
is available. Open pages update by themselves when a resource changes. There is a full example in
[config/examples](config/examples).

Both resources have a `Ready` condition, so Flux can wait for them. It is `False` when something the Tile
refers to is missing, and the reason says what. It does not turn `False` because an app is down.

## Status

Early. The page, header search and clock, tabs, themes, bookmarks, HTTPRoute links and pod
status work. App widgets, a container image and a Helm chart are still to come.

## Run it locally

This uses your current `kubectl` context.

```sh
kubectl apply --server-side -f config/crds
kubectl apply --server-side -f config/examples
npm ci && npm run build
DASHBOARD_NAMESPACE=default npm start   # http://localhost:3000
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `DASHBOARD_NAME` | `home` | The Dashboard to show |
| `DASHBOARD_NAMESPACE` | the pod's namespace, else `default` | Where that Dashboard is |
| `TILE_NAMESPACES` | all | Comma-separated namespaces to read Tiles from |
| `PORT` | `3000` | |

It needs these permissions:

| API group | Resources | Verbs |
| --- | --- | --- |
| `kubepage.maverickd650.dev` | `dashboards`, `tiles` | `list`, `watch` |
| `kubepage.maverickd650.dev` | `dashboards/status`, `tiles/status` | `patch` |
| `gateway.networking.k8s.io` | `httproutes` | `list`, `watch` |
| core | `pods` | `list`, `watch` |

Without the last two, the page still works but has no HTTPRoute links or pod status.

Icons are loaded by the browser from the jsDelivr CDN, unless a full address is given.

## Develop

```sh
npm run dev:server          # and, in a second terminal:
npm run dev:web
scripts/get-envtest.sh      # once, downloads a Kubernetes API server for the tests
npm run typecheck && npm test
```

Fields are declared only in [config/crds](config/crds). Run `npm run generate` after changing them.
