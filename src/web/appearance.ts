import { type Accessor, createEffect, createSignal, onSettled } from "solid-js";
import type { Page } from "../shared/page";

const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

export function useAppearance(
  theme: Accessor<Page["theme"]>,
  color: Accessor<Page["color"]>,
): void {
  createEffect(color, (color) => {
    for (const shade of shades)
      document.documentElement.style.setProperty(
        `--page-${shade}`,
        `var(--color-${color}-${shade})`,
      );
  });

  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const [systemDark, setSystemDark] = createSignal(system.matches);
  onSettled(() => {
    const update = () => setSystemDark(system.matches);
    system.addEventListener("change", update);
    return () => system.removeEventListener("change", update);
  });
  createEffect(
    () => (theme() === "auto" ? systemDark() : theme() === "dark"),
    (dark) => {
      document.documentElement.classList.toggle("dark", dark);
    },
  );
}
