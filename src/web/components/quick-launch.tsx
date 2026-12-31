import { Autocomplete } from "@base-ui/react/autocomplete";
import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, useEffect, useState } from "react";
import type { Group, Page } from "../../shared/page";
import { matchName } from "../match-name";
import { LinkIcon } from "./bookmarks";
import { Icon } from "./icon";
import { type Options, SearchGlyph, searchAddress } from "./search";

interface Choice {
  /** Unique among the choices. */
  id: string;
  name: string;
  description?: string;
  icon?: ReactNode;
  kind: "App" | "Bookmark" | "Search";
  href: string;
  newTab?: boolean;
}

/** Finds a tile or bookmark by typing anywhere on the page, or with a button on touchscreens. */
export default function QuickLaunch({ page }: { page: Page }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typed = event.defaultPrevented ? undefined : typedBy(event);
      if (typed === undefined) return;
      event.preventDefault();
      setOpen(true);
      setWords((words) => words + typed);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const close = () => {
    setOpen(false);
    setWords("");
  };

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      {/* Typing opens it elsewhere, but a phone has no keyboard until there is something to type in. */}
      <button
        type="button"
        aria-label="Quick launch"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="fixed right-[max(1.25rem,env(safe-area-inset-right))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-10 hidden size-12 cursor-pointer items-center justify-center rounded-full bg-page-600 text-white shadow-lg touch:flex"
      >
        <SearchGlyph className="size-5" />
      </button>
      {/* Otherwise it stays for a moment after it closes, and takes letters that are typed then. */}
      {open && (
        <Popup
          page={page}
          words={words}
          onWordsChange={setWords}
          onClose={close}
        />
      )}
    </Dialog.Root>
  );
}

/** What a key adds to the words: nothing for the shortcut, and undefined if it doesn't open quick launch. */
function typedBy(event: KeyboardEvent): string | undefined {
  if (isShortcut(event)) return "";
  return writesLetter(event) && !isInField(event) ? event.key : undefined;
}

const isShortcut = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === "k";

/** Space scrolls the page and presses buttons. Other keys that write nothing have longer names. */
const writesLetter = ({ ctrlKey, metaKey, altKey, key }: KeyboardEvent) =>
  !ctrlKey && !metaKey && !altKey && key.length === 1 && key !== " ";

const isInField = ({ target }: KeyboardEvent) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable]") !== null;

function Popup({
  page,
  words,
  onWordsChange,
  onClose,
}: {
  page: Page;
  words: string;
  onWordsChange: (words: string) => void;
  onClose: () => void;
}) {
  const text = words.trim();
  const choices = [
    ...findChoices(choicesOf(page), text),
    ...searchChoices(page, text),
  ];

  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-20 bg-page-500/50 dark:bg-page-900/50" />
      <Dialog.Popup
        aria-label="Quick launch"
        className="fixed inset-x-4 top-[min(6.875rem,10vh)] z-20 mx-auto max-w-[27.5rem] overflow-hidden rounded-md bg-page-50 text-page-900 shadow-lg outline-none dark:bg-page-800 dark:text-page-200"
      >
        <Autocomplete.Root
          inline
          open
          items={choices}
          filter={null}
          value={words}
          onValueChange={onWordsChange}
          autoHighlight="always"
          keepHighlight
        >
          <Autocomplete.Input
            // The dialog moves the focus a moment later, and what is typed until then would be lost.
            autoFocus
            aria-label="Quick launch"
            placeholder="Open..."
            onKeyDown={(event) => {
              // Otherwise a space opens the first choice while nothing is typed.
              if (event.key === " ") event.preventBaseUIHandler();
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventBaseUIHandler();
                const link = highlightedLink(event.currentTarget);
                if (link) window.open(link.href, "_blank", "noopener");
              }
            }}
            className="block h-15 w-full px-4 text-xl outline-none placeholder:text-page-500 dark:placeholder:text-page-400"
          />
          <div className="flex max-h-[60vh] flex-col touch:max-h-[35vh] border-t border-page-300 dark:border-page-700">
            <Autocomplete.Empty className="px-6 py-5 text-sm empty:hidden">
              Nothing found
            </Autocomplete.Empty>
            <Autocomplete.List className="overflow-y-auto p-2 empty:hidden">
              {(choice: Choice) => (
                <Item key={choice.id} choice={choice} onSelect={onClose} />
              )}
            </Autocomplete.List>
          </div>
        </Autocomplete.Root>
      </Dialog.Popup>
    </Dialog.Portal>
  );
}

/** The link that Enter would open. */
const highlightedLink = (input: HTMLElement) =>
  document.querySelector<HTMLAnchorElement>(
    `a[id="${input.getAttribute("aria-activedescendant")}"]`,
  );

function Item({ choice, onSelect }: { choice: Choice; onSelect: () => void }) {
  const { icon, name, description, kind, href, newTab } = choice;
  return (
    <Autocomplete.Item
      value={choice}
      render={
        <a
          href={href}
          target={newTab ? "_blank" : undefined}
          rel={newTab ? "noopener" : undefined}
        />
      }
      onClick={onSelect}
      className="flex h-12 cursor-pointer items-center gap-4 rounded-md px-4 data-highlighted:bg-page-300/50 dark:data-highlighted:bg-page-700/50"
    >
      {icon && (
        <span className="flex w-5 shrink-0 justify-center text-sm">{icon}</span>
      )}
      <span className="max-w-full shrink-0 truncate text-xl">{name}</span>
      <span className="min-w-0 grow truncate text-xs text-page-600 dark:text-page-400">
        {description}
      </span>
      <span className="shrink-0 text-xs font-medium text-page-600 dark:text-page-400">
        {kind}
      </span>
    </Autocomplete.Item>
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

/** Searches the web for the words, if the page has a search box. */
function searchChoices({ header }: Page, words: string): Choice[] {
  const search = header.find(({ search }) => search)?.search;
  if (!search || !words) return [];
  return [
    {
      id: "search",
      name: searchName(search),
      kind: "Search",
      href: searchAddress(words, search),
      newTab: search.newTab,
    },
  ];
}

/** Everything on the page that can be opened, on every tab, in the order of the page. */
function choicesOf({ groups, bookmarks }: Page): Choice[] {
  const linksOf = (group: string, links: Group["links"]) =>
    links.map(
      (link): Choice => ({
        id: `bookmark/${group}/${link.name}`,
        name: link.name,
        icon: <LinkIcon link={link} />,
        kind: "Bookmark",
        href: link.href,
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
              icon: icon && <Icon icon={icon} size={20} />,
              kind: "App",
              href,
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
