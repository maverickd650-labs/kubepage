import { describe, expect, it } from "vitest";
import type { TileSpec } from "../src/crds/tile";
import type { Pod, Status } from "../src/server/kinds";
import { resolveTile } from "../src/server/resolve-tile";
import { nextStatus } from "../src/server/status";

const tile = (spec: Partial<TileSpec>) => ({
  metadata: { name: "app", namespace: "apps", generation: 2 },
  spec: { group: "A", ...spec },
});
const readSecret = () => undefined;
const listExternalSecrets = async () => [];
const mayListExternalSecrets = () => true;
const route = (hostnames?: string[], namespace = "apps") => ({
  metadata: { name: "app", namespace },
  spec: { hostnames },
});
const pod = (
  ready: boolean,
  {
    namespace = "apps",
    phase = "Running",
    labels = { app: "x", tier: "web" },
  } = {},
): Pod => ({
  metadata: { namespace, labels },
  status: {
    phase,
    conditions: [{ type: "Ready", status: ready ? "True" : "False" }],
  },
});

describe("links", () => {
  const link = (
    spec: Partial<TileSpec>,
    routes = [route(["a.example.com"])],
  ) => {
    const { href, problem } = resolveTile(tile(spec), {
      routes,
      routesRefused: false,
      pods: [],
      readSecret,
      listExternalSecrets,
      mayListExternalSecrets,
    });
    return href ?? problem?.reason;
  };
  it.each([
    [
      "href",
      { href: "https://x.example.com" },
      undefined,
      "https://x.example.com",
    ],
    ["no link at all", {}, undefined, undefined],
    [
      "a route",
      { routeRef: { name: "app" } },
      undefined,
      "https://a.example.com/",
    ],
    [
      "http and a path",
      { routeRef: { name: "app", scheme: "http" as const, path: "/x" } },
      undefined,
      "http://a.example.com/x",
    ],
    [
      "a route in another namespace",
      { routeRef: { name: "app" } },
      [route(["a.example.com"], "other")],
      "RouteNotFound",
    ],
    [
      "a wildcard only",
      { routeRef: { name: "app" } },
      [route(["*.example.com"])],
      "RouteHasNoHostname",
    ],
    [
      "no hostnames",
      { routeRef: { name: "app" } },
      [route()],
      "RouteHasNoHostname",
    ],
  ])("%s", (_, spec, routes, expected) => {
    expect(link(spec, routes)).toBe(expected);
  });
});

describe("links while the routes can't be read", () => {
  const resolve = (routesRefused: boolean, status?: Status) => {
    const { href, problem, pending } = resolveTile(
      { ...tile({ routeRef: { name: "app" } }), status },
      {
        routes: undefined,
        routesRefused,
        pods: [],
        readSecret,
        listExternalSecrets,
        mayListExternalSecrets,
      },
    );
    return { href, reason: problem?.reason, pending };
  };
  const href = "https://a.example.com/";

  it("keeps the last link and reports nothing while trying again", () => {
    expect(resolve(false, { href, observedGeneration: 2 })).toEqual({
      href,
      pending: true,
    });
  });
  it.each([
    ["there is no last one", undefined],
    ["the Tile has changed", { href, observedGeneration: 1 }],
    [
      "it is not a web address",
      { href: "javascript:alert(1)", observedGeneration: 2 },
    ],
  ])("has no link if %s", (_, status) => {
    expect(resolve(false, status)).toEqual({ pending: true });
  });
  it("reports it once the API server refuses", () => {
    expect(resolve(true, { href, observedGeneration: 2 })).toEqual({
      reason: "RoutesUnavailable",
    });
  });
});

describe("pod status", () => {
  const status = (
    pods: Pod[] | undefined,
    podLabels: Record<string, string> | undefined = { app: "x" },
  ) =>
    resolveTile(tile({ podLabels }), {
      routes: [],
      routesRefused: false,
      pods,
      readSecret,
      listExternalSecrets,
      mayListExternalSecrets,
    }).pods;
  it.each([
    ["all ready", [pod(true), pod(true)], "running"],
    ["some ready", [pod(true), pod(false)], "partial"],
    ["none ready", [pod(false)], "down"],
    ["none at all", [], "not found"],
    ["another namespace", [pod(true, { namespace: "other" })], "not found"],
    [
      "a finished job beside a ready pod",
      [pod(true), pod(false, { phase: "Succeeded" })],
      "running",
    ],
    [
      "an evicted pod beside its ready replacement",
      [pod(false, { phase: "Failed" }), pod(true)],
      "running",
    ],
    ["nothing but failed pods", [pod(false, { phase: "Failed" })], "down"],
    ["pods that can't be read", undefined, undefined],
  ])("%s", (_, pods, expected) => {
    expect(status(pods)).toBe(expected);
  });
  it("needs every label to match", () => {
    expect(status([pod(true)], { app: "x", tier: "db" })).toBe("not found");
  });
});

describe("nextStatus", () => {
  const problem = { reason: "RouteNotFound", message: "gone" };
  const early = new Date("2026-01-01T00:00:00Z");
  const late = new Date("2026-01-02T00:00:00Z");

  it("has nothing to do when the status is already right", () => {
    const status = nextStatus(tile({}), { href: "https://a" }, early);
    expect(
      nextStatus({ ...tile({}), status }, { href: "https://a" }, late),
    ).toBeUndefined();
  });
  it("only moves the transition time when Ready changes", () => {
    const status = nextStatus(tile({}), {}, early);
    const time = (result: Parameters<typeof nextStatus>[1]) =>
      nextStatus({ ...tile({}), status }, result, late)?.conditions?.[0]
        ?.lastTransitionTime;
    expect(time({ href: "https://new" })).toBe(early.toISOString());
    expect(time({ problem })).toBe(late.toISOString());
  });
});
