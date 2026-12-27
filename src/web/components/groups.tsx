import type { CSSProperties } from "react";
import type { Group, PodStatus, Tile, WidgetState, WidgetsMessage } from "../../shared/page";
import { Icon } from "./icon";
import { Section } from "./section";
import { Widget } from "./widget";

export function Groups({ groups, widgets }: { groups: Group[]; widgets: WidgetsMessage["tiles"] }) {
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
                  <TileCard tile={tile} state={widgets[tile.id]} />
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ))}
    </div>
  );
}

function TileCard({ tile, state }: { tile: Tile; state: WidgetState | undefined }) {
  const content = (
    <>
      {tile.pods && <PodBadge status={tile.pods} />}
      <div className="flex">
        <div className="flex w-12 shrink-0 items-center justify-center">
          {tile.icon && <Icon icon={tile.icon} size={32} />}
        </div>
        <div className="min-w-0 grow p-2">
          <div className="truncate text-sm font-medium">{tile.name}</div>
          {tile.description && (
            <div className="truncate text-xs font-light text-page-500 dark:text-page-300">{tile.description}</div>
          )}
        </div>
      </div>
      {tile.labels && <Widget labels={tile.labels} state={state} />}
    </>
  );
  return tile.href ? (
    <a href={tile.href} className="card-link relative block p-1">
      {content}
    </a>
  ) : (
    <div className="card relative p-1">{content}</div>
  );
}

function PodBadge({ status }: { status: PodStatus }) {
  const color = status === "running" ? "text-emerald-600 dark:text-emerald-500/80" : "text-orange-500 dark:text-orange-400/80";
  return (
    <span
      className={`absolute top-0 right-2 h-4 rounded-b-[3px] bg-page-500/10 px-1.5 py-0.5 text-[8px] leading-3 font-bold uppercase dark:bg-page-900/50 ${color}`}
    >
      <span className="sr-only">Pods: </span>
      {status}
    </span>
  );
}
