import { For, type ParentProps, Show } from "solid-js";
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

export function Groups(props: GroupsProps) {
  return (
    <div class="-mx-1 flex flex-wrap">
      <For each={props.groups} keyed={({ name }) => name}>
        {(group) => (
          <div
            // Hidden rather than left out, so that a folded group is still folded when its tab is chosen again.
            hidden={!!group().tab && group().tab !== props.tab}
            class={[
              "w-full px-1",
              {
                "pt-1": group().showName,
                "grow md:w-1/2 lg:w-1/3 xl:w-1/4": group().style !== "row",
              },
            ]}
          >
            <GroupSection
              group={group()}
              level={2}
              widgets={props.widgets}
              equalHeights={props.equalHeights}
            />
          </div>
        )}
      </For>
    </div>
  );
}

function GroupSection(props: { group: Group; level: 2 | 3 } & Context) {
  return (
    <Show
      when={props.group.showName}
      fallback={
        <section aria-label={props.group.name}>
          <GroupContent {...props} />
        </section>
      }
    >
      <Section
        name={props.group.name}
        icon={props.group.icon}
        level={props.level}
      >
        <GroupContent {...props} />
      </Section>
    </Show>
  );
}

function GroupContent(props: { group: Group } & Context) {
  const layout = () => (props.group.style === "row" ? "tile-row" : undefined);
  const columns = () => props.group.columns.toString();
  return (
    <>
      <Show when={props.group.groups.length > 0}>
        <div class={["gap-y-2", layout()]} style={{ "--columns": columns() }}>
          <For each={props.group.groups} keyed={({ name }) => name}>
            {(child) => (
              <GroupSection
                group={child()}
                level={props.group.showName ? 3 : 2}
                widgets={props.widgets}
                equalHeights={props.equalHeights}
              />
            )}
          </For>
        </div>
      </Show>
      <Show when={props.group.tiles.length > 0}>
        <ul class={layout()} style={{ "--columns": columns() }}>
          <For each={props.group.tiles} keyed={({ id }) => id}>
            {(tile) => (
              <li class={["mb-2", { "*:h-full": props.equalHeights }]}>
                <TileCard
                  tile={tile()}
                  state={props.widgets.tiles[tile().id]}
                  monitor={props.widgets.monitors[tile().id]}
                />
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.group.links.length > 0}>
        <Links
          links={props.group.links}
          class={layout()}
          columns={props.group.columns}
        />
      </Show>
    </>
  );
}

interface TileProps {
  tile: Tile;
  state: WidgetState | undefined;
  monitor: State<Monitor> | undefined;
}

function TileCard(props: TileProps) {
  return (
    <Show
      when={props.tile.href}
      fallback={
        <div class="card relative p-1">
          <TileContent {...props} />
        </div>
      }
    >
      <a href={props.tile.href} class="card-link relative block p-1">
        <TileContent {...props} />
      </a>
    </Show>
  );
}

function TileContent(props: TileProps) {
  return (
    <>
      <div class="absolute top-0 right-2 flex gap-2">
        <Show when={props.tile.monitored}>
          <MonitorBadge state={props.monitor} />
        </Show>
        <Show when={props.tile.pods}>
          <Badge
            label="Pods"
            color={props.tile.pods === "running" ? "green" : "orange"}
          >
            {props.tile.pods}
          </Badge>
        </Show>
      </div>
      <div class="flex">
        <div class="flex w-12 shrink-0 items-center justify-center">
          <Show when={props.tile.icon}>
            {(icon) => <Icon icon={icon()} size={32} />}
          </Show>
        </div>
        <div class="min-w-0 grow p-2">
          <div class="truncate text-sm font-medium">{props.tile.name}</div>
          <Show when={props.tile.description}>
            <div class="truncate text-xs font-light text-page-500 dark:text-page-300">
              {props.tile.description}
            </div>
          </Show>
        </div>
      </div>
      <Show when={props.tile.labels}>
        {(labels) => <Widget labels={labels()} state={props.state} />}
      </Show>
    </>
  );
}

function MonitorBadge(props: { state: State<Monitor> | undefined }) {
  const monitor = () =>
    props.state && "values" in props.state ? props.state.values : undefined;
  return (
    // Nothing to say until the first answer.
    <Show when={monitor()}>
      {(monitor) => (
        <Show
          when={!monitor().untrusted}
          fallback={
            <Badge
              label="Site"
              color="red"
              title="The TLS certificate is not trusted"
            >
              Bad certificate
            </Badge>
          }
        >
          <Badge
            label="Site"
            color={monitor().up ? "green" : "red"}
            title={
              monitor().milliseconds === undefined
                ? undefined
                : `${monitor().milliseconds} ms`
            }
          >
            {monitor().up ? "Up" : "Down"}
            <Show when={monitor().milliseconds !== undefined}>
              <span class="hidden normal-case touch:inline">
                {` ${monitor().milliseconds} ms`}
              </span>
            </Show>
          </Badge>
        </Show>
      )}
    </Show>
  );
}

const badgeColors = {
  green: "text-emerald-700 dark:text-emerald-400",
  orange: "text-orange-800 dark:text-orange-400",
  red: "text-rose-700 dark:text-rose-400",
};

interface BadgeProps {
  label: string;
  color: keyof typeof badgeColors;
  title?: string;
}

function Badge(props: ParentProps<BadgeProps>) {
  return (
    <span
      title={props.title}
      class={`h-4 rounded-b-[3px] bg-page-500/10 px-1.5 py-0.5 text-[8px] leading-3 font-bold uppercase dark:bg-page-900/50 ${badgeColors[props.color]}`}
    >
      <span class="sr-only">{props.label}: </span>
      {props.children}
    </span>
  );
}
