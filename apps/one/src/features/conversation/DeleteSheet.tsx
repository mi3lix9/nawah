import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Sheet } from "../../ui/index.ts"
import { useMessageActions } from "./message/actions.ts"
import { mayDelete, mayHide } from "./message/may.ts"
import { stillSelectable } from "./select.tsx"
import { findMessage } from "./message/find.ts"

/** Deletes one message or several, for everyone or only for me: each only where it goes for all of them. */
export const DeleteSheet = ({ ids, open }: { ids: ReadonlyArray<string>; open: boolean }) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const list = ids.length > 1 ? stillSelectable(store, ids) : ids.flatMap((id) => findMessage(store, id) ?? [])
  const everyone = list.every((m) => mayDelete(store, m))
  const me = list.every((m) => mayHide(store, m))
  const close = () => openSheet(null)
  const remove = (whom: "everyone" | "me") => () => {
    close()
    act.remove(
      list.map((m) => m.id),
      whom,
    )
  }
  const title = t("talk.deleteTitle", { count: ids.length })
  return (
    <Sheet open={open} onCancel={close} label={title} title={title} className="md:max-w-100">
      <div className="flex flex-col gap-2 px-4 pb-4">
        <p className="m-0 pb-2 text-center text-sub text-ink-2">
          {t(everyone ? "talk.deleteText" : "talk.deleteOthersStay")}
        </p>
        {everyone ? (
          <Button variant="danger" wide onClick={remove("everyone")}>
            <Icon name="trash" size={20} />
            {t("talk.deleteAll")}
          </Button>
        ) : null}
        {me ? (
          <Button variant={everyone ? "plain" : "danger"} wide onClick={remove("me")}>
            {everyone ? null : <Icon name="trash" size={20} />}
            {t("talk.deleteMine")}
          </Button>
        ) : null}
        {/* A stray Enter cancels. */}
        <Button variant="ghost" wide data-autofocus="" onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
    </Sheet>
  )
}
