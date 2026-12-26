// The conversation's sheets and questions. Each draws its own top row, so SheetHost only mounts this.
import { useRef } from "react"
import { openSheet, type Sheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { Confirm } from "../../ui/index.ts"
import { useThreadActions } from "../thread/actions.ts"
import { ForwardSheet } from "./ForwardSheet.tsx"
import { useMessageActions } from "./message/actions.ts"
import { PinSheet, UnpinAllConfirm } from "./pins/sheets.tsx"
import { ReadBySheet } from "./ReadBySheet.tsx"

const MINE = ["Forward", "DeleteMessages", "ReadBy", "PinMessage", "UnpinAll", "DeleteThread"] as const
type Mine = Extract<Sheet, { _tag: (typeof MINE)[number] }>

export const isConversationSheet = (s: Sheet | null): s is Mine =>
  s !== null && (MINE as ReadonlyArray<string>).includes(s._tag)

const close = () => openSheet(null)

const DeleteMessages = ({ ids, open }: { ids: ReadonlyArray<string>; open: boolean }) => {
  const act = useMessageActions()
  return (
    <Confirm
      open={open}
      onClose={close}
      title={t("talk.deleteTitle", { count: ids.length })}
      text={t("talk.deleteText")}
      action={t("talk.deleteAll")}
      onConfirm={() => act.remove(ids)}
    />
  )
}

const DeleteThread = ({ rootId, open }: { rootId: string; open: boolean }) => {
  const act = useThreadActions()
  return (
    <Confirm
      open={open}
      onClose={close}
      title={t("thread.deleteTitle")}
      text={t("threads.deleteBody")}
      action={t("threads.delete")}
      onConfirm={() => act.confirmDelete(rootId)}
    />
  )
}

export const ConversationSheets = () => {
  const sheet = useUi((u) => u.sheet)
  // What closes keeps what it showed until it has left the screen.
  const last = useRef<Mine | null>(null)
  if (isConversationSheet(sheet)) last.current = sheet
  const s = last.current
  const open = isConversationSheet(sheet)
  switch (s?._tag) {
    case "Forward":
      return <ForwardSheet ids={s.ids} open={open} />
    case "DeleteMessages":
      return <DeleteMessages ids={s.ids} open={open} />
    case "ReadBy":
      return <ReadBySheet messageId={s.messageId} open={open} />
    case "PinMessage":
      return <PinSheet messageId={s.messageId} open={open} />
    case "UnpinAll":
      return <UnpinAllConfirm conversationId={s.conversationId} threadRootId={s.threadRootId} open={open} />
    case "DeleteThread":
      return <DeleteThread rootId={s.rootId} open={open} />
    default:
      return null
  }
}
