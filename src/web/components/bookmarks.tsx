import type { CSSProperties } from "react";
import type { Link, Page } from "../../shared/page";
import { Icon } from "./icon";
import { Section } from "./section";

export function Bookmarks({ groups }: { groups: Page["bookmarks"] }) {
  return (
    <div className="-mx-1 mt-6 sm:mt-12 flex flex-wrap">
      {groups.map(({ group, links }) => (
        <div
          key={group}
          className="w-full grow px-1 pt-1 md:w-1/2 lg:w-1/3 xl:w-1/4"
        >
          <Section name={group}>
            <Links links={links} />
          </Section>
        </div>
      ))}
    </div>
  );
}

export function LinkIcon({ link }: { link: Link }) {
  if (link.icon) return <Icon icon={link.icon} size={20} />;
  return link.abbreviation ?? [...link.name].slice(0, 2).join("").toUpperCase();
}

interface LinksProps {
  links: Link[];
  className?: string;
  style?: CSSProperties;
}

export function Links({ links, className = "", style }: LinksProps) {
  return (
    <ul className={`mb-2 ${className}`} style={style}>
      {links.map((link) => (
        <li key={link.name} className="mb-3">
          <a
            href={link.href}
            className="card-link flex h-8 text-xs font-medium"
          >
            <span className="flex w-11 shrink-0 items-center justify-center rounded-l-md bg-page-500/10 text-sm dark:bg-page-900/50">
              <LinkIcon link={link} />
            </span>
            <span className="truncate py-2 pl-3">{link.name}</span>
            <span className="ml-auto truncate p-2 text-page-500 dark:text-page-300">
              {URL.canParse(link.href) && new URL(link.href).hostname}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
