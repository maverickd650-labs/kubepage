import { Command, defaultFilter } from "cmdk";
import { type ReactNode, useEffect, useState } from "react";
import type { Group, Page } from "../../shared/page";
import { LinkIcon } from "./bookmarks";
import { Icon } from "./icon";
import { type Options, searchWeb } from "./search";

interface Target {
  /** Unique among the targets. */
  id: string;
  name: string;
  description?: string;
  href: string;
  icon?: ReactNode;
  kind: "App" | "Bookmark";
}

/** Finds a tile or bookmark by typing anywhere on the page. */
export default function QuickLaunch({ page }: { page: Page }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");

  useEffect(() => {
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
  }, []);

  const onOpenChange = (open: boolean) => {
    setOpen(open);
    if (!open) setWords("");
  };
  const search = page.header.find(({ search }) => search)?.search;
  const text = words.trim();
  const found = open ? findTargets(targetsOf(page), text) : [];

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Quick launch"
      shouldFilter={false}
      vimBindings={false}
      loop
      overlayClassName="fixed inset-0 z-20 bg-page-500/50 dark:bg-page-900/50"
      contentClassName="fixed inset-x-4 top-[min(6.875rem,10vh)] z-20 mx-auto max-w-[27.5rem] overflow-hidden rounded-md bg-page-50 text-page-900 shadow-lg dark:bg-page-800 dark:text-page-200"
    >
      <Command.Input
        autoFocus
        placeholder="Open..."
        value={words}
        onValueChange={setWords}
        className="block h-15 w-full px-4 text-xl outline-none placeholder:text-page-500 dark:placeholder:text-page-400"
      />
      <Command.List className="max-h-[60vh] overflow-y-auto border-t border-page-300 p-2 empty:hidden dark:border-page-700">
        {found.map(({ id, name, description, href, icon, kind }) => (
          <Item
            key={id}
            id={id}
            icon={icon}
            name={name}
            description={description}
            kind={kind}
            onSelect={() => {
              onOpenChange(false);
              window.location.assign(href);
            }}
          />
        ))}
        {search && text && (
          <Item
            id="search"
            name={searchName(search)}
            kind="Search"
            onSelect={() => {
              onOpenChange(false);
              searchWeb(text, search);
            }}
          />
        )}
        <Command.Empty className="px-4 py-3 text-sm">
          Nothing found
        </Command.Empty>
      </Command.List>
    </Command.Dialog>
  );
}

interface ItemProps {
  id: string;
  icon?: ReactNode;
  name: string;
  description?: string;
  kind: string;
  onSelect: () => void;
}

function Item({ id, icon, name, description, kind, onSelect }: ItemProps) {
  return (
    <Command.Item
      value={id}
      onSelect={onSelect}
      className="flex h-12 cursor-pointer items-center gap-4 rounded-md px-4 aria-selected:bg-page-300/50 dark:aria-selected:bg-page-700/50"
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
    </Command.Item>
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
function targetsOf({ groups, bookmarks }: Page): Target[] {
  const linksOf = (group: string, links: Group["links"]) =>
    links.map(
      (link): Target => ({
        id: `bookmark/${group}/${link.name}`,
        name: link.name,
        href: link.href,
        icon: <LinkIcon link={link} />,
        kind: "Bookmark",
      }),
    );
  const inGroup = (group: Group): Target[] => [
    ...group.groups.flatMap(inGroup),
    ...group.tiles.flatMap(({ id, name, description, href, icon }): Target[] =>
      href
        ? [
            {
              id: `tile/${id}`,
              name,
              description,
              href,
              icon: icon && <Icon icon={icon} size={20} />,
              kind: "App",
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
export function findTargets<T extends Pick<Target, "name" | "description">>(
  targets: T[],
  words: string,
): T[] {
  if (!words) return targets;
  const score = ({ name, description }: T) => {
    const byName = defaultFilter(name, words);
    // Lower scores are letters scattered over the name.
    if (byName > 0.1) return byName;
    return description?.toLowerCase().includes(words.toLowerCase()) ? 0.1 : 0;
  };
  return targets
    .map((target) => ({ target, score: score(target) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ target }) => target);
}
