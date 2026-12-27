import { useEffect, useState } from "react";
import type { PageMessage } from "../shared/page";

/** The current page, kept up to date by the server. Undefined until the first message. */
export function usePage(): PageMessage | undefined {
  const [message, setMessage] = useState<PageMessage>();

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      source = new EventSource("/api/events");
      source.onmessage = (event) => setMessage(JSON.parse(event.data));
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

  return message;
}
