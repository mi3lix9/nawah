// Port of NotFoundPane in apps/web/src/shell/view.ts.
import { Link } from "one"
import { t } from "../i18n.ts"
import { ScreenTitle } from "./ScreenTitle.tsx"

export const NotFoundPane = () => (
  <div className="relative flex flex-1 flex-col items-center justify-center gap-2 text-center">
    <ScreenTitle title={t("body.notFound")} />
    <h2 className="text-lg font-semibold">{t("body.notFound")}</h2>
    <p className="text-sm text-[var(--muted)]">{t("body.notFoundSub")}</p>
    <Link href="/" className="text-sm font-semibold text-[var(--accent)]">
      {t("common.backToChats")}
    </Link>
  </div>
)
