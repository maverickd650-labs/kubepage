import type { CSSProperties } from "react";
import type { Group, Tile } from "../../shared/page";
import { Icon } from "./icon";
import { Section } from "./section";

export function Groups({ groups }: { groups: Group[] }) {
  return (
    <div className="-mx-1 flex flex-wrap">
      {groups.map((group) => (
        <div
          key={group.name}
          className={`w-full px-1 pt-1 ${group.style === "row" ? "" : "grow md:w-1/2 lg:w-1/3 xl:w-1/4"}`}
        >
          <Section name={group.name} icon={group.icon}>
            <ul
              className={group.style === "row" ? "tile-row" : undefined}
              style={{ "--columns": group.columns } as CSSProperties}
            >
              {group.tiles.map((tile) => (
                <li key={tile.id} className="mb-2">
                  <TileCard tile={tile} />
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ))}
    </div>
  );
}

function TileCard({ tile }: { tile: Tile }) {
  const content = (
    <>
      <span className="flex w-12 shrink-0 items-center justify-center">
        {tile.icon && <Icon icon={tile.icon} size={32} />}
      </span>
      <span className="min-w-0 grow p-2">
        <span className="block truncate text-sm font-medium">{tile.name}</span>
        {tile.description && (
          <span className="block truncate text-xs font-light text-page-500 dark:text-page-300">{tile.description}</span>
        )}
      </span>
    </>
  );
  return tile.href ? (
    <a href={tile.href} className="card-link flex p-1">
      {content}
    </a>
  ) : (
    <div className="card flex p-1">{content}</div>
  );
}
