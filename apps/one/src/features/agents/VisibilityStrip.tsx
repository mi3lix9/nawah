// Above the composer in a Room with a Connection (specs/bot-platform §6): Reply (goes out through the Connection)
// or Internal note (yellow, never sent). Also loads the room's Connections and outside people for the messages.
import { roomConnections, type Store } from "@nawah/client"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { Segmented } from "../../ui/index.ts"
import { draftTarget } from "../conversation/composer/send.ts"
import { connectionEmoji } from "./ConnectionsTab.tsx"
import { loadConnections, loadContacts, useLoad } from "./data.ts"

export const VisibilityStrip = ({ draftKey, store }: { draftKey: string; store: Store }) => {
  const internal = useUi((u) => u.internalNote[draftKey] === true)
  const target = draftTarget(store, draftKey)
  const conversation = target ? store.conversations[target.conversationId]?.conversation : undefined
  const roomId = conversation?.kind === "room" ? (conversation.roomId as string | null) : null
  useLoad(roomId ? (conversation?.groupId as string) : null, loadConnections)
  useLoad(roomId, loadContacts)
  const connections = roomId ? roomConnections(store, roomId) : []
  if (connections.length === 0) return null
  const via = connections[0]!
  const set = (on: boolean) => setUi((u) => ({ internalNote: { ...u.internalNote, [draftKey]: on } }))
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
      <Segmented
        className="glass"
        label={t("write.whoSees")}
        value={internal ? "note" : "reply"}
        onPick={(v) => set(v === "note")}
        options={[
          {
            value: "reply",
            label: `${connectionEmoji(via.kind)} ${t("ag.replyVia", { kind: t(`ag.conn.${via.kind}`) })}`,
          },
          { value: "note", label: t("ag.internalNote") },
        ]}
      />
      <span className="talk-pill rounded-pill px-3 py-1 text-meta text-ink-2 max-md:hidden">
        {internal ? t("ag.internalHint") : t("ag.replyHint")}
      </span>
    </div>
  )
}
