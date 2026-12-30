// A page a Bot made, in the chat: its title and Open over the page itself.
import { pagePartsMissing } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { Button, Icon } from "../../../ui/index.ts"
import type { MessageActions } from "../../conversation/message/actions.ts"
import { PageFrame } from "./PageFrame.tsx"

export const PageCard = ({ m, act }: { m: Message; act: MessageActions }) => {
  const title = m.ref ?? ""
  return (
    <div
      role="group"
      aria-label={t("page.label", { title })}
      data-page=""
      className="w-full overflow-hidden rounded-bubble bg-bubble text-bubble-ink"
    >
      <div className="flex items-center gap-2 border-b border-rule py-1 ps-4 pe-1">
        <Icon name="file" size={20} className="text-ink-2" />
        <b dir="auto" className="min-w-0 flex-1 truncate text-name font-semibold">
          {title}
        </b>
        <Button
          className="bg-transparent px-3 text-accent-text"
          aria-label={`${t("page.open")}, ${title}`}
          onClick={() => act.openPage(m.id, title)}
        >
          <Icon name="expand" size={18} />
          {t("page.open")}
        </Button>
      </div>
      <PageFrame m={m} full={false} />
      {pagePartsMissing(m) ? (
        <p className="m-0 border-t border-rule px-4 py-2 text-meta text-muted">{t("page.partsMissing")}</p>
      ) : null}
    </div>
  )
}
