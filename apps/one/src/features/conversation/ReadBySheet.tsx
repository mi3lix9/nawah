import { directory, timeLabel, whoOf } from "@nawah/client"
import { isBotMember, type MessageReceipt } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Failed, Row, RowGroup, Section, Sheet, SkeletonRows } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { findMessage } from "./message/find.ts"

/** Who read a message of mine and when, whom it only reached, and whom it didn't yet. */
export const ReadBySheet = ({ messageId, open }: { messageId: string; open: boolean }) => {
  const session = useSession()
  const [list, setList] = useState<ReadonlyArray<MessageReceipt> | "failed" | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!open) return
    let live = true
    setList(null)
    session.call("messages.receipts", { messageId: messageId as never }).then(
      (found) => live && setList(found),
      () => live && setList("failed"),
    )
    return () => {
      live = false
    }
  }, [session, messageId, open, tries])
  const { store } = useSessionState()
  // A Bot in a Room reads only what it is asked, so it says nothing here.
  const bots = store.conversations[findMessage(store, messageId)?.conversationId ?? ""]?.conversation.kind !== "room"
  const dir = directory(store)
  const rows = (state: MessageReceipt["state"], at: (r: MessageReceipt) => number | null) =>
    typeof list === "string" || list === null
      ? []
      : list
          .filter((r) => r.state === state && (bots || !isBotMember(r.memberId)))
          .map((r) => {
            const who = whoOf(dir, r.memberId)
            const time = at(r)
            return (
              <Row
                key={r.memberId}
                lead={<WhoAvatar who={who} size={32} />}
                label={<bdi>{who.name}</bdi>}
                value={time === null ? undefined : timeLabel(time)}
              />
            )
          })
  const read = rows("read", (r) => r.readAt)
  const arrived = rows("delivered", (r) => r.deliveredAt)
  const sent = rows("sent", () => null)
  return (
    <Sheet
      open={open}
      onCancel={() => openSheet(null)}
      label={t("receipt.readBy")}
      title={t("receipt.readBy")}
      className="md:max-w-100"
    >
      <div className="flex flex-col gap-4 px-3 pb-3">
        {list === null ? (
          <SkeletonRows rows={3} />
        ) : list === "failed" ? (
          <Failed onRetry={() => setTries((n) => n + 1)} />
        ) : (
          <>
            {read.length > 0 ? (
              <RowGroup label={t("receipt.readBy")} className="bg-field">
                {read}
              </RowGroup>
            ) : (
              <p className="m-0 px-2 text-sub text-muted">{t("talk.nobodyRead")}</p>
            )}
            {arrived.length > 0 ? (
              <Section title={t("talk.arrived")}>
                <RowGroup className="bg-field">{arrived}</RowGroup>
              </Section>
            ) : null}
            {sent.length > 0 ? (
              <Section title={t("talk.notArrived")}>
                <RowGroup className="bg-field">{sent}</RowGroup>
              </Section>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  )
}
