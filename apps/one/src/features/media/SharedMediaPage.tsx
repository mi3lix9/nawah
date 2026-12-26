// The same, in the side pane beside a chat or a profile (`?side=media`).
import { back, closeSide } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { IconButton } from "../../ui/index.ts"
import { SharedMedia } from "./SharedMedia.tsx"

export const SharedMediaPage = ({ conversationId }: { conversationId: string }) => {
  const { single } = useShell()
  return (
    <section aria-label={t("media.shared")} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-15 shrink-0 items-center gap-1 px-2">
        <IconButton
          label={t(single ? "common.back" : "common.close")}
          icon={single ? "back" : "close"}
          className="text-ink"
          onClick={single ? back : closeSide}
        />
        <h1 className="m-0 min-w-0 flex-1 px-1 text-title leading-tight font-bold wrap-anywhere">
          {t("media.shared")}
        </h1>
      </header>
      <SharedMedia conversationId={conversationId} />
    </section>
  )
}
