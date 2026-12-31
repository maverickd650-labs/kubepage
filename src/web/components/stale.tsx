/** In place of a page that the server has not sent yet. */
export function Waiting() {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <div className="card p-6" role="status">
        <h1 className="mb-2 text-xl font-medium">Waiting for the server</h1>
        <p className="text-sm">
          It is still starting, or can't be reached. This page appears by itself
          when the server is ready.
        </p>
      </div>
    </main>
  );
}

/** Over a page whose connection to the server is lost. */
export function Stale({ since }: { since: Date | undefined }) {
  return (
    // Always there, because screen readers only announce what changes inside it.
    <div role="status">
      {since && (
        <p className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1.25rem,env(safe-area-inset-left))] z-10 max-w-[calc(100vw-7rem)] rounded-md bg-page-700 px-4 py-2.5 text-sm text-balance text-white shadow-lg dark:bg-page-200 dark:text-page-900">
          Connection lost. Last updated {formatTime(since)}.
        </p>
      )}
    </div>
  );
}

function formatTime(time: Date): string {
  const today = time.toDateString() === new Date().toDateString();
  return time.toLocaleString([], {
    timeStyle: "short",
    ...(!today && { dateStyle: "medium" }),
  });
}
