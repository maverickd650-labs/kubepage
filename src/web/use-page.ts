import { type Accessor, createSignal, onSettled } from "solid-js";
import type { PageMessage, WidgetsMessage } from "../shared/page";

const none: WidgetsMessage = { tiles: {}, header: {}, monitors: {} };

/** The current page and its widgets' numbers, kept up to date by the server while someone can see them. */
export function usePage(): {
  message: Accessor<PageMessage | undefined>;
  widgets: Accessor<WidgetsMessage>;
} {
  const [message, setMessage] = createSignal<PageMessage>();
  const [widgets, setWidgets] = createSignal(none);

  onSettled(() => {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let version: string | undefined;
    // What the page shows, and what of that the server has not sent again since the page last connected.
    let shown = none;
    let old = none;
    const connect = () => {
      const opened = new EventSource("/api/events");
      source = opened;
      // Also when the browser has reconnected by itself, perhaps to a server that has read nothing yet.
      opened.addEventListener("open", () => {
        old = shown;
      });
      opened.addEventListener("version", (event) => {
        // The server was upgraded while this page was open.
        if (version && version !== event.data) window.location.reload();
        version = event.data;
      });
      opened.addEventListener("page", (event) =>
        setMessage(JSON.parse(event.data)),
      );
      opened.addEventListener("widgets", (event) => {
        const sent: WidgetsMessage = JSON.parse(event.data);
        // The server forgets numbers while nobody looks. Dashes until it has read them again would only flicker.
        shown = {
          tiles: { ...old.tiles, ...sent.tiles },
          header: { ...old.header, ...sent.header },
          monitors: { ...old.monitors, ...sent.monitors },
        };
        // One that the server has sent and then drops has changed, so its old numbers are wrong.
        old = {
          tiles: without(old.tiles, sent.tiles),
          header: without(old.header, sent.header),
          monitors: without(old.monitors, sent.monitors),
        };
        setWidgets(shown);
      });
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
  });

  return { message, widgets };
}

function without<T>(
  from: Record<string, T>,
  others: Record<string, unknown>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(from).filter(([id]) => !Object.hasOwn(others, id)),
  );
}
