// The policies change soon (specs/policies/SPEC.md §6): said once over the chats. The policy pages say it until that day.
import { noticeAhead } from "@nawah/contracts"
import { intlTag, locale } from "@nawah/ui/i18n"
import { navigate, policyHref } from "../../app/nav.ts"
import { STRIP } from "../../app/panes.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, IconButton } from "../../ui/index.ts"

/** `rail`: the list is closed to its strip, where only a button fits. */
export const ChangeNotice = ({ now, rail }: { now: number; rail: boolean }) => {
  const { me, server } = useSessionState().store
  const closed = useUi((u) => u.policyNoticeClosed)
  const notice = noticeAhead(server.policyNotice, now)
  if (!me || !notice) return null
  const mine = `${me.person.id} ${notice.from} ${notice.en}`
  if (closed === mine) return null
  const close = () => setUi({ policyNoticeClosed: mine })
  const read = () => {
    close()
    void navigate(policyHref("terms"))
  }
  const date = new Intl.DateTimeFormat(intlTag(), { dateStyle: "long", timeZone: "UTC" }).format(
    Date.parse(notice.from),
  )
  const title = t("pol.changes", { date: iso(date) })
  if (rail)
    return (
      <div className="flex justify-center pb-2" style={{ width: STRIP }}>
        <IconButton label={title} icon="file" onClick={read} />
      </div>
    )
  return (
    <div
      role="note"
      data-policy-notice=""
      className="mx-3 mb-2 flex items-start gap-2 rounded-control bg-field ps-4 text-sub text-ink-2"
    >
      <Icon name="file" size={18} className="mt-3 shrink-0" />
      <div className="min-w-0 flex-1 pt-3 wrap-anywhere">
        <p className="m-0 font-semibold text-ink">{title}</p>
        <p dir="auto" className="m-0">
          {notice[locale()]}
        </p>
        <Button variant="ghost" className="-ms-5 text-accent-text" onClick={read}>
          {t("pol.readThem")}
        </Button>
      </div>
      <IconButton label={t("common.close")} icon="close" size={20} onClick={close} />
    </div>
  )
}
