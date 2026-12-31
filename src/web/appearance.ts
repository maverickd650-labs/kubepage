import { useLayoutEffect } from "react";
import type { Page } from "../shared/page";

const root = document.documentElement;
const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

/** Gives the page its theme and colour. Until they are known it keeps those that the server put in index.html. */
export function useAppearance(
  look: Pick<Page, "theme" | "color"> | undefined,
): void {
  const theme = look?.theme ?? root.dataset.theme ?? "auto";
  const color = look?.color ?? root.dataset.color ?? "slate";

  useLayoutEffect(() => {
    root.dataset.color = color;
    for (const shade of shades)
      root.style.setProperty(
        `--page-${shade}`,
        `var(--color-${color}-${shade})`,
      );
  }, [color]);

  useLayoutEffect(() => {
    root.dataset.theme = theme;
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "auto" ? system.matches : theme === "dark";
      root.classList.toggle("dark", dark);
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);
}
