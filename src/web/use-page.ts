import { useEffect, useState } from "react";
import type { PageMessage, WidgetsMessage } from "../shared/page";
import { followServer } from "./follow-server";

const none: WidgetsMessage = { tiles: {}, header: {}, monitors: {} };

/** The current page and its widgets' numbers, kept up to date by the server while someone can see them. */
export function usePage(): {
  message: PageMessage | undefined;
  widgets: WidgetsMessage;
  /** Set while the server can't be reached or has no page to send. */
  staleSince: Date | undefined;
} {
  const [message, setMessage] = useState<PageMessage>();
  const [widgets, setWidgets] = useState(none);
  const [staleSince, setStaleSince] = useState<Date>();

  useEffect(() => {
    let version: string | undefined;
    // What the page shows, and what of that the server has not sent again since the page last connected.
    let shown = none;
    let old = none;
    return followServer({
      // Perhaps to a server that has read nothing yet.
      onOpen: () => {
        old = shown;
      },
      onVersion: (sent) => {
        // The server was upgraded while this page was open.
        if (version && version !== sent) window.location.reload();
        version = sent;
      },
      onPage: (json) => setMessage(JSON.parse(json)),
      onWidgets: (json) => {
        const sent: WidgetsMessage = JSON.parse(json);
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
      },
      onStale: setStaleSince,
    });
  }, []);

  return { message, widgets, staleSince };
}

function without<T>(
  from: Record<string, T>,
  others: Record<string, unknown>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(from).filter(([id]) => !Object.hasOwn(others, id)),
  );
}
