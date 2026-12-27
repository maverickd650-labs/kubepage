import type { PageMessage } from "../shared/page";

type Listener = (message: string) => void;

/** Holds the latest page and tells every open browser when it changes. */
export class PageFeed {
  #latest: string | undefined;
  #listeners = new Set<Listener>();
  #timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly build: () => PageMessage | undefined,
    private readonly delay = 100,
  ) {}

  /** Rebuilds soon. A burst of changes, such as a Flux apply, causes one rebuild. */
  schedule(): void {
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.refresh();
    }, this.delay);
  }

  refresh(): void {
    const message = this.build();
    if (!message) return;
    const next = JSON.stringify(message);
    if (next === this.#latest) return;
    this.#latest = next;
    for (const listener of this.#listeners) listener(next);
  }

  get latest(): string | undefined {
    return this.#latest;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
