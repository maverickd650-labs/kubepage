import { createMemo, For, Match, Show, Switch } from "solid-js";
import type {
  HeaderState,
  HeaderWidget,
  Page,
  WidgetsMessage,
} from "../../shared/page";
import { Clock } from "./clock";
import { Glyph } from "./icon";
import { Search } from "./search";
import { DiskBlock, UsageBlock } from "./usage";
import { Weather } from "./weather";

interface Props {
  widgets: HeaderWidget[];
  states: WidgetsMessage["header"];
  style: Page["headerStyle"];
}

// min-h sets the height of a row that has only low widgets, such as the search box.
const frames = {
  underlined:
    "sm:-mt-4 sm:mb-5 sm:gap-y-0 sm:min-h-[5.125rem] border-b-2 border-page-800 pb-4 dark:border-page-200/50",
  clean: "sm:-mt-4 sm:min-h-16 sm:gap-y-0",
  boxed: "card -mt-4 p-3 sm:gap-y-0 sm:min-h-[5.5rem]",
  boxedWidgets: "-mt-4 sm:-mt-10 sm:gap-y-2",
};

export function Header(props: Props) {
  // Usage stays on the left. The weather and clock after it go to the right, unless a search box fills the gap.
  const firstOnRight = createMemo(() =>
    props.widgets.some(({ search }) => search)
      ? -1
      : props.widgets.findIndex(({ weather, datetime }) => weather || datetime),
  );
  return (
    <header
      class={`mb-4 flex flex-col gap-4 text-page-800 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 dark:text-page-200 ${frames[props.style]}`}
    >
      {/* The order is that of the Dashboard and names can repeat, so the place is the identity. */}
      <For each={props.widgets} keyed={false}>
        {(widget, index) => (
          <div
            class={{
              "sm:min-w-64 sm:flex-1": !!widget().search,
              "sm:ml-auto": index > 0 && index === firstOnRight(),
              "card flex min-h-20 items-center p-3 *:grow":
                props.style === "boxedWidgets",
            }}
          >
            <Show when={widget().search}>
              {(options) => <Search {...options()} />}
            </Show>
            <Show when={widget().datetime}>
              {(options) => <Clock {...options()} />}
            </Show>
            <Show
              when={widget().cluster || widget().longhorn || widget().weather}
            >
              <Reading widget={widget()} state={props.states[index]} />
            </Show>
          </div>
        )}
      </For>
    </header>
  );
}

/** A widget whose numbers come from the server. Shows nothing until they arrive. */
function Reading(props: {
  widget: HeaderWidget;
  state: HeaderState | undefined;
}) {
  const error = () =>
    props.state && "error" in props.state ? props.state.error : undefined;
  const values = () =>
    props.state && "values" in props.state ? props.state.values : undefined;
  // After an edit of the Dashboard, the numbers of what was there before can be there for a moment.
  const weather = createMemo(() => {
    const read = values();
    return (
      props.widget.weather &&
      read &&
      "weather" in read && { ...props.widget.weather, ...read.weather }
    );
  });
  const usage = createMemo(() => {
    const read = values();
    return props.widget.cluster && read && "usage" in read && read.usage;
  });
  const disks = createMemo(() => {
    const read = values();
    return props.widget.longhorn && read && "disks" in read && read.disks;
  });
  return (
    <Switch>
      <Match when={error()}>
        <div class="flex items-center gap-2 text-xs">
          <Glyph icon="mdi-alert-circle-outline" size={20} />
          {props.widget.cluster
            ? "Cluster"
            : props.widget.longhorn
              ? "Longhorn"
              : "Weather"}
          : {error()}
        </div>
      </Match>
      <Match when={weather()}>{(read) => <Weather {...read()} />}</Match>
      <Match when={usage() || disks()}>
        <div class="flex flex-wrap gap-x-7 sm:px-4">
          <For each={usage()} keyed={false}>
            {(usage, index) => (
              <UsageBlock
                {...usage()}
                icon={index === 0 ? "mdi-kubernetes" : "mdi-server-outline"}
              />
            )}
          </For>
          <For each={disks()} keyed={false}>
            {(disk) => <DiskBlock {...disk()} />}
          </For>
        </div>
      </Match>
    </Switch>
  );
}
