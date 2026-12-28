import { type Static, Type } from "typebox";
import { address, choice, flag, icon, namespace, text } from "./fields";

const search = Type.Object(
  {
    provider: Type.Optional(
      choice(["duckduckgo", "google", "bing", "brave", "custom"], {
        default: "duckduckgo",
      }),
    ),
    url: Type.Optional(
      address(
        "Address the search words are added to, for example https://search.example.com/?q=",
      ),
    ),
    suggestionsUrl: Type.Optional(
      address(
        "Address that gives suggestions while typing, with the words added to it. It has to answer in the OpenSearch format, as SearXNG's /autocompleter?q= does. The server asks it, not the browser.",
      ),
    ),
    newTab: Type.Optional(flag("Open results in a new tab.")),
  },
  {
    "x-kubernetes-validations": [
      {
        rule: "(self.provider == 'custom') == has(self.url)",
        message: "set url when provider is custom, and only then",
      },
    ],
  },
);

const datetime = Type.Object({
  dateStyle: Type.Optional(
    choice(["none", "short", "medium", "long", "full"], { default: "long" }),
  ),
  timeStyle: Type.Optional(
    choice(["none", "short", "medium"], { default: "short" }),
  ),
  hour12: Type.Optional(
    Type.Boolean({
      description:
        "Show am and pm, or 24 hours. The language decides if unset.",
    }),
  ),
  locale: Type.Optional(
    Type.String({
      description:
        "Language tag such as en-GB. The browser's language is used if unset.",
      pattern: "^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$",
      maxLength: 35,
    }),
  ),
});

const cluster = Type.Object(
  {
    label: Type.Optional(text(50, { default: "cluster" })),
    nodes: Type.Optional(flag("Show each node as well as the whole cluster.")),
  },
  { description: "CPU and memory use. Needs metrics-server." },
);

const longhorn = Type.Object(
  {
    namespace: Type.Optional(
      namespace({
        description: "Where Longhorn is installed.",
        minLength: 1,
        default: "longhorn-system",
      }),
    ),
    nodes: Type.Optional(flag("Show each node as well as the total.")),
  },
  { description: "Free and total space on Longhorn's disks." },
);

const weather = Type.Object(
  {
    latitude: Type.Number({ minimum: -90, maximum: 90 }),
    longitude: Type.Number({ minimum: -180, maximum: 180 }),
    label: Type.Optional(text(50, { description: "Name of the place." })),
    units: Type.Optional(choice(["metric", "imperial"], { default: "metric" })),
  },
  {
    description:
      "The weather now, from open-meteo.com. The server sends it the coordinates.",
  },
);

const group = Type.Object({
  name: text(100),
  showName: Type.Optional(flag("Set to false to leave out the heading.", true)),
  parent: Type.Optional(
    text(100, {
      description:
        "Name of the group to put this one in. That group's columns then count groups, and its tab applies.",
    }),
  ),
  icon: Type.Optional(icon("Written as in a Tile.")),
  tab: Type.Optional(
    text(100, {
      description:
        "Tab the group appears under. Groups without a tab show on every tab.",
    }),
  ),
  style: Type.Optional(
    choice(["column", "row"], {
      description:
        "column places the group beside others. row gives it the full width, with its tiles side by side.",
      default: "column",
    }),
  ),
  columns: Type.Optional(
    Type.Integer({
      description: "Tiles per line when style is row.",
      minimum: 1,
      maximum: 8,
      default: 4,
    }),
  ),
});

const link = Type.Object({
  name: text(100),
  href: address(),
  icon: Type.Optional(
    icon(
      "Written as in a Tile. Without an icon, the first two letters of the name are shown.",
    ),
  ),
  abbreviation: Type.Optional(
    Type.String({
      description: "Letters to show when there is no icon.",
      maxLength: 4,
    }),
  ),
});

const bookmarks = Type.Object({
  group: text(100, {
    description:
      "Give it the name of one of the groups above to show the links there, with that group's icon, tab and columns. Any other name gets a heading below the tiles.",
  }),
  links: Type.Array(link, {
    maxItems: 64,
    "x-kubernetes-list-type": "map",
    "x-kubernetes-list-map-keys": ["name"],
  }),
});

export const dashboardSpec = Type.Object({
  title: Type.Optional(
    Type.String({
      description: "Shown in the browser tab.",
      maxLength: 100,
      default: "Home",
    }),
  ),
  theme: Type.Optional(
    choice(["auto", "dark", "light"], {
      description: "auto follows the browser's setting.",
      default: "auto",
    }),
  ),
  color: Type.Optional(
    choice(
      [
        "slate",
        "gray",
        "zinc",
        "neutral",
        "stone",
        "red",
        "orange",
        "amber",
        "yellow",
        "lime",
        "green",
        "emerald",
        "teal",
        "cyan",
        "sky",
        "blue",
        "indigo",
        "violet",
        "purple",
        "fuchsia",
        "pink",
        "rose",
      ],
      {
        description: "Colour palette for the whole page.",
        default: "slate",
      },
    ),
  ),
  headerStyle: Type.Optional(
    choice(["underlined", "boxed", "clean", "boxedWidgets"], {
      default: "underlined",
    }),
  ),
  background: Type.Optional(
    Type.Object(
      {
        image: address(),
        opacity: Type.Optional(
          Type.Integer({
            description: "How strongly the picture shows, in percent.",
            minimum: 0,
            maximum: 100,
            default: 100,
          }),
        ),
      },
      {
        description: "A picture behind the page, over the page's own colour.",
      },
    ),
  ),
  fullWidth: Type.Optional(flag("Use the whole width of a wide window.")),
  equalHeights: Type.Optional(
    flag("Make tiles that are side by side equally high."),
  ),
  quickLaunch: Type.Optional(
    flag(
      "Typing anywhere on the page, or Ctrl+K, finds a tile or bookmark to open. It can also search the web, if the header has a search box.",
      true,
    ),
  ),
  header: Type.Optional(
    Type.Array(
      Type.Object(
        {
          search: Type.Optional(search),
          datetime: Type.Optional(datetime),
          cluster: Type.Optional(cluster),
          longhorn: Type.Optional(longhorn),
          weather: Type.Optional(weather),
        },
        {
          description: "Set exactly one widget.",
          minProperties: 1,
          maxProperties: 1,
        },
      ),
      {
        description: "Widgets along the top of the page, left to right.",
        maxItems: 16,
      },
    ),
  ),
  groups: Type.Optional(
    Type.Array(group, {
      description:
        "Groups in the order they appear. A Tile whose group is not listed still shows, after these.",
      maxItems: 64,
      "x-kubernetes-list-type": "map",
      "x-kubernetes-list-map-keys": ["name"],
      "x-kubernetes-validations": [
        {
          rule: "self.all(g, !has(g.parent) || self.exists(p, p.name == g.parent && !has(p.parent)))",
          message:
            "parent must be another group in this list that has no parent itself",
        },
      ],
    }),
  ),
  bookmarks: Type.Optional(
    Type.Array(bookmarks, {
      maxItems: 32,
      "x-kubernetes-list-type": "map",
      "x-kubernetes-list-map-keys": ["group"],
    }),
  ),
});

export type DashboardSpec = Static<typeof dashboardSpec>;
