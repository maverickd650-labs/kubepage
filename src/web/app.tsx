import {
  type Component,
  createEffect,
  createMemo,
  Loading,
  lazy,
  Show,
} from "solid-js";
import type { Page, WidgetsMessage } from "../shared/page";
import { useAppearance } from "./appearance";
import { Bookmarks } from "./components/bookmarks";
import { Failure } from "./components/failure";
import { Groups } from "./components/groups";
import { Header } from "./components/header";
import { Tabs, useTab } from "./components/tabs";
import { usePage } from "./use-page";

// Apart from the rest, so that the page does not wait for it. Without it the page still works.
const QuickLaunch = lazy<Component<{ page: Page }>>(() =>
  import("./components/quick-launch").catch(() => ({ default: () => null })),
);

export function App() {
  const { message, widgets } = usePage();
  useAppearance(
    () => message()?.page?.theme ?? "auto",
    () => message()?.page?.color ?? "slate",
  );

  return (
    <Show when={message()}>
      {(message) => (
        <Show
          when={message().page}
          fallback={<NoDashboard {...message().dashboard} />}
        >
          {(page) => (
            <Failure data={page()}>
              <PageView page={page()} widgets={widgets()} />
            </Failure>
          )}
        </Show>
      )}
    </Show>
  );
}

function PageView(props: { page: Page; widgets: WidgetsMessage }) {
  const tabs = createMemo(() => [
    ...new Set(props.page.groups.flatMap(({ tab }) => tab ?? [])),
  ]);
  const [tab, setTab] = useTab(tabs);

  createEffect(
    () => props.page.title,
    (title) => {
      document.title = title;
    },
  );

  return (
    <main
      class={`px-5 pt-9 pb-8 sm:px-9 sm:pt-[3.25rem] ${props.page.quickLaunch ? "touch:pb-20" : ""} ${props.page.fullWidth ? "" : "container mx-auto min-[112rem]:max-w-[112rem]"}`}
    >
      <Show when={props.page.background}>
        {(background) => <Background {...background()} />}
      </Show>
      <h1 class="sr-only">{props.page.title}</h1>
      <Show when={props.page.header.length > 0}>
        <Header
          widgets={props.page.header}
          states={props.widgets.header}
          style={props.page.headerStyle}
        />
      </Show>
      <Show when={tabs().length > 0}>
        <Tabs tabs={tabs()} current={tab()} onSelect={setTab} />
      </Show>
      <Groups
        groups={props.page.groups}
        tab={tab()}
        widgets={props.widgets}
        equalHeights={props.page.equalHeights}
      />
      <Show when={props.page.bookmarks.length > 0}>
        <Bookmarks groups={props.page.bookmarks} />
      </Show>
      <Show when={props.page.quickLaunch}>
        <Loading>
          <QuickLaunch page={props.page} />
        </Loading>
      </Show>
    </main>
  );
}

function Background(props: NonNullable<Page["background"]>) {
  return (
    <div
      aria-hidden="true"
      class="fixed inset-0 -z-10 bg-cover bg-center"
      style={{
        "background-image": `url(${JSON.stringify(props.image)})`,
        opacity: props.opacity / 100,
      }}
    />
  );
}

function NoDashboard(props: { namespace: string; name: string }) {
  return (
    <main class="mx-auto max-w-lg px-5 py-24">
      <div class="card p-6">
        <h1 class="mb-2 text-xl font-medium">No dashboard yet</h1>
        <p class="text-sm">
          Create a <code>Dashboard</code> named <code>{props.name}</code> in the{" "}
          <code>{props.namespace}</code> namespace. This page updates when it
          appears.
        </p>
      </div>
    </main>
  );
}
