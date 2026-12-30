// The conversation's sheets and questions. Each draws its own top row, so SheetHost only mounts this.
import { useRef } from "react"
import { openSheet, type Sheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { Confirm } from "../../ui/index.ts"
import { useThreadActions } from "../thread/actions.ts"
import { ConsentSheet } from "../consent/ConsentSheet.tsx"
import { AlbumItemsSheet } from "./AlbumItemsSheet.tsx"
import { DeleteSheet } from "./DeleteSheet.tsx"
import { ForwardSheet } from "./ForwardSheet.tsx"
import { PinSheet, UnpinAllConfirm } from "./pins/sheets.tsx"
import { ReadBySheet } from "./ReadBySheet.tsx"
import { DeleteRequest } from "./Request.tsx"

const MINE = [
  "Forward",
  "DeleteMessages",
  "AlbumItems",
  "DeleteRequest",
  "ReadBy",
  "PinMessage",
  "UnpinAll",
  "DeleteThread",
  "BotConsent",
] as const
type Mine = Extract<Sheet, { _tag: (typeof MINE)[number] }>

export const isConversationSheet = (s: Sheet | null): s is Mine =>
  s !== null && (MINE as ReadonlyArray<string>).includes(s._tag)

const close = () => openSheet(null)

const DeleteThread = ({ rootId, open }: { rootId: string; open: boolean }) => {
  const act = useThreadActions()
  return (
    <Confirm
      open={open}
      onClose={close}
      title={t("thread.deleteTitle")}
      text={t("threads.deleteBody")}
      action={t("threads.delete")}
      icon="trash"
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
      return <DeleteSheet ids={s.ids} open={open} />
    case "AlbumItems":
      return <AlbumItemsSheet messageId={s.messageId} open={open} />
    case "DeleteRequest":
      return <DeleteRequest conversationId={s.conversationId} name={s.name} open={open} />
    case "ReadBy":
      return <ReadBySheet messageId={s.messageId} open={open} />
    case "PinMessage":
      return <PinSheet messageId={s.messageId} open={open} />
    case "UnpinAll":
      return <UnpinAllConfirm conversationId={s.conversationId} threadRootId={s.threadRootId} open={open} />
    case "DeleteThread":
      return <DeleteThread rootId={s.rootId} open={open} />
    case "BotConsent":
      // Another question is another sheet: nothing said of the last one stays.
      return <ConsentSheet key={`${s.conversationId} ${s.ask.companies.join()}`} ask={s.ask} open={open} />
    default:
      return null
  }
}
