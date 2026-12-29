import { type Accessor, createSignal, For, onSettled } from "solid-js";

/** The chosen tab lives in the address, so it survives a reload and can be linked to. */
export function useTab(
  tabs: Accessor<string[]>,
): [Accessor<string | undefined>, (tab: string) => void] {
  const [hash, setHash] = createSignal(readHash());
  onSettled(() => {
    const update = () => setHash(readHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  });
  const current = () =>
    tabs().find((tab) => tab === hash()) ??
    tabs().find((tab) => tab.toLowerCase() === hash().toLowerCase()) ??
    tabs()[0];
  return [
    current,
    (tab) => {
      window.location.hash = encodeURIComponent(tab);
    },
  ];
}

function readHash(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

interface Props {
  tabs: string[];
  current: string | undefined;
  onSelect: (tab: string) => void;
}

export function Tabs(props: Props) {
  return (
    <nav aria-label="Tabs" class="card my-4 flex p-1 sm:gap-2">
      <For each={props.tabs}>
        {(tab) => (
          <button
            type="button"
            aria-current={tab === props.current ? "page" : undefined}
            onClick={() => props.onSelect(tab)}
            class="h-8 min-w-0 flex-1 cursor-pointer truncate rounded-md px-2 text-page-800 hover:bg-page-300/20 aria-[current]:bg-page-300/40 dark:text-page-200 dark:hover:bg-white/10 dark:aria-[current]:bg-white/10"
          >
            {tab}
          </button>
        )}
      </For>
    </nav>
  );
}
