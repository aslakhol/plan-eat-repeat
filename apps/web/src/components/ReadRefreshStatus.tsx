import { CloudOff } from "lucide-react";
import { LoadingIndicator } from "./LoadingIndicator";

// Shopping polls every 2s; only refreshes of older data (saved reads, or
// returning to the app) are worth showing.
const SHOW_REFRESH_AFTER = 10_000;

export function ReadRefreshStatus({
  queries,
}: {
  queries: readonly {
    data: unknown;
    dataUpdatedAt: number;
    isFetching: boolean;
    isPaused: boolean;
    isError: boolean;
    failureCount: number;
  }[];
}) {
  const saved = queries.filter((query) => query.data !== undefined);
  const failed = saved.some((query) => query.isError || query.failureCount > 0);
  const offline = saved.some((query) => query.isPaused);
  const refreshingOld = saved.some(
    (query) =>
      query.isFetching && Date.now() - query.dataUpdatedAt > SHOW_REFRESH_AFTER,
  );
  const message = offline
    ? "Offline · Showing saved data"
    : failed
      ? "Couldn't refresh · Showing saved data"
      : undefined;
  return (
    <div className="size-4 shrink-0" title={message}>
      {message ? (
        <span role="status" className="text-muted-foreground">
          <CloudOff aria-hidden="true" className="size-4" />
          <span className="sr-only">{message}</span>
        </span>
      ) : refreshingOld ? (
        <LoadingIndicator
          label="Updating"
          className="size-4 py-0 [&_svg]:size-4"
        />
      ) : null}
    </div>
  );
}
