// biome-ignore-all lint/a11y/noNoninteractiveElementToInteractiveRole: the choices are a combobox's listbox, which HTML has no element for
// biome-ignore-all lint/a11y/useFocusableInteractive: the focus stays in the combobox, and aria-activedescendant names the option
// biome-ignore-all lint/a11y/useKeyWithClickEvents: the combobox handles the keys
import type { Element as SolidElement } from "solid-js";
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onSettled,
  Show,
} from "solid-js";
import type { Group, Page } from "../../shared/page";
import { matchName } from "../match-name";
import { LinkIcon } from "./bookmarks";
import { Icon } from "./icon";
import { type Options, SearchGlyph, searchWeb } from "./search";

interface Choice {
  /** Unique among the choices. */
  id: string;
  name: string;
  description?: string;
  icon?: () => SolidElement;
  kind: "App" | "Bookmark" | "Search";
  open: () => void;
}

/** Finds a tile or bookmark by typing anywhere on the page, or with a button on touchscreens. */
export default function QuickLaunch(props: { page: Page }) {
  const [open, setOpen] = createSignal(false);
  const [words, setWords] = createSignal("");

  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setOpen(true);
        return;
      }
      // Space scrolls the page and presses buttons. Other keys that write nothing have longer names.
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.key.length !== 1 ||
        event.key === " "
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      event.preventDefault();
      setOpen(true);
      setWords((words) => words + event.key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const close = () => {
    setOpen(false);
    setWords("");
  };
  const choices = createMemo(() => {
    const text = words().trim();
    const found = findChoices(choicesOf(props.page), text);
    const search = props.page.header.find(({ search }) => search)?.search;
    if (search && text)
      found.push({
        id: "search",
        name: searchName(search),
        kind: "Search",
        open: () => searchWeb(text, search),
      });
    return found;
  });

  return (
    <>
      {/* Typing opens it elsewhere, but a phone has no keyboard until there is something to type in. */}
      <button
        type="button"
        aria-label="Quick launch"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        class="fixed right-[max(1.25rem,env(safe-area-inset-right))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-10 hidden size-12 cursor-pointer items-center justify-center rounded-full bg-page-600 text-white shadow-lg touch:flex"
      >
        <SearchGlyph class="size-5" />
      </button>
      <Show when={open()}>
        <Launcher
          words={words()}
          choices={choices()}
          onWords={setWords}
          onClose={close}
        />
      </Show>
    </>
  );
}

interface LauncherProps {
  words: string;
  choices: Choice[];
  onWords: (words: string) => void;
  onClose: () => void;
}

function Launcher(props: LauncherProps) {
  let dialog: HTMLDialogElement | undefined;
  let list: HTMLUListElement | undefined;
  const [place, setPlace] = createSignal(0);
  // There can be fewer choices after a change of the Dashboard.
  const chosen = () => Math.max(0, Math.min(place(), props.choices.length - 1));
  const id = createUniqueId();
  // The browser keeps the focus inside, and gives it back when the dialog closes.
  onSettled(() => dialog?.showModal());

  const select = (choice: Choice | undefined) => {
    if (!choice) return;
    dialog?.close();
    choice.open();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const { length } = props.choices;
    if (event.key === "Enter") {
      event.preventDefault();
      select(props.choices[chosen()]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (chosen() + step + length) % length;
      setPlace(next);
      list?.children[next]?.scrollIntoView({ block: "nearest" });
    }
  };

  return (
    <dialog
      ref={(element) => {
        dialog = element;
      }}
      aria-label="Quick launch"
      onClose={() => props.onClose()}
      onClick={(event) => {
        // The backdrop is part of the dialog, whose own area is all covered.
        if (event.target === dialog) dialog?.close();
      }}
      class="fixed inset-x-4 top-[min(6.875rem,10vh)] bottom-auto mx-auto w-auto max-w-[27.5rem] overflow-hidden rounded-md bg-page-50 text-page-900 shadow-lg outline-none backdrop:bg-page-500/50 dark:bg-page-800 dark:text-page-200 dark:backdrop:bg-page-900/50"
    >
      <input
        autofocus
        role="combobox"
        aria-label="Quick launch"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={
          props.choices.length > 0 ? `${id}-${chosen()}` : undefined
        }
        autocomplete="off"
        placeholder="Open..."
        value={props.words}
        onInput={(event) => {
          setPlace(0);
          props.onWords(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
        class="block h-15 w-full px-4 text-xl outline-none placeholder:text-page-500 dark:placeholder:text-page-400"
      />
      <div class="flex max-h-[60vh] flex-col touch:max-h-[35vh] border-t border-page-300 dark:border-page-700">
        <div role="status" class="px-6 py-5 text-sm empty:hidden">
          {props.choices.length === 0 ? "Nothing found" : undefined}
        </div>
        <ul
          ref={(element) => {
            list = element;
          }}
          id={id}
          role="listbox"
          aria-label="Quick launch"
          class="overflow-y-auto p-2 empty:hidden"
        >
          <For each={props.choices} keyed={({ id }) => id}>
            {(choice, index) => (
              <li
                id={`${id}-${index()}`}
                role="option"
                aria-selected={index() === chosen() ? "true" : "false"}
                data-highlighted={index() === chosen() ? "" : undefined}
                onPointerMove={() => setPlace(index())}
                onClick={() => select(choice())}
                class="flex h-12 cursor-pointer items-center gap-4 rounded-md px-4 data-highlighted:bg-page-300/50 dark:data-highlighted:bg-page-700/50"
              >
                <Show when={choice().icon}>
                  <span class="flex w-5 shrink-0 justify-center text-sm">
                    {choice().icon?.()}
                  </span>
                </Show>
                <span class="max-w-full shrink-0 truncate text-xl">
                  {choice().name}
                </span>
                <span class="min-w-0 grow truncate text-xs text-page-600 dark:text-page-400">
                  {choice().description}
                </span>
                <span class="shrink-0 text-xs font-medium text-page-600 dark:text-page-400">
                  {choice().kind}
                </span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </dialog>
  );
}

const searchNames = {
  duckduckgo: "DuckDuckGo",
  google: "Google",
  bing: "Bing",
  brave: "Brave",
  custom: "Web",
};
const searchName = ({ provider = "duckduckgo" }: Options) =>
  `${searchNames[provider]} search`;

/** Everything on the page that can be opened, on every tab, in the order of the page. */
function choicesOf({ groups, bookmarks }: Page): Choice[] {
  const linksOf = (group: string, links: Group["links"]) =>
    links.map(
      (link): Choice => ({
        id: `bookmark/${group}/${link.name}`,
        name: link.name,
        icon: () => <LinkIcon link={link} />,
        kind: "Bookmark",
        open: () => window.location.assign(link.href),
      }),
    );
  const inGroup = (group: Group): Choice[] => [
    ...group.groups.flatMap(inGroup),
    ...group.tiles.flatMap(({ id, name, description, href, icon }): Choice[] =>
      href
        ? [
            {
              id: `tile/${id}`,
              name,
              description,
              icon: icon ? () => <Icon icon={icon} size={20} /> : undefined,
              kind: "App",
              open: () => window.location.assign(href),
            },
          ]
        : [],
    ),
    ...linksOf(group.name, group.links),
  ];
  return [
    ...groups.flatMap(inGroup),
    ...bookmarks.flatMap(({ group, links }) => linksOf(group, links)),
  ];
}

/** The best match first. A name can miss a few letters, a description can't and comes after the names. */
function findChoices(choices: Choice[], words: string): Choice[] {
  if (!words) return choices;
  const score = ({ name, description }: Choice) => {
    const byName = matchName(name, words);
    // Lower scores are letters scattered over the name.
    if (byName > 0.1) return byName;
    return description?.toLowerCase().includes(words.toLowerCase()) ? 0.1 : 0;
  };
  return choices
    .map((choice) => ({ choice, score: score(choice) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ choice }) => choice);
}
