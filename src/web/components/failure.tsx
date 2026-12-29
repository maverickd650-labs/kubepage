import {
  createEffect,
  createSignal,
  Errored,
  type ParentProps,
  Show,
} from "solid-js";

interface Props {
  /** What the children are drawn from. They are tried again when it changes. */
  data: unknown;
}

/** Shows a message in place of a page that can't be drawn, which would otherwise be left blank. */
export function Failure(props: ParentProps<Props>) {
  // Solid tries again by itself, but not after an error in the key of a <For>. Starting anew works for every error.
  const [attempt, setAttempt] = createSignal(1);
  return (
    <Show when={attempt()} keyed>
      {(_) => (
        <Errored
          fallback={(error) => (
            <Message
              error={error()}
              data={props.data}
              onChange={() => setAttempt((attempt) => attempt + 1)}
            />
          )}
        >
          {props.children}
        </Errored>
      )}
    </Show>
  );
}

function Message(props: {
  error: unknown;
  data: unknown;
  onChange: () => void;
}) {
  createEffect(
    () => props.data,
    () => {
      props.onChange();
    },
    { defer: true },
  );
  return (
    <main class="mx-auto max-w-lg px-5 py-24">
      <div class="card p-6">
        <h1 class="mb-2 text-xl font-medium">Can't show this page</h1>
        <p class="mb-2 text-sm">
          Something went wrong while drawing it. It is tried again when the
          Dashboard or a Tile changes, or when you reload the page.
        </p>
        <p class="text-sm">
          {/* Something other than an Error can be thrown too, even undefined. */}
          <code class="break-words">
            {String(props.error ?? "Unknown error")}
          </code>
        </p>
      </div>
    </main>
  );
}
