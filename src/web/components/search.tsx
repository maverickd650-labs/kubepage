// biome-ignore-all lint/a11y/useSemanticElements: a form with the role search needs no element around it
// biome-ignore-all lint/a11y/noNoninteractiveElementToInteractiveRole: the suggestions are a combobox's listbox, which HTML has no element for
// biome-ignore-all lint/a11y/useFocusableInteractive: the focus stays in the combobox, and aria-activedescendant names the option
// biome-ignore-all lint/a11y/useKeyWithClickEvents: the combobox handles the keys
import { type KeyboardEvent, useEffect, useId, useState } from "react";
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

export function SearchGlyph({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      aria-hidden
    >
      <circle cx="10" cy="10" r="7" />
      <path d="m15.5 15.5 6 6" />
    </svg>
  );
}

export function Search(options: Options) {
  const [words, setWords] = useState("");
  const list = useSuggestionList(words, options.suggestions);

  const search = (text: string) => {
    if (!text.trim()) return;
    list.close();
    searchWeb(text.trim(), options);
  };

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        search(list.selected || words);
      }}
      onBlur={list.close}
      className="relative flex h-8 rounded-md border border-page-300 bg-white/50 focus-within:border-page-500 dark:border-page-200/50 dark:bg-white/10 dark:focus-within:border-page-200"
    >
      <input
        type="search"
        aria-label="Search the web"
        placeholder="Search..."
        autoComplete="off"
        value={words}
        onChange={(event) => {
          setWords(event.target.value);
          list.open();
        }}
        onKeyDown={list.onKeyDown}
        {...(options.suggestions && list.comboboxProps)}
        className="min-w-0 grow px-3 text-xs text-page-900 outline-none placeholder:text-page-900 dark:text-white dark:placeholder:text-white/80"
      />
      <button
        type="submit"
        aria-label="Search"
        className="flex w-11 cursor-pointer items-center justify-center rounded-r-[5px] bg-page-600/40 text-white dark:bg-white/10"
      >
        <SearchGlyph className="size-3.5" />
      </button>
      {list.showing && (
        <SuggestionList
          id={list.id}
          suggestions={list.suggestions}
          chosen={list.chosen}
          onPick={(suggestion) => {
            setWords(suggestion);
            search(suggestion);
          }}
        />
      )}
    </form>
  );
}

function SuggestionList({
  id,
  suggestions,
  chosen,
  onPick,
}: {
  id: string;
  suggestions: string[];
  chosen: number;
  onPick: (suggestion: string) => void;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Suggestions"
      className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md bg-page-50 py-1 text-xs text-page-900 shadow-lg dark:bg-page-800 dark:text-white"
    >
      {suggestions.map((suggestion, index) => (
        <li
          key={suggestion}
          id={optionId(id, index)}
          role="option"
          aria-selected={index === chosen}
          // Keeps the focus in the box, so that the list is still there for the click.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(suggestion)}
          className="cursor-pointer truncate px-3 py-1.5 hover:bg-page-300/30 aria-selected:bg-page-300/40 dark:hover:bg-white/10 dark:aria-selected:bg-white/10"
        >
          {suggestion}
        </li>
      ))}
    </ul>
  );
}

const optionId = (listId: string, index: number) => `${listId}-${index}`;

const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** Whether the list under the box is open, and which suggestion the keys have chosen. */
function useSuggestionList(words: string, enabled = false) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  // -1 is the words as typed.
  const [chosen, setChosen] = useState(-1);
  const suggestions = useSuggestions(words, enabled && isOpen);
  const showing = isOpen && suggestions.length > 0;
  const selected = showing ? suggestions[chosen] : undefined;

  const onKeyDown = (event: KeyboardEvent) => {
    if (!showing) return;
    const step = steps[event.key];
    if (step) setChosen(moveChoice(chosen, step, suggestions.length));
    else if (event.key === "Escape") setIsOpen(false);
    else return;
    event.preventDefault();
  };

  return {
    id,
    suggestions,
    chosen,
    selected,
    showing,
    open: () => {
      setChosen(-1);
      setIsOpen(true);
    },
    close: () => setIsOpen(false),
    onKeyDown,
    comboboxProps: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": showing,
      "aria-controls": id,
      "aria-activedescendant":
        selected === undefined ? undefined : optionId(id, chosen),
    } as const,
  };
}

/** The next choice, going round past either end. */
function moveChoice(chosen: number, step: number, count: number): number {
  // One position more than there are suggestions, for the words as typed.
  const positions = count + 1;
  return ((chosen + 1 + step + positions) % positions) - 1;
}

/** Asks the server once typing pauses. Keeps the last suggestions until new ones arrive. */
function useSuggestions(words: string, asking: boolean): string[] {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    if (!asking || !words.trim()) {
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
  }, [words, asking]);
  return suggestions;
}
