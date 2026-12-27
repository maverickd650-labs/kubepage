import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import type { Feed } from "./feed";

const heartbeat = 20_000;

export interface Feeds {
  page: Feed;
  widgets: Feed;
  /** Suggestions for the search box. */
  suggest(words: string): Promise<string[]>;
  /** Called with true when the first browser connects, and with false when the last one leaves. */
  onWatched(watched: boolean): void;
}

export function createApp({ page, widgets, suggest, onWatched }: Feeds, webRoot: string): Hono {
  let browsers = 0;
  const app = new Hono();
  // HSTS is a choice for whoever terminates TLS.
  app.use(secureHeaders({ strictTransportSecurity: false }));

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/readyz", (c) => (page.latest ? c.text("ok") : c.text("resources not read yet", 503)));

  app.get("/api/page", (c) => {
    if (!page.latest) return c.json({ error: "resources not read yet" }, 503);
    c.header("Cache-Control", "no-store");
    return c.body(page.latest, 200, { "Content-Type": "application/json" });
  });

  app.get("/api/suggestions", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await suggest(c.req.query("q") ?? ""));
  });

  // Sends the page and the widgets' numbers on connect, and each again when it changes.
  app.get("/api/events", (c) => {
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      const pending = new Map<string, string>();
      let wake = () => {};
      const follow = (event: string, feed: Feed) => {
        if (feed.latest) pending.set(event, feed.latest);
        return feed.subscribe((message) => {
          pending.set(event, message);
          wake();
        });
      };
      const unsubscribe = [follow("page", page), follow("widgets", widgets)];
      if (++browsers === 1) onWatched(true);
      stream.onAbort(() => {
        for (const stop of unsubscribe) stop();
        if (--browsers === 0) onWatched(false);
        wake();
      });
      while (!stream.aborted) {
        const [next] = pending;
        if (next) {
          const [event, data] = next;
          pending.delete(event);
          await stream.writeSSE({ event, data });
          continue;
        }
        let timer: NodeJS.Timeout | undefined;
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(resolve, heartbeat);
        });
        clearTimeout(timer);
        if (!pending.size && !stream.aborted) await stream.write(": keep-alive\n\n");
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
