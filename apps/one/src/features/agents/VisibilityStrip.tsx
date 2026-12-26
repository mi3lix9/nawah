// Above the composer in a Room with a Connection (specs/bot-platform §6): Reply (goes out through the Connection)
// or Internal note (never sent). Also loads the room's Connections and outside people for the messages.
import { roomConnections, type Store } from "@nawah/client"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { Segmented } from "../../ui/index.ts"
import { draftTarget } from "../conversation/composer/send.ts"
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
    <div className="mb-1.5 flex flex-col gap-1">
      <Segmented
        label={t("ag.sendAs")}
        value={internal ? "in" : "out"}
        options={[
          { value: "out", label: t("ag.replyVia", { kind: t(`ag.conn.${via.kind}`) }) },
          { value: "in", label: t("ag.internalNote") },
        ]}
        onPick={(v) => set(v === "in")}
      />
      {internal ? <p className="m-0 px-3 text-meta font-semibold text-warn">{t("ag.internalHint")}</p> : null}
    </div>
  )
}
