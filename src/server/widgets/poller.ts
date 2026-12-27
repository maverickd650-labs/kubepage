import type { WidgetState } from "../../shared/page";
import { log } from "../log";
import { type Request, requestWithin, WidgetError } from "./request";
import type { ResolvedWidget } from "./resolve";

const interval = 30_000;
const timeout = 10_000;

interface Entry {
  widget: ResolvedWidget;
  state?: WidgetState;
  reading?: boolean;
}

/** Reads the apps' numbers, but only while a browser is open to see them. */
export class WidgetPoller {
  #entries = new Map<string, Entry>();
  #timer: NodeJS.Timeout | undefined;
  #pausedAt = 0;

  constructor(
    private readonly onChange: () => void,
    private readonly request: () => Request = () => requestWithin(timeout),
  ) {}

  /** By the id of the tile. A widget that is not in here has not been read yet. */
  get states(): Record<string, WidgetState> {
    return Object.fromEntries([...this.#entries].flatMap(([id, { state }]) => (state ? [[id, state]] : [])));
  }

  update(widgets: Map<string, ResolvedWidget>): void {
    const previous = this.#entries;
    this.#entries = new Map(
      [...widgets].map(([id, widget]) => {
        const entry = previous.get(id);
        if (entry?.widget.fingerprint === widget.fingerprint && !widget.problem === !entry.widget.problem) {
          entry.widget = widget;
          return [id, entry];
        }
        // The reason is in the Tile's status. The page may be open to people who should not read it.
        return [id, { widget, state: widget.problem && { error: "Not set up, see the Tile's status" } }];
      }),
    );
    if (this.#timer) for (const [id, entry] of this.#entries) if (!entry.state) void this.#read(id, entry);
    this.onChange();
  }

  resume(): void {
    if (this.#timer) return;
    // Numbers from the last visit would look current.
    if (Date.now() - this.#pausedAt > interval) {
      for (const entry of this.#entries.values()) if (!entry.widget.problem) entry.state = undefined;
    }
    this.#timer = setInterval(() => this.#readAll(), interval);
    this.#readAll();
    this.onChange();
  }

  pause(): void {
    if (!this.#timer) return;
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#pausedAt = Date.now();
  }

  #readAll(): void {
    for (const [id, entry] of this.#entries) void this.#read(id, entry);
  }

  async #read(id: string, entry: Entry): Promise<void> {
    const { read } = entry.widget;
    if (!read || entry.reading) return;
    entry.reading = true;
    let state: WidgetState;
    try {
      state = { values: await read(this.request()) };
    } catch (error) {
      state = { error: error instanceof WidgetError ? error.message : "Unexpected answer" };
      if (!entry.state || !("error" in entry.state) || entry.state.error !== state.error) {
        const { cause } = error as Error;
        log("warn", "Can't read a widget", { tile: id, error: state.error, detail: String(cause ?? error) });
      }
    }
    entry.reading = false;
    entry.state = state;
    this.onChange();
  }
}
