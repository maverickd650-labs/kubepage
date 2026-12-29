// biome-ignore-all lint/a11y/useAriaPropsSupportedByRole: the box has the role combobox whenever it has these
// biome-ignore-all lint/a11y/useSemanticElements: a form with the role search needs no element around it
// biome-ignore-all lint/a11y/noNoninteractiveElementToInteractiveRole: the suggestions are a combobox's listbox, which HTML has no element for
// biome-ignore-all lint/a11y/useFocusableInteractive: the focus stays in the combobox, and aria-activedescendant names the option
// biome-ignore-all lint/a11y/useKeyWithClickEvents: the combobox handles the keys
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
} from "solid-js";
import type { HeaderWidget } from "../../shared/page";

export type Options = NonNullable<HeaderWidget["search"]>;

const providers = {
  duckduckgo: "https://duckduckgo.com/?q=",
  google: "https://www.google.com/search?q=",
  bing: "https://www.bing.com/search?q=",
  brave: "https://search.brave.com/search?q=",
};

export function searchAddress(
  words: string,
  { provider = "duckduckgo", url }: Pick<Options, "provider" | "url">,
): string {
  const prefix = provider === "custom" ? (url ?? "") : providers[provider];
  return prefix + encodeURIComponent(words);
}

export function searchWeb(words: string, options: Options): void {
  const address = searchAddress(words, options);
  if (options.newTab) window.open(address, "_blank", "noopener");
  else window.location.assign(address);
}

export function SearchGlyph(props: { class: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      class={props.class}
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" />
      <path d="m15.5 15.5 6 6" />
    </svg>
  );
}

export function Search(props: Options) {
  const [words, setWords] = createSignal("");
  const [chosen, setChosen] = createSignal(-1);
  const [open, setOpen] = createSignal(false);
  const suggestions = useSuggestions(() =>
    props.suggestions && open() ? words() : "",
  );
  const id = createUniqueId();
  const showing = () => open() && suggestions().length > 0;

  const search = (text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    searchWeb(text.trim(), props);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!showing()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      // One position more than there are suggestions, for the words as typed.
      const step = event.key === "ArrowDown" ? 1 : -1;
      const positions = suggestions().length + 1;
      setChosen((chosen) => ((chosen + 1 + step + positions) % positions) - 1);
    }
  };
  /** For the attributes that only a search box with suggestions has. */
  const combobox = (value: string | undefined) =>
    props.suggestions ? value : undefined;

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        search((showing() && suggestions()[chosen()]) || words());
      }}
      onFocusOut={() => setOpen(false)}
      class="relative flex h-8 rounded-md border border-page-300 bg-white/50 focus-within:border-page-500 dark:border-page-200/50 dark:bg-white/10 dark:focus-within:border-page-200"
    >
      <input
        type="search"
        aria-label="Search the web"
        placeholder="Search..."
        autocomplete="off"
        value={words()}
        onInput={(event) => {
          setWords(event.currentTarget.value);
          setChosen(-1);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        role={props.suggestions ? "combobox" : undefined}
        aria-autocomplete={props.suggestions ? "list" : undefined}
        aria-expanded={
          props.suggestions ? (showing() ? "true" : "false") : undefined
        }
        aria-controls={combobox(id)}
        aria-activedescendant={combobox(
          showing() && chosen() >= 0 ? `${id}-${chosen()}` : undefined,
        )}
        class="min-w-0 grow px-3 text-xs text-page-900 outline-none placeholder:text-page-900 dark:text-white dark:placeholder:text-white/80"
      />
      <button
        type="submit"
        aria-label="Search"
        class="flex w-11 cursor-pointer items-center justify-center rounded-r-[5px] bg-page-600/40 text-white dark:bg-white/10"
      >
        <SearchGlyph class="size-3.5" />
      </button>
      <Show when={showing()}>
        <ul
          id={id}
          role="listbox"
          aria-label="Suggestions"
          class="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md bg-page-50 py-1 text-xs text-page-900 shadow-lg dark:bg-page-800 dark:text-white"
        >
          <For each={suggestions()}>
            {(suggestion, index) => (
              <li
                id={`${id}-${index()}`}
                role="option"
                aria-selected={index() === chosen() ? "true" : "false"}
                // Keeps the focus in the box, so that the list is still there for the click.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setWords(suggestion);
                  search(suggestion);
                }}
                class="cursor-pointer truncate px-3 py-1.5 hover:bg-page-300/30 aria-selected:bg-page-300/40 dark:hover:bg-white/10 dark:aria-selected:bg-white/10"
              >
                {suggestion}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </form>
  );
}

/** Asks the server once typing pauses. Keeps the last suggestions until new ones arrive. */
function useSuggestions(words: Accessor<string>): Accessor<string[]> {
  const [suggestions, setSuggestions] = createSignal<string[]>([]);
  const asked = createMemo(words);
  createEffect(asked, (words) => {
    if (!words.trim()) {
      setSuggestions([]);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/suggestions?q=${encodeURIComponent(words)}`,
          { signal: abort.signal },
        );
        if (response.ok)
          setSuggestions([...new Set<string>(await response.json())]);
      } catch {
        // Typing went on, or the server is away. Searching works without suggestions.
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  });
  return suggestions;
}
