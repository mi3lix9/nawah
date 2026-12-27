import { t } from "../../i18n.ts"
import { Skeleton } from "../../ui/index.ts"

/** Posts on their way, in their own shape. */
export const Waiting = ({ top, end = false }: { top: number; end?: boolean }) => (
  <div
    role="status"
    aria-label={t("feed.loading")}
    className="mx-auto flex min-h-0 w-full max-w-170 flex-1 flex-col gap-3 overflow-hidden p-3"
    style={{ paddingTop: top + 12, justifyContent: end ? "flex-end" : "flex-start" }}
  >
    {[true, false, false].map((picture, i) => (
      <div key={i} className="flex shrink-0 flex-col gap-3 rounded-card bg-bubble p-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-control" />
          <Skeleton className="h-3.5 w-2/5" />
        </div>
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-3/5" />
        {picture ? <Skeleton className="h-36 w-full rounded-control" /> : null}
      </div>
    ))}
  </div>
)
