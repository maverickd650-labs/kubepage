import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/server/app";
import { Feed } from "../src/server/feed";
import { textOf } from "./text-of";

const app = (webRoot = "none") => {
  const page = new Feed(() => ({ page: null }));
  page.refresh();
  const onWatched = vi.fn();
  return {
    onWatched,
    app: createApp(
      {
        page,
        widgets: new Feed(() => undefined),
        suggest: async () => [],
        onWatched,
      },
      webRoot,
    ),
  };
};

describe("the server", () => {
  it("tells the browser to run only its own scripts", async () => {
    const policy = (await app().app.request("/api/page")).headers.get(
      "Content-Security-Policy",
    );
    expect(policy).toContain("default-src 'self'");
    expect(policy).not.toMatch(/script-src|unsafe-eval/);
  });

  it("sends the compressed copy of a file to browsers that take it", async () => {
    const root = await mkdtemp(join(tmpdir(), "kubepage-"));
    try {
      await mkdir(join(root, "assets"));
      await writeFile(join(root, "assets/a.js"), "plain");
      await writeFile(join(root, "assets/a.js.br"), "small");
      const get = (encoding: string) =>
        app(root).app.request("/assets/a.js", {
          headers: { "Accept-Encoding": encoding },
        });

      const small = await get("gzip, br");
      expect(await small.text()).toBe("small");
      expect(small.headers.get("Content-Encoding")).toBe("br");
      expect(small.headers.get("Content-Type")).toContain("text/javascript");
      expect(small.headers.get("Vary")).toContain("Accept-Encoding");
      expect(small.headers.get("Cache-Control")).toContain("immutable");
      const plain = await get("identity");
      expect(await plain.text()).toBe("plain");
      expect(plain.headers.has("Content-Encoding")).toBe(false);
    } finally {
      await rm(root, { recursive: true });
    }
  });

  it("takes a limited number of open pages, and more once some have closed", async () => {
    const { app: server, onWatched } = app();
    const open = async () => {
      const response = await server.request("/api/events");
      return { status: response.status, close: () => response.body?.cancel() };
    };
    const pages = await Promise.all(Array.from({ length: 500 }, open));
    expect(new Set(pages.map(({ status }) => status))).toEqual(new Set([200]));
    expect((await open()).status).toBe(503);

    await pages[0]?.close();
    const next = await open();
    expect(next.status).toBe(200);
    await Promise.all([next, ...pages.slice(1)].map(({ close }) => close()));
    expect(onWatched.mock.calls).toEqual([[true], [false]]);
  });

  it("lets old numbers be cleared before it sends any", async () => {
    let numbers = { tiles: { plex: 1 } };
    const widgets = new Feed(() => numbers);
    widgets.refresh();
    const server = createApp(
      {
        page: new Feed(() => undefined),
        widgets,
        suggest: async () => [],
        onWatched: (watched) => {
          if (watched) numbers = { tiles: { plex: 2 } };
          widgets.refresh();
        },
      },
      "none",
    );
    const reader = textOf(await server.request("/api/events")).getReader();
    let sent = "";
    while (!sent.includes("event: widgets"))
      sent += (await reader.read()).value;
    await reader.cancel();
    expect(sent).toContain('{"plex":2}');
    expect(sent).not.toContain('{"plex":1}');
  });
});
