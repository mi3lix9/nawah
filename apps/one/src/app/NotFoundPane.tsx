// Port of NotFoundPane in apps/web/src/shell/view.ts.
import { Link } from "one"
import { t } from "../i18n.ts"

export const NotFoundPane = () => (
  <div className="relative flex flex-1 flex-col items-center justify-center gap-2 text-center">
    <h2 className="text-title font-bold">{t("body.notFound")}</h2>
    <p className="text-sub text-muted">{t("body.notFoundSub")}</p>
    <Link href="/" className="inline-flex min-h-hit items-center px-4 text-sub font-semibold text-accent-text">
      {t("common.backToChats")}
    </Link>
  </div>
)
