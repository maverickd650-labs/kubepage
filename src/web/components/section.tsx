import { type ReactNode, useId, useState } from "react";
import { Icon } from "./icon";

interface Props {
  name: string;
  icon?: string;
  level?: 2 | 3;
  children: ReactNode;
}

/** A heading that folds away what is under it. */
export function Section({ name, icon, level = 2, children }: Props) {
  const Heading = `h${level}` as const;
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section>
      <Heading className="text-xl font-medium text-page-800 dark:text-page-300">
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center text-left"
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
          {/* Always there on a folded group, which would otherwise look like an empty one. */}
          <svg
            viewBox="0 0 24 24"
            className="ml-2 size-4 shrink-0 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-[expanded=false]:-rotate-90 group-aria-[expanded=false]:opacity-100"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m5 9 7 7 7-7" />
          </svg>
        </button>
      </Heading>
      <div id={id} hidden={!open} className="pt-3">
        {children}
      </div>
    </section>
  );
}
