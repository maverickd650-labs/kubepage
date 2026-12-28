/** How long to wait before doing something again, in milliseconds. */
export interface Delays {
  /** Before watching a kind of resource again after a failure. Doubles each time, up to the longest. */
  watchRetry: number;
  watchRetryMax: number;
  /** Between two writes of the same resource's status. */
  statusWrite: number;
  statusRetry: number;
  /** Between two reads of a Secret, or two checks of a permission. The retry is for one that is missing. */
  secretRefresh: number;
  secretRetry: number;
  /** Between two reads of a widget that doesn't set its own interval. */
  widgetRead: number;
  /** Between two looks at which widgets are due. */
  widgetCheck: number;
}

export const usualDelays: Delays = {
  watchRetry: 1_000,
  watchRetryMax: 30_000,
  statusWrite: 5_000,
  statusRetry: 30_000,
  secretRefresh: 60_000,
  secretRetry: 10_000,
  widgetRead: 30_000,
  widgetCheck: 5_000,
};
