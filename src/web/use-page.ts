import { useEffect, useState } from "react";
import type { PageMessage, WidgetsMessage } from "../shared/page";

/** The current page and its widgets' numbers, kept up to date by the server. */
export function usePage(): { message: PageMessage | undefined; widgets: WidgetsMessage } {
  const [message, setMessage] = useState<PageMessage>();
  const [widgets, setWidgets] = useState<WidgetsMessage>({ tiles: {}, header: {}, monitors: {} });

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let version: string | undefined;
    const connect = () => {
      source = new EventSource("/api/events");
      source.addEventListener("version", (event) => {
        // The server was upgraded while this page was open.
        if (version && version !== event.data) window.location.reload();
        version = event.data;
      });
      source.addEventListener("page", (event) => setMessage(JSON.parse(event.data)));
      source.addEventListener("widgets", (event) => setWidgets(JSON.parse(event.data)));
      source.onerror = () => {
        // The browser reconnects by itself after a dropped connection, but gives up on an HTTP error.
        if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, 5_000);
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, []);

  return { message, widgets };
}
