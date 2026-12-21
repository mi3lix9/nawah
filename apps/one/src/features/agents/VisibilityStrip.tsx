// Above the composer in a Room with a Connection (specs/bot-platform §6): Reply (goes out through the Connection)
// or Internal note (yellow, never sent). Also loads the room's Connections and outside people for the messages.
import { roomConnections, type Store } from "@nawah/client"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"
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
  const option = (on: boolean, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={internal === on}
      onClick={() => set(on)}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors",
        internal === on
          ? on
            ? "bg-[color-mix(in_srgb,#facc15_45%,var(--bg))] font-semibold text-[var(--ink)]"
            : "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
          : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
      )}
    >
      {label}
    </button>
  )
  return (
    <div className="mb-1.5 flex items-center gap-2 px-1">
      <div
        role="radiogroup"
        aria-label={t("ag.sendAs")}
        className="glass inline-flex shrink-0 gap-0.5 rounded-full p-0.5"
      >
        {option(false, `${connectionEmoji(via.kind)} ${t("ag.replyVia", { kind: t(`ag.conn.${via.kind}`) })}`)}
        {option(true, t("ag.internalNote"))}
      </div>
      <span className="min-w-0 truncate text-xs text-[var(--muted)] max-sm:hidden">
        {internal ? t("ag.internalHint") : t("ag.replyHint")}
      </span>
    </div>
  )
}
