import { useEffect, useState } from "react";
import type { PageMessage, WidgetsMessage } from "../shared/page";

/** The current page and its widgets' numbers, kept up to date by the server while someone can see them. */
export function usePage(): {
  message: PageMessage | undefined;
  widgets: WidgetsMessage;
} {
  const [message, setMessage] = useState<PageMessage>();
  const [widgets, setWidgets] = useState<WidgetsMessage>({
    tiles: {},
    header: {},
    monitors: {},
  });

  useEffect(() => {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let version: string | undefined;
    const connect = () => {
      const opened = new EventSource("/api/events");
      source = opened;
      opened.addEventListener("version", (event) => {
        // The server was upgraded while this page was open.
        if (version && version !== event.data) window.location.reload();
        version = event.data;
      });
      opened.addEventListener("page", (event) =>
        setMessage(JSON.parse(event.data)),
      );
      opened.addEventListener("widgets", (event) =>
        setWidgets(JSON.parse(event.data)),
      );
      opened.onerror = () => {
        // The browser reconnects by itself after a dropped connection, but gives up on an HTTP error.
        if (opened.readyState === EventSource.CLOSED)
          retry = setTimeout(connect, 5_000);
      };
    };
    const disconnect = () => {
      clearTimeout(retry);
      source?.close();
      source = undefined;
    };
    // The server asks the apps for numbers for as long as a page is connected, so a hidden one is not.
    const follow = () => {
      disconnect();
      if (document.visibilityState !== "hidden") connect();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      disconnect();
    };
  }, []);

  return { message, widgets };
}
