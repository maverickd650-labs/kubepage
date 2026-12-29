import { Dynamic } from "@solidjs/web";
import { createSignal, createUniqueId, type ParentProps, Show } from "solid-js";
import { Icon } from "./icon";

interface Props {
  name: string;
  icon?: string;
  level?: 2 | 3;
}

/** A heading that folds away what is under it. */
export function Section(props: ParentProps<Props>) {
  const [open, setOpen] = createSignal(true);
  const id = createUniqueId();
  return (
    <section>
      <Dynamic
        component={props.level === 3 ? "h3" : "h2"}
        class="text-xl font-medium text-page-800 dark:text-page-300"
      >
        <button
          type="button"
          class="flex w-full cursor-pointer items-center text-left"
          aria-expanded={open() ? "true" : "false"}
          aria-controls={id}
          onClick={() => setOpen((open) => !open)}
        >
          <Show when={props.icon}>
            {(icon) => (
              <span class="mr-2 ml-1">
                <Icon icon={icon()} size={24} />
              </span>
            )}
          </Show>
          {props.name}
        </button>
      </Dynamic>
      <div id={id} hidden={!open()} class="pt-3">
        {props.children}
      </div>
    </section>
  );
}
