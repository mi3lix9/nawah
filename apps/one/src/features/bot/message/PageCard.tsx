// A "bot-html" message in the flow: the title and Open full screen over the page (apps/web/src/features/bot/page.ts).
import type { Message } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { Icon } from "../../../ui/index.ts"
import type { MessageActions } from "../../conversation/message/actions.ts"
import { PageFrame } from "./PageFrame.tsx"

export const PageCard = ({ m, act }: { m: Message; act: MessageActions }) => {
  const title = m.ref ?? ""
  return (
    <div
      role="group"
      aria-label={t("page.label", { title })}
      data-page=""
      className="w-[36rem] max-w-full overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--rule)] py-1 ps-3 pe-1 text-[13px]">
        <span className="flex shrink-0 text-[var(--muted)]">
          <Icon name="file" size={14} />
        </span>
        <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">
          {title}
        </span>
        <button
          type="button"
          aria-label={t("page.fullScreen")}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] hover:bg-[var(--hover)]"
          onClick={() => act.openPage(m.id, title)}
        >
          <Icon name="expand" size={14} />
        </button>
      </div>
      <PageFrame m={m} full={false} />
    </div>
  )
}
