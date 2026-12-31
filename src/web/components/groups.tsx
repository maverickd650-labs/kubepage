import { Activity, type CSSProperties, type ReactNode } from "react";
import type {
  Group,
  Monitor,
  State,
  Tile,
  WidgetState,
  WidgetsMessage,
} from "../../shared/page";
import { Links } from "./bookmarks";
import { Icon } from "./icon";
import { Section } from "./section";
import { Widget } from "./widget";

interface Context {
  widgets: WidgetsMessage;
  equalHeights: boolean;
}

interface GroupsProps extends Context {
  groups: Group[];
  /** The chosen tab. */
  tab: string | undefined;
}

export function Groups({ groups, tab, ...context }: GroupsProps) {
  return (
    <div className="-mx-1 flex flex-wrap">
      {groups.map((group) => (
        // Hidden rather than left out, so that a folded group is still folded when its tab is chosen again.
        <Activity
          key={group.name}
          mode={!group.tab || group.tab === tab ? "visible" : "hidden"}
        >
          <div
            className={`w-full px-1 ${group.showName ? "pt-1" : ""} ${group.style === "row" ? "" : "grow md:w-1/2 lg:w-1/3 xl:w-1/4"}`}
          >
            <GroupSection group={group} level={2} {...context} />
          </div>
        </Activity>
      ))}
    </div>
  );
}

function GroupSection({
  group,
  level,
  ...context
}: { group: Group; level: 2 | 3 } & Context) {
  const { widgets, equalHeights } = context;
  const layout = {
    className: group.style === "row" ? "tile-row" : undefined,
    style: { "--columns": group.columns } as CSSProperties,
  };
  const content = (
    <>
      {group.groups.length > 0 && (
        <div {...layout} className={`gap-y-2 ${layout.className ?? ""}`}>
          {group.groups.map((child) => (
            <GroupSection
              key={child.name}
              group={child}
              level={group.showName ? 3 : 2}
              {...context}
            />
          ))}
        </div>
      )}
      {group.tiles.length > 0 && (
        <ul {...layout}>
          {group.tiles.map((tile) => (
            <li
              key={tile.id}
              className={`mb-2 ${equalHeights ? "*:h-full" : ""}`}
            >
              <TileCard
                tile={tile}
                state={widgets.tiles[tile.id]}
                monitor={widgets.monitors[tile.id]}
              />
            </li>
          ))}
        </ul>
      )}
      {group.links.length > 0 && <Links links={group.links} {...layout} />}
    </>
  );
  if (!group.showName)
    return <section aria-label={group.name}>{content}</section>;
  return (
    <Section name={group.name} icon={group.icon} level={level}>
      {content}
    </Section>
  );
}

interface TileProps {
  tile: Tile;
  state: WidgetState | undefined;
  monitor: State<Monitor> | undefined;
}

function TileCard({ tile, state, monitor }: TileProps) {
  const content = (
    <>
      <Status tile={tile} monitor={monitor} />
      <div className="flex">
        <div className="flex w-12 shrink-0 items-center justify-center">
          {tile.icon && <Icon icon={tile.icon} size={32} />}
        </div>
        <div className="min-w-0 grow p-2">
          <div className="truncate text-sm font-medium">{tile.name}</div>
          {tile.description && (
            <div className="truncate text-xs font-light text-page-500 dark:text-page-300">
              {tile.description}
            </div>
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

/** A dot while all is well, and words for what is not. */
function Status({ tile, monitor }: Omit<TileProps, "state">) {
  const site = monitor && "values" in monitor ? monitor.values : undefined;
  const podsWrong = tile.pods && tile.pods !== "running";
  if (site?.up === false || podsWrong) {
    return (
      <div className="absolute top-0 right-2 flex gap-2">
        {site?.up === false && (
          <Badge label="Site" color="red">
            {site.untrusted ? (
              <span title="The TLS certificate is not trusted">
                Bad certificate
              </span>
            ) : (
              "Down"
            )}
          </Badge>
        )}
        {podsWrong && (
          <Badge label="Pods" color="orange">
            {tile.pods}
          </Badge>
        )}
      </div>
    );
  }
  // Nothing to say until all of it is known.
  if (tile.monitored ? !site : !tile.pods) return null;
  const time = site?.milliseconds;
  const words = [
    site && `Up${time === undefined ? "" : `, ${time} ms`}`,
    tile.pods && "Pods running",
  ]
    .filter(Boolean)
    .join(". ");
  return (
    // Larger than the dot, to be easy to point at.
    <span title={words} className="absolute top-0 right-0 p-2">
      <span className="block size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
      <span className="sr-only">{words}</span>
    </span>
  );
}

const badgeColors = {
  orange: "text-orange-800 dark:text-orange-400",
  red: "text-rose-700 dark:text-rose-400",
};

interface BadgeProps {
  label: string;
  color: keyof typeof badgeColors;
  children: ReactNode;
}

function Badge({ label, color, children }: BadgeProps) {
  return (
    <span
      className={`h-4.5 rounded-b-[3px] bg-page-500/10 px-1.5 text-[10px] leading-4.5 font-bold uppercase dark:bg-page-900/50 ${badgeColors[color]}`}
    >
      <span className="sr-only">{label}: </span>
      {children}
    </span>
  );
}
