import { afterAll, beforeAll, expect } from "vitest";
import { ApiServer } from "../api-server";
import { dashboard, it, tile } from "./cluster";

/** What is wrong with it, the resource, and what the API server's message must contain. */
type Rejected = [string, object, string];

const tiles: Rejected[] = [
  [
    "an unknown field",
    tile("bad", { group: "A", descripton: "x" }),
    "descripton",
  ],
  [
    "a missing group",
    tile("bad", { href: "https://example.com" }),
    "spec.group",
  ],
  [
    "both href and routeRef",
    tile("bad", {
      group: "A",
      href: "https://example.com",
      routeRef: { name: "a" },
    }),
    "set href or routeRef, not both",
  ],
  [
    "a link that is not http",
    tile("bad", { group: "A", href: "javascript:alert(1)" }),
    "spec.href",
  ],
  [
    "an unknown app",
    tile("bad", { group: "A", widget: { mealy: {} } }),
    "mealy",
  ],
  [
    "two apps in one widget",
    tile("bad", {
      group: "A",
      widget: {
        stash: { url: "http://a" },
        prometheus: { url: "http://b" },
      },
    }),
    "spec.widget",
  ],
  [
    "an app without its key",
    tile("bad", { group: "A", widget: { mealie: { url: "http://a" } } }),
    "apiKeySecretRef",
  ],
  [
    "a key written in the Tile",
    tile("bad", {
      group: "A",
      widget: { mealie: { url: "http://a", apiKey: "x" } },
    }),
    "apiKey",
  ],
  [
    "TrueNAS without encryption",
    tile("bad", {
      group: "A",
      widget: {
        truenas: {
          url: "http://nas",
          apiKeySecretRef: { name: "a", key: "b" },
        },
      },
    }),
    "url",
  ],
  [
    "a namespace that can't exist",
    tile("bad", {
      group: "A",
      widget: {
        mealie: {
          url: "http://a",
          apiKeySecretRef: { name: "a", key: "b", namespace: "A/b" },
        },
      },
    }),
    "namespace",
  ],
  [
    "a status code that does not exist",
    tile("bad", {
      group: "A",
      monitor: { url: "http://a", upCodes: [42] },
    }),
    "upCodes",
  ],
  [
    "a range that is not one",
    tile("bad", {
      group: "A",
      monitor: { url: "http://a", upCodes: ["2xx"] },
    }),
    "upCodes",
  ],
  [
    "a range that ends before it starts",
    tile("bad", {
      group: "A",
      monitor: { url: "http://a", upCodes: [404, "299-200"] },
    }),
    "a range starts with its lowest code",
  ],
  [
    "an unknown Stash number",
    tile("bad", {
      group: "A",
      widget: { stash: { url: "http://a", show: ["scense"] } },
    }),
    "show",
  ],
  [
    "a Secret name that is a path",
    tile("bad", {
      group: "A",
      widget: {
        mealie: {
          url: "http://a",
          apiKeySecretRef: { name: "..", key: "key" },
        },
      },
    }),
    "apiKeySecretRef.name",
  ],
];

const dashboards: Rejected[] = [
  ["an unknown colour", dashboard({ color: "slat" }, "bad"), "spec.color"],
  [
    "two widgets in one entry",
    dashboard({ header: [{ search: {}, datetime: {} }] }, "bad"),
    "spec.header[0]",
  ],
  [
    "weather without a place",
    dashboard({ header: [{ weather: { latitude: 1 } }] }, "bad"),
    "longitude",
  ],
  [
    "a place that is not on Earth",
    dashboard({ header: [{ weather: { latitude: 91, longitude: 0 } }] }, "bad"),
    "latitude",
  ],
  ["an unknown widget", dashboard({ header: [{ serch: {} }] }, "bad"), "serch"],
  [
    "custom search without an address",
    dashboard({ header: [{ search: { provider: "custom" } }] }, "bad"),
    "set url when provider is custom",
  ],
  [
    "a group inside one that is not there",
    dashboard({ groups: [{ name: "A", parent: "B" }] }, "bad"),
    "parent must be another group",
  ],
  [
    "groups three deep",
    dashboard(
      {
        groups: [
          { name: "A" },
          { name: "B", parent: "A" },
          { name: "C", parent: "B" },
        ],
      },
      "bad",
    ),
    "parent must be another group",
  ],
  [
    "a group inside itself",
    dashboard({ groups: [{ name: "A", parent: "A" }] }, "bad"),
    "parent must be another group",
  ],
  [
    "a background that is more than there",
    dashboard(
      { background: { image: "https://a/b.jpg", opacity: 140 } },
      "bad",
    ),
    "opacity",
  ],
  [
    "the same group twice",
    dashboard({ groups: [{ name: "A" }, { name: "A" }] }, "bad"),
    "duplicate",
  ],
];

let api: ApiServer;
beforeAll(async () => {
  api = await ApiServer.start();
}, 60_000);
afterAll(() => api?.stop());

it.each([...tiles, ...dashboards])(
  "the resource definitions reject %s",
  async (_, resource, message) => {
    await expect(api.apply(resource)).rejects.toThrow(message);
  },
);
