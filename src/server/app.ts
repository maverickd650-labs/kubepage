import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import type { Feed } from "./feed";

/** An event rather than a comment, so that the page can tell a quiet connection from a dead one. */
const heartbeat = 20_000;
/** Each open page takes some memory, so more than this could stop the server for everyone. */
const maxBrowsers = 500;

const contentSecurityPolicy = {
  defaultSrc: ["'self'"],
  // Icons and the background can come from any address.
  imgSrc: ["https:", "http:", "data:"],
  // The build puts small font files into the stylesheet.
  fontSrc: ["'self'", "data:"],
  styleSrc: ["'self'", "'unsafe-inline'"],
  objectSrc: ["'none'"],
  baseUri: ["'none'"],
  formAction: ["'self'"],
  frameAncestors: ["'self'"],
};

export interface Feeds {
  page: Feed;
  widgets: Feed;
  /** Suggestions for the search box. */
  suggest(words: string): Promise<string[]>;
  /** Called with true when the first browser connects, and with false when the last one leaves. */
  onWatched(watched: boolean): void;
}

export function createApp(
  { page, widgets, suggest, onWatched }: Feeds,
  webRoot: string,
): Hono {
  const version = webVersion(webRoot);
  let browsers = 0;
  const app = new Hono();
  // HSTS is a choice for whoever terminates TLS.
  app.use(
    secureHeaders({ strictTransportSecurity: false, contentSecurityPolicy }),
  );

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/readyz", (c) =>
    page.latest ? c.text("ok") : c.text("resources not read yet", 503),
  );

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
    // The page tries again after a few seconds.
    if (browsers >= maxBrowsers)
      return c.json({ error: "too many open pages" }, 503);
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      const pending = new Map<string, string>();
      // First, so that a page from before an upgrade reloads instead of drawing what it may not understand.
      if (version) pending.set("version", version);
      let wake = () => {};
      const follow = (event: string, feed: Feed) => {
        if (feed.latest) pending.set(event, feed.latest);
        return feed.subscribe((message) => {
          pending.set(event, message);
          wake();
        });
      };
      // Before anything is sent, because it takes out the numbers from the last visit.
      if (++browsers === 1) onWatched(true);
      const unsubscribe = [follow("page", page), follow("widgets", widgets)];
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
        if (!pending.size && !stream.aborted)
          await stream.writeSSE({ event: "alive", data: "" });
      }
    });
  });

  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok)
      c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("*", async (c, next) => {
    await next();
    // Browsers would otherwise keep the page for a while, and with it the scripts from before an upgrade.
    if (!c.res.headers.has("Cache-Control"))
      c.header("Cache-Control", "no-cache");
  });
  app.use("*", serveStatic({ root: webRoot, precompressed: true }));
  return app;
}

/** Changes with every build, because the page names its scripts and styles by their content. */
function webVersion(webRoot: string): string | undefined {
  try {
    return createHash("sha256")
      .update(readFileSync(join(webRoot, "index.html")))
      .digest("hex")
      .slice(0, 16);
  } catch {
    // In development Vite serves the page.
    return undefined;
  }
}
