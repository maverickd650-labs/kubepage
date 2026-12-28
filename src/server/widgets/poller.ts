import type { State } from "../../shared/page";
import { type Delays, usualDelays } from "../delays";
import { log } from "../log";
import { type Request, requestWithin, WidgetError } from "./request";

const timeout = 10_000;

/** Something to read again and again. */
export interface Source<Values> {
  /** Changes when the settings or a secret value do. Holds secret values, so it must not be logged. */
  fingerprint: string;
  /** Left out while a Secret is missing or has not been read yet. */
  read?: (request: Request) => Promise<Values>;
  problem?: object;
  /** Milliseconds between reads, if not the usual 30 seconds. */
  interval?: number;
}

interface Entry<Values> {
  source: Source<Values>;
  state?: State<Values>;
  /** When the last read ended. */
  readAt: number;
  reading?: boolean;
}

/** Reads what the widgets show, but only while a browser is open to see them. */
export class Poller<Values> {
  #entries = new Map<string, Entry<Values>>();
  #timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly onChange: () => void,
    private readonly request: () => Request = () => requestWithin(timeout),
    private readonly delays: Delays = usualDelays,
  ) {}

  /** A widget that is not in here has not been read yet. */
  get states(): Record<string, State<Values>> {
    return Object.fromEntries(
      [...this.#entries].flatMap(([id, { state }]) =>
        state ? [[id, state]] : [],
      ),
    );
  }

  update(sources: Map<string, Source<Values>>): void {
    const previous = this.#entries;
    this.#entries = new Map(
      [...sources].map(([id, source]) => {
        const entry = previous.get(id);
        if (
          entry?.source.fingerprint === source.fingerprint &&
          !source.problem === !entry.source.problem
        ) {
          entry.source = source;
          return [id, entry];
        }
        // The reason is in the Tile's status. The page may be open to people who should not read it.
        const state = source.problem && {
          error: "Not set up, see the Tile's status",
        };
        return [id, { source, state, readAt: 0 }];
      }),
    );
    if (this.#timer) this.#readDue();
    this.onChange();
  }

  resume(): void {
    if (this.#timer) return;
    // Numbers from the last visit would look current.
    for (const entry of this.#entries.values())
      if (!entry.source.problem && this.#isDue(entry)) entry.state = undefined;
    this.#timer = setInterval(() => this.#readDue(), this.delays.widgetCheck);
    this.#readDue();
    this.onChange();
  }

  pause(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  #readDue(): void {
    for (const [id, entry] of this.#entries)
      if (this.#isDue(entry)) void this.#read(id, entry);
  }

  #isDue({ source, state, readAt }: Entry<Values>): boolean {
    const { widgetRead } = this.delays;
    const { interval = widgetRead } = source;
    // Something read only now and then should not stay broken for that long.
    const wait =
      state && "error" in state ? Math.min(interval, widgetRead) : interval;
    return Date.now() - readAt >= wait;
  }

  async #read(id: string, entry: Entry<Values>): Promise<void> {
    const { read } = entry.source;
    if (!read || entry.reading) return;
    entry.reading = true;
    let state: State<Values>;
    try {
      state = { values: await read(this.request()) };
    } catch (error) {
      state = {
        error:
          error instanceof WidgetError ? error.message : "Unexpected answer",
      };
      if (
        !entry.state ||
        !("error" in entry.state) ||
        entry.state.error !== state.error
      ) {
        const { cause } = error as Error;
        log("warn", "Can't read a widget", {
          widget: id,
          error: state.error,
          detail: String(cause ?? error),
        });
      }
    }
    entry.reading = false;
    entry.readAt = Date.now();
    entry.state = state;
    this.onChange();
  }
}
