import { type ReactNode, useId, useState } from "react";
import { Icon } from "./icon";

/** A heading that folds away what is under it. */
export function Section({ name, icon, children }: { name: string; icon?: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section>
      <h2 className="text-xl font-medium text-page-800 dark:text-page-300">
        <button
          type="button"
          className="flex w-full cursor-pointer items-center text-left"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {icon && (
            <span className="mr-2 ml-1">
              <Icon icon={icon} size={24} />
            </span>
          )}
          {name}
        </button>
      </h2>
      <div id={id} hidden={!open} className="pt-3">
        {children}
      </div>
    </section>
  );
}
