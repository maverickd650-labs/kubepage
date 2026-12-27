// biome-ignore-all lint/suspicious/noArrayIndexKey: the order is that of the Dashboard and names can repeat, so the place is the identity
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

export function Header({ widgets, states, style }: Props) {
  // min-h sets the height of a row that has only low widgets, such as the search box.
  const frame = {
    underlined:
      "sm:-mt-4 sm:mb-5 sm:gap-y-0 sm:min-h-[5.125rem] border-b-2 border-page-800 pb-4 dark:border-page-200/50",
    clean: "sm:-mt-4 sm:min-h-16 sm:gap-y-0",
    boxed: "card -mt-4 p-3 sm:gap-y-0 sm:min-h-[5.5rem]",
    boxedWidgets: "-mt-4 sm:-mt-10 sm:gap-y-2",
  }[style];
  // Usage stays on the left. The weather and clock after it go to the right, unless a search box fills the gap.
  const firstOnRight = widgets.some(({ search }) => search)
    ? -1
    : widgets.findIndex(({ weather, datetime }) => weather || datetime);
  return (
    <header
      className={`mb-4 flex flex-col gap-4 text-page-800 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 dark:text-page-200 ${frame}`}
    >
      {widgets.map((widget, index) => (
        <div
          key={`${index}-${Object.keys(widget)[0]}`}
          className={`${widget.search ? "sm:min-w-64 sm:flex-1" : ""} ${index > 0 && index === firstOnRight ? "sm:ml-auto" : ""} ${style === "boxedWidgets" ? "card flex min-h-20 items-center p-3 *:grow" : ""}`}
        >
          {widget.search && <Search {...widget.search} />}
          {widget.datetime && <Clock {...widget.datetime} />}
          {(widget.cluster || widget.longhorn || widget.weather) && (
            <Reading widget={widget} state={states[index]} />
          )}
        </div>
      ))}
    </header>
  );
}

/** A widget whose numbers come from the server. Shows nothing until they arrive. */
function Reading({
  widget,
  state,
}: {
  widget: HeaderWidget;
  state: HeaderState | undefined;
}) {
  if (!state) return null;
  if ("error" in state) {
    const name = widget.cluster
      ? "Cluster"
      : widget.longhorn
        ? "Longhorn"
        : "Weather";
    return (
      <div className="flex items-center gap-2 text-xs">
        <Glyph icon="mdi-alert-circle-outline" size={20} />
        {name}: {state.error}
      </div>
    );
  }
  const { values } = state;
  // After an edit of the Dashboard, the old numbers can be there for a moment.
  if ("weather" in values)
    return widget.weather ? (
      <Weather {...widget.weather} {...values.weather} />
    ) : null;
  return (
    <div className="flex flex-wrap gap-x-7 sm:px-4">
      {"usage" in values
        ? widget.cluster &&
          values.usage.map((usage, index) => (
            <UsageBlock
              key={index}
              {...usage}
              icon={index === 0 ? "mdi-kubernetes" : "mdi-server-outline"}
            />
          ))
        : widget.longhorn &&
          values.disks.map((disk, index) => (
            <DiskBlock key={index} {...disk} />
          ))}
    </div>
  );
}
