import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import type { PageFeed } from "./page-feed";

const heartbeat = 20_000;

export function createApp(feed: PageFeed, webRoot: string): Hono {
  const app = new Hono();
  // HSTS is a choice for whoever terminates TLS.
  app.use(secureHeaders({ strictTransportSecurity: false }));

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/readyz", (c) => (feed.latest ? c.text("ok") : c.text("resources not read yet", 503)));

  app.get("/api/page", (c) => {
    if (!feed.latest) return c.json({ error: "resources not read yet" }, 503);
    c.header("Cache-Control", "no-store");
    return c.body(feed.latest, 200, { "Content-Type": "application/json" });
  });

  // Sends the page on connect and again on every change.
  app.get("/api/events", (c) => {
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      let pending = feed.latest;
      let wake = () => {};
      const unsubscribe = feed.subscribe((message) => {
        pending = message;
        wake();
      });
      stream.onAbort(() => {
        unsubscribe();
        wake();
      });
      while (!stream.aborted) {
        if (pending) {
          const data = pending;
          pending = undefined;
          await stream.writeSSE({ data });
          continue;
        }
        let timer: NodeJS.Timeout | undefined;
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(resolve, heartbeat);
        });
        clearTimeout(timer);
        if (!pending && !stream.aborted) await stream.write(": keep-alive\n\n");
      }
    });
  });

  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("*", serveStatic({ root: webRoot }));
  return app;
}
