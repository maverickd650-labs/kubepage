import type { HeaderWidget, Page } from "../../shared/page";
import { Clock } from "./clock";
import { Search } from "./search";

export function Header({ widgets, style }: { widgets: HeaderWidget[]; style: Page["headerStyle"] }) {
  const frame = {
    underlined: "sm:mb-5 border-b-2 border-page-800 pb-4 sm:pb-8 dark:border-page-200/50",
    clean: "sm:mb-5 sm:pb-3",
    boxed: "card -mt-4 p-3 sm:py-7",
    boxedWidgets: "-mt-4 sm:-mt-10",
  }[style];
  return (
    <header className={`mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-2 ${frame}`}>
      {widgets.map((widget, index) => (
        <div
          key={`${index}-${Object.keys(widget)[0]}`}
          className={`${widget.search ? "sm:grow" : ""} ${style === "boxedWidgets" ? "card flex min-h-20 items-center p-3 *:grow" : ""}`}
        >
          {widget.search && <Search {...widget.search} />}
          {widget.datetime && <Clock {...widget.datetime} />}
        </div>
      ))}
    </header>
  );
}
