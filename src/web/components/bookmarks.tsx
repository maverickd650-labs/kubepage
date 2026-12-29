import { For, Show } from "solid-js";
import type { Link, Page } from "../../shared/page";
import { Icon } from "./icon";
import { Section } from "./section";

export function Bookmarks(props: { groups: Page["bookmarks"] }) {
  return (
    <div class="-mx-1 mt-6 sm:mt-12 flex flex-wrap">
      <For each={props.groups} keyed={({ group }) => group}>
        {(bookmarks) => (
          <div class="w-full grow px-1 pt-1 md:w-1/2 lg:w-1/3 xl:w-1/4">
            <Section name={bookmarks().group}>
              <Links links={bookmarks().links} />
            </Section>
          </div>
        )}
      </For>
    </div>
  );
}

export function LinkIcon(props: { link: Link }) {
  return (
    <Show
      when={props.link.icon}
      fallback={
        props.link.abbreviation ??
        [...props.link.name].slice(0, 2).join("").toUpperCase()
      }
    >
      {(icon) => <Icon icon={icon()} size={20} />}
    </Show>
  );
}

interface LinksProps {
  links: Link[];
  class?: string;
  columns?: number;
}

export function Links(props: LinksProps) {
  return (
    <ul
      class={["mb-2", props.class]}
      style={{ "--columns": props.columns?.toString() }}
    >
      <For each={props.links} keyed={({ name }) => name}>
        {(link) => (
          <li class="mb-3">
            <a
              href={link().href}
              class="card-link flex h-8 text-xs font-medium"
            >
              <span class="flex w-11 shrink-0 items-center justify-center rounded-l-md bg-page-500/10 text-sm dark:bg-page-900/50">
                <LinkIcon link={link()} />
              </span>
              <span class="truncate py-2 pl-3">{link().name}</span>
              <span class="ml-auto truncate p-2 text-page-500 dark:text-page-300">
                {URL.canParse(link().href) && new URL(link().href).hostname}
              </span>
            </a>
          </li>
        )}
      </For>
    </ul>
  );
}
