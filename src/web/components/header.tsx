// biome-ignore-all lint/suspicious/noArrayIndexKey: the order is that of the Dashboard and names can repeat, so the place is the identity
import type {
  HeaderState,
  HeaderValues,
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

export function Header({ widgets, states, style }: Props) {
  const firstOnRight = findFirstOnRight(widgets);
  return (
    <header
      className={`mb-4 flex flex-wrap items-center gap-4 text-page-800 sm:gap-x-2 dark:text-page-200 ${frames[style]}`}
    >
      {widgets.map((widget, index) => (
        <div
          key={`${index}-${Object.keys(widget)[0]}`}
          className={`${placeOnPhone(widget)} ${widget.search ? "sm:min-w-64 sm:flex-1" : ""} ${index > 0 && index === firstOnRight ? "sm:ml-auto" : ""} ${style === "boxedWidgets" ? "card flex min-h-20 items-center p-3 *:grow" : ""}`}
        >
          <Content widget={widget} state={states[index]} />
        </div>
      ))}
    </header>
  );
}

/** Two next to each other, or one alone if it is wide. The search box goes below the rest. */
function placeOnPhone({ search, cluster, longhorn }: HeaderWidget): string {
  if (search) return "max-sm:order-last max-sm:basis-full";
  return cluster?.nodes || longhorn?.nodes
    ? "max-sm:basis-full"
    : "max-sm:grow max-sm:basis-2/5";
}

/** Usage stays on the left. The weather and clock after it go to the right, unless a search box fills the gap. */
function findFirstOnRight(widgets: HeaderWidget[]): number {
  return widgets.some(({ search }) => search)
    ? -1
    : widgets.findIndex(({ weather, datetime }) => weather || datetime);
}

interface WidgetProps {
  widget: HeaderWidget;
  state: HeaderState | undefined;
}

function Content({ widget, state }: WidgetProps) {
  if (widget.search) return <Search {...widget.search} />;
  if (widget.datetime) return <Clock {...widget.datetime} />;
  return <Reading widget={widget} state={state} />;
}

/** A widget whose numbers come from the server. Shows nothing until they arrive. */
function Reading({ widget, state }: WidgetProps) {
  if (!state) return null;
  if ("error" in state)
    return (
      <div className="flex items-center gap-2 text-xs">
        <Glyph icon="mdi-alert-circle-outline" size={20} />
        {nameOf(widget)}: {state.error}
      </div>
    );
  const { values } = state;
  // After an edit of the Dashboard, the old numbers can be there for a moment.
  if ("weather" in values)
    return widget.weather ? (
      <Weather {...widget.weather} {...values.weather} />
    ) : null;
  return (
    <div className="flex flex-wrap gap-x-7 sm:px-4">
      <Blocks widget={widget} values={values} />
    </div>
  );
}

function nameOf({ cluster, longhorn }: HeaderWidget): string {
  if (cluster) return "Cluster";
  return longhorn ? "Longhorn" : "Weather";
}

/** The cluster and its nodes, or Longhorn's disks. */
function Blocks({
  widget,
  values,
}: {
  widget: HeaderWidget;
  values: Exclude<HeaderValues, { weather: unknown }>;
}) {
  if ("usage" in values)
    return (
      widget.cluster &&
      values.usage.map((usage, index) => (
        <UsageBlock
          key={index}
          {...usage}
          icon={index === 0 ? "mdi-kubernetes" : "mdi-server-outline"}
        />
      ))
    );
  return (
    widget.longhorn &&
    values.disks.map((disk, index) => <DiskBlock key={index} {...disk} />)
  );
}
