import { useLayoutEffect } from "react";
import type { Page } from "../shared/page";

const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

export function useAppearance(
  theme: Page["theme"],
  color: Page["color"],
): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const shade of shades)
      root.style.setProperty(
        `--page-${shade}`,
        `var(--color-${color}-${shade})`,
      );
  }, [color]);

  useLayoutEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "auto" ? system.matches : theme === "dark";
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);
}
