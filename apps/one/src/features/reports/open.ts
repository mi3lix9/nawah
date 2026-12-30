// Opening Report from wherever something is shown.
import { directory, whoOf, type Store } from "@nawah/client"
import { isBotMember, type Message, type ReportTarget } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"

/** `person`: whom to offer to block after it, when somebody stands behind it. */
export const openReport = (
  target: ReportTarget,
  { name = "", person = null }: { name?: string; person?: { readonly id: string; readonly name: string } | null } = {},
) => openSheet({ _tag: "Report", target, name, person })

/** A message, a Post, a comment, a reply, what a Bot said. An unsigned Post has nobody to block. */
export const reportMessage = (store: Store, m: Message) =>
  openReport(
    { kind: "message", id: m.id },
    {
      person:
        isBotMember(m.authorId) || m.authorId === (m.channelId as string | null)
          ? null
          : { id: m.authorId, name: whoOf(directory(store), m.authorId).name },
    },
  )
