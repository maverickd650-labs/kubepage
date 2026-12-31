/** How long the page waits before it says that the server has not sent it, in milliseconds. */
const firstWait = 2_000;
/** Longer for a page that shows something, because a new version of the server takes a few seconds to take over. */
const laterWait = 10_000;
/** The server sends something at least every 20 seconds, so after this long the connection is dead. */
const longestSilence = 45_000;
const retryDelay = 5_000;

interface Handlers {
  /** Connected, also when the browser has reconnected by itself. */
  onOpen(): void;
  onVersion(version: string): void;
  onPage(json: string): void;
  onWidgets(json: string): void;
  /** Called when the page is out of date, with when it last was not, and with undefined when it is right again. */
  onStale(since: Date | undefined): void;
}

/** Listens to the server for as long as someone can see the page. Returns what stops it. */
export function followServer(handlers: Handlers): () => void {
  let source: EventSource | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  /** Runs from when the connection is lost until the server has sent the page again. */
  let overdue: ReturnType<typeof setTimeout> | undefined;
  let wait = firstWait;
  let upToDate = new Date();

  const connectIn = (delay: number) => {
    clearTimeout(reconnect);
    reconnect = setTimeout(connect, delay);
  };
  const expectPage = () => {
    overdue ??= setTimeout(() => handlers.onStale(upToDate), wait);
  };
  const pageArrived = () => {
    clearTimeout(overdue);
    overdue = undefined;
    wait = laterWait;
    upToDate = new Date();
    handlers.onStale(undefined);
  };
  const heard = () => {
    if (!overdue) upToDate = new Date();
    connectIn(longestSilence);
  };

  const connect = () => {
    source?.close();
    const opened = new EventSource("/api/events");
    source = opened;
    connectIn(longestSilence);
    expectPage();
    const on = (event: string, handle: (data: string) => void) =>
      opened.addEventListener(event, (message) => {
        heard();
        handle((message as MessageEvent<string>).data);
      });
    on("open", handlers.onOpen);
    on("alive", () => {});
    on("version", handlers.onVersion);
    on("page", (json) => {
      pageArrived();
      handlers.onPage(json);
    });
    on("widgets", handlers.onWidgets);
    opened.onerror = () => {
      expectPage();
      // The browser reconnects by itself after a dropped connection, but gives up on an HTTP error.
      if (opened.readyState === EventSource.CLOSED) connectIn(retryDelay);
    };
  };
  const disconnect = () => {
    clearTimeout(reconnect);
    clearTimeout(overdue);
    overdue = undefined;
    source?.close();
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
}
