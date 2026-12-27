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
  href: https://mealie.example.com
```

The API server rejects misspelled fields and invalid values, and `kubectl explain tile.spec` lists what
is available. Open pages update by themselves when a resource changes. There is a full example in
[config/examples](config/examples).

## Status

Early. The page, header search and clock, tabs, themes and bookmarks work. Links from HTTPRoutes, pod
status, app widgets, `Ready` conditions, a container image and a Helm chart are still to come.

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

It needs `list` and `watch` on `dashboards` and `tiles` in `kubepage.maverickd650.dev`.

Icons are loaded by the browser from the jsDelivr CDN, unless a full address is given.

## Develop

```sh
npm run dev:server          # and, in a second terminal:
npm run dev:web
scripts/get-envtest.sh      # once, downloads a Kubernetes API server for the tests
npm run typecheck && npm test
```

Fields are declared only in [config/crds](config/crds). Run `npm run generate` after changing them.
