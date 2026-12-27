import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/server/app";
import { Feed } from "../src/server/feed";

const app = () => {
  const page = new Feed(() => ({ page: null }));
  page.refresh();
  const onWatched = vi.fn();
  return { onWatched, app: createApp({ page, widgets: new Feed(() => undefined), suggest: async () => [], onWatched }, "none") };
};

describe("the server", () => {
  it("tells the browser to run only its own scripts", async () => {
    const policy = (await app().app.request("/api/page")).headers.get("Content-Security-Policy");
    expect(policy).toContain("default-src 'self'");
    expect(policy).not.toMatch(/script-src|unsafe-eval/);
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
});
