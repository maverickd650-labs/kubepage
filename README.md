# kubepage

[![codecov](https://codecov.io/gh/maverickd650-labs/kubepage/graph/badge.svg)](https://codecov.io/gh/maverickd650-labs/kubepage)
[![Tests](https://github.com/maverickd650-labs/kubepage/actions/workflows/test.yml/badge.svg)](https://github.com/maverickd650-labs/kubepage/actions/workflows/test.yml)
[![Lint](https://github.com/maverickd650-labs/kubepage/actions/workflows/lint.yml/badge.svg)](https://github.com/maverickd650-labs/kubepage/actions/workflows/lint.yml)
[![Latest release](https://img.shields.io/github/v/release/maverickd650-labs/kubepage)](https://github.com/maverickd650-labs/kubepage/releases)
[![License](https://img.shields.io/github/license/maverickd650-labs/kubepage)](LICENSE)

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
  routeRef: # link to this HTTPRoute's hostname
    name: mealie
  podLabels: # show whether these pods are ready
    app.kubernetes.io/name: mealie
```

Use `href` in place of `routeRef` for anything without an HTTPRoute, such as a router.

The API server rejects misspelled fields and invalid values, and `kubectl explain tile.spec` lists what
is available. Open pages update by themselves when a resource changes. There is a page to start from in
[config/examples](config/examples).

## App widgets

A Tile can show live numbers from its app. Set one app under `widget`, and name the Secret that holds its key:

```yaml
spec:
  widget:
    mealie:
      url: http://mealie.default.svc:9000 # as kubepage reaches it, not your browser
      apiKeySecretRef:
        name: kubepage
        key: MEALIE_API_KEY
        namespace: default # only if it is not the Tile's own
```

One Secret can hold the keys of every app, or each app can have its own. kubepage may only read the Secrets
that you [list when you install it](#install).

| Widget             | Shows                                                                    | Needs, besides `url`                                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mealie`           | Recipes, users, categories, tags                                         | API token                                                                                                                                                                                                                                       |
| `linkwarden`       | Links, collections, tags                                                 | Access token                                                                                                                                                                                                                                    |
| `paperlessngx`     | Documents in the inbox and in total                                      | API token                                                                                                                                                                                                                                       |
| `plex`             | Streams, films, shows, albums                                            | `X-Plex-Token`                                                                                                                                                                                                                                  |
| `stash`            | Scenes, images, galleries, performers, or up to four others under `show` | API key, if Stash has a login                                                                                                                                                                                                                   |
| `filebrowser`      | Free, used and total space                                               | API token of [File Browser Quantum](https://github.com/gtsteffaniak/filebrowser). The original File Browser is not supported. Set `source` to show one source: by default they are added up, which counts a disk that they share more than once |
| `pocketid`         | Users, groups, clients, sign-ins in the last 24 hours                    | API key of an administrator, with the scopes `users:read`, `groups:read`, `clients:read` and `audit-logs:read`. Pocket ID 3 or later                                                                                                            |
| `grafana`          | Dashboards, data sources, alert rules, firing alerts                     | `credentialsSecretRef` instead, to a Secret with the `username` and `password` of a server admin, or other keys that you name in `usernameKey` and `passwordKey`                                                                                |
| `unifi`            | Uptime, internet connection, clients                                     | API key of a UniFi OS console, and `insecureSkipVerify: true` if its certificate is self-signed                                                                                                                                                 |
| `cloudflared`      | Tunnel status and how long it has been connected                         | No `url`, but `accountId`, `tunnelId` and an API token with Cloudflare Tunnel Read                                                                                                                                                              |
| `prometheus`       | Scrape targets up, down and in total                                     | Nothing                                                                                                                                                                                                                                         |
| `prometheusQuery`  | The answers to up to four queries of your own                            | `queries`, each with a `label`, a `query` that gives one number, and a `format`                                                                                                                                                                 |
| `homeassistant`    | People at home, lights and switches that are on                          | Long-lived access token of an administrator, which Home Assistant asks for to count these                                                                                                                                                       |
| `truenas`          | CPU load, uptime, alerts                                                 | API key, TrueNAS 25.04 or later, and an `https` address. From TrueNAS 28 also the `username` that the key belongs to. `insecureSkipVerify: true` if its certificate is self-signed                                                              |
| `externalSecrets`  | ExternalSecrets in total, synced and failing, time since the last sync   | No `url`, but a `clusterSecretStore` and [a permission](#external-secrets)                                                                                                                                                                      |
| `renovateOperator` | Repositories, open pull requests, updates to approve, failed runs        | Nothing, but the [Renovate Operator](https://github.com/mogenius/renovate-operator) must allow anonymous reading if it has a login. A repository in two of its jobs counts twice                                                                |
| `alertmanager`     | Alerts that are firing, critical, a warning, silenced                    | Nothing. Inhibited alerts and those with the severity `none`, such as the Watchdog of kube-prometheus-stack, are left out                                                                                                                       |
| `garage`           | Buckets, objects, their size, space left                                 | The address of the admin API, port 3903 by default, and an [admin token](https://garagehq.deuxfleurs.fr/documentation/reference-manual/admin-api/) with the scope `GetClusterStatistics`. Garage 2.3 or later                                   |
| `smtp2go`          | Emails sent and left in the monthly cycle                                | No `url`, but an API key with permission for `/stats/email_cycle` only. Without it the tile says `HTTP 400`. Set `region` to `us`, `eu`, `eu2` or `au` to choose which of SMTP2GO's servers to ask                                              |

Numbers refresh every 30 seconds, and only while someone has the page showing: a browser tab in the background
does not count. A changed Secret is picked up within a minute. Keys stay on the server: the browser only gets
the numbers, or a short error.

Anyone who may create a Tile, in any namespace that kubepage reads them from, can have it send any Secret it
may read to an address they choose. So list only Secrets made for kubepage, and grant creating Tiles as you would
grant reading those. `TILE_NAMESPACES` limits where Tiles count. They can also have it send requests to
any address it can reach, inside the cluster too, and learn whether something answers.

### External Secrets

This counts the ExternalSecrets of one ClusterSecretStore, in every namespace:

```yaml
spec:
  widget:
    externalSecrets:
      clusterSecretStore: vault
```

It asks the Kubernetes API, not the store, so there is no key. It needs a permission that the chart only gives with
`listExternalSecrets: true`: to list ExternalSecrets in the whole cluster. Kubernetes can't limit that to one store.
kubepage asks the API server for only those of the store in the Tile, and the browser gets only the numbers. Without
the permission, the Tile is not `Ready` and its reason is `ExternalSecretsForbidden`.

An ExternalSecret holds the names of keys in the store, and any templates with whatever is typed into them. The values
from the store are in the Secret that it makes, which the permission does not cover.

An ExternalSecret counts by its `spec.secretStoreRef`. One that names the store only for single entries, under
`sourceRef`, does not count.

## Monitors

A Tile can show whether an address answers, for things that have no pods or to check the way in:

```yaml
spec:
  monitor:
    url: https://nas.example.com
    upCodes: [200-299, 404] # only if the default does not suit the app
```

It is asked every 30 seconds while a page is open. `upCodes` are the HTTP status codes that count as
up. The default is `[200-403, 429]`, so an app that asks to sign in or turns the check away is up, and
one that answers 404 or a server error is down.

If the certificate of an `https` address is not trusted, the page says so in place of up or down. For a
self-signed one, set `insecureSkipVerify: true` beside `url`, or use an `http` address inside the cluster.

## Colours and header style

```yaml
spec:
  theme: dark # or light. auto, the default, follows the browser
  color: emerald # slate if left out
  headerStyle: boxedWidgets
```

`color` tints the whole page: the text, the cards and what is behind them. It is one of Tailwind's palettes:

- Greys: `slate`, `gray`, `zinc`, `neutral`, `stone`
- Colours: `red`, `orange`, `amber`, `yellow`, `lime`, `green`, `emerald`, `teal`, `cyan`, `sky`, `blue`, `indigo`,
  `violet`, `purple`, `fuchsia`, `pink`, `rose`

| `headerStyle`  | The [header widgets](#header-widgets) are |
| -------------- | ----------------------------------------- |
| `underlined`   | Above a line. The default                 |
| `boxed`        | Together in one card                      |
| `clean`        | On the page, with no line or card         |
| `boxedWidgets` | Each in a card of its own                 |

## Layout

```yaml
spec:
  background:
    image: https://example.com/hills.jpg # loaded by the browser
    opacity: 40 # how strongly it shows, in percent
  fullWidth: true
  equalHeights: true # for tiles that are side by side
  groups:
    - name: Media
      showName: false # no heading
      style: row
      columns: 2 # two groups side by side
    - name: Video
      parent: Media
    - name: Books
      parent: Media
```

Groups go one level deep. A group appears once it has a Tile or a bookmark. One that only a Tile names needs no
entry here, and comes after those that have one.

### Tabs

Give groups a `tab` to spread them over tabs:

```yaml
spec:
  groups:
    - name: Favourites # no tab, so it shows on every one
    - name: Media
      tab: Apps
    - name: Home
      tab: Apps
    - name: Network
      tab: System
```

The tabs are in the order that `groups` first names them, and the page opens on the first. A group inside another
is on its parent's tab, whatever its own `tab` says. Each tab has its own address to link to, such as
`https://home.example.com/#System`.

### Bookmarks

Bookmarks are plain links, smaller than a Tile, and are written in the Dashboard itself:

```yaml
spec:
  groups:
    - name: Reading
      tab: Apps
      style: row
      columns: 3
  bookmarks:
    - group: Reading # one of the groups above, so these show there
      links:
        - name: Hacker News
          href: https://news.ycombinator.com
          abbreviation: HN # shown in place of an icon
    - group: Developer # not one of them, so this goes below the tiles, on every tab
      links:
        - name: GitHub
          href: https://github.com
          icon: mdi-github # as in a Tile
```

With neither `icon` nor `abbreviation`, a bookmark shows the first two letters of its name.

## Quick launch

Start typing anywhere on the page, or press Ctrl+K (⌘K on a Mac), to find a tile or bookmark on any tab. Enter opens
the first one, and the arrow keys choose another. Ctrl+Enter (⌘Enter on a Mac) opens the chosen one in a new browser
tab, as does a Ctrl+click. If the header has a search box, the last choice searches the web with it. Touchscreens have
a button for it in the bottom right corner. Set `quickLaunch: false` in the Dashboard to turn it off.

## Header widgets

List them under `header` in the Dashboard, in the order to show them:

```yaml
spec:
  header:
    - cluster: # CPU and free memory. Needs metrics-server
        nodes: true # each node too
    - longhorn: {} # free and total disk space
    - weather: # from open-meteo.com, no key needed
        label: London
        latitude: 51.5
        longitude: -0.13
    - search:
        suggestionsUrl: https://search.example.com/autocompleter?q= # optional
    - datetime: {}
```

With `suggestionsUrl`, what is typed in the search box goes to that address, by way of the server.

The server asks Open-Meteo for the weather, at most every 15 minutes and only while a page is open. The
coordinates are not sent to the browser.

## Ready

Both resources have a `Ready` condition, so Flux can wait for them. It is `False` when something the Tile
refers to is missing, such as its Dashboard, or when kubepage may not read a Secret or list the ExternalSecrets that
its widget needs. The reason says what. It does not turn `False` because an app is down.

## Status

Early. The page, header, tabs, themes, bookmarks, quick launch, HTTPRoute links, pod status and monitors work.
The tests run the widgets against stand-ins for the apps. Most widgets are also in use with the real ones.
`filebrowser`, `pocketid`, `alertmanager` and `garage` were tried once with File Browser Quantum 2.1.1, Pocket ID
3.4.0, Alertmanager 0.35.1 and Garage 2.6.0. `smtp2go` follows SMTP2GO's documentation and
has not been tried yet.

## Install

```sh
helm install kubepage oci://ghcr.io/maverickd650-labs/charts/kubepage \
  --namespace default --set 'readableSecrets.default={kubepage}'
```

kubepage has no login: whoever can reach it sees the page. Put it behind a gateway that asks for one if that
matters.

The page appears once there is a Dashboard named `home` in the same namespace. The chart gives kubepage the
permissions listed [below](#permissions). List the Secrets with the keys of your apps under `readableSecrets`,
by namespace: kubepage can't read any other. The chart is built on the
[bjw-s common chart](https://github.com/bjw-s-labs/helm-charts), so all of its values work.
[chart/values.yaml](chart/values.yaml) has the defaults.

With Flux, which can also check that the chart was built here:

```yaml
apiVersion: source.toolkit.fluxcd.io/v1
kind: OCIRepository
metadata:
  name: kubepage
spec:
  interval: 1h
  url: oci://ghcr.io/maverickd650-labs/charts/kubepage
  ref:
    tag: 0.6.1 # x-release-please-version
  layerSelector:
    mediaType: application/vnd.cncf.helm.chart.content.v1.tar+gzip
    operation: copy
  verify:
    provider: cosign
    matchOIDCIdentity:
      - issuer: ^https://token\.actions\.githubusercontent\.com$
        subject: ^https://github\.com/maverickd650-labs/kubepage/\.github/workflows/release\.yml@refs/tags/v.*$
---
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: kubepage
spec:
  interval: 1h
  chartRef:
    kind: OCIRepository
    name: kubepage
  upgrade:
    crds: CreateReplace # Helm itself never updates resource definitions
  values:
    readableSecrets:
      default: [kubepage]
    route:
      main:
        enabled: true
        hostnames: [home.example.com]
        parentRefs:
          - name: internal
            namespace: network
```

To use the chart from a clone, run `scripts/prepare-chart.sh` first.

To release, merge the pull request that release-please keeps open. It makes the tag, which publishes the image, for
amd64 and arm64, and the chart, both signed. The published chart pins the image to its digest.

## Run it locally

This uses your current `kubectl` context, and needs Node 26 or later.

```sh
kubectl apply --server-side -f config/crds
kubectl apply --server-side -f config/examples
npm ci && npm run build
DASHBOARD_NAMESPACE=default npm start   # http://localhost:3000
```

| Variable              | Default                             | Meaning                                       |
| --------------------- | ----------------------------------- | --------------------------------------------- |
| `DASHBOARD_NAME`      | `home`                              | The Dashboard to show                         |
| `DASHBOARD_NAMESPACE` | the pod's namespace, else `default` | Where that Dashboard is                       |
| `TILE_NAMESPACES`     | all                                 | Comma-separated namespaces to read Tiles from |
| `PORT`                | `3000`                              |                                               |

## Permissions

| API group                   | Resources                           | Verbs           |
| --------------------------- | ----------------------------------- | --------------- |
| `kubepage.maverickd650.dev` | `dashboards`, `tiles`               | `list`, `watch` |
| `kubepage.maverickd650.dev` | `dashboards/status`, `tiles/status` | `patch`         |
| `gateway.networking.k8s.io` | `httproutes`                        | `list`, `watch` |
| core                        | `pods`                              | `list`, `watch` |
| core                        | `secrets`                           | `get`           |
| core                        | `nodes`                             | `list`          |
| `metrics.k8s.io`            | `nodes`                             | `list`          |
| `longhorn.io`               | `nodes`                             | `list`          |
| `external-secrets.io`       | `externalsecrets`                   | `list`          |

Only the first two are always needed. Leave out any other and the page still works, without the links,
status or widgets that depend on it. The chart gives the last one only with `listExternalSecrets: true`.
It asks the API server whether it has that one, which Kubernetes lets every account do for itself.
A Tile whose Dashboard does not exist is only reported if kubepage may list Dashboards in every namespace. Give
the `secrets` permission with a Role that names the Secrets under `resourceNames`, not cluster-wide.

## Icons

| `icon`                           | From                                                                       |
| -------------------------------- | -------------------------------------------------------------------------- |
| `plex`, `plex.svg`, `plex.webp`  | [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons)          |
| `sh-plex`, `sh-plex.svg`         | [selfh.st/icons](https://selfh.st/icons/)                                  |
| `si-plex`, `si-plex-#e5a00d`     | [Simple Icons](https://simpleicons.org), in the page's colours or your own |
| `mdi-movie`, `mdi-movie-#e5a00d` | [Material Design Icons](https://pictogrammers.com/library/mdi/), likewise  |
| `https://…`                      | Anywhere                                                                   |

The browser loads them from the jsDelivr CDN, unless a full address is given.

## Develop

[mise](https://mise.jdx.dev) installs the tools and runs the tasks, here and in CI:

```sh
mise install
mise run test               # downloads a Kubernetes API server and Chromium for the tests the first time
mise run lint-fix && mise run typecheck
npm run dev:server          # and, in a second terminal:
npm run dev:web
npm test -- --coverage      # also lists the lines that no test runs
```

CI fails when a change brings coverage below the limits in [vitest.config.ts](vitest.config.ts).

Fields are declared in [src/crds](src/crds), and those of each app widget beside its code in
[src/server/widgets/apps](src/server/widgets/apps). Run `mise run generate` after changing them.
[CONTRIBUTING.md](.github/CONTRIBUTING.md) has the rest.

## License

MIT. See [LICENSE](LICENSE).
